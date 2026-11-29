"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * 2027 profile journey: one guided card that takes the member through
 * her details → phone verification (OTP) → email → inviting a friend,
 * with a progress ring and the FitZonas reward at the end.
 * Uses the existing APIs only: /api/me/profile, /api/me/phone-verification/*,
 * /api/auth/resend-verification and /api/me/onboarding.
 */

type Lang = "ar" | "en";

export type JourneyUser = {
  name: string;
  email: string;
  phone: string;
  gender: string;
  birthDate: string;
  governorate: string;
  emailVerified: string | null;
};

export type JourneyOnboarding = {
  profileComplete: boolean;
  emailVerified: boolean;
  hasReferral: boolean;
  hasPendingReferral: boolean;
  profileRewardClaimed: boolean;
  emailRewardClaimed: boolean;
  profilePoints: number;
  emailPoints: number;
};

type StepKey = "details" | "phone" | "email" | "invite";

const GOVERNORATES = [
  "القاهرة", "الجيزة", "الإسكندرية", "الدقهلية", "البحر الأحمر", "البحيرة", "الفيوم",
  "الغربية", "الإسماعيلية", "المنوفية", "المنيا", "القليوبية", "الوادي الجديد", "السويس",
  "أسوان", "أسيوط", "بني سويف", "بور سعيد", "دمياط", "جنوب سيناء", "كفر الشيخ",
  "مطروح", "الأقصر", "قنا", "شمال سيناء", "الشرقية", "سوهاج",
];

function otpError(code: unknown, t: (a: string, e: string) => string) {
  switch (code) {
    case "INVALID_EGYPTIAN_MOBILE_NUMBER":
      return t("اكتبي رقم موبايل مصري صحيح (01xxxxxxxxx).", "Enter a valid Egyptian mobile number (01xxxxxxxxx).");
    case "OTP_NOT_APPROVED":
      return t("الكود مش صحيح أو خلصت مدته.", "The code is wrong or has expired.");
    case "OTP_RATE_LIMITED":
      return t("محاولات كتير. استني شوية وجربي تاني.", "Too many attempts. Please wait and try again.");
    case "PHONE_CHALLENGE_INVALID":
    case "PHONE_CHALLENGE_REPLAYED":
      return t("المحاولة خلصت، ابعتي كود جديد.", "This attempt expired, send a new code.");
    case "OTP_RATE_LIMIT_UNAVAILABLE":
    case "OTP_SEND_NOT_PENDING":
    case "PHONE_VERIFICATION_SEND_FAILED":
      return t("خدمة الرسائل مش متاحة دلوقتي، جربي بعد شوية.", "The SMS service is unavailable right now, try again shortly.");
    default:
      return t("حصلت مشكلة، جربي تاني.", "Something went wrong, please try again.");
  }
}

function ProgressRing({ value }: { value: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  return (
    <svg className="fz-pj-ring" viewBox="0 0 110 110" aria-hidden="true">
      <circle cx="55" cy="55" r={r} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="10" />
      <circle
        cx="55"
        cy="55"
        r={r}
        fill="none"
        stroke="url(#fzPjGrad)"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value / 100)}
        transform="rotate(-90 55 55)"
        style={{ transition: "stroke-dashoffset .9s cubic-bezier(.2,.8,.2,1)" }}
      />
      <defs>
        <linearGradient id="fzPjGrad" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stopColor="#FFD1E3" />
          <stop offset="100%" stopColor="#FF2D87" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export default function ProfileJourney({
  lang,
  user,
  onboarding,
  referralCode,
  onRewardClaimed,
}: {
  lang: Lang;
  user: JourneyUser;
  onboarding: JourneyOnboarding;
  referralCode: string | null;
  onRewardClaimed: (msg: string) => void;
}) {
  const t = useCallback((ar: string, en: string) => (lang === "ar" ? ar : en), [lang]);

  // ── details ──
  const [details, setDetails] = useState({
    gender: user.gender || "",
    birthDate: user.birthDate ? user.birthDate.slice(0, 10) : "",
    governorate: user.governorate || "",
  });
  const [detailsSaved, setDetailsSaved] = useState(Boolean(user.gender && user.birthDate && user.governorate));
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState("");

  // ── phone ──
  const [phoneVerified, setPhoneVerified] = useState<boolean | null>(null);
  const [phone, setPhone] = useState(user.phone || "");
  const [challenge, setChallenge] = useState("");
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneError, setPhoneError] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const boxes = useRef<Array<HTMLInputElement | null>>([]);

  // ── email ──
  const [emailSent, setEmailSent] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState("");

  // ── reward / invite ──
  const [claiming, setClaiming] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/me/phone-verification/status", { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { phoneVerified?: boolean } | null) => {
        if (alive) setPhoneVerified(Boolean(d?.phoneVerified));
      })
      .catch(() => alive && setPhoneVerified(false));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [resendIn]);

  const emailDone = onboarding.emailVerified;
  const phoneDone = phoneVerified === true;
  const inviteDone = onboarding.hasReferral;
  const steps: { key: StepKey; icon: string; title: string; done: boolean; reward?: string }[] = [
    { key: "details", icon: "🪪", title: t("بياناتك", "Your details"), done: detailsSaved },
    { key: "phone", icon: "📱", title: t("تأكيد الموبايل", "Verify phone"), done: phoneDone },
    { key: "email", icon: "✉️", title: t("تفعيل الإيميل", "Verify email"), done: emailDone, reward: `${onboarding.emailPoints}` },
    { key: "invite", icon: "🤝", title: t("اعزمي صاحبة", "Invite a friend"), done: inviteDone },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const progress = Math.round((doneCount / steps.length) * 100);
  const firstOpen = steps.find((s) => !s.done)?.key ?? "invite";
  const [active, setActive] = useState<StepKey | null>(null);
  const current = active ?? firstOpen;

  const profileReady = detailsSaved && phoneDone;
  const canClaimProfile = (onboarding.profileComplete || profileReady) && !onboarding.profileRewardClaimed;
  const canClaimEmail = emailDone && !onboarding.emailRewardClaimed;
  const remainingPoints =
    (onboarding.profileRewardClaimed ? 0 : onboarding.profilePoints) + (onboarding.emailRewardClaimed ? 0 : onboarding.emailPoints);

  const saveDetails = async () => {
    if (!details.gender || !details.birthDate || !details.governorate) {
      setDetailsError(t("كمّلي الثلاث خانات.", "Please fill in all three fields."));
      return;
    }
    setSavingDetails(true);
    setDetailsError("");
    try {
      const res = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(details),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setDetailsError(typeof d.error === "string" ? d.error : t("ماقدرناش نحفظ، جربي تاني.", "Could not save, try again."));
        return;
      }
      setDetailsSaved(true);
      setActive(phoneDone ? null : "phone");
    } catch {
      setDetailsError(t("تأكدي من الإنترنت وجربي تاني.", "Check your connection and try again."));
    } finally {
      setSavingDetails(false);
    }
  };

  const sendCode = async () => {
    if (phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError("");
    try {
      const res = await fetch("/api/me/phone-verification/send", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const d = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) {
        setPhoneError(otpError(d.error, t));
        return;
      }
      if (d.alreadyVerified) {
        setPhoneVerified(true);
        return;
      }
      if (typeof d.challenge !== "string" || !d.challenge) {
        setPhoneError(otpError(null, t));
        return;
      }
      setChallenge(d.challenge);
      setDigits(["", "", "", "", "", ""]);
      setResendIn(60);
      window.setTimeout(() => boxes.current[0]?.focus(), 50);
    } catch {
      setPhoneError(t("تأكدي من الإنترنت وجربي تاني.", "Check your connection and try again."));
    } finally {
      setPhoneBusy(false);
    }
  };

  const checkCode = async (code: string) => {
    if (phoneBusy || code.length !== 6) return;
    setPhoneBusy(true);
    setPhoneError("");
    try {
      const res = await fetch("/api/me/phone-verification/check", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code, challenge }),
      });
      const d = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) {
        setPhoneError(otpError(d.error, t));
        setDigits(["", "", "", "", "", ""]);
        window.setTimeout(() => boxes.current[0]?.focus(), 50);
        return;
      }
      setPhoneVerified(true);
      setChallenge("");
      setActive(null);
    } catch {
      setPhoneError(t("تأكدي من الإنترنت وجربي تاني.", "Check your connection and try again."));
    } finally {
      setPhoneBusy(false);
    }
  };

  const setDigit = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (clean.length > 1) {
      // pasted the whole code
      const next = clean.slice(0, 6).split("");
      while (next.length < 6) next.push("");
      setDigits(next);
      const code = next.join("");
      if (code.length === 6) void checkCode(code);
      else boxes.current[Math.min(clean.length, 5)]?.focus();
      return;
    }
    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    if (clean && index < 5) boxes.current[index + 1]?.focus();
    const code = next.join("");
    if (code.length === 6) void checkCode(code);
  };

  const sendEmail = async () => {
    setEmailBusy(true);
    setEmailError("");
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setEmailError(typeof d.error === "string" ? d.error : t("ماقدرناش نبعت الكود.", "Could not send the code."));
        return;
      }
      setEmailSent(true);
    } catch {
      setEmailError(t("تأكدي من الإنترنت وجربي تاني.", "Check your connection and try again."));
    } finally {
      setEmailBusy(false);
    }
  };

  const claim = async (reward: "profile_complete" | "email_verified") => {
    setClaiming(reward);
    try {
      const res = await fetch("/api/me/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reward }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        const pts = json.points as number;
        onRewardClaimed(
          reward === "profile_complete"
            ? t(`حصلتِ على ${pts} فيتزونة لإكمال ملفك! 🎊`, `You earned ${pts} FitZonas for completing your profile! 🎊`)
            : t(`حصلتِ على ${pts} فيتزونة لتفعيل إيميلك! ✉️`, `You earned ${pts} FitZonas for verifying your email! ✉️`),
        );
        window.setTimeout(() => window.location.reload(), 1800);
      }
    } finally {
      setClaiming(null);
    }
  };

  const copy = (what: "code" | "link") => {
    if (!referralCode) return;
    const text = what === "code" ? referralCode : `${window.location.origin}/register?ref=${referralCode}`;
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2000);
    });
  };

  const firstName = useMemo(() => user.name.split(" ")[0] || user.name, [user.name]);
  const allDone = doneCount === steps.length;

  return (
    <section className="fz-pj" aria-label={t("اكتمال الملف الشخصي", "Profile completion")}>
      <div className="fz-pj-top">
        <div className="fz-pj-ringwrap">
          <ProgressRing value={progress} />
          <div className="fz-pj-ringval">
            <b>{progress}%</b>
            <small>{t("مكتمل", "done")}</small>
          </div>
        </div>
        <div className="fz-pj-copy">
          <span className="fz-pj-kicker">{t("رحلة ملفك", "Your profile journey")}</span>
          <h2>
            {allDone
              ? t(`ملفك كامل يا ${firstName} 🌟`, `Your profile is complete, ${firstName} 🌟`)
              : t(`كمّلي ملفك يا ${firstName}`, `Finish your profile, ${firstName}`)}
          </h2>
          <p>
            {remainingPoints > 0
              ? t(
                  `${doneCount} من ${steps.length} خطوات — فاضلك ${remainingPoints} فيتزونة هدية.`,
                  `${doneCount} of ${steps.length} steps — ${remainingPoints} FitZonas waiting for you.`,
                )
              : t("كل المكافآت اتحصّلت. شكرًا إنك معانا 💖", "All rewards collected. Thanks for being with us 💖")}
          </p>
        </div>
        {(canClaimProfile || canClaimEmail) && (
          <button
            type="button"
            className="fz-pj-claim"
            disabled={claiming !== null}
            onClick={() => void claim(canClaimProfile ? "profile_complete" : "email_verified")}
          >
            🎁{" "}
            {claiming
              ? "…"
              : t(
                  `خدي ${canClaimProfile ? onboarding.profilePoints : onboarding.emailPoints} فيتزونة`,
                  `Claim ${canClaimProfile ? onboarding.profilePoints : onboarding.emailPoints} FitZonas`,
                )}
          </button>
        )}
      </div>

      <ol className="fz-pj-steps">
        {steps.map((s, i) => (
          <li key={s.key}>
            <button
              type="button"
              className={`fz-pj-step${s.done ? " is-done" : ""}${current === s.key ? " is-on" : ""}`}
              onClick={() => setActive(s.key)}
            >
              <span className="fz-pj-step-dot">{s.done ? "✓" : s.icon}</span>
              <span className="fz-pj-step-txt">
                <small>{t(`خطوة ${i + 1}`, `Step ${i + 1}`)}</small>
                <b>{s.title}</b>
              </span>
            </button>
          </li>
        ))}
      </ol>

      <div className="fz-pj-panel" key={current}>
        {current === "details" && (
          <div>
            <h3>{t("عرّفينا بيكِ أكتر", "Tell us a little about you")}</h3>
            <p className="fz-pj-hint">{t("بنستخدمها عشان نرشّحلك الكلاسات والعروض المناسبة ليكِ.", "We use these to suggest the right classes and offers for you.")}</p>
            <div className="fz-pj-grid">
              <label>
                <span>{t("الحالة الاجتماعية", "Marital status")}</span>
                <select value={details.gender} onChange={(e) => setDetails({ ...details, gender: e.target.value })}>
                  <option value="">{t("اختاري", "Select")}</option>
                  <option value="single_graduated">{t("آنسة وخلصت دراسة", "Single (graduated)")}</option>
                  <option value="student">{t("طالبة", "Student")}</option>
                  <option value="married_new">{t("متزوجة جديد", "Newly married")}</option>
                  <option value="married_with_kids">{t("متزوجة وعندي أطفال", "Married with kids")}</option>
                </select>
              </label>
              <label>
                <span>{t("تاريخ الميلاد", "Date of birth")}</span>
                <input
                  type="date"
                  dir="ltr"
                  value={details.birthDate}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setDetails({ ...details, birthDate: e.target.value })}
                />
              </label>
              <label>
                <span>{t("المحافظة", "Governorate")}</span>
                <select value={details.governorate} onChange={(e) => setDetails({ ...details, governorate: e.target.value })}>
                  <option value="">{t("اختاري المحافظة", "Select governorate")}</option>
                  {GOVERNORATES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </label>
            </div>
            {detailsError ? <p className="fz-pj-err" role="alert">{detailsError}</p> : null}
            <button type="button" className="fz-pj-btn" disabled={savingDetails} onClick={() => void saveDetails()}>
              {savingDetails ? t("جارٍ الحفظ…", "Saving…") : detailsSaved ? t("تحديث البيانات", "Update details") : t("حفظ والخطوة الجاية ←", "Save & continue →")}
            </button>
          </div>
        )}

        {current === "phone" && (
          <div>
            <h3>{phoneDone ? t("رقمك متأكد ✅", "Your number is verified ✅") : t("أكدي رقم موبايلك", "Verify your mobile number")}</h3>
            <p className="fz-pj-hint">
              {phoneDone
                ? t("هنكلمك عليه في الحجوزات والعروض بس.", "We'll only contact you about bookings and offers.")
                : t("هيوصلك كود من 6 أرقام في رسالة. الرقم بيحمي حسابك وبيوصلك التنبيهات المهمة.", "You'll get a 6-digit code by SMS. It protects your account and brings you important alerts.")}
            </p>
            {!phoneDone && !challenge && (
              <div className="fz-pj-phone">
                <span className="fz-pj-cc" dir="ltr">🇪🇬 +20</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  dir="ltr"
                  placeholder="01xxxxxxxxx"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, "").slice(0, 14))}
                />
                <button type="button" className="fz-pj-btn" disabled={phoneBusy || phone.length < 11} onClick={() => void sendCode()}>
                  {phoneBusy ? t("جارٍ الإرسال…", "Sending…") : t("ابعتي الكود", "Send code")}
                </button>
              </div>
            )}
            {!phoneDone && challenge && (
              <div className="fz-pj-otp">
                <p className="fz-pj-sent">
                  {t("بعتنا الكود على", "We sent the code to")} <b dir="ltr">{phone}</b>
                  <button type="button" onClick={() => { setChallenge(""); setPhoneError(""); }}>
                    {t("تغيير الرقم", "Change number")}
                  </button>
                </p>
                <div className="fz-pj-boxes" dir="ltr">
                  {digits.map((d, i) => (
                    <input
                      key={i}
                      ref={(el) => {
                        boxes.current[i] = el;
                      }}
                      value={d}
                      inputMode="numeric"
                      autoComplete={i === 0 ? "one-time-code" : "off"}
                      maxLength={i === 0 ? 6 : 1}
                      aria-label={t(`الرقم ${i + 1}`, `Digit ${i + 1}`)}
                      onChange={(e) => setDigit(i, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Backspace" && !digits[i] && i > 0) boxes.current[i - 1]?.focus();
                      }}
                      disabled={phoneBusy}
                    />
                  ))}
                </div>
                <div className="fz-pj-resend">
                  {resendIn > 0 ? (
                    <span>{t(`ممكن تطلبي كود جديد بعد ${resendIn} ثانية`, `Resend available in ${resendIn}s`)}</span>
                  ) : (
                    <button type="button" onClick={() => void sendCode()} disabled={phoneBusy}>
                      {t("ابعتيلي كود جديد", "Send a new code")}
                    </button>
                  )}
                </div>
              </div>
            )}
            {phoneError ? <p className="fz-pj-err" role="alert">{phoneError}</p> : null}
          </div>
        )}

        {current === "email" && (
          <div>
            <h3>{emailDone ? t("إيميلك متفعّل ✅", "Your email is verified ✅") : t("فعّلي إيميلك", "Verify your email")}</h3>
            <p className="fz-pj-hint">
              {t("الإيميل بيرجّعلك حسابك لو نسيتي كلمة السر وبيوصلك الفواتير.", "Your email recovers your account and receives your receipts.")}{" "}
              <b dir="ltr">{user.email}</b>
            </p>
            {!emailDone && (
              <div className="fz-pj-row">
                <button type="button" className="fz-pj-btn" disabled={emailBusy} onClick={() => void sendEmail()}>
                  {emailBusy ? t("جارٍ الإرسال…", "Sending…") : emailSent ? t("ابعتي تاني", "Send again") : t("ابعتيلي كود التفعيل", "Send me the code")}
                </button>
                <a className="fz-pj-link" href={`/verify-email?email=${encodeURIComponent(user.email)}`}>
                  {t("عندي الكود ←", "I have the code →")}
                </a>
              </div>
            )}
            {emailSent ? <p className="fz-pj-ok">{t("بعتنا الكود، بصّي على الإيميل (وعلى الـ Spam).", "Code sent — check your inbox (and spam).")}</p> : null}
            {emailError ? <p className="fz-pj-err" role="alert">{emailError}</p> : null}
          </div>
        )}

        {current === "invite" && (
          <div>
            <h3>{t("اعزمي صاحبتك واكسبي", "Invite a friend and earn")}</h3>
            <p className="fz-pj-hint">
              {onboarding.hasPendingReferral && !onboarding.hasReferral
                ? t("صاحبتك سجّلت ✨ المكافأة بتتفعّل أول ما تشترك.", "Your friend registered ✨ the reward activates when she subscribes.")
                : t("لما صاحبتك تشترك بكودك، بتاخدي مكافأة مالية في محفظتك.", "When your friend subscribes with your code, you get a cash reward in your wallet.")}
            </p>
            {referralCode ? (
              <div className="fz-pj-ref">
                <div className="fz-pj-code" dir="ltr">{referralCode}</div>
                <button type="button" className="fz-pj-btn is-soft" onClick={() => copy("code")}>
                  {copied === "code" ? t("✅ اتنسخ", "✅ Copied") : t("📋 انسخي الكود", "📋 Copy code")}
                </button>
                <button type="button" className="fz-pj-btn is-soft" onClick={() => copy("link")}>
                  {copied === "link" ? t("✅ اتنسخ", "✅ Copied") : t("🔗 انسخي اللينك", "🔗 Copy link")}
                </button>
                <a
                  className="fz-pj-btn is-wa"
                  target="_blank"
                  rel="noreferrer"
                  href={`https://wa.me/?text=${encodeURIComponent(
                    t(
                      `تعالي نتمرن سوا في FIT ZONE 💪 سجّلي بكودي ${referralCode}: `,
                      `Let's train together at FIT ZONE 💪 Sign up with my code ${referralCode}: `,
                    ) + (typeof window !== "undefined" ? `${window.location.origin}/register?ref=${referralCode}` : ""),
                  )}`}
                >
                  {t("واتساب", "WhatsApp")}
                </a>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
