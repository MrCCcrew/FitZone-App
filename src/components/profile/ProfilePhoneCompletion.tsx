"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

type ProfileStatus = {
  phoneVerified: boolean;
  profileComplete: boolean;
  hasPhone: boolean;
  eligible?: boolean;
  /** New account: the site stays locked until the mobile is verified. */
  required?: boolean;
  phone?: string | null;
};

type Step = "phone" | "code" | "success";

function messageForError(error: unknown): string {
  switch (error) {
    case "INVALID_EGYPTIAN_MOBILE_NUMBER":
      return "أدخلي رقم موبايل مصري صحيح.";
    case "OTP_NOT_APPROVED":
      return "رمز التحقق غير صحيح أو انتهت صلاحيته.";
    case "OTP_RATE_LIMITED":
      return "تم تجاوز عدد المحاولات. حاولي لاحقًا.";
    case "PHONE_CHALLENGE_INVALID":
    case "PHONE_CHALLENGE_REPLAYED":
      return "انتهت محاولة التحقق. أرسلي رمزًا جديدًا.";
    case "OTP_RATE_LIMIT_UNAVAILABLE":
      return "خدمة التحقق غير متاحة مؤقتًا.";
    case "PHONE_IN_USE":
      return "الرقم ده متسجل على حساب تاني. استخدمي رقم تاني أو سجّلي دخول بالحساب التاني.";
    default:
      return "تعذر إتمام العملية الآن. حاولي مرة أخرى.";
  }
}

export default function ProfilePhoneCompletion() {
  const pathname = usePathname();
  const router = useRouter();

  const [status, setStatus] = useState<ProfileStatus | null>(null);
  const [userOpen, setOpen] = useState(false);
  const [phoneEdited, setPhoneEdited] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [successComplete, setSuccessComplete] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const response = await fetch(
        "/api/me/phone-verification/status",
        { cache: "no-store", credentials: "same-origin" }
      );

      if (!response.ok) {
        setStatus(null);
        return;
      }

      const data = await response.json() as ProfileStatus;
      setStatus(data);
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus, pathname]);

  const mustVerify = status?.eligible === true && status.required === true && !status.phoneVerified;
  // A new account is locked behind the activation box on every customer page.
  const staffScreen = Boolean(pathname?.startsWith("/admin") || pathname?.startsWith("/storefitzone"));
  const open = userOpen || (mustVerify && !staffScreen);

  const signupPhone = status?.phone ?? "";
  const phoneValue = phoneEdited ? phone : phone || signupPhone;

  useEffect(() => {
    if (!open) return;

    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !mustVerify) setOpen(false);
    }

    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [open, mustVerify]);

  useEffect(() => {
    const openFromProfile = () => {
      if (status?.eligible !== true) return;
      setError("");
      setCode("");
      setChallenge("");
      setStep("phone");
      setChallenge("");
      setOpen(true);
    };

    window.addEventListener("fitzone:verify-profile-phone", openFromProfile);
    return () => {
      window.removeEventListener("fitzone:verify-profile-phone", openFromProfile);
    };
  }, [status]);

  async function submit(endpoint: "send" | "check") {
    if (busy) return;
    setBusy(true);
    setError("");

    try {
      const response = await fetch(
        `/api/me/phone-verification/${endpoint}`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            endpoint === "send" ? { phone: phoneValue } : { phone: phoneValue, code, challenge }
          ),
        }
      );

      const data = await response.json().catch(
        () => ({} as Record<string, unknown>)
      );

      if (!response.ok) {
        setError(messageForError(data.error));
        return;
      }

      if (endpoint === "send" && !data.alreadyVerified) {
        if (typeof data.challenge !== "string" || !data.challenge) {
          setError("تعذر بدء التحقق. حاولي مرة أخرى.");
          return;
        }
        setChallenge(data.challenge);
        setStep("code");
        return;
      }

      if (endpoint === "send" && data.alreadyVerified) {
        const statusResponse = await fetch(
          "/api/me/phone-verification/status",
          { cache: "no-store", credentials: "same-origin" }
        );

        if (!statusResponse.ok) {
          setError("تعذر تحديث حالة الملف. حاولي مرة أخرى.");
          return;
        }

        const latest = await statusResponse.json() as ProfileStatus;

        if (!latest.phoneVerified || latest.eligible !== true) {
          setError("لم نتمكن من تأكيد توثيق الرقم.");
          return;
        }

        setSuccessComplete(Boolean(latest.profileComplete));
        setStatus(latest);
        setStep("success");
        setChallenge("");
        setCode("");
        router.refresh();
        return;
      }

      setSuccessComplete(Boolean(data.profileComplete));
      setStep("success");
      setChallenge("");
      setCode("");
      setStatus({
        phoneVerified: true,
        profileComplete: Boolean(data.profileComplete),
        hasPhone: true,
        eligible: true,
      });

      router.refresh();
    } catch {
      setError("تعذر الاتصال بالخدمة. تحققي من الإنترنت وحاولي مجددًا.");
    } finally {
      setBusy(false);
    }
  }

  if (!status || status.eligible !== true) return null;
  if (status.phoneVerified && !open) return null;
  // The account page has its own phone step in the profile journey; staff screens need no reminder.
  if ((pathname?.startsWith("/account") || pathname?.startsWith("/admin")) && !open) return null;
  if (staffScreen) return null;

  const showReminder =
    !status.phoneVerified && !dismissed && !open;

  return (
    <>
      {showReminder && (
        <div
          dir="rtl"
          className="fixed left-1/2 top-1/2 z-[80] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-[#efc2d6] bg-white p-4 text-[#2b0f1e] shadow-[0_24px_60px_rgba(122,16,72,0.25)] sm:bottom-5 sm:left-auto sm:right-6 sm:top-auto sm:w-[390px] sm:translate-x-0 sm:translate-y-0"
          role="status"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#ffe4ef] text-2xl">
              ♡
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold">خلّي حسابك مكتمل وآمن</p>
              <p className="mt-1 text-xs leading-6 text-[#6e4a5c]">
                وثّقي رقم موبايلك بخطوة بسيطة علشان نكمّل بياناتك.
              </p>
              <button
                type="button"
                onClick={() => {
                  setStep("phone");
                  setChallenge("");
                  setError("");
                  setOpen(true);
                }}
                className="mt-3 rounded-full bg-gradient-to-r from-[#e0156f] to-[#ff2d87] px-5 py-2 text-sm font-bold text-white transition hover:opacity-90"
              >
                توثيق رقم الهاتف
              </button>
            </div>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="إخفاء التذكير مؤقتًا"
              className="rounded-lg px-2 py-1 text-[#a27a8e] hover:text-[#e0156f]"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {open && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#2b0f1e]/55 p-4 backdrop-blur-sm"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="phone-verify-title"
            className="w-full max-w-md rounded-[32px] border border-[#efc2d6] bg-white p-6 text-[#2b0f1e] shadow-[0_30px_80px_rgba(43,15,30,0.3)] sm:p-8"
          >
            <div className="mb-5 flex items-center justify-between">
              <span className="text-3xl" aria-hidden="true">
                {step === "success" ? "🎉" : "🛡️"}
              </span>
              {mustVerify && step !== "success" ? (
                <button
                  type="button"
                  onClick={async () => {
                    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => null);
                    window.location.href = "/";
                  }}
                  className="rounded-lg px-3 py-1 text-xs font-bold text-[#a27a8e] hover:text-[#e0156f]"
                >
                  تسجيل الخروج
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="إغلاق نافذة التحقق"
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-3 py-1 text-[#a27a8e] hover:text-[#e0156f]"
                >
                  ✕
                </button>
              )}
            </div>

            <h2
              id="phone-verify-title"
              className="mb-2 text-xl font-black"
            >
              {step === "success"
                ? successComplete
                  ? "اكتمل ملفك الشخصي بنجاح!"
                  : "تم توثيق رقمك بنجاح!"
                : step === "code"
                  ? "أدخلي رمز التحقق"
                  : mustVerify
                    ? "فعّلي حسابك برقم موبايلك"
                    : "وثّقي رقم موبايلك"}
            </h2>

            <p className="mb-6 text-sm leading-7 text-[#6e4a5c]">
              {step === "success"
                ? successComplete
                  ? "كل بيانات ملفك المطلوبة اكتملت. أهلًا بيكي في FitZone!"
                  : "رقمك أصبح موثّقًا. تقدري تكمّلي بياناتك من صفحة حسابك."
                : step === "code"
                  ? "اكتبي الرمز اللي وصلك في رسالة SMS."
                  : mustVerify
                    ? "خطوة أخيرة لتفعيل حسابك: اكتبي رقم موبايلك وهيوصلك كود تأكيد. الحساب مش هيتفعّل غير بعد تأكيد الرقم."
                    : "هتوصلك رسالة فيها رمز لتأكيد ملكيتك لرقم الموبايل."}
            </p>

            {step === "phone" && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit("send");
                }}
                className="space-y-4"
              >
                <label
                  htmlFor="fitzone-profile-phone"
                  className="block text-sm font-bold"
                >
                  رقم الموبايل المصري
                </label>
                <input
                  id="fitzone-profile-phone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="01XXXXXXXXX"
                  value={phoneValue}
                  onChange={(event) => { setPhoneEdited(true); setPhone(event.target.value); }}
                  maxLength={18}
                  required
                  className="w-full rounded-2xl border-2 border-[#f0c3d6] bg-[#fff7fa] px-4 py-3 text-left text-[#2b0f1e] outline-none focus:border-[#e0156f]"
                  dir="ltr"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-full bg-gradient-to-r from-[#e0156f] to-[#ff2d87] px-4 py-3 font-bold text-white shadow-[0_12px_26px_rgba(224,21,111,0.3)] disabled:opacity-50"
                >
                  {busy ? "جاري الإرسال..." : "إرسال رمز التحقق"}
                </button>
              </form>
            )}

            {step === "code" && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit("check");
                }}
                className="space-y-4"
              >
                <label
                  htmlFor="fitzone-profile-code"
                  className="block text-sm font-bold"
                >
                  رمز التحقق
                </label>
                <input
                  id="fitzone-profile-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={10}
                  pattern="[0-9]{4,10}"
                  required
                  value={code}
                  onChange={(event) =>
                    setCode(event.target.value.replace(/\D/g, ""))
                  }
                  placeholder="••••••"
                  className="w-full rounded-2xl border-2 border-[#f0c3d6] bg-[#fff7fa] px-4 py-3 text-center text-2xl font-black tracking-[0.5em] text-[#2b0f1e] outline-none focus:border-[#e0156f]"
                  dir="ltr"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-full bg-gradient-to-r from-[#e0156f] to-[#ff2d87] px-4 py-3 font-bold text-white shadow-[0_12px_26px_rgba(224,21,111,0.3)] disabled:opacity-50"
                >
                  {busy ? "جاري التحقق..." : "تأكيد رقم الهاتف"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setStep("phone");
                    setChallenge("");
                    setCode("");
                    setError("");
                  }}
                  className="w-full py-2 text-sm font-bold text-[#e0156f]"
                >
                  تعديل الرقم أو إعادة إرسال الرمز
                </button>
              </form>
            )}

            {step === "success" && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  router.refresh();
                }}
                className="w-full rounded-full bg-gradient-to-r from-[#e0156f] to-[#ff2d87] px-4 py-3 font-bold text-white shadow-[0_12px_26px_rgba(224,21,111,0.3)]"
              >
                {successComplete ? "رائع، شكرًا!" : "الذهاب إلى حسابي"}
              </button>
            )}

            {error && (
              <p role="alert" className="mt-4 rounded-xl bg-[#fef2f2] px-3 py-2 text-sm text-[#991b1b]">
                {error}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}