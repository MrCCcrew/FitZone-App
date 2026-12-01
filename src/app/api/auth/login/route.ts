import { NextResponse } from "next/server";
import bcryptjs from "bcryptjs";
import { APP_SESSION_COOKIE, createAppSessionToken, getAppSessionCookieOptions } from "@/lib/app-session";
import { applySensitiveRateLimit, getClientIp } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { phoneVariants } from "@/lib/phone-identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const clientIp = getClientIp(req);
    const limit = await applySensitiveRateLimit(`app-login:${clientIp}`, 8, 5 * 60 * 1000);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "عدد محاولات تسجيل الدخول كبير جدًا. حاولي مرة أخرى بعد قليل." },
        { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
      );
    }

    const body = await req.json();
    // One field accepts the email or the verified mobile number; no OTP is sent at login.
    const identifier = String(body?.identifier ?? body?.email ?? "").trim();
    const normalizedPassword = String(body?.password ?? "");

    if (!identifier || !normalizedPassword) {
      return NextResponse.json(
        { error: "اكتبي البريد الإلكتروني أو رقم الموبايل وكلمة المرور." },
        { status: 400 },
      );
    }

    const userSelect = {
      id: true,
      name: true,
      email: true,
      password: true,
      role: true,
      emailVerified: true,
      isActive: true,
      pendingApproval: true,
    } as const;

    const byPhone = !identifier.includes("@");
    const normalizedEmail = byPhone ? "" : identifier.toLowerCase();
    let user: { id: string; name: string | null; email: string | null; password: string | null; role: string; emailVerified: Date | null; isActive: boolean | null; pendingApproval: boolean | null } | null = null;

    if (byPhone) {
      const variants = phoneVariants(identifier);
      if (variants.length === 0) {
        return NextResponse.json(
          { error: "اكتبي بريد إلكتروني صحيح أو رقم موبايل مصري صحيح (01xxxxxxxxx)." },
          { status: 400 },
        );
      }
      const matches = await db.user.findMany({
        where: { verifiedPhone: { in: variants }, phoneVerifiedAt: { not: null }, role: "member" },
        select: userSelect,
        take: 2,
      });
      if (matches.length > 1) {
        return NextResponse.json(
          { error: "الرقم ده مربوط بأكتر من حساب. سجّلي دخول بالبريد الإلكتروني." },
          { status: 409 },
        );
      }
      if (matches.length === 0) {
        return NextResponse.json(
          { error: "رقم الموبايل ده مش متسجل أو لسه ما اتأكدش. سجّلي دخول بالبريد الإلكتروني." },
          { status: 401 },
        );
      }
      user = matches[0];
    } else {
      user = await db.user.findUnique({
        where: { email: normalizedEmail },
        select: userSelect,
      });
    }

    if (!user) {
      return NextResponse.json(
        { error: "هذا البريد الإلكتروني غير مسجل لدينا." },
        { status: 401 },
      );
    }

    // Admin/staff/partner/trainer accounts must use the admin login page
    if (user.role !== "member") {
      return NextResponse.json(
        { error: "ليس لديك حساب عميل. يرجى تسجيل الدخول من بوابة الإدارة." },
        { status: 401 },
      );
    }

    if (user.pendingApproval) {
      return NextResponse.json(
        { error: "حسابك قيد المراجعة، في انتظار موافقة الإدارة. سيتم إشعارك عند التفعيل." },
        { status: 403 },
      );
    }

    if (user.isActive === false) {
      return NextResponse.json(
        { error: "هذا الحساب موقوف. تواصلي مع الإدارة." },
        { status: 401 },
      );
    }

    if (!user.password) {
      return NextResponse.json(
        { error: "هذا الحساب مسجل عبر Google أو Apple — يرجى تسجيل الدخول بنفس الطريقة." },
        { status: 401 },
      );
    }

    const valid = user.password.startsWith("$2") && (await bcryptjs.compare(normalizedPassword, user.password));
    if (!valid) {
      return NextResponse.json(
        { error: "كلمة المرور غير صحيحة." },
        { status: 401 },
      );
    }

    if (!user.emailVerified) {
      return NextResponse.json(
        {
          error: "يجب تفعيل البريد الإلكتروني أولًا.",
          requiresVerification: true,
          email: user.email ?? normalizedEmail,
        },
        { status: 403 },
      );
    }

    const token = createAppSessionToken({
      id: user.id,
      email: user.email ?? normalizedEmail,
      name: user.name ?? "عضو FitZone",
      role: user.role as "member" | "admin" | "staff" | "trainer" | "accountant",
    });

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });

    response.cookies.set(APP_SESSION_COOKIE, token, getAppSessionCookieOptions());
    return response;
  } catch (error) {
    console.error("[APP_LOGIN]", error);
    return NextResponse.json({ error: "حدث خطأ في الخادم." }, { status: 500 });
  }
}
