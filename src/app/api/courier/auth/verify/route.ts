import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { checkPhoneOtp } from "@/lib/phone-otp";
import { applySensitiveRateLimit, getClientIp } from "@/lib/rate-limit";
import { normalizeCourierPhone } from "@/lib/store-cycle/couriers";
import { COURIER_COOKIE, courierCookieOptions, createCourierToken } from "@/lib/courier-session";

export const dynamic = "force-dynamic";

/** Courier app sign-in, step 2: check the code and keep him signed in on this phone (30 days). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { phone?: unknown; code?: unknown } | null;
  const phone = normalizeCourierPhone(body?.phone);
  const code = typeof body?.code === "string" ? body.code.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim() : "";
  if (!phone || !/^\d{4,10}$/.test(code)) return NextResponse.json({ error: "اكتب الكود اللي وصلك." }, { status: 400 });

  const ip = getClientIp(req);
  const phoneKey = createHash("sha256").update(phone).digest("hex");
  const [perPhone, perIp] = await Promise.all([
    applySensitiveRateLimit(`courier-otp-check-phone:${phoneKey}`, 5, 10 * 60 * 1000),
    applySensitiveRateLimit(`courier-otp-check-ip:${ip}`, 20, 60 * 60 * 1000),
  ]);
  if (perPhone.source !== "redis" || perIp.source !== "redis") return NextResponse.json({ error: "الخدمة مش متاحة دلوقتي." }, { status: 503 });
  if (!perPhone.ok || !perIp.ok) return NextResponse.json({ error: "محاولات كتير. استنى شوية." }, { status: 429 });

  const courier = await db.courier.findUnique({ where: { phone } });
  if (!courier || courier.status !== "active" || !courier.declarationSignedAt) return NextResponse.json({ error: "حسابك مش مفعّل." }, { status: 403 });

  let status: string;
  try {
    status = await checkPhoneOtp(`+2${phone}`, code);
  } catch {
    return NextResponse.json({ error: "الخدمة مش متاحة دلوقتي." }, { status: 503 });
  }
  if (status !== "approved") return NextResponse.json({ error: "الكود غلط أو خلص وقته." }, { status: 400 });

  const res = NextResponse.json({ ok: true, name: courier.name }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set({ name: COURIER_COOKIE, value: createCourierToken(courier.id, courier.sessionVersion), ...courierCookieOptions });
  return res;
}
