import { NextResponse } from "next/server";
import { resolveIndependentDirectOfferTerms } from "@/lib/offer-box/direct-offer-terms";
import { db } from "@/lib/db";
import { calculateOfferBoxFinalPrice } from "@/lib/payments/offer-box-pricing";
import { syncLaunchBanner, type LaunchBannerConfig } from "@/lib/launch-banner";
import { buildExtraCards, readExtraItems, type PopupExtraItem } from "@/lib/popup/extra-items";

/** How long a launched banner item keeps the popup open on its own (no popup campaign running). */
const LAUNCH_POPUP_DAYS = 7;

function launchPopupItem(config: LaunchBannerConfig, now: Date): { offerId: string | null; extra: PopupExtraItem | null; until: Date } | null {
  if (!config.showInPopup || !config.launched || !config.launchAt || !config.targetType || !config.targetId) return null;
  const launchAt = Date.parse(config.launchAt);
  const until = new Date(launchAt + LAUNCH_POPUP_DAYS * 86400_000);
  if (launchAt > now.getTime()) return null;
  if (config.targetType === "offer") return { offerId: config.targetId, extra: null, until };
  return {
    offerId: null,
    extra: { type: config.targetType, refId: config.targetId, imageUrl: null, badge: "جديد ✨", sortOrder: 0, isActive: true },
    until,
  };
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

function respond(payload: unknown, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}

function closed(reason: string) {
  return respond({
    enabled: false,
    reason,
    settings: null,
    offers: [],
  });
}

export async function GET() {
  try {
    const banner = await syncLaunchBanner().catch(() => null);
    const settings = await db.popupSettings.findUnique({
      where: { id: "main" },
    });

    const now = new Date();
    const launch = banner ? launchPopupItem(banner, now) : null;
    const campaignOpen = Boolean(settings?.enabled && settings.endDate && settings.endDate > now);
    // A launched banner item may open the popup by itself for a few days.
    const launchOnly = !campaignOpen && launch !== null && launch.until > now;

    if (!campaignOpen && !launchOnly) {
      return closed(!settings || !settings.enabled ? "disabled" : "expired");
    }

    const offerInclude = {
        offer: {
          select: {
            id: true,
            title: true,
            titleEn: true,
            type: true,
            discount: true,
            specialPrice: true,
            priceBefore: true,
            durationDays: true,
            sessionsCount: true,
            features: true,
            featuresEn: true,
            expiresAt: true,
            maxSubscribers: true,
            currentSubscribers: true,
            membershipId: true,
            image: true,
            offerBoxEnabled: true,
            offerBoxApplyDiscount: true,
            friendOfferConfig: {
              select: { id: true, isActive: true },
            },
            membership: {
              select: {
                id: true,
                name: true,
                kind: true,
                isActive: true,
                price: true,
                priceBefore: true,
                priceAfter: true,
                duration: true,
                features: true,
              },
            },
          },
        },
      } as const;

    const rows = campaignOpen
      ? await db.popupOffer.findMany({
          where: {
            isActive: true,
            offer: {
              isActive: true,
              expiresAt: { gt: now },
            },
          },
          orderBy: [
            { sortOrder: "asc" },
            { id: "asc" },
          ],
          take: 3,
          include: offerInclude,
        })
      : [];

    if (launch?.offerId && !rows.some((row) => row.offerId === launch.offerId)) {
      const launched = await db.offer.findFirst({
        where: { id: launch.offerId, isActive: true, expiresAt: { gt: now } },
        select: offerInclude.offer.select,
      });
      if (launched) {
        rows.unshift({
          id: `launch:${launched.id}`,
          offerId: launched.id,
          imageUrl: null,
          badge: "جديد ✨",
          sortOrder: 0,
          isActive: true,
          offer: launched,
        });
      }
    }

    const offers = rows.flatMap((row) => {
      const offer = row.offer;

      // Classification uses ACTIVE commercial capabilities.
      // A historical, disabled friend config must not turn an
      // individual offer into a friends-only purchase.
      const friendsActive = offer.friendOfferConfig?.isActive === true;
      const boxActive = offer.offerBoxEnabled === true;

      // Conflicting active purchase modes must not be advertised.
      if (friendsActive && boxActive) return [];

      if (
        offer.maxSubscribers !== null &&
        offer.currentSubscribers >= offer.maxSubscribers
      ) {
        return [];
      }

      const kind = friendsActive
        ? "friend_offer"
        : boxActive
          ? "offer_box"
          : offer.type === "special"
            ? "direct_offer"
            : "membership_offer";

      // Use the same independent commercial terms contract.
      // Display remains non-authoritative; checkout must revalidate.
      if (kind === "direct_offer") {
        try {
          resolveIndependentDirectOfferTerms({
            id: offer.id,
            isActive: true,
            type: offer.type,
            offerBoxEnabled: offer.offerBoxEnabled,
            friendOfferConfig: offer.friendOfferConfig,
            expiresAt: offer.expiresAt,
            specialPrice: offer.specialPrice,
            priceBefore: offer.priceBefore,
            durationDays: offer.durationDays,
            sessionsCount: offer.sessionsCount,
            currentSubscribers: offer.currentSubscribers,
            maxSubscribers: offer.maxSubscribers,
          }, now);
        } catch {
          return [];
        }
      }

      // Only actual membership offers depend on active Membership.
      if (
        kind === "membership_offer" &&
        (!offer.membershipId || !offer.membership?.isActive)
      ) {
        return [];
      }

      // Display-only snapshot. Checkout remains the payment authority.
      // Offer Box must use exactly the same pricing helper and inputs.
      let offerBoxFinalPrice: number | null = null;

      // A custom plan (e.g. the birth-year offer) is priced at checkout from her months and national
      // ID: the card shows "تفاصيل السعر" instead of a number.
      if (kind === "offer_box" && offer.membership?.kind === "custom") {
        offerBoxFinalPrice = null;
      } else if (kind === "offer_box") {
        try {
          const basePrice = offer.membership
            ? Number(offer.membership.price)
            : Number(offer.specialPrice ?? 0);

          const calculated = calculateOfferBoxFinalPrice({
            offerType: offer.type,
            discount: Number(offer.discount),
            specialPrice: offer.specialPrice != null
              ? Number(offer.specialPrice)
              : null,
            membershipPriceAfter:
              offer.membership?.priceAfter ?? null,
            basePrice,
            applyOfferDiscount:
              offer.offerBoxApplyDiscount === true,
          });

          // Checkout rejects zero, negative and invalid prices.
          if (!Number.isFinite(calculated) || calculated <= 0) {
            return [];
          }

          offerBoxFinalPrice = calculated;
        } catch {
          // Never advertise an invalid commercial price.
          return [];
        }
      }

      return [{
        id: row.id,
        offerId: offer.id,
        membershipId: offer.membershipId,
        title: offer.title,
        titleEn: offer.titleEn,
        imageUrl: row.imageUrl ?? offer.image,
        badge: row.badge,
        sortOrder: row.sortOrder,
        kind,
        pricingSource: {
          offerType: offer.type,
          discount: offer.discount,
          specialPrice: offer.specialPrice,
          finalPrice: offerBoxFinalPrice,
          priceBefore: offer.priceBefore,
          membershipPrice: offer.membership?.price ?? null,
          membershipPriceAfter: offer.membership?.priceAfter ?? null,
          membershipPriceBefore: offer.membership?.priceBefore ?? null,
        },
        durationDays: offer.durationDays ?? offer.membership?.duration ?? null,
        sessionsCount: offer.sessionsCount,
        features: offer.features,
        featuresEn: offer.featuresEn,
        expiresAt: offer.expiresAt.toISOString(),
        checkout: {
          offerId: offer.id,
          kind,
        },
      }];
    });

    const extraItems = campaignOpen ? await readExtraItems().catch(() => []) : [];
    if (launch?.extra && !extraItems.some((x) => x.type === launch.extra!.type && x.refId === launch.extra!.refId)) {
      extraItems.unshift(launch.extra);
    }
    const cards = await buildExtraCards(extraItems).catch(() => []);

    const all = [...offers, ...cards]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .slice(0, 3);

    if (all.length === 0) {
      return closed("no_active_offers");
    }

    const fallbackEnd = launch ? launch.until : now;
    return respond({
      enabled: true,
      settings: campaignOpen && settings && settings.endDate
        ? {
            ribbonText: settings.ribbonText,
            endDate: settings.endDate.toISOString(),
            showDelaySeconds: settings.showDelaySeconds,
            hideHours: settings.hideHours,
            updatedAt: settings.updatedAt.toISOString(),
          }
        : {
            ribbonText: banner?.title ? `✨ ${banner.title}` : "✨ جديد في فيت زون",
            endDate: fallbackEnd.toISOString(),
            showDelaySeconds: 2.5,
            hideHours: 24,
            updatedAt: banner?.updatedAt ?? now.toISOString(),
          },
      offers: all,
    });
  } catch {
    // Never expose a partially valid campaign on database failure.
    return respond({
      enabled: false,
      reason: "unavailable",
      settings: null,
      offers: [],
    }, 503);
  }
}