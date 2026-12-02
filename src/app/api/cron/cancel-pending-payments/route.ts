import { expireAbandonedOfferBoxCheckouts } from "@/lib/offer-box/expire-abandoned-checkouts";
import { reconcileDueDirectCommercialHolds } from "@/lib/offer-box/reconcile-direct-commercial-hold";
import { NextResponse } from "next/server";
import { settlePendingStoreGiftClaims } from "@/lib/store-gift-claim-settlement";
import { db } from "@/lib/db";
import { sendOnePush } from "@/lib/push";
import { cleanupExpiredPendingMembership } from "@/lib/payments/pending-membership-cleanup";
import { settleExpiredPendingMembership } from "@/lib/payments/expired-membership-settlement";
import { expireEndedActiveMembershipsTx } from "@/lib/membership-lifecycle";
import { extendRecurringSchedules } from "@/lib/schedule-maintenance";

// Called every 5 minutes in production.
// Staging MUST never execute the real cleanup cron.
export async function GET(req: Request) {
  // Preview deployments must never execute production background jobs.
  if (process.env.FITZONE_DISABLE_BACKGROUND_JOBS === "1") {
    return NextResponse.json(
      { error: "Background jobs disabled" },
      { status: 403 },
    );
  }
  if (process.env.APP_ENV === "staging") {
    return Response.json(
      { error: "Cron disabled in staging" },
      { status: 403 },
    );
  }

  const secret = process.env.CRON_SECRET;

  if (!secret) {
    return NextResponse.json(
      { error: "Cron not configured" },
      { status: 503 },
    );
  }

  /*
   * Support the secure header used by server cron.
   * Keep the old query-string method temporarily for backward compatibility.
   */
  const url = new URL(req.url);

  const provided =
    req.headers.get("x-cron-secret") ??
    url.searchParams.get("secret") ??
    "";

  if (provided !== secret) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 },
    );
  }

  const now = new Date();

  const directCommercial =
    await reconcileDueDirectCommercialHolds(now);

  // Seats held by offer-box checkouts the customer abandoned on Paymob.
  const abandonedOfferBox =
    await expireAbandonedOfferBoxCheckouts(now);

  /*
   * First materialize/reconcile entitlement.
   *
   * This must run BEFORE contractual expiration so an under-entitled
   * membership can receive its specifically marked make-up booking first.
   * The lifecycle step can then expire the membership normally while
   * preserving its attendance pass only when a confirmed make-up exists.
   */
  const scheduleMaintenance =
    await extendRecurringSchedules(now);

  /*
   * Contractual expiration remains authoritative.
   * A make-up booking does not extend endDate or reactivate membership.
   */
  const expiration = await db.$transaction((tx) =>
    expireEndedActiveMembershipsTx(tx, now),
  );

  const pending = await db.userMembership.findMany({
    where: {
      status: "pending_payment",
      pendingExpiresAt: {
        lte: now,
      },
    },
    select: {
      id: true,
    },
    orderBy: [{ pendingExpiresAt: "asc" }, { id: "asc" }],
  });

  if (pending.length === 0) {
    return NextResponse.json({
      ok: true,
      directCommercial,
      abandonedOfferBox,
      found: 0,
      cancelled: 0,
      expiredMemberships: expiration.expired,
      expiredAttendancePasses: expiration.attendancePassesExpired,
      scheduleMaintenance,
    });
  }

  let cancelled = 0;
  let skipped = 0;
  let paidRecovered = 0;
  let unresolvedPaymob = 0;
  let providerInquiries = 0;

  // Rotate through overdue holds so one stuck checkout cannot starve
  // newer customers. Bound remote inquiries per cron execution.
  const inquiryBatchSize = 12;
  const inquiryPages = Math.ceil(pending.length / inquiryBatchSize);
  const inquiryPage = Math.floor(now.getTime() / 300000) % inquiryPages;
  const inquiryCandidates = new Set(
    pending
      .slice(inquiryPage * inquiryBatchSize, (inquiryPage + 1) * inquiryBatchSize)
      .map((membership) => membership.id),
  );
  const failures: string[] = [];

  for (const membership of pending) {
    try {
      let result;

      if (inquiryCandidates.has(membership.id)) {
        providerInquiries++;

        const settlement =
          await settleExpiredPendingMembership(membership.id);

        if (settlement.kind === "paid_recovered") {
          paidRecovered++;
          continue;
        }

        result = settlement.cleanup;
      } else {
        result = await cleanupExpiredPendingMembership(
          membership.id,
          new Date(),
        );
      }

      if (!result.cleaned) {
        skipped++;
        if (result.reason === "provider_reconciliation_required") {
          unresolvedPaymob++;
        }

        console.info(
          `[CLEANUP] Membership ${membership.id} skipped: ${result.reason}`,
        );

        continue;
      }

      cancelled++;

      // Push notification is intentionally outside the DB transaction.
      try {
        const subscriptions = await db.pushSubscription.findMany({
          where: {
            userId: result.userId,
          },
        });

        for (const subscription of subscriptions) {
          const pushResult = await sendOnePush(
            {
              endpoint: subscription.endpoint,
              keys: {
                p256dh: subscription.p256dh,
                auth: subscription.auth,
              },
            },
            {
              title: "❌ تم إلغاء اشتراكك",
              body:
                `"${result.planName}" — لم يتم الدفع خلال 60 دقيقة، ` +
                "تم الإلغاء تلقائيًا.",
              url: "/account?tab=membership",
            },
          );

          if (pushResult.expired) {
            await db.pushSubscription
              .delete({
                where: {
                  endpoint: subscription.endpoint,
                },
              })
              .catch(() => null);
          }
        }
      } catch (pushError) {
        console.error(
          `[CLEANUP_PUSH] Membership ${membership.id}:`,
          pushError,
        );
      }
    } catch (error) {
      failures.push(membership.id);

      console.error(
        `[CLEANUP] Failed membership ${membership.id}:`,
        error,
      );
    }
  }

  console.info(
    `[CLEANUP] Found ${pending.length}, ` +
    `cancelled ${cancelled}, paidRecovered ${paidRecovered}, ` +
    `unresolvedPaymob ${unresolvedPaymob}, skipped ${skipped}, ` +
    `failed ${failures.length}`,
  );

  if (unresolvedPaymob > 0) {
    // Operational escalation: unresolved Paymob holds MUST NOT be treated
    // as proof of non-payment or silently released by the timeout cron.
    console.error("[PAYMOB_EXPIRED_MEMBERSHIP_REVIEW_REQUIRED]", {
      unresolved: unresolvedPaymob,
      providerInquiries,
    });
  }

  // Store gift campaign: pay gifts whose order is done, cancel gifts whose order was cancelled.
  const storeGifts = await settlePendingStoreGiftClaims().catch((err) => {
    console.error("[STORE_GIFT_SETTLE_CRON]", err);
    return null;
  });

  return NextResponse.json({
    storeGifts,
    ok:
      failures.length === 0 &&
      scheduleMaintenance.reconciliationFailures === 0 &&
      directCommercial.failedPurchaseIds.length === 0,
    directCommercial,
    abandonedOfferBox,
    found: pending.length,
    cancelled,
    paidRecovered,
    unresolvedPaymob,
    providerInquiries,
    skipped,
    failed: failures.length,
    failedMembershipIds: failures,
    expiredMemberships: expiration.expired,
    expiredAttendancePasses: expiration.attendancePassesExpired,
    scheduleMaintenance,
  });
}
