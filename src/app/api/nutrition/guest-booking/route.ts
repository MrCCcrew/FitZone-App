import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createPaymentTransaction } from "@/lib/payments/service";
import { applySensitiveRateLimit, getClientIp } from "@/lib/rate-limit";
import { GUEST_OTP_COOKIE, normalizeGuestPhone, readGuestPhoneGrant } from "@/lib/store-guest-verify";

export const dynamic = "force-dynamic";

/**
 * Nutrition booking for anyone, signed in or not.
 * The only requirement is a phone number verified by code (same proof as store guest checkout).
 * The booking is attached to the account that owns that phone, or a light account is created for it,
 * so the doctor, admin and payment flows keep working unchanged.
 */
function phoneVariants(e164: string) {
  const local = `0${e164.slice(3)}`; // +201xxxxxxxxx -> 01xxxxxxxxx
  return [e164, local, e164.slice(1), e164.slice(3)];
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    nutritionistId?: string;
    type?: "consultation" | "followup";
    formData?: Record<string, unknown>;
    selectedSlot?: string;
    name?: string;
    phone?: string;
    returnUrl?: string;
    cancelUrl?: string;
  };
  const phone = normalizeGuestPhone(body.phone);
  if (!phone) return NextResponse.json({ error: "رقم الموبايل غير صحيح" }, { status: 400 });
  if (!body.nutritionistId || (body.type !== "consultation" && body.type !== "followup") || !body.formData || typeof body.formData !== "object") {
    return NextResponse.json({ error: "بيانات ناقصة" }, { status: 400 });
  }
  const name = String(body.name ?? body.formData.fullName ?? "").trim().slice(0, 120);
  if (!name) return NextResponse.json({ error: "الاسم مطلوب" }, { status: 400 });

  const ip = getClientIp(req);
  const limit = await applySensitiveRateLimit(`nutrition-guest-booking:${ip}`, 10, 3_600_000);
  if (!limit.ok) return NextResponse.json({ error: "محاولات كتير — جربي بعد شوية" }, { status: 429 });

  // The phone must have been verified by code in the last few minutes, on this browser.
  const cookieHeader = req.headers.get("cookie") ?? "";
  const proofCookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${GUEST_OTP_COOKIE}=`))
    ?.slice(GUEST_OTP_COOKIE.length + 1);
  const grant = readGuestPhoneGrant(proofCookie ? decodeURIComponent(proofCookie) : null);
  if (!grant || grant.phone !== phone) {
    return NextResponse.json({ error: "لازم تأكدي رقم الموبايل بالكود الأول", code: "PHONE_NOT_VERIFIED" }, { status: 403 });
  }
  const nonceHash = createHash("sha256").update(grant.nonce).digest("hex");

  const profile = await db.nutritionistProfile.findUnique({
    where: { id: body.nutritionistId },
    select: { id: true, name: true, consultationFee: true, consultationFeeMember: true, followupFee: true, followupFeeMember: true },
  });
  if (!profile) return NextResponse.json({ error: "الدكتورة غير موجودة" }, { status: 404 });

  const result = await db.$transaction(async (tx) => {
    // One proof = one booking. Atomic: only one request can consume it.
    const claimed = await tx.guestCheckoutProof.updateMany({
      where: { nonceHash, phone, consumedAt: null, orderId: null, expiresAt: { gt: new Date() } },
      data: { consumedAt: new Date() },
    });
    if (claimed.count !== 1) return { error: "انتهت صلاحية تأكيد الرقم — ابعتي كود جديد" } as const;

    let user = await tx.user.findFirst({
      where: { phone: { in: phoneVariants(phone) } },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, email: true, phone: true },
    });
    if (!user) {
      user = await tx.user.create({
        data: { name, phone, verifiedPhone: phone, phoneVerifiedAt: new Date(), role: "member" },
        select: { id: true, name: true, email: true, phone: true },
      });
    }

    const active = await tx.userMembership.findFirst({ where: { userId: user.id, status: "active" }, select: { id: true } });
    const isGymMember = Boolean(active);
    const price =
      body.type === "consultation"
        ? isGymMember ? profile.consultationFeeMember : profile.consultationFee
        : isGymMember ? profile.followupFeeMember : profile.followupFee;

    const session = await tx.nutritionSession.create({
      data: {
        userId: user.id,
        nutritionistId: profile.id,
        type: body.type!,
        status: body.selectedSlot ? "approved" : "pending",
        isGymMember,
        price,
        formJson: JSON.stringify({ ...body.formData, phone, bookedAsGuest: true }),
        selectedSlot: body.selectedSlot ?? null,
      },
    });
    return { user, session } as const;
  });
  if ("error" in result) return NextResponse.json({ error: result.error, code: "PROOF_USED" }, { status: 403 });

  const response = (payload: Record<string, unknown>) => {
    const res = NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
    res.cookies.set({ name: GUEST_OTP_COOKIE, value: "", path: "/", maxAge: 0 });
    return res;
  };

  const { user, session } = result;
  const sessionOut = { id: session.id, status: session.status, price: session.price };
  if (session.status !== "approved" || session.price <= 0) return response({ session: sessionOut });

  try {
    const tx = await createPaymentTransaction({
      userId: user.id,
      purpose: "private_session",
      amount: session.price,
      description: `${session.type === "consultation" ? "حجز كشف" : "إعادة كشف"} - دكتورة ${profile.name}`,
      returnUrl: body.returnUrl,
      cancelUrl: body.cancelUrl,
      metadata: { type: "nutrition_session", nutritionSessionId: session.id, bookedAsGuest: true },
      customer: { name: user.name ?? name, email: user.email ?? null, phone: user.phone ?? phone },
    });
    await db.nutritionSession.update({ where: { id: session.id }, data: { paymentTransactionId: tx.id } });
    return response({ session: sessionOut, checkoutUrl: tx.checkoutUrl });
  } catch (err) {
    console.error("[nutrition-guest-booking] payment", err);
    // The booking itself is saved; the team can collect payment by phone.
    return response({ session: sessionOut, paymentError: "تعذر بدء الدفع — الحجز اتسجل وهنتواصل معاكي" });
  }
}
