import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendPhoneOtp } from "@/lib/phone-otp";
import { applySensitiveRateLimit, getClientIp } from "@/lib/rate-limit";
import { normalizeCourierPhone } from "@/lib/store-cycle/couriers";

export const dynamic = "force-dynamic";

/** Courier app sign-in, step 1: text a one-time code to an active courier's phone. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { phone?: unknown } | null;
  const phone = normalizeCourierPhone(body?.phone);
  if (!phone) return NextResponse.json({ error: "اكتب رقم موبايلك صح (01xxxxxxxxx)." }, { status: 400 });

  const ip = getClientIp(req);
  const phoneKey = createHash("sha256").update(phone).digest("hex");
  const [perPhone, perIp] = await Promise.all([
    applySensitiveRateLimit(`courier-otp-send-phone:${phoneKey}`, 3, 15 * 60 * 1000),
    applySensitiveRateLimit(`courier-otp-send-ip:${ip}`, 10, 60 * 60 * 1000),
  ]);
  if (perPhone.source !== "redis" || perIp.source !== "redis") return NextResponse.json({ error: "الخدمة مش متاحة دلوقتي، جرّب كمان شوية." }, { status: 503 });
  if (!perPhone.ok || !perIp.ok) return NextResponse.json({ error: "محاولات كتير. استنى ربع ساعة وجرّب تاني." }, { status: 429 });

  const courier = await db.courier.findUnique({ where: { phone }, select: { status: true, declarationSignedAt: true } });
  if (!courier) return NextResponse.json({ error: "الرقم ده مش متسجل كمندوب. كلّم الإدارة." }, { status: 404 });
  if (courier.status !== "active" || !courier.declarationSignedAt) return NextResponse.json({ error: "حسابك لسه مش مفعّل. كلّم الإدارة." }, { status: 403 });

  try {
    const result = await sendPhoneOtp(`+2${phone}`);
    if (result !== "pending") return NextResponse.json({ error: "مقدرناش نبعت الكود. جرّب تاني." }, { status: 502 });
  } catch {
    return NextResponse.json({ error: "مقدرناش نبعت الكود. جرّب تاني." }, { status: 503 });
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
