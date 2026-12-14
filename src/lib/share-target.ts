import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { appFallbackFor, appTargetFor, firstImage, isValidShareId, type ShareKind } from "@/lib/share-links";

export type ShareItem = {
  available: boolean;
  target: string;
  title: string;
  description: string;
  image: string | null;
};

const SITE_NAME = "FitZone";

function egp(value: number | null | undefined): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return `${Math.round(value).toLocaleString("en-US")} ج.م`;
}

function clip(text: string | null | undefined, max = 180): string {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function joinParts(parts: Array<string | null | undefined>): string {
  return parts.filter((part): part is string => Boolean(part && part.trim())).join(" · ");
}

function unavailable(kind: ShareKind, membershipKind?: string | null): ShareItem {
  return {
    available: false,
    target: appFallbackFor(kind, membershipKind),
    title: `${SITE_NAME} | نادي سيدات بني سويف`,
    description: "شوفي أحدث العروض والاشتراكات والمنتجات على موقع FitZone.",
    image: null,
  };
}

export const loadShareItem = cache(async function loadShareItem(kind: ShareKind, rawId: string): Promise<ShareItem> {
  const id = decodeURIComponent(rawId || "");
  if (!isValidShareId(id)) return unavailable(kind);

  try {
    if (kind === "offer") {
      const offer = await db.offer.findUnique({
        where: { id },
        select: {
          title: true,
          description: true,
          image: true,
          isActive: true,
          expiresAt: true,
          type: true,
          discount: true,
          specialPrice: true,
          priceBefore: true,
          membership: { select: { name: true, price: true, priceAfter: true } },
        },
      });
      if (!offer || !offer.isActive || offer.expiresAt.getTime() <= Date.now()) return unavailable(kind);
      const price =
        offer.type === "special"
          ? egp(offer.specialPrice)
          : offer.type === "percentage" && offer.discount > 0
            ? `خصم ${Math.round(offer.discount)}%`
            : offer.type === "fixed" && offer.discount > 0
              ? `خصم ${egp(offer.discount)}`
              : null;
      return {
        available: true,
        target: appTargetFor(kind, id),
        title: `${offer.title} | ${SITE_NAME}`,
        description: joinParts([price, clip(offer.description) || offer.membership?.name]) || "عرض لفترة محدودة على FitZone",
        image: offer.image ?? null,
      };
    }

    if (kind === "membership") {
      const plan = await db.membership.findUnique({
        where: { id },
        select: {
          name: true,
          kind: true,
          subtitle: true,
          image: true,
          isActive: true,
          price: true,
          priceAfter: true,
          priceBefore: true,
          duration: true,
          sessionsCount: true,
          programKey: true,
          programHidden: true,
        },
      });
      if (!plan || !plan.isActive || plan.programHidden) return unavailable(kind, plan?.kind);
      // A program (الطاووس…): the link shows the program, its starting price, and opens its levels.
      if (plan.programKey) {
        const levels = await db.membership.findMany({
          where: { programKey: plan.programKey, isActive: true, programHidden: false },
          select: { price: true, priceAfter: true },
        });
        const from = levels.length ? Math.min(...levels.map((l) => l.priceAfter ?? l.price)) : null;
        const programName = `برنامج ${plan.programKey}`;
        return {
          available: true,
          target: appTargetFor(kind, id, plan.kind, plan.programKey),
          title: `${programName} | ${SITE_NAME}`,
          description:
            joinParts([
              from != null ? `يبدأ من ${egp(from)}` : null,
              levels.length > 1 ? `${levels.length} مستويات` : null,
              clip(plan.subtitle, 120),
            ]) || "برنامج FitZone",
          image: plan.image ?? null,
        };
      }
      const now = egp(plan.priceAfter ?? plan.price);
      const before = plan.priceBefore && plan.priceBefore > (plan.priceAfter ?? plan.price) ? egp(plan.priceBefore) : null;
      return {
        available: true,
        target: appTargetFor(kind, id, plan.kind),
        title: `${plan.name} | ${SITE_NAME}`,
        description:
          joinParts([
            now ? (before ? `${now} بدل ${before}` : now) : null,
            plan.sessionsCount ? `${plan.sessionsCount} حصة` : null,
            plan.duration ? `${plan.duration} يوم` : null,
            clip(plan.subtitle, 120),
          ]) || "اشتراك FitZone",
        image: plan.image ?? null,
      };
    }

    const product = await db.product.findUnique({
      where: { id },
      select: { name: true, description: true, images: true, isActive: true, price: true, oldPrice: true },
    });
    if (!product || !product.isActive) return unavailable(kind);
    const now = egp(product.price);
    const before = product.oldPrice && product.oldPrice > product.price ? egp(product.oldPrice) : null;
    return {
      available: true,
      target: appTargetFor(kind, id),
      title: `${product.name} | ${SITE_NAME}`,
      description: joinParts([now ? (before ? `${now} بدل ${before}` : now) : null, clip(product.description)]) || "من متجر FitZone",
      image: firstImage(product.images),
    };
  } catch {
    return unavailable(kind);
  }
});
