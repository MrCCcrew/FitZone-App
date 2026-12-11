import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import bcryptjs from "bcryptjs";
import { db } from "@/lib/db";
import { sendVerificationEmail } from "@/lib/email";
import { applySensitiveRateLimit, getClientIp } from "@/lib/rate-limit";
import { buildReferralIdentityHashes } from "@/lib/referral-identity";
import { evaluateReferralAntiAbuse, REFERRAL_DEVICE_USED_MESSAGE } from "@/lib/referral-anti-abuse";
import { deviceAlreadyRegistered, grantReferralSignupMilestone } from "@/lib/referral-rewards";
import { normalizeGuestPhone } from "@/lib/store-guest-verify";
import { isPhoneVerifiedByAnotherAccount } from "@/lib/phone-identity";
import { buildDeviceSignals, deviceHasCustomerAccount, recordUserDevice, DEVICE_HAS_ACCOUNT_CODE, DEVICE_HAS_ACCOUNT_MESSAGE, DEVICE_MISSING_MESSAGE } from "@/lib/device-guard";

type TurnstileSiteverifyResponse = {
  success: boolean;
  "error-codes"?: string[];
};

async function verifyTurnstileToken(
  token: string,
  remoteIp: string | null,
): Promise<boolean> {
  const secret =
    process.env.TURNSTILE_SECRET_KEY;

  if (!secret) return false;

  const body = new URLSearchParams();

  body.set("secret", secret);
  body.set("response", token);

  if (remoteIp) {
    body.set("remoteip", remoteIp);
  }

  try {
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },
        body: body.toString(),
        cache: "no-store",
      },
    );

    if (!response.ok) return false;

    const result =
      (await response.json()) as
        TurnstileSiteverifyResponse;

    return result.success === true;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const clientIp = getClientIp(req);
    const limit = await applySensitiveRateLimit(`register:${clientIp}`, 5, 10 * 60 * 1000);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "عدد محاولات التسجيل كبير جدًا. حاول مرة أخرى بعد قليل." },
        { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
      );
    }

    const { name, email, phone, password, referralCode, affiliateRef, partnerRef, agentRef, staffRef, trainerRef, nutritionRef, deviceId, deviceHardware, turnstileToken } = await req.json();

    const normalizedName = String(name ?? "").trim();
    const normalizedEmail = String(email ?? "").trim().toLowerCase();
    const normalizedPhone = String(phone ?? "").trim();
    const normalizedPassword = String(password ?? "");
    const userAgent = req.headers.get("user-agent");
    const registrationIdentity = buildReferralIdentityHashes({
      deviceId: deviceId ? String(deviceId) : null,
      ipAddress: clientIp,
      userAgent,
    });
    const deviceSignals = buildDeviceSignals({ deviceId, hardware: deviceHardware, ip: clientIp });

    if (!normalizedName || !normalizedEmail || !normalizedPassword) {
      return NextResponse.json(
        { error: "الاسم والبريد الإلكتروني وكلمة المرور مطلوبة." },
        { status: 400 },
      );
    }

    // A mobile number is mandatory for new accounts; it is confirmed by OTP after the first login.
    const registrationPhone = normalizeGuestPhone(normalizedPhone);
    if (!registrationPhone) {
      return NextResponse.json(
        { error: "اكتبي رقم موبايل مصري صحيح (مثال 01xxxxxxxxx). هيوصلك عليه كود تأكيد لتفعيل الحساب." },
        { status: 400 },
      );
    }

    if (normalizedName.split(/\s+/).length < 3) {
      return NextResponse.json(
        { error: "يجب إدخال ثلاثة أسماء على الأقل (الاسم الأول والأوسط والأخير)." },
        { status: 400 },
      );
    }

    const normalizedTurnstileToken =
      String(turnstileToken ?? "").trim();

    if (!normalizedTurnstileToken) {
      return NextResponse.json(
        {
          error:
            "يرجى إكمال التحقق الأمني قبل إنشاء الحساب.",
        },
        { status: 400 },
      );
    }

    const turnstileValid =
      await verifyTurnstileToken(
        normalizedTurnstileToken,
        clientIp,
      );

    if (!turnstileValid) {
      return NextResponse.json(
        {
          error:
            "تعذر إتمام التحقق الأمني. يرجى المحاولة مرة أخرى.",
        },
        { status: 403 },
      );
    }

    if (await isPhoneVerifiedByAnotherAccount(registrationPhone, null)) {
      return NextResponse.json(
        { error: "رقم الموبايل ده متسجل على حساب تاني. سجّلي دخول بيه أو استخدمي رقم تاني." },
        { status: 409 },
      );
    }

    const existing = await db.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      if (!existing.emailVerified) {
        const code = String(randomInt(100000, 1000000));
        const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);

        await db.verificationToken.deleteMany({ where: { identifier: normalizedEmail } });
        await db.verificationToken.create({
          data: { identifier: normalizedEmail, token: code, expires },
        });

        const emailSent = await sendVerificationEmail(normalizedEmail, existing.name ?? normalizedName, code);

        return NextResponse.json(
          {
            error: "هذا البريد مسجل بالفعل لكنه غير مفعل.",
            requiresVerification: true,
            email: normalizedEmail,
            emailSent,
          },
          { status: 409 },
        );
      }

      return NextResponse.json(
        { error: "هذا البريد الإلكتروني مسجل بالفعل." },
        { status: 409 },
      );
    }

    // One phone / computer = one customer account (any sign-up: e-mail or Google, with or without a referral link).
    if (!deviceSignals.idHash) {
      return NextResponse.json({ error: DEVICE_MISSING_MESSAGE, code: "DEVICE_MISSING" }, { status: 400 });
    }
    if (await deviceHasCustomerAccount(deviceSignals)) {
      return NextResponse.json({ error: DEVICE_HAS_ACCOUNT_MESSAGE, code: DEVICE_HAS_ACCOUNT_CODE }, { status: 409 });
    }

    const hashedPassword = await bcryptjs.hash(normalizedPassword, 12);
    const normalizedReferralCode = referralCode ? String(referralCode).trim().toUpperCase() : null;

    // Validate partner affiliate ref — store on user so commission fires even if they subscribe later
    const normalizedAffiliateRef = affiliateRef ? String(affiliateRef).trim().toUpperCase() : null;
    const normalizedPartnerRef = partnerRef ? String(partnerRef).trim().toUpperCase() : null;
    let pendingPartnerRef: string | null = null;
    const partnerToken = normalizedAffiliateRef ?? normalizedPartnerRef;
    if (partnerToken) {
      const al = await db.partnerAffiliateLink.findUnique({
        where: { token: partnerToken },
        select: { id: true, isActive: true },
      });
      if (al?.isActive) pendingPartnerRef = partnerToken;
    }

    // Validate sales agent referral code — store on user for later subscription attribution
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dbx = db as any;
    const normalizedAgentRef = agentRef ? String(agentRef).trim().toUpperCase() : null;
    let pendingAgentRef: string | null = null;
    if (normalizedAgentRef) {
      const ag = await dbx.salesAgent.findUnique({ where: { referralCode: normalizedAgentRef }, select: { id: true, isActive: true } });
      if (ag?.isActive) pendingAgentRef = normalizedAgentRef;
    }

    // Validate staff referral link token
    const normalizedStaffRef = staffRef ? String(staffRef).trim().toUpperCase() : null;
    let pendingStaffRef: string | null = null;
    if (normalizedStaffRef) {
      const sl = await dbx.staffReferralLink.findUnique({ where: { token: normalizedStaffRef }, select: { id: true, isActive: true } });
      if (sl?.isActive) pendingStaffRef = normalizedStaffRef;
    }

    // Validate trainer referral link token
    const normalizedTrainerRef = trainerRef ? String(trainerRef).trim().toUpperCase() : null;
    let pendingTrainerRef: string | null = null;
    if (normalizedTrainerRef) {
      const tl = await dbx.trainerReferralLink.findUnique({ where: { token: normalizedTrainerRef }, select: { id: true, isActive: true } });
      if (tl?.isActive) pendingTrainerRef = normalizedTrainerRef;
    }

    // Validate nutritionist referral link token
    const normalizedNutritionRef = nutritionRef ? String(nutritionRef).trim().toUpperCase() : null;
    let pendingNutritionRef: string | null = null;
    if (normalizedNutritionRef) {
      const nl = await dbx.nutritionReferralLink.findUnique({ where: { token: normalizedNutritionRef }, select: { id: true, isActive: true } });
      if (nl?.isActive) pendingNutritionRef = normalizedNutritionRef;
    }

    // Validate referral code before creating user
    let referralRecord: { id: string; userId: string } | null = null;
    let referralAntiAbuseDecision = evaluateReferralAntiAbuse({
      sameDevice: false,
      sameIp: false,
    });

    if (normalizedReferralCode) {
      const found = await db.referral.findUnique({
        where: { code: normalizedReferralCode },
        select: { id: true, userId: true },
      });
      // Silently ignore invalid codes — don't block registration
      if (found) {
        // Prevent self-referral: check if the code belongs to the same email
        const codeOwner = await db.user.findUnique({
          where: { id: found.userId },
          select: {
            email: true,
            referralDeviceHash: true,
            referralIpHash: true,
          },
        });
        if (codeOwner?.email?.toLowerCase() !== normalizedEmail) {
          const sameDevice =
            !!registrationIdentity.deviceHash &&
            !!codeOwner?.referralDeviceHash &&
            registrationIdentity.deviceHash === codeOwner.referralDeviceHash;

          const sameIp =
            !!registrationIdentity.ipHash &&
            !!codeOwner?.referralIpHash &&
            registrationIdentity.ipHash === codeOwner.referralIpHash;

          referralAntiAbuseDecision = evaluateReferralAntiAbuse({
            sameDevice,
            sameIp,
          });

          // A referral sign-up from a phone / computer that already has an account is refused.
          if (await deviceAlreadyRegistered(registrationIdentity.deviceHash)) {
            return NextResponse.json(
              { error: REFERRAL_DEVICE_USED_MESSAGE, code: "REFERRAL_DEVICE_USED" },
              { status: 409 },
            );
          }

          referralRecord = found;
        }
      }
    }


    const user = await db.$transaction(async (tx) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const txUser = (tx.user as any);
      const createdUser = await txUser.create({
        data: {
          name: normalizedName,
          email: normalizedEmail,
          phone: registrationPhone,
          password: hashedPassword,
          role: "member",
          referralDeviceHash: registrationIdentity.deviceHash,
          referralIpHash: registrationIdentity.ipHash,
          referralUserAgentHash: registrationIdentity.userAgentHash,
          pendingPartnerRef: pendingPartnerRef || null,
          pendingAgentRef: pendingAgentRef || null,
          pendingStaffRef: pendingStaffRef || null,
          pendingTrainerRef: pendingTrainerRef || null,
          pendingNutritionRef: pendingNutritionRef || null,
        },
      });

      await tx.wallet.create({ data: { userId: createdUser.id, balance: 0 } });
      await tx.rewardPoints.create({ data: { userId: createdUser.id, points: 0, tier: "bronze" } });
      await tx.referral.create({
        data: { userId: createdUser.id, code: `FZ-${createdUser.id.slice(-6).toUpperCase()}` },
      });

      // Record referral usage — reward is NEVER given at registration, always held until subscription/purchase
      if (referralRecord) {
        const alreadyReferred = await tx.referralUsage.findUnique({
          where: { referredUserId: createdUser.id },
        });
        if (alreadyReferred) referralRecord = null;
      }
      if (referralRecord) {
        // Track the referral — hold reward until the referred user subscribes or purchases
        await tx.referral.update({
          where: { id: referralRecord.id },
          data: { referredCount: { increment: 1 } },
        });

        await tx.referralUsage.create({
          data: {
            referralId: referralRecord.id,
            referredUserId: createdUser.id,
            rewardGiven: false,
            rewardType: null,
            rewardValue: null,
            antiAbuseRewardEligible: referralAntiAbuseDecision.rewardEligible,
            antiAbuseRiskReasons: JSON.stringify(referralAntiAbuseDecision.riskReasons),
            antiAbuseEvaluatedAt: new Date(),
          },
        });

      }

      return createdUser;
    });

    await recordUserDevice(user.id, deviceSignals);

    // 3 sign-ups through her link → her one-time referral bonus (idempotent).
    if (referralRecord) {
      await grantReferralSignupMilestone(referralRecord.id).catch((e) => console.error("[REFERRAL_SIGNUP_BONUS]", e));
    }

    const code = String(randomInt(100000, 1000000));
    const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db.verificationToken.deleteMany({ where: { identifier: normalizedEmail } });
    await db.verificationToken.create({
      data: { identifier: normalizedEmail, token: code, expires },
    });

    const emailSent = await sendVerificationEmail(normalizedEmail, normalizedName, code);

    try {
      await db.notification.create({
        data: {
          userId: user.id,
          title: "مرحبًا بك في FitZone",
          body: "تم إنشاء حسابك بنجاح. أدخل رمز التفعيل المرسل إلى بريدك الإلكتروني لإكمال التفعيل.",
          type: "success",
        },
      });
    } catch (notificationError) {
      console.error("[REGISTER_NOTIFICATION]", notificationError);
    }

    const response = NextResponse.json({
      success: true,
      requiresVerification: true,
      email: normalizedEmail,
      emailSent,
    });

    return response;
  } catch (error) {
    console.error("[REGISTER]", error);
    return NextResponse.json({ error: "حدث خطأ في الخادم." }, { status: 500 });
  }
}
