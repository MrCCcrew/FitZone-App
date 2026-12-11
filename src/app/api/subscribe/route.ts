import { createInternalCommercialPaymentTx, directMoneyMinor, findDirectCommercialCheckoutTx, reserveDirectCommercialEconomicsTx, type DirectCheckoutResult } from "@/lib/offer-box/direct-commercial-economics";
import { activatePaidDirectCommercialPurchaseTx } from "@/lib/offer-box/direct-commercial-activation";
import { prepareDirectCommercialCheckoutTx } from "@/lib/offer-box/prepare-direct-commercial-checkout";
import { createDirectCommercialPaymentTx } from "@/lib/offer-box/create-direct-commercial-payment";
import { initializeDirectCommercialPayment } from "@/lib/payments/service";
import { applyOfferBoxBookingPlanTx } from "@/lib/payments/membership-booking-plan";
import { supersedeOrdinarySubscriptionsTx } from "@/lib/membership-session-carryover";
import { asDbTransactionClient as asSupersessionTransactionClient } from "@/lib/db";
import {
  FITZONE_TIMEZONE,
  addCairoCalendarDays,
  cairoCalendarDateKey,
  cairoDateStartInstant,
} from "@/lib/fitzone-time";
import { evaluateEgyptianNationalIdAgeEligibility, evaluateOfferAgeEligibility, parseEgyptianNationalIdBirthDate } from "@/lib/offer-age-eligibility";
import { resolveCustomPlanTerms } from "@/lib/custom-plan-terms";
import { checkProgramPurchase, programRange, readProgramProgress } from "@/lib/program-levels";
import { buildClassSessionLimits, checkProgramDays, classLimitCheck, classLimitMessage, programDayRule } from "@/lib/class-session-limits";
import { NextResponse } from "next/server";
import { maybeRenewPendingMembershipCheckout } from "@/lib/payments/membership-paymob-renewal-handoff";
import { getCurrentAppUser } from "@/lib/app-session";
import { db } from "@/lib/db";
import { hasPaidMembershipBefore } from "@/lib/referral-renewal";
import {
  allocateWalletDeductionBySource,
  type ReferralPurchaseKind,
} from "@/lib/referral-credit-policy";

type SubscribeAction = "back_to_schedule" | "back_to_plan";
type SubscribeCode =
  | "BIRTH_DATE_REQUIRED"
  | "EGYPTIAN_NATIONAL_ID_REQUIRED"
  | "EGYPTIAN_NATIONAL_ID_INVALID"
  | "AGE_NOT_ELIGIBLE"
  | "INVALID_AGE_RULE";
class SubscribeError extends Error {
  action?: SubscribeAction;
  code?: SubscribeCode;

  constructor(
    message: string,
    action?: SubscribeAction,
    code?: SubscribeCode,
  ) {
    super(message);
    this.name = "SubscribeError";
    this.action = action;
    this.code = code;
  }
}
import {
  sendSubscriptionEmail,
  sendAdminSubscriptionNotification,
} from "@/lib/email";
import {
  generateMembershipInvoicePdf,
  type MembershipInvoiceDetails,
} from "@/lib/membership-invoice";
import {
  buildAttendancePayload,
  ensureMembershipAttendancePass,
} from "@/lib/attendance";
import { generateMembershipQrCard } from "@/lib/membership-card";
import {
  createPaymentTransaction,
  unlockPendingReferralReward,
} from "@/lib/payments/service";
import {
  cleanupExpiredPendingMembershipsForUser,
  findScheduleReplaceablePendingMembershipCheckoutTx,
  type SubscribeAttemptFingerprint,
} from "@/lib/payments/pending-membership-cleanup";
import {
  applyMembershipBookingPlanTx,
  replacePendingMembershipBookingPlanTx,
  MembershipBookingPlanError,
} from "@/lib/payments/membership-booking-plan";
import { getRewardSettings, calcTier } from "@/lib/reward-settings";
import {
  postPromotionalPointsGrantJournal,
  postPromotionalWalletCreditJournal,
  postSubscriptionJournal,
} from "@/lib/accounting-service";
import { recordCheckoutStarted } from "@/lib/analytics/checkout-events";
import { recordMembershipActivatedEvent } from "@/lib/analytics/membership-events";
import { getEligibilityPolicySnapshotForSource } from "@/lib/get-eligible-classes";
import { buildMembershipCommissionSnapshotTx } from "@/lib/commissions/membership-commission-snapshot-builder";
import { accrueMembershipCommissionsTx } from "@/lib/commissions/membership-commission-accrual";
import { asDbTransactionClient } from "@/lib/db";
import { lockMembershipLifecycleUserTx } from "@/lib/membership-lifecycle-lock";
import {
  applyMembershipSessionCarryoverTx,
  isBlockingMembershipCarryoverReason,
  previewMembershipSessionCarryoverTx,
  type MembershipCarryoverApplyResult,
} from "@/lib/membership-session-carryover";
import { buildCoachMembershipAttributionTx } from "@/lib/employees/coach-membership-attribution-service";
import { accrueCoachMembershipEarningTx } from "@/lib/employees/coach-membership-earning-service";
import {
  accrueMarketingCommissionTx,
  lockMarketingConversionForCheckoutTx,
  releaseMarketingCheckoutLock,
} from "@/lib/marketing-conversion-service";

type SubscribePayload = {
  membershipId?: string | null;
  offerId?: string | null;
  commercialAttemptId?: string | null;
  egyptianNationalId?: string | null;
  scheduleIds?: string[] | null;
  paymentMethod?: string | null;
  discountCode?: string | null;
  walletDeduct?: number | null;
  pointsDeduct?: number | null;
  trialPrice?: number | null;
  selectedMonths?: number | null; // for custom kind memberships
  startDate?: string | null; // ISO date string "YYYY-MM-DD", for featured/open-time plans
  partnerCode?: string | null; // legacy partner subscription discount code
  memberBenefitCode?: string | null; // external partner benefit code, no gym discount
  affiliateRef?: string | null; // partner affiliate link token
  agentRef?: string | null; // sales agent referral code

  // Coach Membership selection. At this stage it participates only in the
  // pending-checkout identity; attribution validation/writes are wired later.
  coachMembershipTrainerId?: string | null;
};

function sanitizeMethod(value: unknown) {
  const raw = String(value ?? "")
    .toLowerCase()
    .trim();
  if (raw === "offer") return "offer";
  if (raw === "wallet") return "wallet";
  return "paymob";
}

function parseJsonArray<T>(value: string | null): T[] {
  if (!value) return [];
  try {
    return JSON.parse(value) as T[];
  } catch {
    return [];
  }
}

async function respondDirectCommercialCheckout(userId:string,result:DirectCheckoutResult) {
  try {
    const payment = result.completedTransactionId ? null : await initializeDirectCommercialPayment({userId,purchaseId:result.purchaseId});
    return NextResponse.json({success:true,commercialCheckout:true,purchaseId:result.purchaseId,subscriptionId:null,endDate:result.endDate.toISOString(),transactionId:result.completedTransactionId ?? payment?.id ?? null,checkoutUrl:payment?.checkoutUrl ?? null,resumedPending:result.resumedPending,activated:result.completedTransactionId !== null});
  } catch (error) {
    console.error("[DIRECT_COMMERCIAL_CHECKOUT_INIT]",result.purchaseId,error instanceof Error?error.message:"unknown");
    return NextResponse.json({error:"تعذر تأكيد جلسة الدفع الحالية. يرجى التحقق من العملية السابقة قبل بدء دفع جديد.",code:"DIRECT_COMMERCIAL_RECONCILIATION_REQUIRED",purchaseId:result.purchaseId},{status:409});
  }
}

export async function POST(req: Request) {
  const user = await getCurrentAppUser();
  const userId = user?.id;

  if (!userId) {
    return NextResponse.json(
      { error: "يجب تسجيل الدخول أولًا قبل الاشتراك." },
      { status: 401 },
    );
  }

  const {
    membershipId,
    offerId,
    commercialAttemptId,
    egyptianNationalId,
    scheduleIds,
    paymentMethod,
    discountCode,
    walletDeduct,
    pointsDeduct,
    trialPrice: _ignoredClientTrialPrice,
    selectedMonths,
    startDate,
    partnerCode,
    memberBenefitCode,
    affiliateRef,
    agentRef,
    coachMembershipTrainerId,
  } = (await req.json()) as SubscribePayload;
  if (!membershipId && !offerId) {
    return NextResponse.json(
      { error: "يرجى اختيار الباقة أو العرض أولًا." },
      { status: 400 },
    );
  }

  const walletDeductAmount = Math.max(0, Number(walletDeduct ?? 0));
  const pointsDeductCount = Math.floor(Math.max(0, Number(pointsDeduct ?? 0)));

  // Only custom plans send months; the year comes from the national ID, which is never stored.
  const customBirthYear =
    selectedMonths != null && egyptianNationalId
      ? parseEgyptianNationalIdBirthDate(egyptianNationalId)?.getUTCFullYear() ?? null
      : null;

  const subscribeAttemptFingerprint: SubscribeAttemptFingerprint = {
    membershipId: membershipId ?? null,
    offerId: offerId ?? null,
    scheduleIds: [
      ...new Set(
        (scheduleIds ?? [])
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.trim())
          .filter(Boolean),
      ),
    ].sort(),
    paymentMethod: sanitizeMethod(paymentMethod),
    discountCode:
      String(discountCode ?? "")
        .trim()
        .toUpperCase() || null,
    walletDeduct: walletDeductAmount,
    pointsDeduct: pointsDeductCount,
    selectedMonths: Number.isFinite(Number(selectedMonths))
      ? Number(selectedMonths)
      : null,
    startDate: String(startDate ?? "").trim() || null,
    partnerCode: String(partnerCode ?? "").trim() || null,
    memberBenefitCode: String(memberBenefitCode ?? "").trim() || null,
    affiliateRef: String(affiliateRef ?? "").trim() || null,
    agentRef: String(agentRef ?? "").trim() || null,
    coachMembershipTrainerId:
      String(coachMembershipTrainerId ?? "").trim() || null,
    // Birth-year priced plans: a different birth year is a different price, so it must never
    // reuse another attempt's pending checkout. Null for every other checkout.
    // (added only when set: old fingerprints are compared as exact JSON elsewhere)
    ...(customBirthYear != null ? { customBirthYear } : {}),
  };

  const userRecord = (await (db as any).user.findUnique({
    where: { id: userId },
    select: {
      emailVerified: true,
      email: true,
      name: true,
      phone: true,
      pendingPartnerRef: true,
      pendingAgentRef: true,
      pendingStaffRef: true,
      pendingTrainerRef: true,
      pendingNutritionRef: true,
    },
  })) as {
    emailVerified: Date | null;
    email: string | null;
    name: string | null;
    phone: string | null;
    pendingPartnerRef: string | null;
    pendingAgentRef: string | null;
    pendingStaffRef: string | null;
    pendingTrainerRef: string | null;
    pendingNutritionRef: string | null;
  } | null;

  if (!userRecord?.emailVerified) {
    return NextResponse.json(
      {
        error: "يجب تفعيل الحساب أولًا قبل إتمام الاشتراك.",
        needsVerification: true,
      },
      { status: 403 },
    );
  }

  const resolvedPaymentMethod = sanitizeMethod(paymentMethod);

  /*
   * STUDENT_AGE_PRE_PAYMENT_GUARD
   *
   * Reject an ineligible student before pending-checkout cleanup,
   * schedule replacement, Paymob renewal or any financial writes.
   *
   * The authoritative check inside the purchase transaction remains.
   * Never persist the submitted national ID.
   */
  if (offerId) {
    const studentAgeOffer = await db.offer.findUnique({
      where: { id: offerId },
      select: {
        requiresEgyptianNationalId: true,
        minAgeYears: true,
        maxAgeYears: true,
      },
    });

    if (studentAgeOffer?.requiresEgyptianNationalId) {
      const eligibility = evaluateEgyptianNationalIdAgeEligibility({
        egyptianNationalId,
        minAgeYears: studentAgeOffer.minAgeYears,
        maxAgeYears: studentAgeOffer.maxAgeYears,
        now: new Date(),
      });

      if (!eligibility.eligible) {
        return NextResponse.json(
          {
            error: eligibility.message,
            code: eligibility.code,
            action: "back_to_plan",
          },
          { status: 400 },
        );
      }
    }
  }

  // Remove only EXPIRED pending-payment attempts before creating a new
  // subscription attempt. This prevents stale bookings from blocking the retry.
  //
  // The shared cleanup helper is race-safe and will not touch:
  // - non-expired pending memberships
  // - memberships that already have a paid transaction
  await cleanupExpiredPendingMembershipsForUser(userId);

  /*
   * A still-valid pending checkout with the same economic identity may change
   * only its schedule selection before payment.
   *
   * Serialize this with membership lifecycle finalization, replace the frozen
   * booking contract atomically, and keep the SAME payment checkout.
   *
   * This happens before any wallet/points/partner/referral writes below.
   */
  const rescheduledPendingCheckout = await db.$transaction(async (tx) => {
    await lockMembershipLifecycleUserTx(
      asDbTransactionClient(tx),
      userId,
    );

    const pendingCheckout =
      await findScheduleReplaceablePendingMembershipCheckoutTx({
        tx,
        userId,
        fingerprint: subscribeAttemptFingerprint,
      });

    if (!pendingCheckout) {
      return null;
    }

    /*
     * Defensive race path:
     * if another request already brought the pending checkout to the requested
     * schedules while we waited for the lifecycle lock, simply resume it.
     */
    if (!pendingCheckout.scheduleSelectionChanged) {
      return {
        membershipId: pendingCheckout.membershipId,
        transactionId: pendingCheckout.transactionId,
        checkoutUrl: pendingCheckout.checkoutUrl,
        endDate: pendingCheckout.endDate,
        rescheduled: false,
      };
    }

    await replacePendingMembershipBookingPlanTx({
      tx,
      userId,
      userMembershipId: pendingCheckout.membershipId,
      selectedScheduleIds: subscribeAttemptFingerprint.scheduleIds,
    });

    let existingMetadata: Record<string, unknown> = {};

    if (pendingCheckout.transactionMetadata) {
      const parsed = JSON.parse(
        pendingCheckout.transactionMetadata,
      ) as unknown;

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        throw new Error(
          "Pending membership payment metadata is invalid",
        );
      }

      existingMetadata = parsed as Record<string, unknown>;
    }

    const paymentUpdated =
      await tx.paymentTransaction.updateMany({
        where: {
          id: pendingCheckout.transactionId,
          membershipId: pendingCheckout.membershipId,
          userId,
          purpose: "membership",
          status: {
            in: ["pending", "requires_action"],
          },
        },
        data: {
          metadata: JSON.stringify({
            ...existingMetadata,
            subscribeAttemptFingerprint,
            bookingRecoveryData: {
              selectedScheduleIds:
                subscribeAttemptFingerprint.scheduleIds,
              createdAt: new Date().toISOString(),
            },
          }),
        },
      });

    if (paymentUpdated.count !== 1) {
      throw new Error(
        "Pending membership payment update lost race",
      );
    }

    return {
      membershipId: pendingCheckout.membershipId,
      transactionId: pendingCheckout.transactionId,
      checkoutUrl: pendingCheckout.checkoutUrl,
      endDate: pendingCheckout.endDate,
      rescheduled: true,
    };
  }).catch((error: unknown) => {
    if (error instanceof MembershipBookingPlanError) {
      return {
        error: error.message,
        action: error.action,
      };
    }

    if (
      error instanceof Error &&
      error.message === "AMBIGUOUS_PENDING_MEMBERSHIP_CHECKOUT"
    ) {
      return {
        error:
          "يوجد أكثر من محاولة دفع معلقة لنفس الاشتراك. يرجى استكمال أو إلغاء إحدى المحاولات الحالية قبل تغيير المواعيد.",
        action: "back_to_schedule",
      };
    }

    throw error;
  });

  if (
    rescheduledPendingCheckout &&
    "error" in rescheduledPendingCheckout
  ) {
    return NextResponse.json(
      {
        error: rescheduledPendingCheckout.error,
        action: rescheduledPendingCheckout.action,
      },
      { status: 400 },
    );
  }

  if (rescheduledPendingCheckout) {
    return NextResponse.json({
      success: true,
      subscriptionId: rescheduledPendingCheckout.membershipId,
      endDate:
        rescheduledPendingCheckout.endDate.toISOString(),
      checkoutUrl:
        rescheduledPendingCheckout.checkoutUrl,
      transactionId:
        rescheduledPendingCheckout.transactionId,
      resumedPending: true,
      rescheduledPending:
        rescheduledPendingCheckout.rescheduled,
    });
  }

  /*
   * Same-membership Paymob renewal handoff.
   * Must run before any new membership or financial deductions.
   */
  const renewedPendingCheckout =
    await maybeRenewPendingMembershipCheckout({
      userId,
      fingerprint: subscribeAttemptFingerprint,
      customer: {
        id: userId,
        name: userRecord.name,
        email: userRecord.email,
        phone: userRecord.phone,
      },
    });

  if (renewedPendingCheckout.kind === "blocked") {
    return NextResponse.json(
      {
        error:
          "محاولة الدفع السابقة تحتاج تأكيد حالتها قبل إعادة المحاولة. تم الاحتفاظ بالاشتراك والحجوزات والخصومات لحين التحقق.",
      },
      { status: 409 },
    );
  }

  if (renewedPendingCheckout.kind === "resumed") {
    return NextResponse.json({
      success: true,
      subscriptionId: renewedPendingCheckout.membershipId,
      endDate: renewedPendingCheckout.endDate.toISOString(),
      checkoutUrl: renewedPendingCheckout.checkoutUrl,
      transactionId: renewedPendingCheckout.transactionId,
      resumedPending: true,
      renewedPaymobIntention: true,
    });
  }

  const directCommercialCheckoutEnabled =
    process.env.NODE_ENV === "test" &&
    process.env.FITZONE_TEST_DIRECT_COMMERCIAL_CHECKOUT === "1";
  const directAttemptId = typeof commercialAttemptId === "string" && /^[A-Za-z0-9_-]{16,100}$/.test(commercialAttemptId) ? commercialAttemptId : null;
  // Resume the same purchase BEFORE wallet balance / one-time code validation.
  // A legitimate retry may already have reserved these funds and the code.
  if (directCommercialCheckoutEnabled) {
    const catalog = !offerId && membershipId && membershipId !== "trial-class"
      ? await db.membership.findUnique({where:{id:membershipId},select:{kind:true}}) : null;
    if (offerId || catalog?.kind === "package") {
      try {
        const existing = await db.$transaction(tx => findDirectCommercialCheckoutTx(asDbTransactionClient(tx), {
          userId, kind: offerId ? "direct_offer" : "package", offerId: offerId ?? null,
          catalogMembershipId: membershipId ?? null, fingerprint: subscribeAttemptFingerprint, attemptId: directAttemptId,
        }));
        if (existing) return respondDirectCommercialCheckout(userId, existing);
      } catch (error) {
        console.error("[DIRECT_COMMERCIAL_RESUME]", error instanceof Error ? error.message : "unknown");
        return NextResponse.json({error:"عملية الشراء السابقة تحتاج مراجعة قبل بدء دفع جديد.",code:"DIRECT_COMMERCIAL_RECONCILIATION_REQUIRED"},{status:409});
      }
    }
  }

  const rewardCfg = await getRewardSettings();

  // Validate wallet & points before transaction
  let validatedWalletDeduct = 0;
  let validatedPointsDeduct = 0;
  let pointValueEGP = rewardCfg.pointValueEGP;

  if (walletDeductAmount > 0 || pointsDeductCount > 0) {
    // Wallet/points cannot be used on trial classes without an active paid subscription.
    // The frontend may send the literal "trial-class" string OR the actual trial membership UUID.
    const resolvedKind =
      membershipId === "trial-class"
        ? "trial"
        : membershipId && !offerId
          ? await db.membership
              .findUnique({
                where: { id: membershipId },
                select: { kind: true },
              })
              .then((m) => m?.kind ?? null)
              .catch(() => null)
          : null;
    if (resolvedKind === "trial") {
      const activeMem = await db.userMembership.findFirst({
        where: { userId, status: "active" },
        select: { membership: { select: { kind: true } } },
      });
      const hasActivePaidSub =
        activeMem?.membership?.kind === "subscription" ||
        activeMem?.membership?.kind === "package";
      if (!hasActivePaidSub) {
        return NextResponse.json(
          {
            error:
              "يجب أن يكون لديك اشتراك مدفوع فعال لاستخدام رصيد المحفظة أو الفيتزونات على هذا الكلاس.",
          },
          { status: 400 },
        );
      }
    }

    const [walletRow, pointsRow] = await Promise.all([
      walletDeductAmount > 0
        ? db.wallet.findUnique({ where: { userId }, select: { balance: true, referralBalance: true } })
        : null,
      pointsDeductCount > 0
        ? db.rewardPoints.findUnique({ where: { userId } })
        : null,
    ]);

    if (walletDeductAmount > 0) {
      const balance = walletRow?.balance ?? 0;
      if (walletDeductAmount > balance) {
        return NextResponse.json(
          { error: "رصيد المحفظة غير كافٍ." },
          { status: 400 },
        );
      }
      validatedWalletDeduct = walletDeductAmount;
    }

    if (pointsDeductCount > 0) {
      const currentPoints = pointsRow?.points ?? 0;
      if (pointsDeductCount > currentPoints) {
        return NextResponse.json(
          { error: "رصيد الفيتزونات غير كافٍ." },
          { status: 400 },
        );
      }
      validatedPointsDeduct = pointsDeductCount;
    }
  }

  // Validate discount code before transaction
  let discountRecord: { id: string; type: string; value: number } | null = null;
  let trainerDiscountRecord: {
    id: string;
    discountType: string;
    discountValue: number;
    maxDiscount: number | null;
    salesAgentUserId: string | null;
  } | null = null;
  let staffDiscountRecord: {
    id: string;
    discountType: string;
    discountValue: number;
    maxDiscount: number | null;
    salesAgentUserId: string;
  } | null = null;
  if (discountCode) {
    const normalizedCode = String(discountCode).trim().toUpperCase();
    const dc = await db.discountCode.findUnique({
      where: { code: normalizedCode },
    });
    if (dc && dc.isActive) {
      if (dc.expiresAt && dc.expiresAt < new Date()) {
        return NextResponse.json(
          { error: "انتهت صلاحية كود الخصم." },
          { status: 400 },
        );
      }
      if (dc.maxUses != null && dc.usedCount >= dc.maxUses) {
        return NextResponse.json(
          { error: "تم استنفاد الحد الأقصى لهذا الكود." },
          { status: 400 },
        );
      }
      const alreadyUsed = await db.discountCodeUsage.findFirst({
        where: { discountCodeId: dc.id, userId },
      });
      if (alreadyUsed)
        return NextResponse.json(
          { error: "لقد استخدمت هذا الكود من قبل." },
          { status: 400 },
        );
      discountRecord = { id: dc.id, type: dc.type, value: dc.value };
    } else {
      // Check trainer/staff targeted discount codes
      const tdc = await db.trainerDiscountCode.findUnique({
        where: { code: normalizedCode },
        include: { trainer: { select: { userId: true } } },
      });
      if (tdc) {
        if (tdc.targetUserId !== userId)
          return NextResponse.json(
            { error: "هذا الكود خاص بعميل آخر." },
            { status: 403 },
          );
        if (tdc.isUsed)
          return NextResponse.json(
            { error: "تم استخدام هذا الكود من قبل." },
            { status: 400 },
          );
        trainerDiscountRecord = {
          id: tdc.id,
          discountType: tdc.discountType,
          discountValue: tdc.discountValue,
          maxDiscount: tdc.maxDiscount,
          salesAgentUserId: tdc.trainer.userId ?? null,
        };
      } else {
        const sdc = await db.staffDiscountCode.findUnique({
          where: { code: normalizedCode },
        });
        if (!sdc)
          return NextResponse.json(
            { error: "كود الخصم غير صالح." },
            { status: 400 },
          );
        if (sdc.targetUserId !== userId)
          return NextResponse.json(
            { error: "هذا الكود خاص بعميل آخر." },
            { status: 403 },
          );
        if (sdc.isUsed)
          return NextResponse.json(
            { error: "تم استخدام هذا الكود من قبل." },
            { status: 400 },
          );
        staffDiscountRecord = {
          id: sdc.id,
          discountType: sdc.discountType,
          discountValue: sdc.discountValue,
          maxDiscount: sdc.maxDiscount,
          salesAgentUserId: sdc.staffUserId,
        };
      }
    }
  }

  // Partner member-benefit code is for external partner stores only.
  // Gym subscription discount is applied only from affiliate links.
  let partnerCodeRecord: {
    id: string;
    partnerId: string;
    discountType: string;
    discountValue: number;
  } | null = null;
  let memberBenefitPartnerRecord: { id: string } | null = null;
  let affiliateLinkRecord: { id: string; partnerId: string } | null = null;

  if (
    memberBenefitCode &&
    !discountRecord &&
    !trainerDiscountRecord &&
    !staffDiscountRecord
  ) {
    const normalizedBenefitCode = String(memberBenefitCode)
      .trim()
      .toUpperCase();
    const partner = await db.partner.findUnique({
      where: { memberBenefitCode: normalizedBenefitCode },
      select: { id: true, isActive: true },
    });
    if (!partner || !partner.isActive) {
      return NextResponse.json(
        { error: "كود ميزة الشريك غير صالح." },
        { status: 400 },
      );
    }
    memberBenefitPartnerRecord = { id: partner.id };
  }

  if (
    partnerCode &&
    !discountRecord &&
    !trainerDiscountRecord &&
    !staffDiscountRecord
  ) {
    const normalizedPCode = String(partnerCode).trim().toUpperCase();
    const pc = await db.partnerCode.findUnique({
      where: { code: normalizedPCode },
      select: {
        id: true,
        partnerId: true,
        discountType: true,
        discountValue: true,
        isActive: true,
        expiresAt: true,
        maxUsage: true,
        usageCount: true,
      },
    });
    if (!pc || !pc.isActive) {
      return NextResponse.json(
        { error: "كود الشريك غير صالح." },
        { status: 400 },
      );
    }
    if (pc.expiresAt && pc.expiresAt < new Date()) {
      return NextResponse.json(
        { error: "انتهت صلاحية كود الشريك." },
        { status: 400 },
      );
    }
    if (pc.maxUsage !== null && pc.usageCount >= pc.maxUsage) {
      return NextResponse.json(
        { error: "تم استنفاد الحد الأقصى لهذا الكود." },
        { status: 400 },
      );
    }
    partnerCodeRecord = {
      id: pc.id,
      partnerId: pc.partnerId,
      discountType: pc.discountType,
      discountValue: pc.discountValue,
    };
  }

  if (affiliateRef && !partnerCodeRecord) {
    const normalizedRef = String(affiliateRef).trim().toUpperCase();
    const al = await db.partnerAffiliateLink.findUnique({
      where: { token: normalizedRef },
      select: { id: true, partnerId: true, isActive: true },
    });
    if (al && al.isActive) {
      affiliateLinkRecord = { id: al.id, partnerId: al.partnerId };
      void db.partnerAffiliateLink
        .update({
          where: { id: al.id },
          data: { clickCount: { increment: 1 } },
        })
        .catch(() => null);
    }
  }

  // Fallback: use the partner ref stored at registration time if not already resolved
  if (
    !affiliateLinkRecord &&
    !partnerCodeRecord &&
    userRecord?.pendingPartnerRef
  ) {
    const al = await db.partnerAffiliateLink.findUnique({
      where: { token: userRecord.pendingPartnerRef },
      select: { id: true, partnerId: true, isActive: true },
    });
    if (al && al.isActive) {
      affiliateLinkRecord = { id: al.id, partnerId: al.partnerId };
    }
  }

  // Resolve sales agent referral (explicit param or stored at registration)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dbx = db as any;
  type AgentInfo = {
    id: string;
    commissionRate: number;
    commissionType: string;
    clientDiscountType: string;
    clientDiscountValue: number;
    maxClientDiscount: number | null;
    managerId: string | null;
  };
  let agentRecord: AgentInfo | null = null;
  const resolvedAgentCode = (agentRef ?? userRecord?.pendingAgentRef ?? "")
    .trim()
    .toUpperCase();
  if (resolvedAgentCode) {
    const ag = await dbx.salesAgent.findUnique({
      where: { referralCode: resolvedAgentCode },
      select: {
        id: true,
        commissionRate: true,
        commissionType: true,
        clientDiscountType: true,
        clientDiscountValue: true,
        maxClientDiscount: true,
        isActive: true,
        managerId: true,
      },
    });
    if (ag && ag.isActive) agentRecord = ag as AgentInfo;
  }

  // Resolve staff referral link (stored at registration only — one-time commission)
  type StaffLinkInfo = {
    id: string;
    userId: string;
    commissionRate: number;
    commissionType: string;
  };
  let staffLinkRecord: StaffLinkInfo | null = null;
  const pendingStaffToken = (userRecord?.pendingStaffRef ?? "")
    .trim()
    .toUpperCase();
  if (pendingStaffToken) {
    const sl = await dbx.staffReferralLink.findUnique({
      where: { token: pendingStaffToken },
      select: {
        id: true,
        userId: true,
        isActive: true,
        user: { select: { commissionRate: true, commissionType: true } },
      },
    });
    if (sl?.isActive)
      staffLinkRecord = {
        id: sl.id,
        userId: sl.userId,
        commissionRate: sl.user.commissionRate,
        commissionType: sl.user.commissionType,
      };
  }

  // Resolve trainer referral link (stored at registration only — one-time commission)
  type TrainerLinkInfo = {
    id: string;
    userId: string;
    commissionRate: number;
    commissionType: string;
  };
  let trainerLinkRecord: TrainerLinkInfo | null = null;
  const pendingTrainerToken = (userRecord?.pendingTrainerRef ?? "")
    .trim()
    .toUpperCase();
  if (pendingTrainerToken) {
    const tl = await dbx.trainerReferralLink.findUnique({
      where: { token: pendingTrainerToken },
      select: {
        id: true,
        userId: true,
        isActive: true,
        user: { select: { commissionRate: true, commissionType: true } },
      },
    });
    if (tl?.isActive)
      trainerLinkRecord = {
        id: tl.id,
        userId: tl.userId,
        commissionRate: tl.user.commissionRate,
        commissionType: tl.user.commissionType,
      };
  }

  // Resolve nutritionist referral link (stored at registration only — one-time commission)
  type NutritionLinkInfo = {
    id: string;
    userId: string;
    commissionRate: number;
    commissionType: string;
  };
  let nutritionLinkRecord: NutritionLinkInfo | null = null;
  const pendingNutritionToken = (userRecord?.pendingNutritionRef ?? "")
    .trim()
    .toUpperCase();
  if (pendingNutritionToken) {
    const nl = await dbx.nutritionReferralLink.findUnique({
      where: { token: pendingNutritionToken },
      select: {
        id: true,
        userId: true,
        isActive: true,
        user: {
          select: {
            nutritionistProfile: {
              select: { commissionRate: true, commissionType: true },
            },
          },
        },
      },
    });
    if (nl?.isActive && nl.user?.nutritionistProfile) {
      nutritionLinkRecord = {
        id: nl.id,
        userId: nl.userId,
        commissionRate: nl.user.nutritionistProfile.commissionRate,
        commissionType: nl.user.nutritionistProfile.commissionType,
      };
    }
  }

  const result = await db
    .$transaction(async (tx) => {
      // Serialize membership creation/finalization for this customer with
      // paid activation and admin recovery. Carryover relies on this same
      // lifecycle boundary so two renewals cannot finalize concurrently.
      await lockMembershipLifecycleUserTx(
        asDbTransactionClient(tx),
        userId,
      );

      let resolvedMembershipId = membershipId as string | undefined;
      let offerTitle: string | null = null;
      let offerTitleEn: string | null = null;
      let offerRecord: {
        id: string;
        title: string;
        titleEn: string | null;
        specialPrice: number | null;
        sessionsCount: number | null;
        durationDays: number | null;
        type: string;
        discount: number;
        description: string | null;
        descriptionEn: string | null;
        priceBefore: number | null;
        features: string | null;
        featuresEn: string | null;
        allowedClassTypes: Array<{ classType: string }>;
      } | null = null;
      let walletBonus = 0;

      let offerAgeEligibilitySnapshot: {
        requiresBirthDate: boolean;
        verificationMethod?: "account_birth_date" | "egyptian_national_id";
        minAgeYears: number | null;
        maxAgeYears: number | null;
        ageYearsAtPurchase: number | null;
        validatedAt: string;
      } | null = null;

      if (offerId) {
        const offer = await tx.offer.findUnique({
          where: { id: offerId },
          include: { allowedClassTypes: { select: { classType: true } } },
        });
        if (!offer || !offer.isActive || offer.expiresAt <= new Date()) {
          throw new SubscribeError("العرض الخاص غير متاح الآن.");
        }
        if (offer.type !== "special") {
          throw new SubscribeError("هذا العرض غير صالح للاشتراك المباشر.");
        }
        if (
          offer.maxSubscribers != null &&
          offer.maxSubscribers > 0 &&
          offer.currentSubscribers >= offer.maxSubscribers
        ) {
          throw new SubscribeError("اكتمل عدد المشتركين في هذا العرض.");
        }

        /*
         * Offer age eligibility is enforced authoritatively here.
         * The browser must never be trusted for age validation.
         */
        const ageConfigRows =
          await tx.$queryRaw<
            Array<{
              requiresBirthDate: boolean | number;
              requiresEgyptianNationalId: boolean | number;
              minAgeYears: number | null;
              maxAgeYears: number | null;
            }>
          >`
            SELECT
              requiresBirthDate,
              requiresEgyptianNationalId,
              minAgeYears,
              maxAgeYears
            FROM Offer
            WHERE id = ${offer.id}
            LIMIT 1
          `;

        const ageConfig = ageConfigRows[0];

        const requiresBirthDate =
          ageConfig?.requiresBirthDate === true ||
          Number(ageConfig?.requiresBirthDate ?? 0) === 1;

        const minAgeYears =
          ageConfig?.minAgeYears ?? null;

        const maxAgeYears =
          ageConfig?.maxAgeYears ?? null;

        const isEgyptianIdOffer = ageConfig?.requiresEgyptianNationalId === true ||
          Number(ageConfig?.requiresEgyptianNationalId ?? 0) === 1;
        let ageYearsAtPurchase: number | null = null;

        if (requiresBirthDate || isEgyptianIdOffer || minAgeYears != null || maxAgeYears != null) {
          const ageSubject = isEgyptianIdOffer ? null :
            await tx.user.findUnique({
              where: { id: userId },
              select: { birthDate: true },
            });

          const ageEligibility = isEgyptianIdOffer
            ? evaluateEgyptianNationalIdAgeEligibility({
                egyptianNationalId,
                minAgeYears,
                maxAgeYears,
                now: new Date(),
              })
            : evaluateOfferAgeEligibility({
                requiresBirthDate,
                minAgeYears,
                maxAgeYears,
                birthDate: ageSubject?.birthDate ?? null,
                now: new Date(),
              });

          if (!ageEligibility.eligible) {
            throw new SubscribeError(
              ageEligibility.message,
              "back_to_plan",
              ageEligibility.code,
            );
          }

          ageYearsAtPurchase =
            ageEligibility.ageYears;
        }

        offerAgeEligibilitySnapshot = {
          requiresBirthDate,
          verificationMethod: isEgyptianIdOffer ? "egyptian_national_id" : "account_birth_date",
          minAgeYears,
          maxAgeYears,
          ageYearsAtPurchase,
          validatedAt: new Date().toISOString(),
        };

        resolvedMembershipId = offer.membershipId ?? undefined;
        if (!resolvedMembershipId) {
          if (directCommercialCheckoutEnabled) {
            throw new SubscribeError(
              "DIRECT_OFFER_WITHOUT_CATALOG_REQUIRES_INDEPENDENT_TERMS",
              "back_to_plan",
            );
          }
          const syntheticMarker = `__offer_subscription__:${offer.id}`;
          const existingSynthetic = await tx.membership.findFirst({
            where: { subtitle: syntheticMarker, isActive: false },
          });
          if (existingSynthetic) {
            resolvedMembershipId = existingSynthetic.id;
          } else {
            const syntheticMembership = await tx.membership.create({
              data: {
                name: offer.title,
                nameEn: offer.titleEn ?? offer.title,
                kind: "subscription",
                price: offer.specialPrice ?? 0,
                priceBefore: offer.specialPrice ?? 0,
                priceAfter: offer.specialPrice ?? 0,
                duration: offer.durationDays ?? 30,
                cycle: "custom",
                sessionsCount: offer.sessionsCount ?? null,
                features: JSON.stringify([
                  offer.description || "Special offer subscription",
                ]),
                featuresEn: JSON.stringify([
                  offer.descriptionEn || "Special offer subscription",
                ]),
                maxClasses: -1,
                walletBonus: 0,
                isFeatured: false,
                isActive: false,
                subtitle: syntheticMarker,
              },
            });
            resolvedMembershipId = syntheticMembership.id;
            await tx.offer.update({
              where: { id: offer.id },
              data: { membershipId: syntheticMembership.id },
            });
          }
        }
        offerTitle = offer.title;
        offerTitleEn = offer.titleEn ?? null;
        offerRecord = offer;
      }

      if (!resolvedMembershipId) {
        throw new SubscribeError("تعذر تحديد الباقة المطلوبة.");
      }

      let plan =
        resolvedMembershipId !== "trial-class"
          ? await tx.membership.findUnique({
              where: { id: resolvedMembershipId },
            })
          : null;

      if (!plan && resolvedMembershipId === "trial-class") {
        plan = await tx.membership.findFirst({ where: { kind: "trial" } });
        if (!plan) {
          plan = await tx.membership.create({
            data: {
              name: "كلاس تجريبي",
              nameEn: "Trial Class",
              kind: "trial",
              price: 0,
              duration: 1,
              sessionsCount: 1,
              features: "[]",
              maxClasses: 1,
            },
          });
        }
        resolvedMembershipId = plan.id;
      }

      if (!plan) {
        throw new SubscribeError("الباقة غير موجودة.");
      }

      // For custom kind plans, validate selectedMonths and override price/duration
      if (plan.kind === "custom") {
        // Months range or fixed choices; price per month fixed or from the birth year in the
        // national ID (never stored).
        const terms = resolveCustomPlanTerms(plan, {
          selectedMonths,
          birthYear: customBirthYear,
        });
        if (!terms.ok) {
          throw new SubscribeError(terms.message, "back_to_plan");
        }
        (plan as any).price = terms.price;
        (plan as any).duration = terms.durationDays;
        (plan as any).sessionsCount = terms.sessionsCount;
      }

      // Programs with ordered levels: only the level right after the last paid one. A level bought
      // while the previous one is still running starts now and ends after it (no days lost).
      let programExtraDays = 0;
      const program = programRange(plan);
      if (program && plan.programHidden) {
        throw new SubscribeError("البرنامج ده مش متاح حالياً.", "back_to_plan");
      }
      if (program) {
        const progress = await readProgramProgress(tx as never, userId, program.key);
        const check = checkProgramPurchase(plan, progress);
        if (!check.ok) {
          throw new SubscribeError(check.message, "back_to_plan");
        }
        programExtraDays = check.extraDays;
      }

      const isDirectCommercial = directCommercialCheckoutEnabled && Boolean(offerRecord || plan.kind === "package");
      if (isDirectCommercial) {
        const existing = await findDirectCommercialCheckoutTx(asDbTransactionClient(tx), {
          userId, kind: offerRecord ? "direct_offer" : "package", offerId: offerRecord?.id ?? null,
          catalogMembershipId: plan.id, fingerprint: subscribeAttemptFingerprint, attemptId: directAttemptId,
        });
        if (existing) return existing;
      }
      walletBonus = plan.walletBonus ?? 0;
      const productRewards = parseJsonArray<{
        productId: string;
        quantity: number;
      }>(plan.productRewards ?? null);

      // Starting a new checkout must never revoke an existing
      // active entitlement. Supersession happens only after the new
      // membership economically finalizes.

      // Resolve the immutable purchase terms once and use them everywhere
      // (membership dates, snapshots, booking planner and payment recovery).
      const effectiveDurationDays =
        (offerRecord?.durationDays ?? plan.duration) + programExtraDays;

      const effectiveSessionsCount =
        offerRecord?.sessionsCount ?? plan.sessionsCount ?? null;

      const selectedScheduleIds = Array.isArray(scheduleIds)
        ? [
            ...new Set(
              scheduleIds.filter(
                (id): id is string =>
                  typeof id === "string" && id.trim() !== "",
              ),
            ),
          ]
        : [];

      // Program packages only (programs with ordered levels, e.g. الطاووس: 6 self-defence +
      // 6 kickboxing): the per-class split is frozen on the membership and enforced on every
      // booking, including the times picked here. Every other package keeps the total only.
      const classSessionLimits =
        !offerRecord && plan.kind === "package" && program
          ? buildClassSessionLimits(plan.classSessions, effectiveSessionsCount)
          : null;
      if (classSessionLimits && selectedScheduleIds.length > 0) {
        const picked = await tx.schedule.findMany({
          where: { id: { in: selectedScheduleIds } },
          select: { date: true, class: { select: { id: true, classTypeId: true, type: true } } },
        });
        // Program split between 2+ class types: every picked day holds one session of each type.
        const dayRule = programDayRule(classSessionLimits);
        if (dayRule) {
          const dayNames = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
          const result = checkProgramDays(
            dayRule,
            picked.map((row) => ({
              day: dayNames[new Date(`${cairoCalendarDateKey(new Date(row.date))}T12:00:00Z`).getUTCDay()] ?? "",
              gymClass: row.class,
            })),
          );
          if (!result.ok) throw new SubscribeError(result.message, "back_to_schedule");
        }
        const counted: Array<{ id: string; classTypeId: string | null; type: string }> = [];
        for (const row of picked) {
          const check = classLimitCheck(classSessionLimits, row.class, counted);
          if (!check.ok) {
            throw new SubscribeError(classLimitMessage(check.limit), "back_to_schedule");
          }
          counted.push(row.class);
        }
      }

      /*
       * Membership booking dates are calendar-day based.
       *
       * When the customer selects schedules during checkout and did not
       * explicitly choose a start date, the entitlement starts on the
       * calendar day of the earliest selected schedule.
       *
       * Actual past-session protection remains in the booking planner.
       */
      const earliestSelectedSchedule =
        selectedScheduleIds.length > 0
          ? await tx.schedule.findFirst({
              where: { id: { in: selectedScheduleIds } },
              orderBy: { date: "asc" },
              select: { date: true },
            })
          : null;

      const resolvedStart = (() => {
        if (startDate) {
          try {
            const parsed = cairoDateStartInstant(startDate);
            const today = cairoDateStartInstant(
              cairoCalendarDateKey(new Date()),
            );
            const maxStart = addCairoCalendarDays(today, 60);

            if (parsed >= today && parsed <= maxStart) {
              return parsed;
            }
          } catch {
            // Invalid client date falls back to immediate activation below.
          }
        }

        if (earliestSelectedSchedule?.date) {
          return cairoDateStartInstant(
            cairoCalendarDateKey(new Date(earliestSelectedSchedule.date)),
          );
        }

        return new Date();
      })();

      const endDate = addCairoCalendarDays(
        resolvedStart,
        effectiveDurationDays,
      );

      /*
       * TRIAL CLASS PRICE CONTRACT
       *
       * Admin trial_classes_config is the only source of truth for:
       * - whether a Class is available as Trial Class
       * - the Trial Class price
       *
       * Never trust browser trialPrice.
       * Never fall back to Membership.price.
       */
      let resolvedBasePrice = plan.price;

      if (plan.kind === "trial") {
        if (selectedScheduleIds.length !== 1) {
          throw new SubscribeError(
            "يرجى اختيار موعد واحد للكلاس التجريبي.",
            "back_to_schedule",
          );
        }

        const selectedTrialSchedule = await tx.schedule.findUnique({
          where: {
            id: selectedScheduleIds[0],
          },
          select: {
            classId: true,
          },
        });

        if (!selectedTrialSchedule?.classId) {
          throw new SubscribeError(
            "تعذر تحديد الكلاس التجريبي المختار.",
            "back_to_schedule",
          );
        }

        const trialConfigRecord = await tx.siteContent.findUnique({
          where: {
            section: "trial_classes_config",
          },
          select: {
            content: true,
          },
        });

        let trialConfig: Record<
          string,
          {
            trialEnabled?: boolean;
            trialPrice?: number;
          }
        > | null = null;

        try {
          trialConfig = trialConfigRecord?.content
            ? JSON.parse(trialConfigRecord.content)
            : null;
        } catch {
          trialConfig = null;
        }

        const classRule = trialConfig?.[selectedTrialSchedule.classId];

        if (classRule?.trialEnabled !== true) {
          throw new SubscribeError(
            "هذا الكلاس غير مفعّل ككلاس تجريبي من الإدارة.",
            "back_to_schedule",
          );
        }

        const configuredPrice = Number(classRule.trialPrice);

        if (!Number.isFinite(configuredPrice) || configuredPrice <= 0) {
          throw new SubscribeError(
            "سعر الكلاس التجريبي غير مضبوط في الإدارة.",
            "back_to_schedule",
          );
        }

        resolvedBasePrice = configuredPrice;
      }

      const originalPrice =
        offerRecord?.priceBefore != null && offerRecord.priceBefore > 0
          ? offerRecord.priceBefore
          : plan.priceBefore && plan.priceBefore > 0
            ? plan.priceBefore
            : resolvedBasePrice;
      const priceAfterMembershipDiscount =
        offerRecord?.specialPrice ??
        (plan.priceAfter && plan.priceAfter > 0
          ? plan.priceAfter
          : resolvedBasePrice);
      const membershipDiscountAmount = Math.max(
        0,
        originalPrice - priceAfterMembershipDiscount,
      );
      let paymentAmount = priceAfterMembershipDiscount;

      let discountApplied = 0;
      if (discountRecord && paymentAmount) {
        if (discountRecord.type === "percentage") {
          discountApplied =
            Math.round(((paymentAmount * discountRecord.value) / 100) * 100) /
            100;
        } else {
          discountApplied = Math.min(discountRecord.value, paymentAmount);
        }
        paymentAmount = Math.max(0, paymentAmount - discountApplied);
      } else if (trainerDiscountRecord && paymentAmount) {
        if (trainerDiscountRecord.discountType === "fixed") {
          discountApplied = Math.min(
            trainerDiscountRecord.discountValue,
            paymentAmount,
          );
        } else {
          const raw =
            (paymentAmount * trainerDiscountRecord.discountValue) / 100;
          discountApplied =
            trainerDiscountRecord.maxDiscount != null
              ? Math.min(raw, trainerDiscountRecord.maxDiscount)
              : raw;
          discountApplied = Math.round(discountApplied * 100) / 100;
        }
        paymentAmount = Math.max(0, paymentAmount - discountApplied);
      } else if (staffDiscountRecord && paymentAmount) {
        if (staffDiscountRecord.discountType === "fixed") {
          discountApplied = Math.min(
            staffDiscountRecord.discountValue,
            paymentAmount,
          );
        } else {
          const raw = (paymentAmount * staffDiscountRecord.discountValue) / 100;
          discountApplied =
            staffDiscountRecord.maxDiscount != null
              ? Math.min(raw, staffDiscountRecord.maxDiscount)
              : raw;
          discountApplied = Math.round(discountApplied * 100) / 100;
        }
        paymentAmount = Math.max(0, paymentAmount - discountApplied);
      } else if (affiliateLinkRecord && paymentAmount) {
        // Affiliate discount: one-time total per customer across ALL eligible operations.
        // Eligible: regular subscriptions (not offers, not packages). Store checkout is deferred.
        // "Used" means payment confirmed — pending_payment memberships do NOT count.
        const isEligibleForAffilDiscount = !offerId && plan.kind !== "package";
        if (isEligibleForAffilDiscount) {
          // "Discount used" = subscription reached active/expired/cancelled (payment confirmed).
          // Known edge case: pending_payment→expired (payment failure) also counts as "used"
          // because we cannot distinguish it from natural expiry without a schema change.
          const prevAffilSubs = await tx.userMembership.count({
            where: {
              userId,
              affiliateLinkId: { not: null },
              status: { in: ["active", "expired", "cancelled"] },
            },
          });
          if (prevAffilSubs === 0) {
            const partnerDiscountConfig = await tx.partner.findUnique({
              where: { id: affiliateLinkRecord.partnerId },
              select: { referralDiscountRate: true },
            });
            const rate = partnerDiscountConfig?.referralDiscountRate ?? 0;
            if (rate > 0) {
              discountApplied =
                Math.round(((paymentAmount * rate) / 100) * 100) / 100;
              paymentAmount = Math.max(0, paymentAmount - discountApplied);
            }
          }
        }
      } else if (agentRecord && paymentAmount) {
        // Agent referral discount for the client
        if (agentRecord.clientDiscountType === "fixed") {
          discountApplied = Math.min(
            agentRecord.clientDiscountValue,
            paymentAmount,
          );
        } else {
          const raw = (paymentAmount * agentRecord.clientDiscountValue) / 100;
          discountApplied =
            agentRecord.maxClientDiscount != null
              ? Math.min(raw, agentRecord.maxClientDiscount)
              : raw;
          discountApplied = Math.round(discountApplied * 100) / 100;
        }
        paymentAmount = Math.max(0, paymentAmount - discountApplied);
      }

      if (isDirectCommercial && (
        trainerDiscountRecord || staffDiscountRecord || partnerCodeRecord || memberBenefitPartnerRecord ||
        affiliateLinkRecord || agentRecord || trainerLinkRecord || nutritionLinkRecord
      )) {
        throw new SubscribeError("DIRECT_COMMERCIAL_OTHER_COMMISSION_OWNER_NOT_ENABLED", "back_to_plan");
      }
      if (isDirectCommercial && await tx.marketingConversion.findFirst({where:{customerId:userId,status:{in:["open","checkout_locked"]}},select:{id:true}})) {
        throw new SubscribeError("DIRECT_COMMERCIAL_MARKETING_OWNER_NOT_ENABLED", "back_to_plan");
      }
      const directTotalBeforeTender = paymentAmount;

      // Deduct wallet balance by source.
      // Referral credit is restricted to eligible subscriptions, while
      // general wallet credit keeps its existing unrestricted behavior.
      const referralPurchaseKind: ReferralPurchaseKind = offerRecord
        ? "offer"
        : plan.kind === "package"
          ? "package"
          : plan.kind === "trial"
            ? "trial"
            : "subscription";

      const walletForDeduction =
        validatedWalletDeduct > 0
          ? await tx.wallet.findUnique({
              where: { userId },
              select: {
                id: true,
                balance: true,
                referralBalance: true,
              },
            })
          : null;

      const isRenewalForReferral =
        validatedWalletDeduct > 0 && referralPurchaseKind === "subscription"
          ? await hasPaidMembershipBefore(userId, tx)
          : false;

      const walletAllocation = allocateWalletDeductionBySource({
        purchaseKind: referralPurchaseKind,
        isRenewal: isRenewalForReferral,
        walletBalance: walletForDeduction?.balance ?? 0,
        referralBalance: walletForDeduction?.referralBalance ?? 0,
        requestedWalletDeduct: validatedWalletDeduct,
        amountDue: paymentAmount ?? 0,
      });

      const actualWalletDeduct = walletAllocation.totalDeduct;
      const actualReferralWalletDeduct = walletAllocation.referralDeduct;
      const actualGeneralWalletDeduct = walletAllocation.generalDeduct;

      if (actualWalletDeduct > 0 && !isDirectCommercial) {
        if (!walletForDeduction) {
          throw new SubscribeError("تعذر تحديد رصيد المحفظة.");
        }

        const wallet = await tx.wallet.update({
          where: { userId },
          data: {
            balance: { decrement: actualWalletDeduct },
            referralBalance: { decrement: actualReferralWalletDeduct },
          },
        });

        if (actualReferralWalletDeduct > 0) {
          await tx.walletTransaction.create({
            data: {
              walletId: wallet.id,
              amount: actualReferralWalletDeduct,
              type: "debit",
              source: "referral",
              description: `سداد اشتراك باقة ${plan.name} من رصيد الإحالة`,
            },
          });
        }

        if (actualGeneralWalletDeduct > 0) {
          await tx.walletTransaction.create({
            data: {
              walletId: wallet.id,
              amount: actualGeneralWalletDeduct,
              type: "debit",
              source: "general",
              description: `سداد اشتراك باقة ${plan.name} من الرصيد العام`,
            },
          });
        }

        paymentAmount = Math.max(
          0,
          (paymentAmount ?? 0) - actualWalletDeduct,
        );
      }

      if (isDirectCommercial) {
        if (actualReferralWalletDeduct !== 0) throw new SubscribeError("رصيد الإحالة غير صالح لهذا المنتج.");
        paymentAmount = Math.round((paymentAmount - actualWalletDeduct) * 100) / 100;
      }

      // Deduct reward points
      const directPointsCount = isDirectCommercial && pointValueEGP > 0 ? Math.min(validatedPointsDeduct, Math.floor((paymentAmount + 1e-9) / pointValueEGP)) : 0;
      const pointsEGP =
        Math.round((isDirectCommercial ? directPointsCount : validatedPointsDeduct) * pointValueEGP * 100) / 100;
      const actualPointsEGP = Math.min(pointsEGP, paymentAmount ?? 0);
      const actualPointsDeduct =
        actualPointsEGP > 0 ? (isDirectCommercial ? directPointsCount : validatedPointsDeduct) : 0;
      if (actualPointsDeduct > 0 && actualPointsEGP > 0 && !isDirectCommercial) {
        const pointsRecord = await tx.rewardPoints.update({
          where: { userId },
          data: { points: { decrement: actualPointsDeduct } },
        });
        await tx.rewardHistory.create({
          data: {
            rewardId: pointsRecord.id,
            points: -actualPointsDeduct,
            reason: `استخدام فيتزونات لسداد اشتراك باقة ${plan.name}`,
          },
        });
        paymentAmount = Math.max(0, (paymentAmount ?? 0) - actualPointsEGP);
      }

      if (isDirectCommercial) paymentAmount = Math.round((paymentAmount - actualPointsEGP) * 100) / 100;

      const membershipPaymentMethod = offerId ? "offer" : resolvedPaymentMethod;

      // Freeze all mutable offer terms before creating a pending payment. The
      // webhook must activate this exact record and never re-read the live offer.
      const offerSnapshot = offerRecord
        ? JSON.stringify({
            offerId: offerRecord.id,
            title: offerRecord.title,
            titleEn: offerRecord.titleEn,
            description: offerRecord.description,
            descriptionEn: offerRecord.descriptionEn,
            features: parseJsonArray<string>(offerRecord.features),
            featuresEn: parseJsonArray<string>(offerRecord.featuresEn),
            type: offerRecord.type,
            discountType: offerRecord.type,
            discountValue: offerRecord.discount,
            originalPrice,
            finalPrice: paymentAmount ?? 0,
            durationDays: effectiveDurationDays,
            sessionsCount: effectiveSessionsCount,
            ageEligibility:
              offerAgeEligibilitySnapshot,
            allowedClassTypes: offerRecord.allowedClassTypes.map(
              (item) => item.classType,
            ),
          })
        : null;
      const allowedClassTypesSnapshot = offerRecord
        ? JSON.stringify(
            offerRecord.allowedClassTypes.map((item) => item.classType),
          )
        : null;

      const eligibilitySource = offerRecord
        ? { type: "offer" as const, id: offerRecord.id }
        : plan.kind === "trial"
          ? { type: "trial" as const, id: plan.id }
          : {
              type:
                plan.kind === "package"
                  ? ("package" as const)
                  : ("membership" as const),
              id: plan.id,
            };
      // Canonical immutable class entitlement. Freeze it for every purchase,
      // even when the customer does not select schedules during checkout.
      const purchaseEligibility = await getEligibilityPolicySnapshotForSource(
        eligibilitySource,
        tx,
      );
      const eligibilitySnapshot = JSON.stringify(purchaseEligibility);

      /*
       * Pre-payment carryover safety gate.
       *
       * Paid renewals are evaluated before a pending membership/payment is
       * created so a customer is not knowingly sent to Paymob when the
       * existing entitlement already requires manual review. Activation still
       * re-checks authoritatively after payment to protect against changes
       * between checkout and provider confirmation.
       */
      if (plan.kind !== "trial" && !isDirectCommercial) {
        const carryoverPreflight =
          await previewMembershipSessionCarryoverTx(
            asDbTransactionClient(tx),
            {
              userId,
              target: {
                membershipId: plan.id,
                offerId: offerRecord?.id ?? null,
                eligibilitySnapshot,
                allowedClassTypesSnapshot,
                baseSessions: effectiveSessionsCount,
                startDate: resolvedStart,
                endDate,
                kind: plan.kind,
              },
            },
          );

        if (
          isBlockingMembershipCarryoverReason(
            carryoverPreflight.reason,
          )
        ) {
          throw new SubscribeError(
            "لا يمكن بدء الدفع للتجديد تلقائيًا لأن رصيد اشتراكك الحالي أو حجوزاته يحتاج إلى مراجعة قبل النقل. لم يتم إنشاء اشتراك جديد أو بدء عملية دفع.",
            "back_to_plan",
          );
        }
      }

      // Subscriptions with a remaining balance stay pending_payment until Paymob webhook confirms
      const needsPaymentConfirmation = (paymentAmount ?? 0) > 0;

      // Determine partner attribution. Member-benefit codes are stored only for
      // eligibility at the partner location; they do not discount the gym payment.
      const resolvedPartnerId =
        partnerCodeRecord?.partnerId ??
        affiliateLinkRecord?.partnerId ??
        memberBenefitPartnerRecord?.id ??
        null;
      const resolvedPartnerCodeId = partnerCodeRecord?.id ?? null;
      const resolvedAffiliateLinkId = affiliateLinkRecord?.id ?? null;
      const resolvedSalesAgentUserId =
        trainerDiscountRecord?.salesAgentUserId ??
        staffDiscountRecord?.salesAgentUserId ??
        null;
      const resolvedSalesCodeType = trainerDiscountRecord
        ? "trainer_code"
        : staffDiscountRecord
          ? "staff_code"
          : null;
      const resolvedSalesAgentId = agentRecord?.id ?? null;

      // Freeze commission economics in the SAME transaction that creates
      // UserMembership. From this point forward, mutable commission configuration
      // must never determine this purchase's eventual commission obligation.
      const commissionSnapshot = await buildMembershipCommissionSnapshotTx(
        asDbTransactionClient(tx),
        {
          partnerId: resolvedPartnerId,
          partnerCodeId: resolvedPartnerCodeId,
          affiliateLinkId: resolvedAffiliateLinkId,

          salesAgentUserId: resolvedSalesAgentUserId,
          salesAgentId: resolvedSalesAgentId,

          staffReferralLinkId: staffLinkRecord?.id ?? null,
          trainerReferralLinkId: trainerLinkRecord?.id ?? null,
          nutritionReferralLinkId: nutritionLinkRecord?.id ?? null,

          // New employee-referral classification is frozen at checkout.
          customerUserId: userId,
          staffReferralAsOfDate: new Date(),

          // Preserve existing Partner rule:
          // wallet/reward/referral deductions must not reduce Partner earnings.
          partnerCommissionBase:
            priceAfterMembershipDiscount > 0
              ? priceAfterMembershipDiscount
              : (paymentAmount ?? 0),

          // Preserve existing paidAmount semantics for every other commission
          // and SalesAgentReferral.totalSpent.
          customerPaidAmount: paymentAmount ?? 0,
        },
      );

      /*
       * Coach Membership attribution is an independent purchase-time contract.
       *
       * It must never be inferred from:
       * - TrainerReferralLink
       * - TrainerDiscountCode
       * - SalesAgent attribution
       * - mutable Trainer / Employee / compensation configuration later
       *
       * This performs NO earning/commission write.
       */
      const coachMembershipAttribution =
        await buildCoachMembershipAttributionTx(asDbTransactionClient(tx), {
          membershipId: plan.id,
          trainerId: coachMembershipTrainerId ?? null,
          purchaseAt: new Date(),
        });

      /*
       * Independent commercial checkout.
       *
       * Existing subscription checkout remains unchanged.
       * This branch consumes the same server-resolved prices,
       * eligibility, dates and commission snapshot.
       */
      if (
        directCommercialCheckoutEnabled &&
        (offerRecord || plan.kind === "package")
      ) {
        if (
          !plan.isActive ||
          paymentAmount < 0 ||
          directTotalBeforeTender <= 0 ||
          (!needsPaymentConfirmation && !directAttemptId) ||
          coachMembershipAttribution?.trainerIdSnapshot
        ) {
          throw new SubscribeError(
            "DIRECT_COMMERCIAL_PAYMENT_PATH_NOT_ENABLED",
            "back_to_plan",
          );
        }

        const commercialKind = offerRecord
          ? "direct_offer" as const
          : "package" as const;

        const commercialOfferId =
          offerRecord?.id ?? null;

        const now = new Date();

        const snapshot = {
          version: 1 as const,
          purchasedAt: now.toISOString(),

          offer: {
            id: commercialOfferId,
            title: offerTitle ?? plan.name,
            titleEn: offerTitleEn ?? plan.nameEn ?? null,
          },

          membershipTemplate: {
            sourceMembershipId: plan.id,
            name: plan.name,
            nameEn: plan.nameEn ?? null,
            kind: plan.kind,
            durationDays: effectiveDurationDays,
            sessionsCount: effectiveSessionsCount,
            walletBonus,
            productRewards: productRewards.length
              ? JSON.stringify(productRewards)
              : null,
          },

          commercial: {
            currency: "EGP" as const,
            originalPrice,
            finalPrice: paymentAmount,
          },

          eligibilitySnapshot: purchaseEligibility,

          economics: {
            commissionSnapshot,
            attributionMode: "direct_commercial" as const,
          },

          directConsideration: {
            version: 1 as const,
            totalMinor: directMoneyMinor(directTotalBeforeTender),
            externalMinor: directMoneyMinor(paymentAmount),
            walletMinor: directMoneyMinor(actualWalletDeduct),
            pointsMinor: directMoneyMinor(actualPointsEGP),
            pointsCount: actualPointsDeduct,
            discount: discountRecord && discountApplied > 0 ? {
              codeId: discountRecord.id,
              amountMinor: directMoneyMinor(discountApplied),
              beforeDiscountMinor: directMoneyMinor(priceAfterMembershipDiscount),
            } : null,
          },
          directCheckoutAttemptId: directAttemptId,
          ageEligibility: offerAgeEligibilitySnapshot,

          // No raw Egyptian national ID is stored.
          subscribeAttemptFingerprint,
        };

        const pending =
          await prepareDirectCommercialCheckoutTx(
            asDbTransactionClient(tx),
            {
              userId,
              kind: commercialKind,
              offerId: commercialOfferId,
              catalogMembershipId: plan.id,
              snapshot,
              startDate: resolvedStart,
              selectedScheduleIds,
              serverNow: now,
            },
          );

        /*
         * Create the provisional booking owner.
         *
         * The booking engine requires active ownership
         * while validating and creating its immutable plan.
         * This temporary state exists only inside this DB
         * transaction and must never be committed as active.
         */

        const heldRight =
          await tx.offerBoxEntitlement.create({
            data: {
              purchaseId: pending.purchaseId,
              userId,
              status: "active",
              startDate: pending.startDate,
              endDate: pending.endDate,
              totalSessions: effectiveSessionsCount,
              eligibilitySnapshot,
              allowedClassTypesSnapshot,
            },
          });

        await applyOfferBoxBookingPlanTx({
          tx,
          userId,
          offerBoxEntitlementId: heldRight.id,
          startDate: heldRight.startDate,
          endDate: heldRight.endDate,
          selectedScheduleIds,
          source: commercialOfferId
            ? {
                type: "offer",
                id: commercialOfferId,
              }
            : {
                type: "package",
                id: plan.id,
              },
          plan: {
            kind: plan.kind,
            sessionsCount: effectiveSessionsCount,
            duration: effectiveDurationDays,
          },
        });

        await tx.offerBoxEntitlement.update({
          where: { id: heldRight.id },
          data: { status: "pending_payment" },
        });

        /*
         * Purchase, booking hold and local payment
         * are committed together before Paymob I/O.
         */
        let completedTransactionId: string | null = null;
        if (paymentAmount === 0) {
          completedTransactionId = await createInternalCommercialPaymentTx(asDbTransactionClient(tx),pending.purchaseId,userId,now);
          await activatePaidDirectCommercialPurchaseTx(tx, {
            purchaseId:pending.purchaseId, transactionId:completedTransactionId, userId,
            paymobOrderPaidVerified:false, internalConsideration:true,
          });
        } else {
          const created = await createDirectCommercialPaymentTx(asDbTransactionClient(tx),{userId,purchaseId:pending.purchaseId,serverNow:now});
          await reserveDirectCommercialEconomicsTx(asDbTransactionClient(tx),pending.purchaseId,created.transactionId);
        }
        return {commercialCheckout:true as const,purchaseId:pending.purchaseId,endDate:pending.endDate,resumedPending:false,completedTransactionId};
      }

      const subscription = await tx.userMembership.create({
        data: {
          userId,
          membershipId: plan.id,
          startDate: resolvedStart,
          endDate,
          status: needsPaymentConfirmation ? "pending_payment" : "active",
          activatedAt: needsPaymentConfirmation ? null : new Date(),
          pendingExpiresAt: needsPaymentConfirmation
            ? new Date(Date.now() + 60 * 60 * 1000) // 60 minutes from now
            : null,
          paymentAmount: paymentAmount ?? 0,
          paymentMethod: membershipPaymentMethod,
          offerTitle: offerTitle ?? null,
          offerId: offerRecord?.id ?? null,
          totalSessions: effectiveSessionsCount,
          baseSessions: effectiveSessionsCount,
          classSessionLimits,
          eligibilitySnapshot,
          offerSnapshot,
          allowedClassTypesSnapshot,
          snapshotDurationDays: effectiveDurationDays,
          snapshotOriginalPrice: originalPrice,
          snapshotFinalPrice: paymentAmount ?? 0,
          productRewardsUsed: productRewards.length
            ? JSON.stringify(productRewards)
            : null,

          // Immutable purchase-time commission contract.
          commissionSnapshot,

          // Independent immutable Coach Membership ownership/economics.
          coachMembershipTrainerIdSnapshot:
            coachMembershipAttribution?.trainerIdSnapshot ?? null,
          coachMembershipTrainerNameSnapshot:
            coachMembershipAttribution?.trainerNameSnapshot ?? null,
          coachMembershipEmployeeIdSnapshot:
            coachMembershipAttribution?.employeeIdSnapshot ?? null,
          coachMembershipEmployeeCodeSnapshot:
            coachMembershipAttribution?.employeeCodeSnapshot ?? null,
          coachMembershipEmployeeNameSnapshot:
            coachMembershipAttribution?.employeeNameSnapshot ?? null,
          coachMembershipCompensationTermIdSnapshot:
            coachMembershipAttribution?.coachCompensationTermIdSnapshot ?? null,

          coachMembershipCommissionSourceSnapshot:
            coachMembershipAttribution
              ?.coachMembershipCommissionSourceSnapshot ??
            null,

          coachMembershipPositionTermIdSnapshot:
            coachMembershipAttribution
              ?.coachMembershipPositionTermIdSnapshot ??
            null,

          coachMembershipPositionIdSnapshot:
            coachMembershipAttribution
              ?.coachMembershipPositionIdSnapshot ??
            null,

          coachMembershipPositionPayrollPolicyIdSnapshot:
            coachMembershipAttribution
              ?.coachMembershipPositionPayrollPolicyIdSnapshot ??
            null,
          coachMembershipCommissionBpsSnapshot:
            coachMembershipAttribution?.coachMembershipCommissionBpsSnapshot ??
            null,
          coachMembershipCurrencySnapshot:
            coachMembershipAttribution?.coachMembershipCurrencySnapshot ?? null,

          salesAgentUserId: resolvedSalesAgentUserId,
          salesCodeType: resolvedSalesCodeType,
          partnerId: resolvedPartnerId,
          partnerCodeId: resolvedPartnerCodeId,
          affiliateLinkId: resolvedAffiliateLinkId,
          ...(resolvedSalesAgentId
            ? { salesAgentId: resolvedSalesAgentId }
            : {}),
          ...(staffLinkRecord
            ? { staffReferralLinkId: staffLinkRecord.id }
            : {}),
          ...(trainerLinkRecord
            ? { trainerReferralLinkId: trainerLinkRecord.id }
            : {}),
          ...(nutritionLinkRecord
            ? { nutritionReferralLinkId: nutritionLinkRecord.id }
            : {}),
        },
      } as Parameters<typeof tx.userMembership.create>[0]);


      // Freeze marketing closer attribution independently from referral attribution.
      await lockMarketingConversionForCheckoutTx(asDbTransactionClient(tx), {
        customerId: userId,
        userMembershipId: subscription.id,

        // Preserve the same paid-amount basis currently used for non-partner
        // membership commissions.
        commissionBase: paymentAmount ?? 0,
      });

      // Increment partner code usage
      if (resolvedPartnerCodeId) {
        await tx.partnerCode.update({
          where: { id: resolvedPartnerCodeId },
          data: { usageCount: { increment: 1 } },
        });
      }

      /*
       * SalesAgentReferral attribution is captured at checkout even while Paymob
       * is pending. This is NOT an earned commission:
       *
       * - convertedAt stays null
       * - totalSpent stays 0
       *
       * The authoritative accrual service owns conversion + spend tracking once
       * the membership economically finalizes.
       */
      if (resolvedSalesAgentId) {
        const existingReferral = await tx.salesAgentReferral.findUnique({
          where: { userId },
          select: { id: true },
        });

        if (!existingReferral) {
          await tx.salesAgentReferral.create({
            data: {
              agentId: resolvedSalesAgentId,
              userId,
              convertedAt: null,
              totalSpent: 0,
            },
          });
        }
      }

      /*
       * Immediate/free/wallet subscriptions economically finalize inside this
       * transaction, so ALL membership commission accrual happens here through
       * one authoritative service.
       *
       * Pending Paymob memberships do NOT accrue until payment reconciliation.
       */
      if (!needsPaymentConfirmation) {
        await accrueMembershipCommissionsTx(
          asDbTransactionClient(tx),
          subscription.id,
        );

        await accrueMarketingCommissionTx(
          asDbTransactionClient(tx),
          subscription.id,
        );

        /*
         * Independent Coach Membership earning.
         *
         * Immediate economic finalization has no external payment:
         * consideration is the wallet + reward-points value redeemed
         * after commercial discounts.
         */
        await accrueCoachMembershipEarningTx(asDbTransactionClient(tx), {
          userMembershipId: subscription.id,
          finalizedAt: subscription.activatedAt ?? new Date(),
          consideration: {
            externalPaidAmount: 0,
            walletAmount: actualWalletDeduct,
            pointsAmount: actualPointsEGP,
          },
        });
      }

      // Only deduct product rewards immediately if payment is not pending confirmation
      if (!needsPaymentConfirmation && productRewards.length > 0) {
        for (const reward of productRewards) {
          if (!reward?.productId || !reward?.quantity) continue;
          const product = await tx.product.findUnique({
            where: { id: reward.productId },
          });
          if (!product) {
            throw new SubscribeError("أحد المنتجات المضافة في الباقة غير موجود.");
          }
          if (product.trackInventory && product.stock < reward.quantity) {
            throw new SubscribeError(`المخزون غير كاف للمنتج: ${product.name}.`);
          }
          const updated = await tx.product.update({
            where: { id: reward.productId },
            data: product.trackInventory
              ? { stock: { decrement: reward.quantity } }
              : {},
          });
          await tx.inventoryMovement.create({
            data: {
              productId: updated.id,
              type: "package_consumption",
              quantityChange: -Math.abs(reward.quantity),
              quantityBefore: product.stock,
              quantityAfter: product.trackInventory
                ? product.stock - reward.quantity
                : product.stock,
              unitCost: product.averageCost,
              averageCostBefore: product.averageCost,
              averageCostAfter: product.averageCost,
              referenceType: "membership",
              referenceId: subscription.id,
              notes: `Package: ${plan.name}`,
            },
          });
        }
      }

      let bookedSchedules: {
        date: Date;
        time: string;
        className: string;
        trainerName: string;
      }[] = [];

      if (selectedScheduleIds.length > 0) {
        const bookingResult = await applyMembershipBookingPlanTx({
          tx,
          userId,
          userMembershipId: subscription.id,
          startDate: subscription.startDate,
          endDate: subscription.endDate,
          selectedScheduleIds,
          source: eligibilitySource,
          plan: {
            kind: plan.kind,
            sessionsCount: effectiveSessionsCount,
            duration: effectiveDurationDays,
          },
        });

        bookedSchedules = bookingResult.bookedSchedules;
      }

      let carryoverResult: MembershipCarryoverApplyResult | null = null;

      /*
       * IMPORTANT ORDERING CONTRACT
       *
       * The renewed plan's own booking entitlement must be created/reconciled
       * BEFORE old confirmed bookings are transferred onto this membership.
       *
       * Otherwise carried bookings could be counted as part of the newly
       * purchased plan and suppress creation of sessions the customer actually
       * bought in the renewal.
       *
       * Everything remains inside the same transaction, so any blocking
       * carryover result rolls back the new membership, its booking plan and
       * all earlier transaction mutations.
       */
      if (!needsPaymentConfirmation && plan.kind !== "trial") {
        carryoverResult =
          await applyMembershipSessionCarryoverTx(
            asDbTransactionClient(tx),
            {
              userId,
              targetMembershipId: subscription.id,
            },
          );

        if (
          isBlockingMembershipCarryoverReason(
            carryoverResult.reason,
          )
        ) {
          throw new SubscribeError(
            "لا يمكن إتمام التجديد تلقائيًا لأن رصيد اشتراكك الحالي أو حجوزاته يحتاج إلى مراجعة قبل النقل. لم يتم إنهاء اشتراكك الحالي أو تأكيد الاشتراك الجديد.",
            "back_to_plan",
          );
        }

        /*
         * Supersession is LAST:
         * only after the renewed plan booking contract and carryover both
         * completed safely may older active memberships expire.
         */
        await supersedeOrdinarySubscriptionsTx(asSupersessionTransactionClient(tx), {
          userId,
          targetMembershipId: subscription.id,
          targetKind: plan.kind,
          targetOfferId: offerRecord?.id ?? null,
        });
      }

      // Only increment offer subscribers if payment is not pending confirmation
      if (!needsPaymentConfirmation && offerId) {
        await tx.offer.update({
          where: { id: offerId },
          data: { currentSubscribers: { increment: 1 } },
        });
      }

      // Record discount code usage
      if (discountRecord && discountApplied > 0) {
        await tx.discountCodeUsage.create({
          data: {
            discountCodeId: discountRecord.id,
            userId,
            membershipId: subscription.id,
            discountAmount: discountApplied,
          },
        });
        await tx.discountCode.update({
          where: { id: discountRecord.id },
          data: { usedCount: { increment: 1 } },
        });
      }
      // Mark trainer discount code as used
      if (trainerDiscountRecord && discountApplied > 0) {
        await tx.trainerDiscountCode.update({
          where: { id: trainerDiscountRecord.id },
          data: { isUsed: true, usedAt: new Date() },
        });
      }
      if (staffDiscountRecord && discountApplied > 0) {
        await tx.staffDiscountCode.update({
          where: { id: staffDiscountRecord.id },
          data: { isUsed: true, usedAt: new Date() },
        });
      }

      // Only give wallet bonus if payment is not pending confirmation
      if (!needsPaymentConfirmation && walletBonus > 0) {
        const wallet = await tx.wallet.upsert({
          where: { userId },
          update: { balance: { increment: walletBonus } },
          create: { userId, balance: walletBonus },
        });

        const walletBonusTransaction = await tx.walletTransaction.create({
          data: {
            walletId: wallet.id,
            amount: walletBonus,
            type: "credit",
            source: "membership_bonus",
            description: offerTitle
              ? `مكافأة الاشتراك في ${offerTitle}`
              : `مكافأة الاشتراك في باقة ${plan.name}`,
          },
        });

        await postPromotionalWalletCreditJournal(
          tx,
          walletBonusTransaction.id,
          walletBonus,
        );
      }

      // Grant subscription points immediately for non-pending-payment subscriptions
      if (!needsPaymentConfirmation && rewardCfg.pointsPerSubscription > 0) {
        const rp = await tx.rewardPoints.findUnique({ where: { userId } });
        if (rp) {
          const newPts = rp.points + rewardCfg.pointsPerSubscription;
          await tx.rewardPoints.update({
            where: { id: rp.id },
            data: {
              points: { increment: rewardCfg.pointsPerSubscription },
              tier: calcTier(newPts, rewardCfg.tierThresholds),
            },
          });
          const subscriptionRewardHistory = await tx.rewardHistory.create({
            data: {
              rewardId: rp.id,
              points: rewardCfg.pointsPerSubscription,
              reason: "membership_purchase",
            },
          });

          const subscriptionPointsPromotionAmount =
            Math.round(
              rewardCfg.pointsPerSubscription *
                Number(rewardCfg.pointValueEGP ?? 0) *
                100,
            ) / 100;

          await postPromotionalPointsGrantJournal(
            tx,
            subscriptionRewardHistory.id,
            subscriptionPointsPromotionAmount,
          );
        }
      }

      // ── Immediate subscription revenue GL ────────────────────────────────
      //
      // Only post here when no external payment confirmation is required.
      // Pending Paymob subscriptions are posted later by paid reconciliation.
      if (!needsPaymentConfirmation) {
        await postSubscriptionJournal(tx, subscription.id, {
          externalPaidAmount: 0,
          walletAmount: actualWalletDeduct,
          pointsAmount: actualPointsEGP,
          externalPaymentAccount: "paymob",
        });
      }

      await tx.notification.create({
        data: {
          userId,
          title: needsPaymentConfirmation
            ? `أكملي عملية الدفع للاشتراك في ${offerTitle ?? plan.name}`
            : offerTitle
              ? `تم الاشتراك في ${offerTitle}!`
              : `تم الاشتراك في باقة ${plan.name}!`,
          body: needsPaymentConfirmation
            ? `سيتم تفعيل اشتراكك تلقائياً فور تأكيد الدفع عبر Paymob.`
            : offerTitle
              ? `اشتراكك في العرض الخاص أصبح نشطًا حتى ${endDate.toLocaleDateString("ar-EG", { timeZone: FITZONE_TIMEZONE })}.`
              : `اشتراكك أصبح نشطًا حتى ${endDate.toLocaleDateString("ar-EG", { timeZone: FITZONE_TIMEZONE })}.`,
          type: needsPaymentConfirmation ? "info" : "success",
        },
      });

      return {
        commercialCheckout: false as const,
        subscriptionId: subscription.id,
        planName: plan.name,
        planNameEn: plan.nameEn ?? null,
        startDate: resolvedStart,
        endDate,
        walletBonus,
        offerTitle,
        offerTitleEn,
        bookedSchedules,
        paymentAmount,
        membershipPaymentMethod,
        discountApplied,
        needsPaymentConfirmation,
        originalPrice,
        membershipDiscountAmount,
        priceAfterMembershipDiscount,
        actualWalletDeduct,
        actualReferralWalletDeduct,
        actualGeneralWalletDeduct,
        actualPointsDeduct,
        actualPointsEGP,
        discountCode:
          discountRecord && discountApplied > 0
            ? String(discountCode ?? "")
                .trim()
                .toUpperCase()
            : null,
        planId: plan.id,
        planKind: plan.kind,
        offerId,
        carryover: carryoverResult
          ? {
              eligible: carryoverResult.eligible,
              reason: carryoverResult.reason,
              sourceMembershipId:
                carryoverResult.sourceMembershipId,
              baseSessions:
                carryoverResult.baseSessions,
              freeCarryoverSessions:
                carryoverResult.freeCarryoverSessions,
              transferredReservedUnits:
                carryoverResult.transferredReservedUnits,
              carryoverSessions:
                carryoverResult.carryoverSessions,
              totalSessions:
                carryoverResult.expectedTotalSessions,
              appliedAt:
                carryoverResult.appliedAt,
            }
          : null,
      };
    })
    .catch((error: unknown) => {
      if (error instanceof SubscribeError) {
        return {
          error: error.message,
          action: error.action,
          code: error.code,
        };
      }

      if (error instanceof MembershipBookingPlanError) {
        return {
          error: error.message,
          action: error.action,
        };
      }

      console.error("[SUBSCRIBE_TRANSACTION_INTERNAL]", error);

      return {
        error:
          "تعذر إتمام الاشتراك حاليًا. لم يتم تأكيد الاشتراك أو خصم أي مبلغ. يرجى المحاولة مرة أخرى أو التواصل مع الإدارة.",
        action: undefined,
      };
    });

  if ("error" in result) {
    return NextResponse.json(
      {
        error: result.error,
        action: result.action,
        code: "code" in result ? result.code : undefined,
      },
      { status: 400 },
    );
  }

  if (result.commercialCheckout) return respondDirectCommercialCheckout(userId, result);

  // Unlock pending referral reward when subscription is immediately active
  if (!result.needsPaymentConfirmation) {
    void recordMembershipActivatedEvent(result.subscriptionId).catch(
      () => null,
    );
    try {
      await unlockPendingReferralReward(userId);
    } catch {}
    try {
      await ensureMembershipAttendancePass(result.subscriptionId);
    } catch {}
  }

  /*
   * Pending referral attribution is consumed atomically by the authoritative
   * commission accrual service only when the frozen snapshot matches.
   */

  let checkoutUrl: string | null = null;
  let transactionId: string | null = null;
  const invoiceDetails: MembershipInvoiceDetails = {
    invoiceNumber: `MBR-${result.subscriptionId.slice(-8).toUpperCase()}`,
    customerName: userRecord.name ?? "FitZone Member",
    customerEmail: userRecord.email ?? "",
    membershipName: result.planName,
    membershipNameEn: result.planNameEn,
    offerTitle: result.offerTitle ?? null,
    offerTitleEn: result.offerTitleEn ?? null,
    paymentMethod: result.membershipPaymentMethod,
    originalPrice: result.originalPrice,
    membershipDiscount: result.membershipDiscountAmount,
    discountCodeAmount: result.discountApplied,
    discountCode: result.discountCode,
    walletDeduct: result.actualWalletDeduct,
    pointsDeduct: result.actualPointsEGP,
    finalAmount: result.paymentAmount,
    startDate: result.startDate,
    endDate: result.endDate,
    issuedAt: new Date(),
  };
  if (result.paymentAmount > 0) {
    try {
      const transaction = await createPaymentTransaction({
        userId,
        provider: "paymob",
        purpose: "membership",
        businessUnit: "club",
        amount: result.paymentAmount,
        paymentMethod: result.membershipPaymentMethod,
        membershipId: result.subscriptionId,
        description: `Membership ${result.planName}`,
        customer: {
          name: userRecord?.name ?? null,
          email: userRecord?.email ?? null,
          phone:
            result.membershipPaymentMethod === "wallet"
              ? (userRecord?.phone ?? null)
              : null,
        },
        metadata: {
          subscribeAttemptFingerprint,
          paymentAdjustments: {
            walletAmount: result.actualWalletDeduct,
            referralWalletAmount:
              result.actualReferralWalletDeduct,
            generalWalletAmount:
              result.actualGeneralWalletDeduct,
            pointsCount: result.actualPointsDeduct,
            pointsAmount: result.actualPointsEGP,
          },
          walletDeductedAmount: result.actualWalletDeduct,
          pointsDeductedCount: result.actualPointsDeduct,
          membershipInvoice: {
            ...invoiceDetails,
            startDate: invoiceDetails.startDate?.toISOString() ?? null,
            endDate: invoiceDetails.endDate.toISOString(),
            issuedAt: invoiceDetails.issuedAt?.toISOString() ?? null,
          },
          // Recovery data: preserve user's original schedule selection for late-payment booking recovery
          bookingRecoveryData:
            scheduleIds && scheduleIds.length > 0
              ? {
                  selectedScheduleIds: scheduleIds,
                  createdAt: new Date().toISOString(),
                }
              : undefined,
        },
      });
      checkoutUrl = transaction.checkoutUrl ?? null;
      transactionId = transaction.id;
      if (result.planId) {
        const entityType = result.offerId
          ? "offer"
          : result.planKind === "package"
            ? "package"
            : "subscription";
        void recordCheckoutStarted({
          userId,
          entityType,
          entityId: result.offerId ?? result.planId,
          entityName: result.offerTitle ?? result.planName,
          value: result.paymentAmount,
          currency: "EGP",
          source: result.offerId
            ? "offer_checkout"
            : result.planKind === "package"
              ? "package_checkout"
              : "membership_checkout",
          paymentTransactionId: transaction.id,
        });
      }
    } catch (error) {
      console.error("[SUBSCRIBE_PAYMENT_INIT]", error);

      // Checkout never became usable, so do not leave the marketing lead
      // locked for the full pending timeout.
      await releaseMarketingCheckoutLock({
        userMembershipId: result.subscriptionId,
      }).catch((marketingReleaseError) => {
        console.error(
          "[SUBSCRIBE_MARKETING_LOCK_RELEASE]",
          marketingReleaseError,
        );
      });

      /*
       * CHECKOUT_INITIALIZATION_FINANCIAL_RECOVERY_V1
       *
       * A provider request may have started before checkout creation
       * threw. Never credit wallet/points while the original pending
       * membership still owns its reservation.
       *
       * createPaymentTransaction commits its payment row BEFORE provider
       * I/O. That row already owns the immutable financial adjustments.
       *
       * If no payment row was committed, the provider request never
       * started through that function. Record a non-provider financial
       * recovery owner for the original timeout settlement instead.
       */
      await db.$transaction(async (tx) => {
        await lockMembershipLifecycleUserTx(
          asDbTransactionClient(tx),
          userId,
        );

        const heldMembership = await tx.userMembership.findUnique({
          where: { id: result.subscriptionId },
          select: {
            userId: true,
            status: true,
            pendingExpiresAt: true,
          },
        });

        if (
          !heldMembership ||
          heldMembership.userId !== userId ||
          heldMembership.status !== "pending_payment"
        ) {
          return;
        }

        const existingPayment = await tx.paymentTransaction.findFirst({
          where: {
            userId,
            membershipId: result.subscriptionId,
            purpose: "membership",
          },
          select: { id: true },
        });

        if (existingPayment) {
          // Unknown provider outcome: preserve the existing payment
          // and its frozen economic snapshot for reconciliation.
          return;
        }

        await tx.paymentTransaction.create({
          data: {
            userId,
            membershipId: result.subscriptionId,
            purpose: "membership",
            businessUnit: "club",
            provider: "manual",
            amount: result.paymentAmount,
            currency: "EGP",
            status: "failed",
            paymentMethod: "card",
            metadata: JSON.stringify({
              checkoutInitializationFailedBeforeProviderRequest: true,
              subscribeAttemptFingerprint,
              paymentAdjustments: {
                walletAmount: result.actualWalletDeduct,
                referralWalletAmount:
                  result.actualReferralWalletDeduct,
                generalWalletAmount:
                  result.actualGeneralWalletDeduct,
                pointsCount: result.actualPointsDeduct,
                pointsAmount: result.actualPointsEGP,
              },
              bookingRecoveryData:
                scheduleIds && scheduleIds.length > 0
                  ? {
                      selectedScheduleIds: scheduleIds,
                      createdAt: new Date().toISOString(),
                    }
                  : undefined,
            }),
          },
        });
      });
      return NextResponse.json(
        {
          error:
            "تعذر تهيئة صفحة الدفع الإلكترونية حاليًا. لم يتم تأكيد عملية الدفع. يرجى المحاولة مرة أخرى.",
        },
        { status: 502 },
      );
    }
  }

  if (userRecord.email && !result.needsPaymentConfirmation) {
    // All post-transaction work is non-critical — a failure here must never
    // surface as a 500 after the subscription and wallet deduction already committed.
    try {
      const invoicePdf = await generateMembershipInvoicePdf({ ...invoiceDetails, paymentStatus: "confirmed" });
      let membershipCard = null;
      try {
        const pass = await ensureMembershipAttendancePass(
          result.subscriptionId,
        );
        if (pass) {
          membershipCard = await generateMembershipQrCard({
            memberName: userRecord.name ?? "FitZone Member",
            membershipName: result.planName,
            membershipNameEn: result.planNameEn,
            offerTitle: result.offerTitle ?? null,
            endDate: result.endDate,
            qrPayload: buildAttendancePayload(pass.code),
            cardCode: pass.code,
          });
        }
      } catch (error) {
        console.error("[SUBSCRIBE_MEMBERSHIP_CARD]", error);
      }
      void sendSubscriptionEmail(
        userRecord.email,
        userRecord.name ?? "العضوة",
        result.offerTitle ?? result.planName,
        result.endDate,
        result.walletBonus,
        result.bookedSchedules ?? [],
        {
          details: invoiceDetails,
          filename: `fitzone-membership-invoice-${invoiceDetails.invoiceNumber}.pdf`,
          content: invoicePdf,
        },
        membershipCard,
      ).catch((error) => console.error("[SUBSCRIBE_EMAIL]", error));
      void sendAdminSubscriptionNotification({
        customerName: userRecord.name ?? "—",
        customerEmail: userRecord.email,
        planName: result.planName,
        offerTitle: result.offerTitle,
        endDate: result.endDate,
        amount: result.paymentAmount,
        paymentMethod: result.membershipPaymentMethod,
        invoiceNumber: invoiceDetails.invoiceNumber,
      }).catch((error) => console.error("[SUBSCRIBE_ADMIN_EMAIL]", error));
    } catch (error) {
      console.error("[SUBSCRIBE_POST_COMMIT]", error);
    }
  }

  // ── Immediate notification for pending_payment subscriptions ─────────────
  // The expiry is always read from pendingExpiresAt; new pending payments last 60 minutes.
  if (result.paymentAmount > 0 && checkoutUrl) {
    try {
      await db.notification.create({
        data: {
          userId,
          title: "⏳ أكملي الدفع لتفعيل اشتراكك",
          body: `اشتراكك في "${result.planName}" في انتظار إتمام الدفع وسيُلغى تلقائيًا بعد 60 دقيقة إذا لم يكتمل الدفع.`,
          type: "warning",
        },
      });
    } catch (err) {
      console.error("[SUBSCRIBE_PENDING_NOTIF]", err);
    }
  }

  return NextResponse.json({
    success: true,
    subscriptionId: result.subscriptionId,
    endDate: result.endDate.toISOString(),
    checkoutUrl,
    transactionId,
  });
}
