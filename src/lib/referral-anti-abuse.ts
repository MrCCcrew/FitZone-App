export type ReferralAntiAbuseInput = {
  sameDevice: boolean;
  sameIp: boolean;
};

export type ReferralAntiAbuseResult = {
  rewardEligible: boolean;
  riskReasons: string[];
};

export const REFERRAL_ANTI_ABUSE_MESSAGE =
  "تعذر تطبيق مكافأة الإحالة على هذا الحساب. مكافآت الإحالة مخصصة لدعوة مستخدمين جدد مستقلين وفق شروط البرنامج. يمكنك الاستمرار في استخدام حسابك بشكل طبيعي.";

export function evaluateReferralAntiAbuse(
  input: ReferralAntiAbuseInput,
): ReferralAntiAbuseResult {
  const riskReasons: string[] = [];

  if (input.sameDevice) {
    riskReasons.push("same_device");
  }

  // Same network / IP is no longer recorded at all: families and shared Wi-Fi share it legitimately.
  // Only the same phone or computer counts (and a referral sign-up from a used device is refused).
  void input.sameIp;

  return {
    rewardEligible:
      !input.sameDevice,

    riskReasons,
  };
}
export const REFERRAL_DEVICE_USED_MESSAGE =
  "الجهاز ده اتسجل منه حساب قبل كده، ولا يمكنك التسجيل منه بلينك إحالة. سجّلي من موبايلك أو جهازك الشخصي.";
