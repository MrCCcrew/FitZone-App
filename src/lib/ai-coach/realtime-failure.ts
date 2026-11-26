export type RealtimeFailure = {
  code: string;
  stage: "quota" | "session" | "connection" | "microphone";
  ar: string;
  en: string;
};

export function describeRealtimeFailure(raw: string): RealtimeFailure {
  const code = raw.trim().toUpperCase();

  if (code === "VOICE_QUOTA_EXHAUSTED") {
    return {
      code, stage: "quota",
      ar: "رصيد المكالمات الصوتية المتاح انتهى حاليًا.",
      en: "Your available live voice allowance has been exhausted.",
    };
  }

  if (code === "REALTIME_RATE_LIMITED" || code === "REALTIME_SESSION_HTTP_429") {
    return {
      code: "REALTIME_RATE_LIMITED", stage: "quota",
      ar: "فيه طلبات مكالمات كتير حاليًا. جربي بعد شوية.",
      en: "Too many call requests. Please try again shortly.",
    };
  }

  if (code === "VOICE_LOGIN_REQUIRED" || code === "SESSION_UNAVAILABLE") {
    return {
      code, stage: "session",
      ar: "جلسة المساعدة غير متاحة. سجّلي الدخول أو افتحي محادثة جديدة.",
      en: "Your session is unavailable. Sign in or start a new chat.",
    };
  }

  if (code === "REALTIME_NOT_CONFIGURED" || code === "REALTIME_DISABLED") {
    return {
      code, stage: "session",
      ar: "خدمة المكالمات الصوتية غير مفعّلة حاليًا.",
      en: "Live voice is not enabled right now.",
    };
  }

  if (code === "VOICE_MICROPHONE_TRACK_MISSING") {
    return {
      code, stage: "microphone",
      ar: "تعذر العثور على صوت الميكروفون. تحققي من الأذونات.",
      en: "No microphone audio track was found. Check permissions.",
    };
  }

  if (/^REALTIME_SDP_HTTP_5\d\d$/.test(code)) {
    return {
      code: "REALTIME_CONNECTION_SERVER_ERROR", stage: "connection",
      ar: "خدمة الاتصال الصوتي غير متاحة مؤقتًا.",
      en: "The voice connection service is temporarily unavailable.",
    };
  }

  if (/^REALTIME_SDP_HTTP_4\d\d$/.test(code)) {
    return {
      code: "REALTIME_CONNECTION_REJECTED", stage: "connection",
      ar: "تم رفض الاتصال الصوتي. ابدئي مكالمة جديدة.",
      en: "The voice connection was rejected. Start a new call.",
    };
  }

  return {
    code: "REALTIME_UNAVAILABLE", stage: "session",
    ar: "تعذر بدء المكالمة. جربي مجددًا أو استخدمي الكتابة.",
    en: "Unable to start the call. Try again or use text chat.",
  };
}