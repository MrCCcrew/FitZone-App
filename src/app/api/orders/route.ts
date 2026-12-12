import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import {
  claimGuestCheckoutProof,
  GuestCheckoutProofError,
} from "@/lib/store-guest-proof-claim";
import {
  GUEST_OTP_COOKIE,
  normalizeGuestPhone,
  readGuestPhoneGrant,
} from "@/lib/store-guest-verify";
import { db } from "@/lib/db";
import { allocateWalletDeductionBySource } from "@/lib/referral-credit-policy";
import { createPaymentTransaction, restorePaymentBalanceAdjustments } from "@/lib/payments/service";
import { getStoreCampaignSettings } from "@/lib/store-gift-campaign-settings";
import { cookies } from "next/headers";
import { sendStoreOrderEmail, sendAdminOrderNotification } from "@/lib/email";
import { generateStoreOrderInvoicePdf } from "@/lib/store-order-invoice";
import { recordCheckoutStarted } from "@/lib/analytics/checkout-events";
import {
  InventoryReservationConflictError,
  reserveOrderInventoryOwnedFirst,
  releaseOrderInventoryAllocations,
} from "@/lib/order-inventory-allocation-service";
import {
  grantStoreGiftClaimAtomic,
  type StoreGiftRewardType,
} from "@/lib/store-gift-reward-service";

import { RESTAURANT_KIND, restaurantHours, restaurantState } from "@/lib/restaurants/catalog";
import { scheduledTimeProblem } from "@/lib/restaurants/hours";

const GAME_COOKIE = "fitzone-game-token";

type OrderItemInput = {
  productId: string;
  quantity: number;
  variantId?: string | null;
  size?: string | null;
  color?: string | null;
};

type DeliverySnapshot = {
  id: string;
  name: string;
  type: string;
  fee: number;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
  area: string | null;
  minOrderTotal: number | null;
  showCashOnDelivery: boolean;
};

const sameArea = (a: string, b: string) => a.trim().replace(/\s+/g, " ") === b.trim().replace(/\s+/g, " ");

function sanitizeMethod(value: unknown) {
  const raw = String(value ?? "").toLowerCase().trim();
  if (raw === "wallet") return "wallet";
  if (raw === "cod" || raw === "cash_on_delivery" || raw === "cash") return "cod";
  return "paymob";
}

async function tryGrantStoreGiftCampaign(
  userId: string,
  order: {
    id: string;
    subtotal: number;
    businessUnit: string;
  },
) {
  if (order.businessUnit !== "store") {
    return;
  }

  try {
    const settings =
      await getStoreCampaignSettings();

    if (!settings.isActive) {
      return;
    }

    const now = new Date();

    if (
      settings.startsAt &&
      new Date(settings.startsAt) > now
    ) {
      return;
    }

    if (
      settings.endsAt &&
      new Date(settings.endsAt) < now
    ) {
      return;
    }

    if (
      order.subtotal <
      settings.minStoreCartSubtotal
    ) {
      return;
    }

    // "New store customers only": no earlier store sale for this customer.
    if (settings.onlyForNewStoreCustomers) {
      const earlier = await db.order.count({
        where: {
          userId,
          businessUnit: "store",
          id: { not: order.id },
          OR: [{ confirmedAt: { not: null } }, { status: "delivered" }],
        },
      });
      if (earlier > 0) return;
    }

    // The gift waits for this order: nothing is given until the order is done,
    // and it is cancelled if the order is cancelled (see store-gift-claim-settlement).
    await grantStoreGiftClaimAtomic({
      deferUntilOrderDone: true,
      userId,
      storeOrderId: order.id,
      source:
        "store_cart_threshold",

      maxClaimsPerUser:
        settings.maxClaimsPerUser,

      rewardType:
        settings.rewardType as StoreGiftRewardType,

      rewardWalletAmount:
        settings.rewardWalletAmount,

      rewardPoints:
        settings.rewardPoints,

      discountAmount:
        settings.discountAmount,

      rewardProductId:
        settings.rewardProductId ?? null,
    });
  } catch (err) {
    // Preserve order creation behavior:
    // gift failure must not break an otherwise valid store order.
    // The gift transaction itself is fully rolled back.
    console.error(
      "[STORE_GIFT_CAMPAIGN] auto-grant failed:",
      err,
    );
  }
}

export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentAppUser();
    const userId = currentUser?.id;

    const body = (await req.json()) as {
      items?: OrderItemInput[];
      address?: string;
      paymentMethod?: string;
      deliveryOptionId?: string | null;
      isClubPickup?: boolean;
      area?: string | null;
      recipientName?: string | null;
      recipientPhone?: string | null;
      walletDeduct?: number;
      pointsDeduct?: number;
      customerLat?: number | null;
      customerLng?: number | null;
      /** Healthy-restaurant order: which restaurant, instant or pre-order and the delivery time. */
      restaurant?: { restaurantId?: string; orderType?: string; scheduledFor?: string | null } | null;
    };

    const isGuest = !userId;
    const guestPhone = isGuest
      ? normalizeGuestPhone(body.recipientPhone)
      : null;

    if (isGuest) {
      if (
        !guestPhone ||
        !body.recipientName?.trim() ||
        !body.address?.trim()
      ) {
        return NextResponse.json(
          { error: "GUEST_CHECKOUT_CONTACT_DETAILS_REQUIRED" },
          { status: 400 },
        );
      }

      if (
        Number(body.walletDeduct ?? 0) !== 0 ||
        Number(body.pointsDeduct ?? 0) !== 0
      ) {
        return NextResponse.json(
          { error: "GUEST_REWARDS_NOT_ALLOWED" },
          { status: 403 },
        );
      }
    }
    const items = Array.isArray(body.items) ? body.items.filter((item) => item.productId && item.quantity > 0) : [];
    if (items.length === 0) {
      return NextResponse.json({ error: "السلة فارغة." }, { status: 400 });
    }

    const products = await db.product.findMany({
      where: { id: { in: items.map((item) => item.productId) }, isActive: true },
    });

    if (products.length !== items.length) {
      return NextResponse.json({ error: "بعض المنتجات لم تعد متاحة." }, { status: 400 });
    }

    const activeVariants = await db.productVariant.findMany({
      where: {
        productId: { in: products.map((product) => product.id) },
        isActive: true,
      },
      select: {
        id: true,
        productId: true,
        size: true,
        color: true,
      },
    });

    const variantsByProduct = new Map<string, typeof activeVariants>();

    for (const variant of activeVariants) {
      const list = variantsByProduct.get(variant.productId) ?? [];
      list.push(variant);
      variantsByProduct.set(variant.productId, list);
    }

    for (const item of items) {
      const productVariants =
        variantsByProduct.get(item.productId) ?? [];

      if (productVariants.length > 0 && !item.variantId) {
        return NextResponse.json(
          {
            error:
              "يرجى إعادة اختيار المقاس أو اللون للمنتج قبل إتمام الطلب.",
          },
          { status: 400 },
        );
      }

      if (item.variantId) {
        const variant = productVariants.find(
          (entry) => entry.id === item.variantId,
        );

        if (!variant) {
          return NextResponse.json(
            { error: "الخيار المحدد للمنتج لم يعد متاحًا." },
            { status: 400 },
          );
        }

        item.size = variant.size ?? null;
        item.color = variant.color ?? null;
      }
    }

    for (const item of items) {
      const product = products.find((entry) => entry.id === item.productId);
      if (!product) {
        return NextResponse.json(
          { error: "بعض المنتجات لم تعد متاحة." },
          { status: 400 },
        );
      }
    }

    // ── Healthy restaurants: meals are ordered from one restaurant's page, never with store products ──
    let restaurantOrder: { restaurantId: string; orderType: "instant" | "scheduled"; scheduledFor: Date | null; label: string } | null = null;
    {
      const supplierIds = [...new Set(products.map((p) => p.supplierId).filter((v): v is string => Boolean(v)))];
      const cartSuppliers = supplierIds.length
        ? await db.supplier.findMany({
            where: { id: { in: supplierIds } },
            select: {
              id: true, kind: true, isActive: true, deletedAt: true, portalEnabled: true, publishedAt: true, isPaused: true, openHours: true,
              acceptsInstant: true, acceptsScheduled: true, instantMinutes: true, scheduleDaysAhead: true, publicName: true, name: true,
            },
          })
        : [];
      const restaurantIds = new Set(cartSuppliers.filter((s) => s.kind === RESTAURANT_KIND).map((s) => s.id));
      const meals = products.filter((p) => p.supplierId && restaurantIds.has(p.supplierId));
      const input = body.restaurant ?? null;
      if (meals.length > 0 || input) {
        const { hasPreviewAccess, restaurantsEnabled } = await import("@/lib/restaurants/settings");
        // The preview link lets a tester order while the section is hidden, and from unpublished restaurants.
        const preview = await hasPreviewAccess();
        if (!preview && !(await restaurantsEnabled())) {
          return NextResponse.json({ error: "طلبات المطاعم مش متاحة دلوقتي." }, { status: 409 });
        }
        if (!input?.restaurantId) {
          return NextResponse.json({ error: "وجبات المطاعم بتتطلب من صفحة المطعم. افتحي «مطاعم هيلثي» وكمّلي طلبك من هناك." }, { status: 400 });
        }
        if (meals.length !== products.length) {
          return NextResponse.json({ error: "طلب المطعم لازم يكون من وجبات المطعم بس. منتجات المتجر اطلبيها في طلب تاني." }, { status: 400 });
        }
        const r = cartSuppliers.find((s) => s.id === input.restaurantId);
        if (!r || products.some((p) => p.supplierId !== r.id)) {
          return NextResponse.json({ error: "كل الوجبات لازم تكون من نفس المطعم." }, { status: 400 });
        }
        if (!r.isActive || r.deletedAt || !r.portalEnabled || (!r.publishedAt && !preview) || products.some((p) => p.approvalStatus !== "approved")) {
          return NextResponse.json({ error: "المطعم أو بعض الوجبات مش متاحة دلوقتي." }, { status: 400 });
        }
        const now = new Date();
        const state = restaurantState(r, now);
        const restaurantName = r.publicName || r.name;
        if (input.orderType === "instant") {
          if (!state.instantNow) {
            return NextResponse.json(
              { error: state.paused ? `${restaurantName} واقف استقبال الطلبات مؤقتاً.` : `${restaurantName} مقفول دلوقتي. تقدري تعملي طلب مسبق بميعاد من مواعيده.` },
              { status: 409 },
            );
          }
          restaurantOrder = { restaurantId: r.id, orderType: "instant", scheduledFor: null, label: `${restaurantName} · طلب فوري (خلال ${state.instantMinutes} دقيقة)` };
        } else if (input.orderType === "scheduled") {
          if (!state.scheduled) return NextResponse.json({ error: `${restaurantName} مش بياخد طلبات مسبقة دلوقتي.` }, { status: 409 });
          const when = new Date(String(input.scheduledFor ?? ""));
          const problem = scheduledTimeProblem(restaurantHours(r), when, now, { leadMinutes: state.instantMinutes, daysAhead: state.scheduleDaysAhead });
          if (problem) return NextResponse.json({ error: problem }, { status: 400 });
          restaurantOrder = { restaurantId: r.id, orderType: "scheduled", scheduledFor: when, label: `${restaurantName} · طلب مسبق` };
        } else {
          return NextResponse.json({ error: "اختاري نوع الطلب: فوري أو مسبق." }, { status: 400 });
        }
      }
    }

    // ── Free-gifts game session: resolve gift products, discount, shipping ──────
    const cookieStore = await cookies();
    // Store games and campaigns are for store orders only.
    const gameToken = userId && !restaurantOrder ? cookieStore.get(GAME_COOKIE)?.value ?? null : null;
    const dbx = db as any;

    let giftProductIds = new Set<string>();
    let gameDiscount = 0;
    let gameFreeShipping = false;
    let gameSessionId: string | null = null;

    if (gameToken) {
      const gameSession = await dbx.storeFreeGiftsSession
        .findUnique({ where: { token: gameToken } })
        .catch(() => null) as { id: string; userId: string | null; status: string; storeOrderId: string | null; spinRewardType: string | null; spinRewardValue: number | null; selectedProductIds: string } | null;

      // A confirmed game gives its gifts to ONE order of the same customer only.
      // Before this check, every order placed while the 24h game cookie lived got the gifts free again.
      let sessionUsable = Boolean(
        gameSession?.status === "confirmed" && (!gameSession.userId || gameSession.userId === userId),
      );
      if (sessionUsable && gameSession?.storeOrderId) {
        const linked = await db.order
          .findUnique({ where: { id: gameSession.storeOrderId }, select: { status: true } })
          .catch(() => null);
        // Reusable only if the order it went to was cancelled.
        sessionUsable = linked?.status === "cancelled";
      }

      if (gameSession && sessionUsable) {
        try {
          const wonIds: string[] = JSON.parse(gameSession.selectedProductIds);
          giftProductIds = new Set(wonIds);
          gameSessionId = gameSession.id;
        } catch { /* ignore parse error */ }

        const rType = gameSession.spinRewardType ?? "";
        const rValue = Number(gameSession.spinRewardValue ?? 0);
        if (rType === "free_shipping") gameFreeShipping = true;
        if (rType === "discount" && rValue > 0) {
          // % discount applied after gift items (already 0)
          // will be computed from non-gift subtotal below
          gameDiscount = rValue; // store percent, apply after subtotal
        }
      }
    }

    // Store gift campaign: a discount / free shipping / free product she already earned
    // is used on this order automatically (wallet and points were paid to her account before).
    let campaignClaim: { id: string; rewardType: string; rewardValue: number | null; rewardProductId: string | null } | null = null;
    let campaignDiscount = 0;
    let campaignFreeShipping = false;
    if (userId && !restaurantOrder) {
      const earned = await db.storeGiftCampaignClaim.findMany({
        where: { userId, status: "earned", rewardType: { in: ["discount", "free_shipping", "free_product"] } },
        orderBy: { createdAt: "asc" },
        select: { id: true, rewardType: true, rewardValue: true, rewardProductId: true },
        take: 5,
      }).catch(() => []);
      for (const c of earned) {
        if (c.rewardType === "free_product") {
          // The free product counts only if it is in the cart (the store adds it there for her).
          if (!c.rewardProductId || !items.some((i) => i.productId === c.rewardProductId)) continue;
          giftProductIds.add(c.rewardProductId);
        }
        campaignClaim = c;
        break;
      }
      if (campaignClaim?.rewardType === "free_shipping") campaignFreeShipping = true;
    }

    // Each won gift is ONE free piece. More pieces, or the same product on a second cart line, would all
    // have been free; ask the customer to fix the cart instead of guessing which pieces she pays for.
    if (giftProductIds.size > 0) {
      const linesPerGift = new Map<string, number>();
      for (const item of items) {
        if (!giftProductIds.has(item.productId)) continue;
        linesPerGift.set(item.productId, (linesPerGift.get(item.productId) ?? 0) + 1);
        if (item.quantity > 1) {
          return NextResponse.json(
            { error: "منتج الهدية بيتحسب قطعة واحدة بس. خلي كمية الهدية 1، ولو عايزة قطع زيادة اطلبيها في طلب تاني." },
            { status: 400 },
          );
        }
      }
      if ([...linesPerGift.values()].some((count) => count > 1)) {
        return NextResponse.json(
          { error: "منتج الهدية موجود في السلة مرتين. سيبي قطعة الهدية بس واحذفي التانية." },
          { status: 400 },
        );
      }
    }

    const VAT_RATE = 0.14;
    const subtotal = items.reduce((sum, item) => {
      const product = products.find((entry) => entry.id === item.productId)!;
      if (giftProductIds.has(product.id)) return sum; // gift item → free
      const itemPrice = product.vatEnabled ? Math.round(product.price * (1 + VAT_RATE) * 100) / 100 : product.price;
      return sum + itemPrice * item.quantity;
    }, 0);

    // Game gifts need the minimum cart the admin set (counted without the free gifts).
    if (gameSessionId) {
      const { getGameSettings } = await import("@/lib/store-free-gifts-game-settings");
      const gameMin = Number((await getGameSettings()).minStoreCartSubtotal ?? 0);
      if (gameMin > 0 && subtotal < gameMin) {
        if (items.some((item) => giftProductIds.has(item.productId))) {
          return NextResponse.json(
            { error: `هدايا اللعبة بتنزل مع طلب بقيمة ${gameMin.toLocaleString("ar-EG")} ج.م أو أكتر (من غير الهدايا). كمّلي سلتك أو احذفي الهدايا.` },
            { status: 400 },
          );
        }
        // No gift in this cart: keep the game for a bigger order, give nothing now.
        gameDiscount = 0;
        gameFreeShipping = false;
        gameSessionId = null;
      }
    }

    if (campaignClaim?.rewardType === "discount") {
      campaignDiscount = Math.min(subtotal, Math.max(0, Number(campaignClaim.rewardValue ?? 0)));
    }

    // Resolve game discount (% off non-gift subtotal)
    const gameDiscountAmount = gameDiscount > 0
      ? Math.round(subtotal * (gameDiscount / 100) * 100) / 100
      : 0;

    const paymentMethod = sanitizeMethod(body.paymentMethod);

    if (isGuest && paymentMethod !== "cod") {
      return NextResponse.json(
        { error: "GUEST_PAYMOB_NOT_ENABLED_YET" },
        { status: 503 },
      );
    }

    let deliveryOption: DeliverySnapshot | null = null;
    if (body.deliveryOptionId) {
      deliveryOption = await db.deliveryOption.findFirst({
        where: { id: body.deliveryOptionId, isActive: true },
        select: {
          id: true,
          name: true,
          type: true,
          fee: true,
          estimatedDaysMin: true,
          estimatedDaysMax: true,
          area: true,
          minOrderTotal: true,
          showCashOnDelivery: true,
        },
      });
    }

    // Cash on delivery only with the options the admin allowed it for.
    if (paymentMethod === "cod" && deliveryOption && !deliveryOption.showCashOnDelivery) {
      return NextResponse.json(
        { error: `الدفع عند الاستلام مش متاح مع «${deliveryOption.name}». اختاري الدفع الإلكتروني أو وسيلة توصيل تانية.` },
        { status: 400 },
      );
    }

    const isClubPickup = deliveryOption?.type === "pickup" ? true : Boolean(body.isClubPickup);
    if (restaurantOrder && isClubPickup) {
      return NextResponse.json({ error: "طلبات المطاعم بتتوصّل لعنوانك. اختاري وسيلة توصيل." }, { status: 400 });
    }

    // Delivery that covers only one area (e.g. East Nile at its own price) must match the area she picked.
    if (deliveryOption && deliveryOption.type !== "pickup" && deliveryOption.area) {
      const area = typeof body.area === "string" ? body.area : "";
      if (!area || !sameArea(area, deliveryOption.area)) {
        return NextResponse.json(
          { error: `«${deliveryOption.name}» للتوصيل في ${deliveryOption.area} بس. اختاري المنطقة الصح أو وسيلة توصيل تانية.` },
          { status: 400 },
        );
      }
    }

    // Minimum cart for an option (e.g. gym pickup has no shipping charge, so it needs a bigger order).
    let minRequired = deliveryOption?.minOrderTotal ?? 0;
    if (!deliveryOption && isClubPickup) {
      const pickup = await db.deliveryOption.findFirst({
        where: { type: "pickup", isActive: true },
        orderBy: { sortOrder: "asc" },
        select: { minOrderTotal: true },
      });
      minRequired = pickup?.minOrderTotal ?? 0;
    }
    if (minRequired > 0 && subtotal < minRequired) {
      const label = isClubPickup ? "الاستلام من الجيم" : `«${deliveryOption?.name ?? "التوصيل ده"}»`;
      return NextResponse.json(
        { error: `${label} متاح للطلبات من ${minRequired.toLocaleString("ar-EG")} ج.م أو أكتر. ضيفي منتجات بـ ${(Math.round((minRequired - subtotal) * 100) / 100).toLocaleString("ar-EG")} ج.م كمان أو اختاري التوصيل.` },
        { status: 400 },
      );
    }
    const shippingFee = (deliveryOption?.type === "pickup" || gameFreeShipping || campaignFreeShipping) ? 0 : deliveryOption?.fee ?? 0;
    const baseTotal = Math.max(0, subtotal - gameDiscountAmount - campaignDiscount + shippingFee);

    const walletDeductReq = Math.max(0, Number(body.walletDeduct ?? 0));
    const pointsDeductReq = Math.floor(Math.max(0, Number(body.pointsDeduct ?? 0)));
    let validatedWalletDeduct = 0;
    let validatedReferralWalletDeduct = 0;
    let validatedGeneralWalletDeduct = 0;
    let validatedPointsDeduct = 0;
    let pointsEGP = 0;
    let pointValueEGP = 0.1;

    if (userId && (walletDeductReq > 0 || pointsDeductReq > 0)) {
      const [walletRow, pointsRow, rewardSettings] = await Promise.all([
        walletDeductReq > 0 ? db.wallet.findUnique({ where: { userId }, select: { balance: true, referralBalance: true } }) : null,
        pointsDeductReq > 0 ? db.rewardPoints.findUnique({ where: { userId } }) : null,
        db.siteContent.findUnique({ where: { section: "reward_settings" } }),
      ]);

      if (rewardSettings?.content) {
        try {
          const parsed = JSON.parse(rewardSettings.content) as { pointValueEGP?: number };
          if (typeof parsed.pointValueEGP === "number") pointValueEGP = parsed.pointValueEGP;
        } catch {}
      }

      if (walletDeductReq > 0) {
        const walletBalance = walletRow?.balance ?? 0;
        const referralBalance = walletRow?.referralBalance ?? 0;

        if (walletDeductReq > walletBalance) {
          return NextResponse.json({ error: "رصيد المحفظة غير كافٍ." }, { status: 400 });
        }

        const walletAllocation = allocateWalletDeductionBySource({
          purchaseKind: "store",
          walletBalance,
          referralBalance,
          requestedWalletDeduct: walletDeductReq,
          amountDue: baseTotal,
        });

        validatedWalletDeduct = walletAllocation.totalDeduct;
        validatedReferralWalletDeduct =
          walletAllocation.referralDeduct;
        validatedGeneralWalletDeduct =
          walletAllocation.generalDeduct;
      }

      if (pointsDeductReq > 0) {
        if (pointsDeductReq > (pointsRow?.points ?? 0)) {
          return NextResponse.json({ error: "رصيد الفيتزونات غير كافٍ." }, { status: 400 });
        }
        pointsEGP = Math.round(pointsDeductReq * pointValueEGP * 100) / 100;
        validatedPointsDeduct = pointsDeductReq;
      }
    }

    const discountTotal = Math.round((validatedWalletDeduct + pointsEGP) * 100) / 100;
    const total = Math.max(0, baseTotal - discountTotal);

    if (isGuest && total <= 0) {
      return NextResponse.json(
        { error: "GUEST_ZERO_TOTAL_NOT_ALLOWED" },
        { status: 400 },
      );
    }

    const guestGrant = isGuest
      ? cookieStore.get(GUEST_OTP_COOKIE)?.value ?? null
      : null;

    if (isGuest) {
      const verifiedPhone = readGuestPhoneGrant(guestGrant)?.phone;
      if (!verifiedPhone || verifiedPhone !== guestPhone) {
        return NextResponse.json(
          { error: "GUEST_PHONE_VERIFICATION_REQUIRED" },
          { status: 403 },
        );
      }
    }

    // Cash on delivery for a signed-in customer: the delivery phone must be verified too —
    // either it is her own already-verified account phone, or she just confirmed it with a code.
    if (!isGuest && paymentMethod === "cod" && total > 0) {
      const account = await db.user.findUnique({
        where: { id: userId! },
        select: { phone: true, phoneVerifiedAt: true },
      });
      const accountPhone = normalizeGuestPhone(account?.phone ?? "");
      const deliveryPhone = normalizeGuestPhone(body.recipientPhone ?? account?.phone ?? "");
      const ownVerifiedPhone = Boolean(account?.phoneVerifiedAt) && accountPhone !== null && deliveryPhone === accountPhone;
      if (!ownVerifiedPhone) {
        const provenPhone = readGuestPhoneGrant(cookieStore.get(GUEST_OTP_COOKIE)?.value ?? null)?.phone;
        if (!deliveryPhone || provenPhone !== deliveryPhone) {
          return NextResponse.json(
            { error: "COD_PHONE_VERIFICATION_REQUIRED" },
            { status: 403 },
          );
        }
      }
    }

    const customerLat = Number(body.customerLat);
    const customerLng = Number(body.customerLng);
    // Only a real spot in Egypt is kept (rough box around the country).
    const customerSpot =
      Number.isFinite(customerLat) && Number.isFinite(customerLng) &&
      customerLat >= 21 && customerLat <= 32 && customerLng >= 24 && customerLng <= 37
        ? { customerLat: Math.round(customerLat * 1e6) / 1e6, customerLng: Math.round(customerLng * 1e6) / 1e6 }
        : {};
        // ── Phase 2C: Atomic order creation + inventory reservation ────────
    const order = await db.$transaction(async (tx) => {
      // 1. Create order + items
      const newOrder = await tx.order.create({
        data: {
          userId,
          businessUnit: "store",
          subtotal,
          discountTotal,
          shippingFee,
          total,
          status: "pending",
          address: body.address?.trim() || null,
          paymentMethod,
          deliveryOptionId: deliveryOption?.id ?? null,
          deliveryLabel: deliveryOption?.name ?? (isClubPickup ? "استلام من الجيم" : null),
          estimatedDeliveryDays: restaurantOrder ? null : deliveryOption?.estimatedDaysMax ?? deliveryOption?.estimatedDaysMin ?? null,
          isClubPickup,
          ...(restaurantOrder
            ? { restaurantId: restaurantOrder.restaurantId, orderType: restaurantOrder.orderType, scheduledFor: restaurantOrder.scheduledFor, adminNotes: restaurantOrder.label }
            : {}),
          recipientName: body.recipientName?.trim() || null,
          recipientPhone: body.recipientPhone?.trim() || null,
          ...customerSpot,
          items: {
            create: items.map((item) => {
              const product = products.find((entry) => entry.id === item.productId)!;
              if (giftProductIds.has(product.id)) {
                return {
                  productId: product.id,
                  variantId: item.variantId ?? null,
                  quantity: item.quantity,
                  price: 0,
                  vatAmount: 0,
                  size: item.size ?? null,
                  color: item.color ?? null,
                };
              }
              const itemPrice = product.vatEnabled ? Math.round(product.price * (1 + VAT_RATE) * 100) / 100 : product.price;
              const vatAmount = product.vatEnabled ? Math.round(product.price * VAT_RATE * 100) / 100 : 0;
              return {
                productId: product.id,
                variantId: item.variantId ?? null,
                quantity: item.quantity,
                price: itemPrice,
                vatAmount,
                size: item.size ?? null,
                color: item.color ?? null,
                // Phase 2C: costPrice captured at payment confirmation
              };
            }),
          },
        },
        include: { items: true },
      });

      if (isGuest) {
        await claimGuestCheckoutProof(tx, {
          token: guestGrant,
          recipientPhone: guestPhone!,
          orderId: newOrder.id,
        });
      }
      // Campaign gift used on this order: claim it in the same transaction (only once).
      if (campaignClaim) {
        const used = await tx.storeGiftCampaignClaim.updateMany({
          where: { id: campaignClaim.id, status: "earned" },
          data: { status: "claimed", claimedAt: new Date(), campaignKey: `used:${newOrder.id}` },
        });
        if (used.count !== 1) throw new Error("STORE_CAMPAIGN_GIFT_CHANGED");
        const note = campaignClaim.rewardType === "discount"
          ? `هدية الحملة: خصم ${campaignDiscount} ج.م`
          : campaignClaim.rewardType === "free_shipping" ? "هدية الحملة: شحن مجاني" : "هدية الحملة: منتج مجاني";
        await tx.order.update({ where: { id: newOrder.id }, data: { adminNotes: note } });
      }

      // 2. Reserve inventory (reservedStock += quantity, stock unchanged)
      await reserveOrderInventoryOwnedFirst(
        tx,
        newOrder.id
      );

      // Phase 2C: inventoryDeducted remains false until payment confirmation.
      // Reserve inventory AND claim wallet/points in the SAME transaction.
      // Conditional updates prevent concurrent overspending on stale snapshots.
      if (userId && validatedWalletDeduct > 0) {
        const claimed = await tx.wallet.updateMany({
          where: { userId, balance: { gte: validatedWalletDeduct } },
          data: { balance: { decrement: validatedWalletDeduct } },
        });
        if (claimed.count !== 1) {
          throw new Error("STORE_WALLET_BALANCE_CHANGED");
        }
        const wallet = await tx.wallet.findUnique({
          where: { userId }, select: { id: true },
        });
        if (!wallet) throw new Error("STORE_WALLET_NOT_FOUND");
        await tx.walletTransaction.create({
          data: {
            walletId: wallet.id,
            amount: validatedWalletDeduct,
            type: "debit",
            source: "general",
            description: `سداد طلب رقم ${newOrder.id}`,
          },
        });
      }

      if (userId && validatedPointsDeduct > 0) {
        const claimed = await tx.rewardPoints.updateMany({
          where: { userId, points: { gte: validatedPointsDeduct } },
          data: { points: { decrement: validatedPointsDeduct } },
        });
        if (claimed.count !== 1) {
          throw new Error("STORE_REWARD_POINTS_CHANGED");
        }
        const pointsRecord = await tx.rewardPoints.findUnique({
          where: { userId }, select: { id: true },
        });
        if (!pointsRecord) throw new Error("STORE_REWARD_POINTS_NOT_FOUND");
        await tx.rewardHistory.create({
          data: {
            rewardId: pointsRecord.id,
            points: -validatedPointsDeduct,
            reason: `استخدام فيتزونات لسداد طلب رقم ${newOrder.id}`,
          },
        });
      }

      return newOrder;
    }, { timeout: 10000 });

    let checkoutUrl: string | null = null;
    let transactionId: string | null = null;

    if (userId && total > 0 && paymentMethod === "paymob") {
      try {
        const transaction = await createPaymentTransaction({
          userId,
          provider: "paymob",
          purpose: "order",
          businessUnit: "store",
          amount: total,
          paymentMethod,
          orderId: order.id,
          description: `Order ${order.id}`,
          metadata: {
            paymentAdjustments: {
              walletAmount: validatedWalletDeduct,
              referralWalletAmount:
                validatedReferralWalletDeduct,
              generalWalletAmount:
                validatedGeneralWalletDeduct,
              pointsCount: validatedPointsDeduct,
            },
            walletDeductedAmount: validatedWalletDeduct || null,
            pointsDeductedCount: validatedPointsDeduct || null,
            deliveryOptionId: deliveryOption?.id ?? null,
            deliveryLabel: deliveryOption?.name ?? (isClubPickup ? "استلام من الجيم" : null),
            shippingFee,
            walletDeducted: validatedWalletDeduct || null,
            pointsDeducted: validatedPointsDeduct || null,
          },
        });
        checkoutUrl = transaction.checkoutUrl ?? null;
        transactionId = transaction.id;
        void recordCheckoutStarted({
          userId,
          entityType: "order",
          entityId: order.id,
          entityName: `Order ${order.id}`,
          value: total,
          currency: "EGP",
          source: "store_checkout",
          paymentTransactionId: transaction.id,
        });
      } catch (error) {
        /*
         * R19_PAYMENT_UNCERTAINTY_GUARD_V1
         *
         * createPaymentTransaction commits its local payment before
         * requesting the external Paymob checkout. A timeout or lost
         * response is not evidence that Paymob did not charge.
         *
         * A committed payment requires reconciliation. Do not
         * cancel this order, release inventory, or restore wallet
         * and points merely because checkout initialization threw.
         *
         * Database-read failure also fails closed: do not catch
         * the lookup and proceed to cleanup.
         */
        const committedPayment = await db.paymentTransaction.findFirst({
          where: { orderId: order.id },
          select: { id: true },
        });

        if (committedPayment) {
          console.error("[ORDERS_PAYMENT_RECONCILIATION_REQUIRED]", {
            orderId: order.id,
            paymentTransactionId: committedPayment.id,
            errorType: error instanceof Error ? error.name : "unknown",
          });

          return NextResponse.json(
            {
              error: "PAYMENT_RECONCILIATION_REQUIRED",
              orderId: order.id,
              message: "حالة الدفع لم تُحسم بعد. يُرجى عدم تكرار الدفع والتواصل مع الإدارة.",
            },
            { status: 503 },
          );
        }

        // No local payment was committed: preserve the existing
        // compensation flow for a definitively pre-payment failure.
        await db.$transaction(async (tx) => {
          // Release inventory reservation (reservedStock -= quantity, stock unchanged)
          await releaseOrderInventoryAllocations(
            tx,
            order.id
          );

          // Cancel order
          await tx.order.update({
            where: { id: order.id },
            data: {
              status: "cancelled",
              cancelledAt: new Date(),
            },
          });
        }, { timeout: 10000 });

        await restorePaymentBalanceAdjustments({
          userId,
          walletAmount: validatedWalletDeduct,
          referralWalletAmount:
            validatedReferralWalletDeduct,
          generalWalletAmount:
            validatedGeneralWalletDeduct,
          pointsCount: validatedPointsDeduct,
          reference: order.id,
        }).catch((restoreError) => {
          console.error("[ORDERS_PAYMENT_RESTORE]", restoreError);
        });

        console.error("[ORDERS_PAYMENT_INIT]", error);
        const message = error instanceof Error ? error.message : "تعذر تهيئة صفحة الدفع.";
        return NextResponse.json({ error: message }, { status: 502 });
      }
    } else if (total > 0 && paymentMethod === "cod") {
      // COD: the order stays "pending" (awaiting a staff call) with its stock reserved.
      // A staff member confirms it from the admin; only then does it reach the shop.
    } else if (total <= 0) {
      // Zero-total: Reserve inventory only, do NOT set confirmedAt yet
      // confirmedAt must be set only at actual stock conversion event (if applicable)
      await db.order.update({
        where: { id: order.id },
        data: { status: "confirmed" }
      });
    }

    // Free orders reach the shops now; online orders once the payment is confirmed;
    // cash-on-delivery orders once a staff member has confirmed them with the customer.
    if (paymentMethod === "cod" && total > 0) {
      await db.order.update({ where: { id: order.id }, data: { codStatus: "pending" } }).catch(() => null);
    }
    if (total <= 0) {
      void (async () => {
        const { dispatchAndRingSuppliers } = await import("@/lib/store-cycle/supplier-fulfillment");
        await dispatchAndRingSuppliers(order.id);
      })();
    }

    // Send order confirmation emails (fire-and-forget, non-critical)
    if (currentUser?.email && (total <= 0 || paymentMethod === "cod")) {
      const invoiceNumber = `ORD-${order.id.slice(-8).toUpperCase()}`;
      const orderItems = items.map((item) => {
        const product = products.find((p) => p.id === item.productId)!;
        const orderItem = order.items.find((oi) => oi.productId === item.productId);
        return {
          name: product.name,
          quantity: item.quantity,
          unitPrice: orderItem?.price ?? product.price,
          size: item.size ?? null,
        };
      });
      const invoiceDetails = {
        invoiceNumber,
        customerName: currentUser.name ?? "عميل",
        customerEmail: currentUser.email,
        paymentMethod,
        paymentStatus: paymentMethod === "cod" ? "due_on_delivery" as const : "no_payment_required" as const,
        issuedAt: new Date(),
        items: orderItems,
        subtotal,
        shippingFee,
        discountTotal,
        total,
        address: body.address?.trim() || null,
        deliveryLabel: deliveryOption?.name ?? null,
        isClubPickup,
      };
      void (async () => {
        try {
          const invoicePdf = await generateStoreOrderInvoicePdf(invoiceDetails);
          void sendStoreOrderEmail(invoiceDetails, invoicePdf).catch((e) => console.error("[ORDER_EMAIL]", e));
          void sendAdminOrderNotification(invoiceDetails).catch((e) => console.error("[ORDER_ADMIN_EMAIL]", e));
        } catch (e) {
          console.error("[ORDER_INVOICE_GEN]", e);
        }
      })();
    }

    // Auto-apply store gift campaign (fire-and-forget, never blocks order)
    if (userId && !restaurantOrder) void tryGrantStoreGiftCampaign(userId, { id: order.id, subtotal, businessUnit: "store" });

    // Link confirmed game session to this order — prevents double-claiming
    if (gameSessionId) {
      void dbx.storeFreeGiftsSession.update({
        where: { id: gameSessionId },
        data: { storeOrderId: order.id },
      }).catch((e: unknown) => console.error("[FREE_GIFTS_LINK]", e));
    }

    // Create notification
    if (userId) {
      await db.notification.create({
        data: {
          userId,
          title: "تم تسجيل طلبك",
          body: "تم حفظ طلبك بنجاح. يمكنك متابعة حالة الدفع من صفحة الطلبات.",
          type: "info",
        },
      });
    }

    return NextResponse.json({
      success: true,
      orderId: order.id,
      total: order.total,
      checkoutUrl,
      transactionId,
      message: paymentMethod === "cod" && total > 0
        ? "تم تسجيل طلبك بنجاح. هنكلمك قريب نأكد معاكي الطلب قبل ما نجهّزه."
        : "تم حفظ طلبك بنجاح.",
    });
  } catch (error) {
    console.error("[ORDERS_POST]", error);

    if (error instanceof GuestCheckoutProofError) {
      return NextResponse.json(
        { error: "GUEST_VERIFICATION_EXPIRED_OR_ALREADY_USED" },
        { status: 409 },
      );
    }

    if (error instanceof InventoryReservationConflictError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
        },
        { status: 409 },
      );
    }

    if (error instanceof Error && error.message === "STORE_CAMPAIGN_GIFT_CHANGED") {
      return NextResponse.json(
        { error: "هديتك اتستخدمت في أوردر تاني. حدّثي الصفحة وجرّبي تاني." },
        { status: 409 },
      );
    }

    return NextResponse.json(
      { error: "تعذر حفظ الطلب." },
      { status: 500 },
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const currentUser = await getCurrentAppUser();
    const userId = currentUser?.id;

    if (!userId) {
      return NextResponse.json({ error: "يجب تسجيل الدخول أولًا." }, { status: 401 });
    }

    const { orderId } = (await req.json()) as { orderId?: string };
    if (!orderId) {
      return NextResponse.json({ error: "الطلب غير محدد." }, { status: 400 });
    }

    const order = await db.order.findFirst({
      where: { id: orderId, userId },
      include: { items: true },
    });

    if (!order) {
      return NextResponse.json({ error: "الطلب غير موجود." }, { status: 404 });
    }

    if (!["pending", "confirmed"].includes(order.status)) {
      return NextResponse.json({ error: "لا يمكن إلغاء هذا الطلب." }, { status: 400 });
    }

    // A meal subscription (its payment or one of its deliveries) is changed from «اشتراكات الوجبات», not cancelled here.
    if (order.orderType === "subscription" || (order.orderType === "meal_plan" && order.status !== "pending")) {
      return NextResponse.json({ error: "اشتراك الوجبات مينفعش يتلغي من هنا. تقدري تأجّلي أو تغيّري أي توصيلة، أو كلّمينا لو عايزة توقفي الاشتراك." }, { status: 400 });
    }

    // Phase 2C: Atomic cancellation + release reservation (or return for confirmed orders)
    await db.$transaction(async (tx) => {
      if (order.status === "pending") {
        // Pending order: release reservation (reservedStock -= quantity)
        await releaseOrderInventoryAllocations(
          tx,
          order.id
        );
      } else if (order.status === "confirmed" && order.inventoryDeducted) {
        const {
          returnOrderInventoryAllocations,
        } = await import(
          "@/lib/order-inventory-allocation-service"
        );

        const returnResults =
          await returnOrderInventoryAllocations(
            tx,
            order.id
          );

        try {
          const {
            postAllocatedReturnJournal,
          } = await import(
            "@/lib/accounting-service"
          );

          await postAllocatedReturnJournal(
            tx,
            order.id,
            order.total,
            returnResults,
            order.paymentMethod
          );
        } catch (err) {
          console.error(
            "[GL_ALLOCATED_RETURN_JOURNAL]",
            err
          );
        }
      }

      // Cancel order
      await tx.order.update({
        where: { id: orderId },
        data: {
          status: "cancelled",
          inventoryDeducted: false,
          cancelledAt: new Date(),
        },
      });

      // Create notification
      await tx.notification.create({
        data: {
          userId,
          title: "تم إلغاء الطلب",
          body: order.status === "pending"
            ? "تم إلغاء طلبك وتحرير الحجز بنجاح."
            : "تم إلغاء طلبك وإرجاع المنتجات.",
          type: "info",
        },
      });
    }, { timeout: 10000 });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[ORDERS_PATCH]", error);
    return NextResponse.json({ error: "تعذر إلغاء الطلب." }, { status: 500 });
  }
}
