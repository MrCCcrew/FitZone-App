"use client";
import BodyMeasurementsPanel from "@/components/body-measurements/BodyMeasurementsPanel";
import OrderTracking from "./OrderTracking";
import { AccountTabIcon } from "./AccountTabIcon";
import ProfileJourney from "./ProfileJourney";

import { useState, useEffect, useMemo, useRef } from "react";
import { buildFriendOfferAccountCheckoutPayload } from "@/lib/friend-offer-account-checkout";
import { useRouter, useSearchParams } from "next/navigation";
import { format, differenceInDays } from "date-fns";
import { ar, enUS } from "date-fns/locale";
import { useLang } from "@/lib/language";
import AccountOfferBoxPurchases from "@/components/AccountOfferBoxPurchases";
import { MyMealSubscriptions } from "@/components/restaurants/MealSubscriptionViews";
import AccountFriendEntitlements from "@/components/AccountFriendEntitlements";
import type { CustomerRight } from "@/lib/customer-rights";
import { TranslateButton } from "@/app/admin/sections/TranslateButton";
import PushNotificationToggle from "@/components/PushNotificationToggle";
import { formatTime12Hour } from "@/lib/time-format";

// ─── Types ─────────────────────────────────────────────────────────────────────
interface AccountData {
  /** Running rights that are not a UserMembership: friend offers, offer boxes, packages, direct offers. */
  otherRights?: CustomerRight[];
  user: {
    id: string;
    name: string;
    email: string;
    phone: string;
    gender: string;
    birthDate: string;
    governorate: string;
    address: string;
    role: string;
    adminPermissions: string[];
    createdAt: string;
    emailVerified: string | null;
    hasPassword: boolean;
    avatar: string | null;
  };
  lifecycleStatus:
    | "active"
    | "suspended"
    | "pending_payment"
    | "cancelled"
    | "expired"
    | "unsubscribed";
  membership: {
    id: string;
    plan: string;
    kind: string;
    startDate: string;
    endDate: string;
    status: string;
    features: string[];
    maxClasses: number;
    classesUsed: number;
    paymentAmount: number;
    paymentMethod: string;
    offerTitle: string | null;
    classSessions: Array<{ classId: string; classType?: string; className?: string; sessions: number }>;
  } | null;
  pendingPayment: {
    plan: string;
    amount: number;
    transactionId: string | null;
    checkoutUrl: string | null;
    startDate: string;
    pendingExpiresAt: string;
    minutesRemaining: number;
  } | null;
  membershipHistory: {
    id: string;
    plan: string;
    kind: string;
    image: string | null;
    startDate: string;
    endDate: string;
    status: string;
    paymentAmount: number;
    paymentMethod: string;
    offerTitle: string | null;
    durationDays: number;
    features: string[];
    maxClasses: number;
    totalSessions: number | null;
    classesUsed: number;
    sessionsReserved: number;
    sessionsRemaining: number | null;
    bookedCount: number;
    checkoutUrl: string | null;
    transactionId: string | null;
    classSessions: Array<{ classId: string; classType?: string; className?: string; sessions: number }>;
    bookings: {
      id: string;
      className: string;
      trainerName: string;
      date: string;
      time: string;
      status: string;
    }[];
    productRewards: {
      productId: string;
      quantity: number;
      name: string;
    }[];
  }[];
  wallet: {
    balance: number;
    referralBalance?: number;
    transactions: { id: string; amount: number; type: string; description: string; createdAt: string }[];
  };
  rewards: {
    points: number;
    tier: string;
    history: { id: string; points: number; reason: string; createdAt: string }[];
  };
  referral: { code: string; totalEarned: number; referredCount: number } | null;
  onboarding: {
    profileComplete: boolean;
    emailVerified: boolean;
    hasReferral: boolean;
    hasPendingReferral: boolean;
    profileRewardClaimed: boolean;
    emailRewardClaimed: boolean;
    profilePoints: number;
    emailPoints: number;
  };
  bookings: {
    id: string;
    scheduleId: string;
    classId: string;
    className: string;
    trainerName: string;
    date: string;
    time: string;
    status: string;
    type: string;
    userMembershipId: string | null;
    pendingReschedule: {
      id: string;
      requestType: string;
      absenceReason: string | null;
      requestedAt: string;
      targetSchedule: {
        id: string;
        classId: string;
        className: string;
        trainerName: string;
        date: string;
        time: string;
        type: string;
      };
    } | null;
  }[];
  orders: {
    id: string;
    subtotal: number;
    discountTotal: number;
    shippingFee: number;
    total: number;
    status: string;
    paymentMethod: string;
    recipientName: string;
    recipientPhone: string;
    address: string;
    deliveryLabel: string;
    estimatedDeliveryDays: number | null;
    orderType?: string | null;
    scheduledFor?: string | null;
    isClubPickup: boolean;
    paymentStatus: string | null;
    checkoutUrl: string | null;
    createdAt: string;
    deliveredAt?: string | null;
    shippedAt?: string | null;
    trackingNumber?: string | null;
    courierName?: string | null;
    courierOnWay?: boolean;
    deliveryCode?: string | null;
    trackingUrl?: string | null;
    history?: { status: string; at: string }[];
    returns?: {
      id: string;
      number: string;
      status: string;
      reason: string;
      refundMethod: string | null;
      refundAmount: number;
      adminNote: string | null;
      createdAt: string;
      items: { orderItemId: string; quantity: number }[];
    }[];
    items: { id?: string; name: string; quantity: number; price: number; size: string }[];
  }[];
  privateApplications: {
    id: string;
    type: string;
    status: string;
    trainerName: string;
    trainerSpecialty: string;
    trainerImage: string | null;
    trainerNote: string | null;
    trainerPrice: number | null;
    goals: string[];
    notes: string;
    injuries: string;
    paidAt: string | null;
    createdAt: string;
  }[];
  notifications: {
    id: string;
    title: string;
    body: string;
    type: string;
    isRead: boolean;
    createdAt: string;
  }[];
}

type AttendancePassSummary = {
  id: string;
  kind: "membership" | "private_session" | "offer_box";
  label: string;
  code: string;
  payload: string;
  qrDataUrl: string;
  remainingSessions?: number | null;
  privateType?: string | null;
};

// ─── Config ────────────────────────────────────────────────────────────────────
type TrainerCertificateFile = {
  url: string;
  label: string;
};

type TrainerProfileData = {
  id: string;
  userId?: string | null;
  name: string;
  nameEn?: string | null;
  specialty: string;
  specialtyEn?: string | null;
  bio?: string | null;
  bioEn?: string | null;
  certifications: string[];
  certificationsEn?: string[];
  certificateFiles?: TrainerCertificateFile[];
  image?: string | null;
  active: boolean;
  showOnHome: boolean;
  sortOrder: number;
  rating: number;
  sessionsCount: number;
};

const TIER_CONFIG = {
  bronze:   { label: "برونزي",  color: "text-amber-700",  bg: "bg-amber-900/20",  border: "border-amber-700/30",  next: 1000 },
  silver:   { label: "فضي",    color: "text-gray-300",   bg: "bg-gray-700/30",   border: "border-gray-500/30",   next: 2000 },
  gold:     { label: "ذهبي",   color: "text-yellow-400", bg: "bg-yellow-900/20", border: "border-yellow-500/30", next: 3000 },
  platinum: { label: "بلاتيني", color: "text-purple-400", bg: "bg-purple-900/20", border: "border-purple-500/30", next: null },
};

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  confirmed:        { label: "مؤكد",             color: "bg-blue-500/20 text-blue-400" },
  attended:         { label: "حضرت",             color: "bg-green-500/20 text-green-400" },
  cancelled:        { label: "ملغي",             color: "bg-red-500/20 text-red-400" },
  noshow:           { label: "لم تحضر",          color: "bg-gray-500/20 text-gray-400" },
  pending:          { label: "معلق",             color: "bg-yellow-500/20 text-yellow-400" },
  pending_payment:  { label: "قيد الدفع",         color: "bg-amber-500/20 text-amber-300" },
  approved:         { label: "مقبول",            color: "bg-emerald-500/20 text-emerald-400" },
  rejected:         { label: "مرفوض",            color: "bg-red-500/20 text-red-400" },
  paid:             { label: "مدفوع",            color: "bg-blue-500/20 text-blue-400" },
  in_transit:       { label: "قيد الشحن",        color: "bg-purple-500/20 text-purple-400" },
  delivered:        { label: "تم التسليم",       color: "bg-green-500/20 text-green-400" },
  active:           { label: "نشط",              color: "bg-green-500/20 text-green-400" },
  suspended:        { label: "موقوف",             color: "bg-amber-500/20 text-amber-300" },
  unsubscribed:     { label: "غير مشترك",         color: "bg-gray-500/20 text-gray-300" },
  expired:          { label: "منتهي",            color: "bg-red-500/20 text-red-400" },
  requires_action:  { label: "تتطلب إجراء",      color: "bg-orange-500/20 text-orange-400" },
  failed:           { label: "فشل الدفع",        color: "bg-red-500/20 text-red-400" },
};

const REASON_LABELS: Record<string, string> = {
  onboarding_email_verified:   "التحقق من البريد الإلكتروني",
  onboarding_profile_complete: "لاكتمال الملف الشخصي",
  onboarding_first_booking:    "أول حجز",
  referral_bonus:              "مكافأة إحالة",
  referral_signup:             "تسجيل عبر رابط إحالة",
  membership_purchase:         "شراء اشتراك",
  first_purchase:              "أول شراء",
  birthday_bonus:              "مكافأة عيد الميلاد",
  manual_add:                  "إضافة يدوية",
  manual_deduct:               "خصم يدوي",
  redeem:                      "استبدال فيتزونات",
  topup:                       "شحن رصيد",
  conversion_to_balance:       "تحويل فيتزونات إلى رصيد",
};

const NOTIF_ICONS: Record<string, string> = {
  success: "\u2705",
  info: "\u2139\uFE0F",
  warning: "\u26A0\uFE0F",
  error: "\u274C",
};

const TABS = [
  { id: "profile", label: "Profile", icon: "👤" },
  { id: "trainerProfile", label: "Trainer Profile", icon: "🏋️‍♀️" },
  { id: "nutritionistProfile", label: "Nutrition Profile", icon: "🥗" },
  { id: "trainerDiscountCodes", label: "Trainer Codes", icon: "🎟" },
  { id: "staffDiscountCodes", label: "Staff Codes", icon: "🎟" },
  { id: "agentCommissions", label: "Commissions", icon: "💰" },
  { id: "privateSessions", label: "Private Sessions", icon: "🎯" },
  { id: "myPrivateSessions", label: "My Privates", icon: "📋" },
  { id: "membership", label: "Membership", icon: "💳" },
  { id: "offerBox", label: "Purchased offers", icon: "🎁" },
  { id: "bookings", label: "Bookings", icon: "📅" },
  { id: "nutrition", label: "Nutrition", icon: "🥗" },
  { id: "orders", label: "Orders", icon: "🛍️" },
  { id: "wallet", label: "Wallet", icon: "👛" },
  { id: "reviews", label: "Reviews", icon: "⭐" },
  { id: "notifications", label: "Notifications", icon: "🔔" },
  { id: "complaints", label: "Complaints", icon: "💬" },
] as const;
type TabId =
  | "profile"
  | "trainerProfile"
  | "nutritionistProfile"
  | "trainerDiscountCodes"
  | "staffDiscountCodes"
  | "agentCommissions"
  | "privateSessions"
  | "myPrivateSessions"
  | "membership"
  | "offerBox"
  | "bookings"
  | "nutrition"
  | "orders"
  | "wallet"
  | "reviews"
  | "notifications"
  | "complaints";

function formatMoney(value: number, lang: "ar" | "en") {
  return new Intl.NumberFormat(lang === "en" ? "en-US" : "ar-EG").format(value);
}

function getPaymentMethodLabel(method: string, lang: "ar" | "en") {
  const labels: Record<string, { ar: string; en: string }> = {
    paymob: { ar: "باي موب", en: "Paymob" },
    instapay: { ar: "إنستاباي", en: "InstaPay" },
    vodafone_cash: { ar: "فودافون كاش", en: "Vodafone Cash" },
    cash: { ar: "كاش", en: "Cash" },
    wallet: { ar: "المحفظة", en: "Wallet" },
    card: { ar: "بطاقة", en: "Card" },
    offer: { ar: "عرض خاص", en: "Special offer" },
    free: { ar: "مجاني", en: "Free" },
    membership: { ar: "ضمن الاشتراك", en: "Included in membership" },
    cod: { ar: "الدفع عند الاستلام", en: "Cash on delivery" },
  };
  return labels[method]?.[lang] ?? method;
}

function getMembershipKindLabel(kind: string, lang: "ar" | "en") {
  const labels: Record<string, { ar: string; en: string }> = {
    subscription: { ar: "اشتراك", en: "Subscription" },
    package: { ar: "باقة", en: "Package" },
    trial: { ar: "كلاس تجريبي", en: "Trial class" },
  };
  return labels[kind]?.[lang] ?? kind;
}

function getTierLabel(tier: string, lang: "ar" | "en") {
  const labels: Record<string, { ar: string; en: string }> = {
    bronze: { ar: "برونزي", en: "Bronze" },
    silver: { ar: "فضي", en: "Silver" },
    gold: { ar: "ذهبي", en: "Gold" },
    platinum: { ar: "بلاتيني", en: "Platinum" },
  };
  return labels[tier]?.[lang] ?? tier;
}

function getTabLabel(tabId: TabId, lang: "ar" | "en") {
  if (tabId === "orders") {
    return lang === "ar" ? "مشترياتي" : "My purchases";
  }

  const labels: Record<TabId, { ar: string; en: string }> = {
    profile: { ar: "الملف الشخصي", en: "Profile" },
    trainerProfile: { ar: "ملف المدربة", en: "Trainer profile" },
    nutritionistProfile: { ar: "ملف الدكتورة", en: "Doctor profile" },
    trainerDiscountCodes: { ar: "أكواد الخصم", en: "Discount codes" },
    staffDiscountCodes: { ar: "أكواد الخصم", en: "Discount codes" },
    agentCommissions: { ar: "عمولاتي", en: "My commissions" },
    privateSessions: { ar: "طلبات البرايفيت", en: "Private sessions" },
    myPrivateSessions: { ar: "طلباتي", en: "My applications" },
    membership: { ar: "الاشتراك", en: "Membership" },
    offerBox: { ar: "عروضي المشتراة", en: "Purchased offers" },
    bookings: { ar: "الحجوزات", en: "Bookings" },
    nutrition: { ar: "دكتورة التغذية", en: "Nutrition Doctor" },
    orders: { ar: "الطلبات", en: "Orders" },
    wallet: { ar: "المحفظة", en: "Wallet" },
    reviews: { ar: "آرائي", en: "My reviews" },
    notifications: { ar: "الإشعارات", en: "Notifications" },
    complaints: { ar: "الشكاوى", en: "Complaints" },
  };
  return labels[tabId][lang];
}

function isTabId(value: string | null): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

// ─── Shared UI helpers ─────────────────────────────────────────────────────────
const INPUT = "w-full rounded-xl border border-[#ffbcdb]/20 bg-[#3f1426]/85 px-4 py-2.5 text-sm text-[#fff4f8] outline-none transition-colors placeholder:text-[#caa0b0] focus:border-pink-400";
const CARD  = "rounded-2xl border border-[#ffbcdb]/20 bg-[#3f1426]/85 p-5 text-[#fff4f8] shadow-[0_24px_70px_rgba(17,5,10,0.28)] backdrop-blur-xl";

// ─── Congrats Popup ────────────────────────────────────────────────────────────
function CongratsPopup({ msg, onClose }: { msg: string; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 4000);
    return () => clearTimeout(t);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div
        className="relative max-w-sm w-full rounded-3xl border border-pink-400/40 bg-gradient-to-br from-[#3a0f22] to-[#5c1535] p-8 text-center shadow-[0_30px_80px_rgba(200,20,100,0.45)] animate-[fadeInScale_0.35s_ease]"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "fadeInScale 0.35s ease" }}
      >
        <div className="text-5xl mb-3">🎉</div>
        <div className="text-xl font-black text-white mb-2">مبروك!</div>
        <div className="text-[#ffd6e7] text-sm leading-relaxed">{msg}</div>
        <button
          onClick={onClose}
          className="mt-5 rounded-xl bg-gradient-to-r from-pink-500 to-pink-700 px-8 py-2.5 text-sm font-black text-white shadow-lg hover:opacity-90"
        >
          رائع 🌟
        </button>
      </div>
      <style>{`@keyframes fadeInScale{from{opacity:0;transform:scale(0.85)}to{opacity:1;transform:scale(1)}}`}</style>
    </div>
  );
}

// ─── Onboarding Card ───────────────────────────────────────────────────────────
function OnboardingCard({
  data,
  onRewardClaimed,
}: {
  data: AccountData;
  onRewardClaimed: (msg: string) => void;
}) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [claiming, setClaiming] = useState<string | null>(null);

  const firstName = data.user.name.split(" ")[0];

  const ob = data.onboarding;
  // Email + profile together = 95%, referral (friend subscribed) = last 5% → 100%
  const twoStepProgress = ((ob.emailVerified ? 1 : 0) + (ob.profileComplete ? 1 : 0)) / 2 * 95;
  const progress = ob.hasReferral ? 100 : Math.round(twoStepProgress);
  const completedCount =
    (ob.profileComplete ? 1 : 0) +
    (ob.emailVerified ? 1 : 0) +
    (ob.hasReferral ? 1 : 0);

  const claimReward = async (reward: "profile_complete" | "email_verified") => {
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
            ? t(`حصلتِ على ${pts} فيتزونة لإكمال بياناتك! 🎊`, `You earned ${pts} points for completing your profile! 🎊`)
            : t(`حصلتِ على ${pts} فيتزونة لتفعيل بريدك الإلكتروني! ✉️`, `You earned ${pts} points for verifying your email! ✉️`),
        );
        // Soft-refresh the page to update reward state
        setTimeout(() => window.location.reload(), 1800);
      }
    } finally {
      setClaiming(null);
    }
  };

  const copyCode = () => {
    if (data.referral?.code) {
      navigator.clipboard.writeText(data.referral.code).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  };

  const copyReferralLink = () => {
    if (data.referral?.code) {
      const link = `${window.location.origin}/register?ref=${data.referral.code}`;
      navigator.clipboard.writeText(link).then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      });
    }
  };

  const tasks = [
    {
      key: "profile_complete" as const,
      icon: "👤",
      label: t("أكملي بياناتك", "Complete your profile"),
      desc: t("أضيفي هاتفك، حالتك الاجتماعية، تاريخ ميلادك، ومحافظتك", "Add phone, marital status, birth date & governorate"),
      done: ob.profileComplete,
      claimed: ob.profileRewardClaimed,
      reward: t(`${ob.profilePoints} فيتزونة`, `${ob.profilePoints} pts`),
      canClaim: ob.profileComplete && !ob.profileRewardClaimed,
    },
    {
      key: "email_verified" as const,
      icon: "✉️",
      label: t("فعّلي الإيميل", "Verify your email"),
      desc: t("تحقق من بريدك الإلكتروني", "Check your inbox for the code"),
      done: ob.emailVerified,
      claimed: ob.emailRewardClaimed,
      reward: t(`${ob.emailPoints} فيتزونة`, `${ob.emailPoints} pts`),
      canClaim: ob.emailVerified && !ob.emailRewardClaimed,
    },
    {
      key: "referral" as const,
      icon: "🤝",
      label: t("اعزمي صاحبة", "Invite a friend"),
      desc: ob.hasPendingReferral && !ob.hasReferral
        ? t("صديقتك سجّلت — المكافأة تُفعَّل عند اشتراكها", "Friend registered — reward activates when she subscribes")
        : t("شاركي كودك — المكافأة تظهر عند اشتراك صديقتك", "Share your code — reward appears when your friend subscribes"),
      done: ob.hasReferral,
      pending: ob.hasPendingReferral && !ob.hasReferral,
      claimed: ob.hasReferral,
      reward: t("مكافأة مالية", "Cash reward"),
      canClaim: false,
    },
  ];

  const allDone = completedCount === 3;

  return (
    <div className={`${CARD} border-pink-500/30 bg-gradient-to-br from-[#3a0f22]/90 to-[#4f1530]/90 mb-6`}>
      {/* Greeting */}
      <div className="flex items-center gap-3 mb-4">
        <div className="text-3xl">👋</div>
        <div>
          <div className="text-lg font-black text-white">
            {t(`أهلاً يا ${firstName}!`, `Welcome, ${firstName}!`)}
          </div>
          <div className="text-xs text-[#d7aabd]">
            {allDone
              ? t("رائع! أكملتِ كل الخطوات 🌟", "Amazing! You've completed all steps 🌟")
              : t("أكملي خطواتك واحصلي على مكافآت حصرية", "Complete your steps and earn exclusive rewards")}
          </div>
        </div>
      </div>

      {/* Progress bar */}
      <div className="mb-5">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-bold text-[#d7aabd]">
            {t("اكتمال الملف الشخصي", "Profile completion")}
          </span>
          <span className="text-xs font-black text-pink-300">{progress}%</span>
        </div>
        <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-pink-500 to-fuchsia-500 transition-all duration-700"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {/* Tasks */}
      <div className="space-y-2.5 mb-5">
        {tasks.map((task) => (
          <div
            key={task.key}
            className={`flex items-center gap-3 rounded-xl px-4 py-3 transition-colors ${
              task.done
                ? "border border-green-500/20 bg-green-500/10"
                : "pending" in task && task.pending
                  ? "border border-amber-500/25 bg-amber-500/10"
                  : "border border-white/10 bg-white/5"
            }`}
          >
            <div className="text-xl shrink-0">{task.icon}</div>
            <div className="flex-1 min-w-0">
              <div className={`text-sm font-bold ${task.done ? "text-green-300" : "pending" in task && task.pending ? "text-amber-300" : "text-[#fff4f8]"}`}>
                {task.done ? "✔️ " : "pending" in task && task.pending ? "⏳ " : ""}
                {task.label}
              </div>
              <div className="text-xs text-[#c896aa]">{task.desc}</div>
            </div>
            <div className="shrink-0 text-right">
              {task.done && task.claimed ? (
                <span className="text-xs font-bold text-green-400">
                  {t("تم ✓", "Done ✓")}
                </span>
              ) : task.canClaim ? (
                <button
                  onClick={() => claimReward(task.key as "profile_complete" | "email_verified")}
                  disabled={claiming === task.key}
                  className="rounded-lg bg-gradient-to-r from-pink-500 to-pink-700 px-3 py-1.5 text-xs font-black text-white shadow hover:opacity-90 disabled:opacity-50"
                >
                  {claiming === task.key
                    ? "..."
                    : t(`خدي ${task.reward}`, `Claim ${task.reward}`)}
                </button>
              ) : "pending" in task && task.pending ? (
                <span className="text-xs font-bold text-amber-400">
                  {t("في الانتظار", "Pending")}
                </span>
              ) : (
                <span className={`text-xs font-bold ${task.done ? "text-green-400" : "text-[#c896aa]"}`}>
                  {t(`+${task.reward}`, `+${task.reward}`)}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Referral code */}
      {data.referral && (
        <div className="rounded-xl border border-[#ffbcdb]/20 bg-black/25 px-4 py-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <div className="text-xs font-bold text-[#d7aabd] mb-0.5">
                {t("كود الإحالة — اعزمي صاحبتك وحصّلي مكافأة مالية عند اشتراكها", "Referral code — invite a friend and earn a cash reward when she subscribes")}
              </div>
              <div className="text-xl font-black tracking-widest text-pink-300" dir="ltr">
                {data.referral.code}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={copyCode}
                className="rounded-xl border border-pink-400/30 bg-pink-500/15 px-4 py-2 text-xs font-black text-pink-200 hover:bg-pink-500/25 transition-colors"
              >
                {copied ? t("✅ تم النسخ!", "✅ Copied!") : t("📋 انسخي الكود", "📋 Copy code")}
              </button>
              <button
                onClick={copyReferralLink}
                className="rounded-xl border border-purple-400/30 bg-purple-500/15 px-4 py-2 text-xs font-black text-purple-200 hover:bg-purple-500/25 transition-colors"
              >
                {copiedLink ? t("✅ تم نسخ اللينك!", "✅ Link copied!") : t("🔗 انسخي اللينك", "🔗 Copy link")}
              </button>
            </div>
          </div>
          {data.referral.referredCount > 0 && (
            <div className="mt-2 text-xs text-[#c896aa]">
              {t(
                `أحلتِ ${data.referral.referredCount} ${data.referral.referredCount === 1 ? "شخص" : "أشخاص"} • كسبتِ ${data.referral.totalEarned} ج.م`,
                `${data.referral.referredCount} referral${data.referral.referredCount > 1 ? "s" : ""} • Earned ${data.referral.totalEarned} EGP`,
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  sub,
  color = "text-white",
  actionLabel,
  actionHref,
}: {
  icon: string;
  label: string;
  value: string;
  sub?: string;
  color?: string;
  actionLabel?: string;
  actionHref?: string;
}) {
  return (
    <div className={CARD + " text-center"}>
      <StatIcon icon={icon} />
      <div className={`text-xl font-black ${color}`}>{value}</div>
      <div className="text-gray-400 text-xs font-medium mt-0.5">{label}</div>
      {sub && <div className="text-gray-600 text-xs mt-0.5">{sub}</div>}
      {actionLabel && actionHref ? (
        <a
          href={actionHref}
          className="mt-3 inline-flex items-center justify-center rounded-lg border border-pink-400/40 bg-pink-500/10 px-3 py-1.5 text-xs font-bold text-pink-200 transition-colors hover:bg-pink-500/20 hover:text-white"
        >
          {actionLabel}
        </a>
      ) : null}
    </div>
  );
}

function StatIcon({ icon }: { icon: string }) {
  const map: Record<string, string> = { "💳": "wallet", "🏅": "membership", "📅": "bookings", "🔔": "notifications" };
  const id = map[icon];
  return (
    <div className="fz-acct-staticon mb-2">
      {id ? <AccountTabIcon id={id === "membership" ? "agentCommissions" : id} /> : <span className="text-2xl">{icon}</span>}
    </div>
  );
}

// ─── Avatar helpers ───────────────────────────────────────────────────────────
const PRESET_AVATARS = [
  { id: "1",  from: "#ef4444", to: "#7f1d1d", emoji: "💪" },
  { id: "2",  from: "#f59e0b", to: "#78350f", emoji: "🔥" },
  { id: "3",  from: "#10b981", to: "#064e3b", emoji: "⚡" },
  { id: "4",  from: "#6366f1", to: "#312e81", emoji: "🏋️" },
  { id: "5",  from: "#ec4899", to: "#831843", emoji: "🌟" },
  { id: "6",  from: "#0ea5e9", to: "#0c4a6e", emoji: "🏃" },
  { id: "7",  from: "#f97316", to: "#7c2d12", emoji: "🥊" },
  { id: "8",  from: "#a855f7", to: "#4c1d95", emoji: "🦁" },
  { id: "9",  from: "#14b8a6", to: "#134e4a", emoji: "🧘" },
  { id: "10", from: "#f43f5e", to: "#881337", emoji: "❤️‍🔥" },
  { id: "11", from: "#84cc16", to: "#365314", emoji: "🐅" },
  { id: "12", from: "#06b6d4", to: "#164e63", emoji: "🏊" },
  { id: "13", from: "#e11d48", to: "#4c0519", emoji: "🦅" },
  { id: "14", from: "#d97706", to: "#451a03", emoji: "🏆" },
  { id: "15", from: "#7c3aed", to: "#2e1065", emoji: "⚔️" },
  { id: "16", from: "#0f766e", to: "#042f2e", emoji: "🤸" },
] as const;

type PresetAvatar = typeof PRESET_AVATARS[number];

function getPreset(avatar: string | null): PresetAvatar | null {
  if (!avatar?.startsWith("avatar:preset:")) return null;
  const id = avatar.split(":")[2];
  return PRESET_AVATARS.find(a => a.id === id) ?? null;
}

function AvatarDisplay({ avatar, name, size = 80 }: { avatar: string | null; name: string; size?: number }) {
  const preset = getPreset(avatar);
  const fs = Math.round(size * 0.42);
  const style: React.CSSProperties = { width: size, height: size, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" };

  if (preset) {
    return (
      <div style={{ ...style, background: `linear-gradient(135deg,${preset.from},${preset.to})`, fontSize: fs }}>
        {preset.emoji}
      </div>
    );
  }
  if (avatar?.startsWith("http")) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={avatar} alt="avatar" style={{ ...style, objectFit: "cover" }} />
    );
  }
  return (
    <div style={{ ...style, background: "linear-gradient(135deg,#dc2626,#7f1d1d)", color: "#fff", fontWeight: 900, fontSize: Math.round(size * 0.38) }}>
      {name?.[0] ?? "ع"}
    </div>
  );
}

// Gym frames — applied on canvas before upload
const GYM_FRAMES = [
  {
    id: "fitzone",
    label: "FitZone",
    svg: (w: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#ef4444"/>
          <stop offset="100%" stop-color="#dc2626"/>
        </linearGradient>
      </defs>
      <circle cx="${w/2}" cy="${w/2}" r="${w/2-2}" fill="none" stroke="url(#g)" stroke-width="${Math.round(w*0.065)}" opacity="0.95"/>
      <circle cx="${w/2}" cy="${w/2}" r="${w/2-2}" fill="none" stroke="#fff" stroke-width="${Math.round(w*0.01)}" opacity="0.25"/>
      <text x="${w/2}" y="${w-Math.round(w*0.06)}" text-anchor="middle" font-size="${Math.round(w*0.075)}" font-weight="900" fill="#ef4444" font-family="Arial,sans-serif" letter-spacing="3">FITZONE</text>
    </svg>`,
  },
  {
    id: "gold",
    label: "بطل ذهبي",
    svg: (w: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#fbbf24"/>
          <stop offset="50%" stop-color="#f59e0b"/>
          <stop offset="100%" stop-color="#d97706"/>
        </linearGradient>
      </defs>
      <circle cx="${w/2}" cy="${w/2}" r="${w/2-2}" fill="none" stroke="url(#g)" stroke-width="${Math.round(w*0.07)}" opacity="0.95"/>
      <circle cx="${w/2}" cy="${w/2}" r="${w/2-2}" fill="none" stroke="#fff" stroke-width="${Math.round(w*0.015)}" opacity="0.35"/>
      <text x="${w/2}" y="${Math.round(w*0.16)}" text-anchor="middle" font-size="${Math.round(w*0.12)}" fill="#fbbf24">★</text>
      <text x="${Math.round(w*0.08)}" y="${w/2+Math.round(w*0.04)}" text-anchor="middle" font-size="${Math.round(w*0.1)}" fill="#fbbf24">★</text>
      <text x="${Math.round(w*0.92)}" y="${w/2+Math.round(w*0.04)}" text-anchor="middle" font-size="${Math.round(w*0.1)}" fill="#fbbf24">★</text>
    </svg>`,
  },
  {
    id: "dark",
    label: "Pro",
    svg: (w: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#6366f1"/>
          <stop offset="100%" stop-color="#1e1b4b"/>
        </linearGradient>
      </defs>
      <circle cx="${w/2}" cy="${w/2}" r="${w/2-2}" fill="none" stroke="url(#g)" stroke-width="${Math.round(w*0.065)}" opacity="0.95"/>
      <circle cx="${w/2}" cy="${w/2}" r="${w/2*0.88}" fill="none" stroke="#6366f1" stroke-width="1" opacity="0.4"/>
      <text x="${w/2}" y="${w-Math.round(w*0.06)}" text-anchor="middle" font-size="${Math.round(w*0.07)}" font-weight="900" fill="#6366f1" font-family="Arial,sans-serif" letter-spacing="2">PRO</text>
    </svg>`,
  },
] as const;

type FrameId = typeof GYM_FRAMES[number]["id"];

async function applyFrameToCanvas(file: File, frameId: FrameId): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const SIZE = 400;
    const canvas = document.createElement("canvas");
    canvas.width = SIZE; canvas.height = SIZE;
    const ctx = canvas.getContext("2d")!;

    const img = new Image();
    img.onload = () => {
      // Crop to circle
      ctx.save();
      ctx.beginPath();
      ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 2, 0, Math.PI * 2);
      ctx.clip();
      const scale = Math.max(SIZE / img.width, SIZE / img.height);
      const sw = img.width * scale, sh = img.height * scale;
      ctx.drawImage(img, (SIZE - sw) / 2, (SIZE - sh) / 2, sw, sh);
      ctx.restore();

      // Apply frame
      const frame = GYM_FRAMES.find(f => f.id === frameId);
      if (!frame) { canvas.toBlob(b => b ? resolve(b) : reject(new Error("blob")), "image/png"); return; }
      const svgStr = frame.svg(SIZE);
      const blob = new Blob([svgStr], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      const fImg = new Image();
      fImg.onload = () => {
        ctx.drawImage(fImg, 0, 0, SIZE, SIZE);
        URL.revokeObjectURL(url);
        canvas.toBlob(b => b ? resolve(b) : reject(new Error("blob")), "image/png");
      };
      fImg.onerror = reject;
      fImg.src = url;
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

function AvatarSection({ avatar, name, onAvatarChange }: { avatar: string | null; name: string; onAvatarChange: (a: string) => void }) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [view, setView] = useState<"main" | "presets" | "upload">("main");
  const [frame, setFrame] = useState<FrameId>("fitzone");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const pickPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setPhotoFile(f);
    setPhotoPreview(URL.createObjectURL(f));
    setMsg(null);
  };

  const selectPreset = async (id: string) => {
    setSaving(true); setMsg(null);
    const preset = `avatar:preset:${id}`;
    const res = await fetch("/api/me/avatar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preset }) });
    if (res.ok) { onAvatarChange(preset); setView("main"); setMsg(t("✅ تم تغيير الأفاتار", "✅ Avatar updated")); }
    else setMsg(t("❌ تعذر الحفظ", "❌ Failed to save"));
    setSaving(false);
  };

  const uploadPhoto = async () => {
    if (!photoFile) return;
    setSaving(true); setMsg(null);
    try {
      const blob = await applyFrameToCanvas(photoFile, frame);
      const fd = new FormData();
      fd.append("file", new File([blob], "avatar.png", { type: "image/png" }));
      const res = await fetch("/api/me/avatar", { method: "POST", body: fd });
      const data = await res.json() as { ok?: boolean; avatar?: string; error?: string };
      if (res.ok && data.avatar) { onAvatarChange(data.avatar); setView("main"); setPhotoFile(null); setPhotoPreview(null); setMsg(t("✅ تم رفع الصورة", "✅ Photo uploaded")); }
      else setMsg(data.error ?? t("❌ فشل الرفع", "❌ Upload failed"));
    } catch { setMsg(t("❌ حدث خطأ", "❌ Error occurred")); }
    setSaving(false);
  };

  if (view === "presets") return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => setView("main")} className="text-gray-400 hover:text-white text-sm">← {t("رجوع", "Back")}</button>
        <h3 className="text-white font-black text-sm">{t("اختاري أفاتار", "Choose an Avatar")}</h3>
      </div>
      <div className="grid grid-cols-4 gap-3">
        {PRESET_AVATARS.map(p => (
          <button key={p.id} onClick={() => void selectPreset(p.id)} disabled={saving}
            className="flex flex-col items-center gap-1 group disabled:opacity-50">
            <div style={{ background: `linear-gradient(135deg,${p.from},${p.to})`, width: 64, height: 64, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28, border: avatar === `avatar:preset:${p.id}` ? "3px solid #E0156F" : "3px solid transparent", transition: "all .2s" }}
              className="group-hover:scale-110">
              {p.emoji}
            </div>
          </button>
        ))}
      </div>
      {msg && <p className="text-sm text-center" style={{ color: msg.startsWith("✅") ? "#10b981" : "#E0156F" }}>{msg}</p>}
    </div>
  );

  if (view === "upload") return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => setView("main")} className="text-gray-400 hover:text-white text-sm">← {t("رجوع", "Back")}</button>
        <h3 className="text-white font-black text-sm">{t("رفع صورة شخصية", "Upload Photo")}</h3>
      </div>

      {/* Frame picker */}
      <div>
        <p className="text-gray-400 text-xs mb-2">{t("اختاري البرواز:", "Choose frame:")}</p>
        <div className="flex gap-3">
          {GYM_FRAMES.map(f => (
            <button key={f.id} onClick={() => setFrame(f.id as FrameId)}
              className="flex flex-col items-center gap-1">
              <div style={{ width: 52, height: 52, borderRadius: "50%", border: frame === f.id ? "3px solid #E0156F" : "3px solid #EFC2D6", transition: "all .2s", overflow: "hidden", position: "relative" }}>
                <div style={{ width: "100%", height: "100%", background: "linear-gradient(135deg,#FFE1EE,#FFF0F6)" }} />
                {f.id === "fitzone" && <div style={{ position: "absolute", inset: 0, border: "3px solid #E0156F", borderRadius: "50%" }} />}
                {f.id === "gold" && <div style={{ position: "absolute", inset: 0, border: "4px solid #f59e0b", borderRadius: "50%" }} />}
                {f.id === "dark" && <div style={{ position: "absolute", inset: 0, border: "3px solid #6366f1", borderRadius: "50%" }} />}
              </div>
              <span className="text-xs text-gray-400">{f.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Upload area */}
      <div onClick={() => fileRef.current?.click()}
        className="cursor-pointer border-2 border-dashed border-[#efc2d6] rounded-2xl p-6 flex flex-col items-center gap-2 hover:border-[#e0156f] transition-colors">
        {photoPreview
          ? <img src={photoPreview} alt="preview" className="w-24 h-24 rounded-full object-cover" />
          : <><div className="text-4xl">📷</div><p className="text-gray-400 text-sm">{t("اضغطي لاختيار صورة", "Tap to select a photo")}</p></>}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickPhoto} />
      </div>

      {photoFile && (
        <button onClick={() => void uploadPhoto()} disabled={saving}
          className="w-full py-3 rounded-xl font-black text-sm disabled:opacity-50 text-white"
          style={{ background: "linear-gradient(135deg,#E0156F,#FF2D87)" }}>
          {saving ? t("جارٍ الرفع...", "Uploading...") : t("رفع الصورة", "Upload Photo")}
        </button>
      )}
      {msg && <p className="text-sm text-center" style={{ color: msg.startsWith("✅") ? "#10b981" : "#E0156F" }}>{msg}</p>}
    </div>
  );

  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex-1">
        <p className="text-white font-black text-sm mb-1">{t("الصورة الشخصية", "Profile Photo")}</p>
        <div className="flex gap-2">
          <button onClick={() => setView("presets")} className="text-xs px-4 py-2 rounded-full font-bold text-[#b0105a]" style={{ background: "rgba(224,21,111,.12)", border: "1px solid rgba(224,21,111,.35)" }}>
            {t("أفاتارز", "Avatars")}
          </button>
          <button onClick={() => setView("upload")} className="text-xs px-4 py-2 rounded-full font-bold text-[#6e4a5c]" style={{ border: "1px solid #EFC2D6" }}>
            {t("رفع صورة", "Upload")}
          </button>
        </div>
      </div>
      {msg && <p className="text-xs" style={{ color: msg.startsWith("✅") ? "#10b981" : "#E0156F" }}>{msg}</p>}
    </div>
  );
}

// ─── Tab: Profile ─────────────────────────────────────────────────────────────
function ProfileTab({ user, profileComplete, profilePoints }: { user: AccountData["user"]; profileComplete: boolean; profilePoints: number }) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [avatar, setAvatar] = useState(user.avatar);
  const [form, setForm] = useState({
    name:       user.name,
    phone:      user.phone || "",
    gender:     user.gender || "",
    birthDate:  user.birthDate || "",
    governorate: user.governorate || "",
    address:    user.address || "",
  });
  const [passForm, setPassForm]   = useState({ current: "", next: "", confirm: "" });
  const [passMsg, setPassMsg]     = useState<{ ok: boolean; text: string } | null>(null);
  const [passLoading, setPassLoading] = useState(false);
  const [saving, setSaving]       = useState(false);
  const [saveMsg, setSaveMsg]     = useState<{ ok: boolean; text: string } | null>(null);
  const [verifyCode, setVerifyCode]   = useState("");
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyResult, setVerifyResult]   = useState<{ ok?: boolean; msg?: string } | null>(null);
  const [isVerified, setIsVerified] = useState(!!user.emailVerified);
  const [resendLoading, setResendLoading] = useState(false);
  const loggingOut = false;
  const handleLogout = () => {
    if (typeof window !== "undefined") {
      window.location.assign("/login");
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMsg(null);
    try {
      const res = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          gender: form.gender,
          birthDate: form.birthDate,
          governorate: form.governorate,
          address: form.address,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setSaveMsg({ ok: true, text: t("✅ تم حفظ البيانات بنجاح", "✅ Profile updated successfully") });
        setTimeout(() => window.location.reload(), 1000);
      } else {
        setSaveMsg({ ok: false, text: json.error ?? t("تعذر الحفظ", "Could not save") });
      }
    } catch {
      setSaveMsg({ ok: false, text: t("حدث خطأ، حاولي مرة أخرى", "Something went wrong") });
    } finally {
      setSaving(false);
    }
  };

  const joined = format(new Date(user.createdAt), "d MMMM yyyy", { locale: lang === "en" ? enUS : ar });

  const submitVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyLoading(true);
    setVerifyResult(null);
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: verifyCode }),
      });
      const data = await res.json();
      if (res.ok) {
        setIsVerified(true);
        setVerifyResult({ ok: true, msg: t("✅ تم تفعيل بريدك الإلكتروني بنجاح!", "✅ Your email has been verified successfully!") });
      } else {
        setVerifyResult({ ok: false, msg: data.error ?? t("كود غير صحيح", "Invalid code") });
      }
    } catch {
      setVerifyResult({ ok: false, msg: t("حدث خطأ، حاولي مرة أخرى", "Something went wrong. Please try again.") });
    } finally {
      setVerifyLoading(false);
    }
  };

  const resendCode = async () => {
    setResendLoading(true);
    try {
      await fetch("/api/auth/resend-verification", { method: "POST" });
      setVerifyResult({ ok: true, msg: t("📧 تم إرسال كود جديد على بريدك الإلكتروني", "📧 A new code has been sent to your email") });
    } catch {
      setVerifyResult({ ok: false, msg: t("تعذر إرسال الكود", "Could not send the code") });
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {saveMsg && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-6 py-3 rounded-xl font-bold shadow-xl text-white ${saveMsg.ok ? "bg-green-600" : "bg-red-600"}`}>
          {saveMsg.text}
        </div>
      )}

      {/* Email verification banner */}
      {!isVerified && (
        <div className="bg-yellow-900/30 border border-yellow-600/40 rounded-2xl p-5">
          <div className="flex items-center gap-3 mb-3">
            <span className="text-2xl">📧</span>
            <div>
              <div className="text-yellow-400 font-black text-sm">{t("بريدك الإلكتروني غير مفعّل", "Your email is not verified")}</div>
              <div className="text-gray-400 text-xs mt-0.5">{t("أدخلي كود التفعيل الذي أُرسل إلى", "Enter the verification code sent to")} <bdi className="font-medium">{user.email}</bdi></div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2 sm:hidden">
              <a
                href="/"
                className="flex items-center gap-1.5 rounded-xl border border-[#ffbcdb]/20 bg-white/5 px-3 py-2 text-sm text-[#d7aabd] transition-colors hover:text-white"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
                {t("الرئيسية", "Home")}
              </a>
              <button
                onClick={handleLogout}
                disabled={loggingOut}
                className="flex items-center gap-1.5 rounded-xl border border-pink-300/20 bg-pink-500/10 px-3 py-2 text-sm text-[#ffd6e7] transition-colors hover:bg-pink-500/15 disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4">
                  <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {loggingOut ? t("جاري الخروج...", "Logging out...") : t("تسجيل الخروج", "Log out")}
              </button>
            </div>
          </div>
          <form onSubmit={submitVerify} className="flex gap-2">
            <input
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              dir="ltr"
              maxLength={6}
              className="flex-1 bg-gray-800 border border-gray-700 focus:border-yellow-500 rounded-xl px-4 py-2.5 text-white text-center text-lg font-black tracking-widest outline-none"
            />
            <button
              type="submit"
              disabled={verifyLoading || verifyCode.length !== 6}
              className="bg-yellow-600 hover:bg-yellow-700 disabled:opacity-50 text-white font-black px-5 py-2.5 rounded-xl transition-colors text-sm whitespace-nowrap"
            >
              {verifyLoading ? "..." : t("تفعيل", "Verify")}
            </button>
          </form>
          {verifyResult && (
            <div className={`mt-2 text-sm font-bold ${verifyResult.ok ? "text-green-400" : "text-red-400"}`}>
              {verifyResult.msg}
            </div>
          )}
          <button onClick={resendCode} disabled={resendLoading} className="mt-2 text-xs text-gray-500 hover:text-yellow-400 transition-colors">
            {resendLoading ? t("جاري الإرسال...", "Sending...") : t("لم يصلك الكود؟ أعيدي الإرسال", "Didn't get the code? Resend")}
          </button>
        </div>
      )}

      {/* Profile card */}
      <div className={CARD + " flex items-center gap-5"}>
        <div className="flex-1 min-w-0">
          <div className="text-white font-black text-xl truncate">{user.name}</div>
          <div className="flex items-center gap-2 text-gray-400 text-sm" dir="ltr">
            {user.email}
            {isVerified
              ? <span className="text-green-400 text-xs">{t("✅ مفعّل", "✅ Verified")}</span>
              : <span className="text-yellow-500 text-xs">{t("⚠️ غير مفعّل", "⚠️ Unverified")}</span>
            }
          </div>
          <div className="flex items-center gap-3 mt-2">
            <span className="text-xs bg-red-600/20 text-red-400 border border-red-600/30 px-2 py-0.5 rounded-full font-bold">
              {user.role === "admin" ? t("مدير", "Admin") : user.role === "staff" ? t("إدارة", "Staff") : user.role === "trainer" ? t("مدرب", "Trainer") : user.role === "contracts_manager" ? t("مدير عقود", "Contracts Manager") : user.role === "head_coach" ? t("كبير المدربين", "Head Coach") : user.role === "accountant" ? t("محاسب", "Accountant") : user.role === "nutritionist" ? t("أخصائية تغذية", "Nutritionist") : t("عضو", "Member")}
            </span>
            <span className="text-gray-600 text-xs">{t("عضو منذ", "Member since")} {joined}</span>
          </div>
        </div>
      </div>

      {/* Avatar picker */}
      <div className={CARD}>
        <AvatarSection avatar={avatar} name={user.name} onAvatarChange={setAvatar} />
      </div>

      {/* Edit form */}
      <div
        id="profile-edit-form"
        className={CARD + (!profileComplete ? " ring-2 ring-pink-500/50 ring-offset-2 ring-offset-[#2a0f1b]" : "")}
      >
        {!profileComplete && (
          <div className="mb-4 flex items-start gap-3 rounded-xl border border-pink-500/35 bg-pink-500/10 px-4 py-3">
            <span className="mt-0.5 shrink-0 text-xl">🎁</span>
            <div>
              <div className="text-sm font-black text-pink-300">
                {t(`اكملي بياناتك واحصلي على ${profilePoints} فيتزونة!`, `Complete your profile and earn ${profilePoints} points!`)}
              </div>
              <div className="mt-0.5 text-xs text-[#c896aa]">
                {t("أضيفي رقم هاتفك، تاريخ ميلادك، ومحافظتك لتفعيل المكافأة", "Add your phone number, birth date, and governorate to unlock the reward")}
              </div>
            </div>
          </div>
        )}
        <h3 className="text-white font-black mb-4">{t("تعديل البيانات الشخصية", "Edit personal information")}</h3>
        <form onSubmit={save} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-500 text-xs mb-1.5">{t("الاسم الكامل", "Full name")}</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={INPUT} />
            </div>
            <div>
              <label className="block text-gray-500 text-xs mb-1.5">{t("رقم الهاتف", "Phone number")}</label>
              <input
                  value={form.phone}
                  readOnly
                  className={INPUT + " opacity-75"}
                  dir="ltr"
                  placeholder="01XXXXXXXXX"
                  aria-label={t("رقم الهاتف المسجل", "Registered phone number")}
                />
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event("fitzone:verify-profile-phone"))}
                  className="mt-2 rounded-xl border border-pink-400/40 bg-pink-500/15 px-4 py-2 text-xs font-bold text-pink-200 hover:bg-pink-500/25"
                >
                  {t("توثيق أو تغيير رقم الهاتف", "Verify or change phone")}
                </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-500 text-xs mb-1.5">{t("الحالة الاجتماعية", "Marital status")}</label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className={INPUT}
              >
                <option value="">{t("اختاري", "Select")}</option>
                <option value="single_graduated">{t("آنسة وخلصت دراسة", "Single (Graduated)")}</option>
                <option value="married_new">{t("متزوجة جديد", "Newly Married")}</option>
                <option value="married_with_kids">{t("متزوجة وعندي أطفال", "Married with Kids")}</option>
                <option value="student">{t("طالبة", "Student")}</option>
              </select>
            </div>
            <div>
              <label className="block text-gray-500 text-xs mb-1.5">{t("تاريخ الميلاد", "Date of birth")}</label>
              <input
                type="date"
                value={form.birthDate}
                onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                className={INPUT}
                dir="ltr"
                max={new Date().toISOString().slice(0, 10)}
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-500 text-xs mb-1.5">{t("المحافظة", "Governorate")}</label>
              <select
                value={form.governorate}
                onChange={(e) => setForm({ ...form, governorate: e.target.value })}
                className={INPUT}
              >
                <option value="">{t("اختاري المحافظة", "Select governorate")}</option>
                {[
                  "القاهرة","الجيزة","الإسكندرية","الدقهلية","البحر الأحمر","البحيرة","الفيوم",
                  "الغربية","الإسماعيلية","المنوفية","المنيا","القليوبية","الوادي الجديد","السويس",
                  "أسوان","أسيوط","بني سويف","بور سعيد","دمياط","جنوب سيناء","كفر الشيخ",
                  "مطروح","الأقصر","قنا","شمال سيناء","الشرقية","سوهاج",
                ].map((gov) => (
                  <option key={gov} value={gov}>{gov}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-gray-500 text-xs mb-1.5">{t("البريد الإلكتروني", "Email")}</label>
              <input value={user.email} disabled className={INPUT + " opacity-50 cursor-not-allowed"} dir="ltr" />
            </div>
          </div>

          <div>
            <label className="block text-gray-500 text-xs mb-1.5">{t("العنوان التفصيلي", "Address")}</label>
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className={INPUT}
              placeholder={t("الشارع والحي...","Street, district...")}
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-black px-6 py-2.5 rounded-xl transition-colors text-sm"
          >
            {saving ? t("جاري الحفظ...", "Saving...") : t("💾 حفظ التغييرات", "💾 Save changes")}
          </button>
        </form>
      </div>

      {/* Change password */}
      <div className={CARD}>
        <h3 className="text-white font-black mb-1">
          {user.hasPassword ? t("تغيير كلمة المرور", "Change password") : t("إنشاء كلمة مرور", "Create a password")}
        </h3>
        {!user.hasPassword && (
          <p className="text-gray-400 text-xs mb-4">
            {t("حسابك مرتبط بجوجل. يمكنك إنشاء كلمة مرور لتسجيل الدخول بالبريد الإلكتروني أيضاً.", "Your account is linked with Google. You can create a password to also log in with your email.")}
          </p>
        )}
        {user.hasPassword && <div className="mb-4" />}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPassMsg(null);
            setPassLoading(true);
            try {
              const res = await fetch("/api/me/change-password", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  currentPassword: passForm.current || undefined,
                  newPassword: passForm.next,
                  confirmPassword: passForm.confirm,
                }),
              });
              const data = await res.json().catch(() => null);
              if (!res.ok) {
                setPassMsg({ ok: false, text: data?.error || t("حدث خطأ. حاولي مرة أخرى.", "Something went wrong. Please try again.") });
              } else {
                setPassMsg({ ok: true, text: t("✅ تم تحديث كلمة المرور بنجاح.", "✅ Password updated successfully.") });
                setPassForm({ current: "", next: "", confirm: "" });
              }
            } catch {
              setPassMsg({ ok: false, text: t("تعذر الاتصال بالخادم.", "Could not connect to the server.") });
            } finally {
              setPassLoading(false);
            }
          }}
          className="space-y-4"
        >
          {passMsg && (
            <div className={`rounded-xl px-4 py-3 text-sm font-bold ${passMsg.ok ? "bg-green-900/30 border border-green-500/30 text-green-400" : "bg-red-950/40 border border-red-500/30 text-red-300"}`}>
              {passMsg.text}
            </div>
          )}

          {user.hasPassword && (
            <div>
              <label className="block text-gray-500 text-xs mb-1.5">{t("كلمة المرور الحالية", "Current password")}</label>
              <input type="password" value={passForm.current} onChange={(e) => setPassForm({ ...passForm, current: e.target.value })} className={INPUT} placeholder="••••••••" dir="ltr" required />
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-500 text-xs mb-1.5">{t("كلمة المرور الجديدة", "New password")}</label>
              <input type="password" value={passForm.next} onChange={(e) => setPassForm({ ...passForm, next: e.target.value })} className={INPUT} placeholder="••••••••" dir="ltr" required />
            </div>
            <div>
              <label className="block text-gray-500 text-xs mb-1.5">{t("تأكيد كلمة المرور", "Confirm password")}</label>
              <input type="password" value={passForm.confirm} onChange={(e) => setPassForm({ ...passForm, confirm: e.target.value })} className={INPUT} placeholder="••••••••" dir="ltr" required />
            </div>
          </div>

          <button type="submit" disabled={passLoading} className="bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-white font-bold px-6 py-2.5 rounded-xl transition-colors text-sm">
            {passLoading
              ? t("جارٍ الحفظ...", "Saving...")
              : user.hasPassword
                ? t("🔒 تحديث كلمة المرور", "🔒 Update password")
                : t("🔒 إنشاء كلمة المرور", "🔒 Create password")}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Tab: Membership ──────────────────────────────────────────────────────────

function listToText(items: string[]) {
  return items.join("\n");
}

function textToList(value: string) {
  return value
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function TrainerProfileTab() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [profile, setProfile] = useState<TrainerProfileData | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/me/trainer-profile", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error ?? t("Could not load trainer profile.", "Could not load trainer profile."));
      }
      setProfile(json.trainer ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Could not load trainer profile.", "Could not load trainer profile."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProfile();
  }, []);

  const uploadAsset = async (file: File, kind: "image" | "certificate") => {
    setUploading(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/me/trainer-profile/uploads", { method: "POST", body: formData });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.url) {
        throw new Error(json.error ?? t("Could not upload the image right now.", "Could not upload the image right now."));
      }

      setProfile((current) => {
        if (!current) return current;
        if (kind === "image") return { ...current, image: json.url as string };
        const label = typeof json.fileName === "string" ? json.fileName.replace(/\.[^.]+$/, "") : file.name.replace(/\.[^.]+$/, "");
        return {
          ...current,
          certificateFiles: [...(current.certificateFiles ?? []), { url: json.url as string, label }],
        };
      });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : t("Could not upload the image right now.", "Could not upload the image right now.") });
    } finally {
      setUploading(false);
    }
  };

  const saveProfile = async () => {
    if (!profile) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/me/trainer-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error ?? t("Could not save trainer profile.", "Could not save trainer profile."));
      }
      setMessage({ ok: true, text: t("Trainer profile saved successfully.", "Trainer profile saved successfully.") });
      await loadProfile();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : t("Could not save trainer profile.", "Could not save trainer profile.") });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className={CARD + " text-center py-10 text-sm text-[#d7aabd]"}>{t("Loading trainer profile...", "Loading trainer profile...")}</div>;
  }

  if (error || !profile) {
    return (
      <div className={CARD + " space-y-4"}>
        <div className="text-lg font-black text-white">{t("Trainer profile is unavailable", "Trainer profile is unavailable")}</div>
        <div className="text-sm leading-7 text-[#d7aabd]">{error ?? t("There is no trainer profile linked to this account yet.", "There is no trainer profile linked to this account yet.")}</div>
        <button onClick={() => void loadProfile()} className="rounded-xl bg-pink-600 px-5 py-2.5 text-sm font-black text-white">{t("Retry", "Retry")}</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className={CARD + " space-y-4"}>
        <div>
          <h3 className="text-xl font-black text-white">{t("Trainer profile", "Trainer profile")}</h3>
          <p className="mt-2 text-sm leading-7 text-[#d7aabd]">{t("You can update the public details shown on the trainers page, including bio, image, and certificates.", "You can update the public details shown on the trainers page, including bio, image, and certificates.")}</p>
        </div>
        {message ? <div className={message.ok ? "rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200" : "rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"}>{message.text}</div> : null}
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("Name", "Name")}</label>
            <input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} className={INPUT} />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("Name in English", "Name in English")}</label>
            <input value={profile.nameEn ?? ""} onChange={(e) => setProfile({ ...profile, nameEn: e.target.value })} className={INPUT} dir="ltr" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("Specialty", "Specialty")}</label>
            <input value={profile.specialty} onChange={(e) => setProfile({ ...profile, specialty: e.target.value })} className={INPUT} />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("Specialty in English", "Specialty in English")}</label>
            <input value={profile.specialtyEn ?? ""} onChange={(e) => setProfile({ ...profile, specialtyEn: e.target.value })} className={INPUT} dir="ltr" />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("Bio", "Bio")}</label>
            <textarea value={profile.bio ?? ""} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} rows={5} className={INPUT + " resize-none"} />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("Bio in English", "Bio in English")}</label>
            <textarea value={profile.bioEn ?? ""} onChange={(e) => setProfile({ ...profile, bioEn: e.target.value })} rows={5} className={INPUT + " resize-none"} dir="ltr" />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("Certifications", "Certifications")}</label>
            <textarea value={listToText(profile.certifications)} onChange={(e) => setProfile({ ...profile, certifications: textToList(e.target.value) })} rows={5} className={INPUT + " resize-none"} />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("Certifications in English", "Certifications in English")}</label>
            <textarea value={listToText(profile.certificationsEn ?? [])} onChange={(e) => setProfile({ ...profile, certificationsEn: textToList(e.target.value) })} rows={5} className={INPUT + " resize-none"} dir="ltr" />
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[0.9fr,1.1fr]">
        <div className={CARD + " space-y-4"}>
          <div className="text-sm font-bold text-white">{t("Profile image", "Profile image")}</div>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadAsset(file, "image"); e.currentTarget.value = ""; }} className="block w-full text-sm text-[#d7aabd] file:ml-3 file:rounded-lg file:border-0 file:bg-pink-600 file:px-4 file:py-2 file:text-sm file:font-bold file:text-white" />
          <input value={profile.image ?? ""} onChange={(e) => setProfile({ ...profile, image: e.target.value })} placeholder="https://example.com/trainer.jpg" className={INPUT} dir="ltr" />
          {uploading ? <div className="text-xs text-yellow-300">{t("Uploading files...", "Uploading files...")}</div> : null}
          {profile.image ? <div className="overflow-hidden rounded-2xl border border-[#ffbcdb]/15 bg-black/20"><img src={profile.image} alt={profile.name} className="h-[320px] w-full object-cover" /></div> : null}
        </div>

        <div className={CARD + " space-y-4"}>
          <div className="text-sm font-bold text-white">{t("Certificate images", "Certificate images")}</div>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadAsset(file, "certificate"); e.currentTarget.value = ""; }} className="block w-full text-sm text-[#d7aabd] file:ml-3 file:rounded-lg file:border-0 file:bg-sky-600 file:px-4 file:py-2 file:text-sm file:font-bold file:text-white" />
          {profile.certificateFiles && profile.certificateFiles.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {profile.certificateFiles.map((file, index) => (
                <div key={file.url + "-" + index} className="rounded-2xl border border-[#ffbcdb]/15 bg-black/20 p-3">
                  <div className="mb-3 overflow-hidden rounded-xl border border-[#ffbcdb]/10"><img src={file.url} alt={file.label || ("certificate-" + (index + 1))} className="h-36 w-full object-cover" /></div>
                  <input value={file.label} onChange={(e) => setProfile({ ...profile, certificateFiles: (profile.certificateFiles ?? []).map((entry, entryIndex) => entryIndex === index ? { ...entry, label: e.target.value } : entry) })} placeholder={t("شهادة " + (index + 1), "Certificate " + (index + 1))} className={INPUT} />
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <a href={file.url} target="_blank" rel="noreferrer" className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-200">{t("Open", "Open")}</a>
                    <button type="button" onClick={() => setProfile({ ...profile, certificateFiles: (profile.certificateFiles ?? []).filter((_, entryIndex) => entryIndex !== index) })} className="rounded-lg bg-red-950/50 px-3 py-2 text-xs font-bold text-red-300">{t("Delete", "Delete")}</button>
                  </div>
                </div>
              ))}
            </div>
          ) : <div className="rounded-2xl border border-dashed border-[#ffbcdb]/20 px-4 py-8 text-center text-sm text-[#d7aabd]">{t("No certificate images uploaded yet.", "No certificate images uploaded yet.")}</div>}
        </div>
      </div>

      <div className="flex justify-end">
        <button onClick={() => void saveProfile()} disabled={saving || uploading} className="rounded-xl bg-pink-600 px-6 py-3 text-sm font-black text-white disabled:opacity-50">
          {saving ? t("Saving...", "Saving...") : t("Save trainer profile", "Save trainer profile")}
        </button>
      </div>
    </div>
  );
}

function usePendingPaymentMinutes(pendingPayment: AccountData["pendingPayment"]) {
  const getRemaining = () => pendingPayment
    ? Math.max(0, Math.ceil((new Date(pendingPayment.pendingExpiresAt).getTime() - Date.now()) / 60_000))
    : 0;
  const [minutesRemaining, setMinutesRemaining] = useState(getRemaining);

  useEffect(() => {
    setMinutesRemaining(getRemaining());
    const timer = window.setInterval(() => setMinutesRemaining(getRemaining()), 15_000);
    return () => window.clearInterval(timer);
  }, [pendingPayment?.pendingExpiresAt]);

  return minutesRemaining;
}

function MembershipTab({ membership, pendingPayment }: { membership: AccountData["membership"]; pendingPayment: AccountData["pendingPayment"] }) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const minutesRemaining = usePendingPaymentMinutes(pendingPayment);

  const pendingBanner = pendingPayment ? (
    <div className="mb-4 rounded-2xl border-2 border-amber-400/60 bg-gradient-to-br from-amber-950/60 to-orange-950/50 p-5 shadow-lg shadow-amber-900/20">
      {/* Header */}
      <div className="flex items-center gap-2 mb-3">
        <span className="text-xl animate-pulse">⚠️</span>
        <span className="text-amber-300 font-black text-base">
          {t("اشتراكك في انتظار إتمام الدفع", "Your subscription is awaiting payment")}
        </span>
      </div>
      {/* Plan & amount */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="text-white font-black text-lg">{pendingPayment.plan}</div>
          <div className="text-amber-200 text-sm">
            {t(`المبلغ المطلوب: ${pendingPayment.amount.toLocaleString("ar-EG")} ج.م`, `Amount due: ${pendingPayment.amount.toLocaleString("en-US")} EGP`)}
          </div>
          {/* Countdown */}
          <div className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 mt-1 text-xs font-black ${minutesRemaining <= 30 ? "bg-red-500/20 text-red-300 border border-red-500/40" : "bg-amber-500/15 text-amber-300 border border-amber-500/30"}`}>
            <span>⏱</span>
            <span>
              {minutesRemaining <= 30
                ? t(`تبقّى أقل من ${minutesRemaining} دقيقة فقط!`, `Less than ${minutesRemaining} minutes left!`)
                : t(`ينتهي خلال ${minutesRemaining} دقيقة`, `Expires in ${minutesRemaining} minutes`)}
            </span>
          </div>
        </div>
        {/* CTA */}
        <div className="flex flex-col gap-2 shrink-0">
          {pendingPayment.transactionId ? (
            <a href={`/payment/verify?transactionId=${encodeURIComponent(pendingPayment.transactionId)}`}
               className="rounded-xl bg-amber-500 hover:bg-amber-400 transition-colors px-5 py-2.5 text-sm font-black text-black text-center">
              ⚡ {t("إتمام الدفع الآن", "Pay now")}
            </a>
          ) : pendingPayment.checkoutUrl ? (
            <a href={pendingPayment.checkoutUrl}
               className="rounded-xl bg-amber-500 hover:bg-amber-400 transition-colors px-5 py-2.5 text-sm font-black text-black text-center">
              ⚡ {t("إتمام الدفع الآن", "Pay now")}
            </a>
          ) : null}
        </div>
      </div>
      {/* Warning note */}
      <div className="mt-3 rounded-xl bg-black/30 border border-amber-500/20 px-4 py-2.5 text-xs text-amber-200/80 leading-relaxed">
        {t(
          "⚠️ الحجز في انتظار الدفع وسيتم إلغاؤه تلقائيًا بعد 60 دقيقة.",
          "⚠️ This reservation is awaiting payment and will be automatically cancelled after 60 minutes.",
        )}
      </div>
    </div>
  ) : null;

  if (!membership) {
    return (
      <div className="space-y-4">
        {pendingBanner}
        <div className={CARD + " text-center py-12"}>
          <div className="text-5xl mb-4">💳</div>
          <h3 className="text-white font-black text-xl mb-2">{t("لا يوجد اشتراك نشط", "No active membership")}</h3>
          <p className="text-gray-400 mb-6">{t("اشترك الآن وابدأ رحلتك الرياضية", "Subscribe now and start your fitness journey")}</p>
          <a href="/#plans" className="inline-block bg-red-600 hover:bg-red-700 text-white font-black px-8 py-3 rounded-xl transition-colors">
            {t("🔥 اشترك الآن", "🔥 Subscribe now")}
          </a>
        </div>
      </div>
    );
  }

  const start = new Date(membership.startDate);
  const end   = new Date(membership.endDate);
  const today = new Date();
  const totalDays   = differenceInDays(end, start);
  const remaining   = Math.max(0, differenceInDays(end, today));
  const elapsed     = totalDays - remaining;
  const progress    = Math.min(100, Math.round((elapsed / totalDays) * 100));
  const classesLeft = membership.maxClasses === -1 ? null : membership.maxClasses - membership.classesUsed;

  return (
    <div className="space-y-5">
      {pendingBanner}
      {/* Main plan card */}
      <div className="fz-mem-hero bg-gradient-to-br from-red-950/40 to-black border border-red-600/40 rounded-2xl p-6">
        <div className="flex items-start justify-between mb-4">
          <div>
            <div className="text-gray-400 text-xs mb-1">{t("باقتك الحالية", "Your current plan")}</div>
            <div className="text-3xl font-black text-white">{membership.plan}</div>
          </div>
          <span className={`text-xs px-3 py-1.5 rounded-full font-black ${STATUS_MAP[membership.status]?.color ?? "text-white bg-gray-700"}`}>
            {lang === "en"
              ? ({
                  active: "Active",
                  expired: "Expired",
                  cancelled: "Cancelled",
                  pending: "Pending",
                  confirmed: "Confirmed",
                } as Record<string, string>)[membership.status] ?? membership.status
              : STATUS_MAP[membership.status]?.label ?? membership.status}
          </span>
        </div>

        {/* Progress */}
        <div className="mb-4">
          <div className="flex justify-between text-xs text-gray-400 mb-2">
            <span>{t("بدأت", "Started")} {format(start, "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}</span>
            <span>{t("تنتهي", "Ends")} {format(end, "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}</span>
          </div>
          <div className="h-2.5 bg-gray-800 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${remaining <= 7 ? "bg-red-500" : "bg-gradient-to-r from-red-600 to-yellow-500"}`}
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex justify-between text-xs mt-1">
            <span className="text-gray-500">{formatMoney(elapsed, lang)} {t("يوم مضى", "days passed")}</span>
            <span className={remaining <= 7 ? "text-red-400 font-bold" : "text-green-400 font-bold"}>{formatMoney(remaining, lang)} {t("يوم متبقٍ", "days left")}</span>
          </div>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-black/40 rounded-xl p-3 text-center">
            <div className="text-yellow-400 font-black text-lg">{remaining}</div>
            <div className="text-gray-500 text-xs">{t("يوم متبقي", "Days left")}</div>
          </div>
          <div className="bg-black/40 rounded-xl p-3 text-center">
            <div className="text-white font-black text-lg">{membership.classesUsed}</div>
            <div className="text-gray-500 text-xs">{t("كلاسات حضرتها", "Classes attended")}</div>
          </div>
          <div className="bg-black/40 rounded-xl p-3 text-center">
            <div className="text-green-400 font-black text-lg">{classesLeft === null ? "∞" : classesLeft}</div>
            <div className="text-gray-500 text-xs">{t("كلاسات متبقية", "Classes left")}</div>
          </div>
        </div>
      </div>

      {/* Features */}
      <div className={CARD}>
        <h3 className="text-white font-black mb-4">{t("مميزات باقتك", "Plan features")}</h3>
        <div className="space-y-2.5">
          {membership.features.map((f, i) => (
            <div key={i} className="flex items-center gap-3 text-gray-300 text-sm">
              <span className="text-red-500 font-black shrink-0">✓</span>
              {f}
            </div>
          ))}
        </div>
      </div>

      {/* ── Renewal CTA — always visible, urgency level changes ── */}
      {membership.status === "expired" || membership.status === "cancelled" ? (
        /* Expired / cancelled — full-width urgent block */
        <div className="rounded-2xl overflow-hidden border border-red-500/50"
          style={{ background: "linear-gradient(135deg,rgba(180,0,30,.25),rgba(80,0,20,.35))" }}>
          <div className="p-5">
            <div className="flex items-center gap-3 mb-3">
              <span className="text-3xl">⛔</span>
              <div>
                <div className="text-red-300 font-black text-base">
                  {t("اشتراكك منتهي", "Your membership has expired")}
                </div>
                <div className="text-gray-400 text-xs mt-0.5">
                  {t("جددي اشتراكك الآن وعودي لتمارينك", "Renew your membership and get back to training")}
                </div>
              </div>
            </div>
            <a href="/#plans"
              className="flex items-center justify-center gap-2 w-full bg-red-600 hover:bg-red-500 text-white font-black py-3 rounded-xl transition-colors text-sm">
              🔄 {t("جدد الاشتراك الآن", "Renew membership now")}
            </a>
          </div>
        </div>

      ) : remaining <= 7 ? (
        /* ≤ 7 days — urgent warning */
        <div className="rounded-2xl border border-orange-500/50 bg-orange-950/25 p-5">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <div className="text-orange-300 font-black flex items-center gap-2">
                <span>⚠️</span>
                {t(`ينتهي خلال ${remaining} ${remaining === 1 ? "يوم" : "أيام"}`,
                   `Expires in ${remaining} ${remaining === 1 ? "day" : "days"}`)}
              </div>
              <div className="text-gray-400 text-xs mt-1">
                {t("جددي الآن قبل انقطاع الخدمة", "Renew now before your access ends")}
              </div>
            </div>
          </div>
          <a href="/#plans"
            className="flex items-center justify-center gap-2 w-full bg-orange-600 hover:bg-orange-500 text-white font-black py-2.5 rounded-xl transition-colors text-sm">
            ⚡ {t("جدد الآن", "Renew now")}
          </a>
        </div>

      ) : remaining <= 300 ? (
        /* ≤ 30 days — soft reminder */
        <div className="rounded-2xl border border-yellow-600/30 bg-yellow-950/15 p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-yellow-400 font-bold text-sm">
              🕐 {t(`${remaining} يوم متبقي على انتهاء اشتراكك`, `${remaining} days left on your membership`)}
            </div>
            <div className="text-gray-500 text-xs mt-0.5">
              {t("يمكنك التجديد المبكر في أي وقت", "You can renew early at any time")}
            </div>
          </div>
          <a href="/#plans"
            className="shrink-0 border border-yellow-500/50 text-yellow-400 hover:bg-yellow-500/10 font-black px-4 py-2 rounded-xl transition-colors text-sm whitespace-nowrap">
            {t("جدد مبكراً", "Renew early")}
          </a>
        </div>

      ) : (
        /* Active, > 30 days — minimal upgrade nudge */
        <div className="rounded-2xl border border-white/8 bg-white/3 p-4 flex items-center justify-between gap-4">
          <div className="text-gray-400 text-sm">
            {t("هل تريدين ترقية باقتك أو تجديدها مبكراً؟", "Want to upgrade or renew your plan early?")}
          </div>
          <a href="/#plans"
            className="shrink-0 border border-pink-500/40 text-pink-300 hover:bg-pink-500/10 font-bold px-4 py-2 rounded-xl transition-colors text-sm whitespace-nowrap">
            {t("عرض الباقات", "View plans")}
          </a>
        </div>
      )}

      {/* ── Cancel membership → contact admin ── */}
      {membership.status === "active" && (
        <div className="rounded-2xl border border-white/5 bg-white/2 p-4 text-center">
          <p className="text-xs text-gray-500 mb-2.5">
            {t(
              "هل تريدين إلغاء اشتراكك؟ يمكنك التواصل مع الإدارة مباشرةً عبر واتساب.",
              "Want to cancel your membership? Contact the team directly via WhatsApp.",
            )}
          </p>
          <a
            href={`https://wa.me/201001514535?text=${encodeURIComponent(lang === "ar" ? "أريد إلغاء اشتراكي في FitZone" : "I would like to cancel my FitZone membership")}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-green-600/20 border border-green-500/30 text-green-400 hover:bg-green-600/30 px-4 py-2 text-xs font-bold transition-colors"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
              <path d="M12 0C5.373 0 0 5.373 0 12c0 2.123.553 4.116 1.524 5.847L.057 23.571a.5.5 0 0 0 .612.612l5.724-1.467A11.945 11.945 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.814 9.814 0 0 1-5.044-1.393l-.361-.215-3.397.871.886-3.309-.235-.381A9.818 9.818 0 0 1 2.182 12C2.182 6.57 6.57 2.182 12 2.182c5.43 0 9.818 4.388 9.818 9.818 0 5.43-4.388 9.818-9.818 9.818z"/>
            </svg>
            {t("تواصل عبر واتساب", "Contact via WhatsApp")}
          </a>
        </div>
      )}
    </div>
  );
}

function AttendanceQrPanel() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [passes, setPasses] = useState<AttendancePassSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/me/attendance-pass", { cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (!cancelled) setError(payload.error ?? t("تعذر تحميل كود الحضور.", "Unable to load attendance QR."));
          return;
        }
        if (!cancelled) {
          setPasses(Array.isArray(payload.passes) ? payload.passes : []);
        }
      } catch {
        if (!cancelled) setError(t("تعذر تحميل كود الحضور.", "Unable to load attendance QR."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [lang]);

  if (loading) {
    return (
      <div className={CARD}>
        <h3 className="mb-3 text-white font-black">{t("كود الحضور", "Attendance QR")}</h3>
        <p className="text-sm text-[#d7aabd]">{t("جارٍ تحميل كود الحضور...", "Loading attendance QR...")}</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className={CARD}>
        <h3 className="mb-3 text-white font-black">{t("كود الحضور", "Attendance QR")}</h3>
        <p className="text-sm text-red-300">{error}</p>
      </div>
    );
  }

  if (passes.length === 0) return null;

  return (
    <div className={CARD}>
      <div className="mb-4 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-white font-black">{t("كود الحضور", "Attendance QR")}</h3>
          <p className="mt-1 text-sm text-[#d7aabd]">
            {t("اعرضي هذا الكود عند الوصول للجيم ليتم تسجيل حضورك مباشرة.", "Show this code at the gym entrance so staff can check you in instantly.")}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {passes.map((pass) => (
          <div key={pass.id} className="rounded-2xl border border-[#ffbcdb]/15 bg-black/20 p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-black text-white">{pass.label}</div>
                <div className="mt-1 text-xs text-[#d7aabd]">
                  {pass.kind === "membership"
                    ? t("صالح لحضور الكلاس المحجوز", "Valid for booked class attendance")
                    : pass.privateType === "mini_private"
                      ? t("صالح للميني برايفيت", "Valid for mini private sessions")
                      : t("صالح للبرايفيت", "Valid for private sessions")}
                </div>
              </div>
              <span className="rounded-full bg-pink-500/15 px-2.5 py-1 text-[11px] font-bold text-pink-200">
                {pass.kind === "membership"
                  ? t("اشتراك", "Membership")
                  : pass.kind === "offer_box"
                    ? t("عرض مستقل", "Independent offer")
                    : t("جلسة خاصة", "Private")}
              </span>
            </div>

            <div className="mx-auto mb-3 flex w-full max-w-[240px] justify-center overflow-hidden rounded-2xl bg-white p-3">
              <img src={pass.qrDataUrl} alt={pass.label} className="h-auto w-full" />
            </div>

            <div className="space-y-2 text-xs text-[#d7aabd]">
              <div className="rounded-xl border border-[#ffbcdb]/10 bg-white/5 px-3 py-2">
                <span className="font-bold text-white">{t("الكود:", "Code:")}</span> {pass.code}
              </div>
              {typeof pass.remainingSessions === "number" ? (
                <div className="rounded-xl border border-[#ffbcdb]/10 bg-white/5 px-3 py-2">
                  <span className="font-bold text-white">{t("المتبقي:", "Remaining:")}</span> {pass.remainingSessions}
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function AccountOtherRights({ rights, onOpenOffers }: { rights: CustomerRight[]; onOpenOffers: () => void }) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const kindLabel = (r: CustomerRight) =>
    r.source === "friend_offer"
      ? t("عرض الصحاب", "Friends offer")
      : r.kind === "package"
        ? t("باقة", "Package")
        : r.kind === "direct_offer"
          ? t("عرض", "Offer")
          : t("بوكس العروض", "Offer box");
  const stateChip = (r: CustomerRight) =>
    r.state === "active"
      ? { text: t("شغال", "Active"), cls: "bg-emerald-500/15 text-emerald-200 border-emerald-400/30" }
      : r.state === "not_activated"
        ? { text: t("لسه ماتفعّلش", "Not activated yet"), cls: "bg-amber-500/15 text-amber-200 border-amber-400/30" }
        : { text: t("مستني التأكيد", "Awaiting confirmation"), cls: "bg-sky-500/15 text-sky-200 border-sky-400/30" };
  const fmt = (iso: string) => format(new Date(iso), "d MMM yyyy", { locale: lang === "en" ? enUS : ar });
  return (
    <div className={CARD + " mb-5"}>
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <h3 className="text-white font-black">{t("اشتراكاتك وعروضك الشغالة", "Your running subscriptions and offers")}</h3>
        <span className="text-xs text-[#d7aabd]">{rights.length} {t("عنصر", "items")}</span>
      </div>
      <div className="space-y-2">
        {rights.map((r) => {
          const chip = stateChip(r);
          const days = r.state === "active" && r.endDate ? Math.max(0, differenceInDays(new Date(r.endDate), new Date())) : null;
          return (
            <div key={r.id} className="rounded-xl border border-[#ffbcdb]/15 bg-black/25 p-3">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-pink-200">{kindLabel(r)}</div>
                  <div className="text-white font-black">{r.title}</div>
                </div>
                <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-black ${chip.cls}`}>{chip.text}</span>
              </div>
              {r.state === "active" && r.startDate && r.endDate ? (
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-gray-300">
                  <span>{t("من", "From")} {fmt(r.startDate)}</span>
                  <span>{t("إلى", "To")} {fmt(r.endDate)}</span>
                  {days != null ? <span className={days <= 7 ? "text-red-300" : "text-green-300"}>{days} {t("يوم متبقي", "days left")}</span> : null}
                </div>
              ) : null}
              {r.source === "offer_box" ? (
                <button type="button" onClick={onOpenOffers} className="mt-2 rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-black text-white hover:bg-pink-500">
                  {r.state === "not_activated" ? t("فعّليه واختاري مواعيدك", "Activate and pick your times") : t("التفاصيل والحجوزات", "Details and bookings")}
                </button>
              ) : r.state === "pending" ? (
                <p className="mt-2 text-xs text-sky-200/80">{t("هيتفعّل أول ما صاحباتك يكمّلوا الدفع أو الإدارة تأكّد.", "It starts once your friends finish paying or the team confirms.")}</p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AccountMembershipTab({
  membership,
  membershipHistory,
  privateApplications,
  pendingPayment,
  hasOtherRights = false,
}: {
  membership: AccountData["membership"];
  membershipHistory: AccountData["membershipHistory"];
  privateApplications: AccountData["privateApplications"];
  pendingPayment: AccountData["pendingPayment"];
  hasOtherRights?: boolean;
}) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const minutesRemaining = usePendingPaymentMinutes(pendingPayment);
  const currentMembership = membershipHistory.find((item) => item.id === membership?.id) ?? null;

  const pendingBanner = pendingPayment ? (
    <div className="rounded-2xl border-2 border-amber-400/60 bg-gradient-to-br from-amber-950/60 to-orange-950/50 p-5 shadow-lg shadow-amber-900/20">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-xl animate-pulse">⚠️</span>
        <span className="text-amber-300 font-black text-base">
          {t("اشتراكك في انتظار إتمام الدفع", "Your subscription is awaiting payment")}
        </span>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="text-white font-black text-lg">{pendingPayment.plan}</div>
          <div className="text-amber-200 text-sm">
            {t(`المبلغ المطلوب: ${pendingPayment.amount.toLocaleString("ar-EG")} ج.م`, `Amount due: ${pendingPayment.amount.toLocaleString("en-US")} EGP`)}
          </div>
          <div className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 mt-1 text-xs font-black ${minutesRemaining <= 30 ? "bg-red-500/20 text-red-300 border border-red-500/40" : "bg-amber-500/15 text-amber-300 border border-amber-500/30"}`}>
            <span>⏱</span>
            <span>
              {minutesRemaining <= 30
                ? t(`تبقّى أقل من ${minutesRemaining} دقيقة فقط!`, `Less than ${minutesRemaining} minutes left!`)
                : t(`ينتهي خلال ${minutesRemaining} دقيقة`, `Expires in ${minutesRemaining} minutes`)}
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2 shrink-0">
          {pendingPayment.transactionId ? (
            <a href={`/payment/verify?transactionId=${encodeURIComponent(pendingPayment.transactionId)}`}
               className="rounded-xl bg-amber-500 hover:bg-amber-400 transition-colors px-5 py-2.5 text-sm font-black text-black text-center">
              ⚡ {t("إتمام الدفع الآن", "Pay now")}
            </a>
          ) : pendingPayment.checkoutUrl ? (
            <a href={pendingPayment.checkoutUrl}
               className="rounded-xl bg-amber-500 hover:bg-amber-400 transition-colors px-5 py-2.5 text-sm font-black text-black text-center">
              ⚡ {t("إتمام الدفع الآن", "Pay now")}
            </a>
          ) : null}
        </div>
      </div>
      <div className="mt-3 rounded-xl bg-black/30 border border-amber-500/20 px-4 py-2.5 text-xs text-amber-200/80 leading-relaxed">
        {t(
          "⚠️ الحجز في انتظار الدفع وسيتم إلغاؤه تلقائيًا بعد 60 دقيقة.",
          "⚠️ This reservation is awaiting payment and will be automatically cancelled after 60 minutes.",
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className="space-y-5">
      {pendingBanner}
      {currentMembership ? (
        <div className="fz-mem-hero bg-gradient-to-br from-red-950/40 to-black border border-red-600/40 rounded-2xl p-6">
          <div className="flex items-start justify-between gap-4 mb-4 flex-wrap">
            <div>
              <div className="text-gray-400 text-xs mb-1">{t("اشتراكك الحالي", "Your current membership")}</div>
              <div className="text-3xl font-black text-white">{currentMembership.plan}</div>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <span className="rounded-full bg-pink-500/15 px-3 py-1 text-xs font-bold text-pink-200">
                  {getMembershipKindLabel(currentMembership.kind, lang)}
                </span>
                {currentMembership.offerTitle ? (
                  <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-200">
                    {currentMembership.offerTitle}
                  </span>
                ) : null}
              </div>
            </div>
            <span className={`text-xs px-3 py-1.5 rounded-full font-black ${STATUS_MAP[currentMembership.status]?.color ?? "text-white bg-gray-700"}`}>
              {STATUS_MAP[currentMembership.status]?.label ?? currentMembership.status}
            </span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-black/40 rounded-xl p-3 text-center">
              <div className="text-yellow-400 font-black text-lg">{Math.max(0, differenceInDays(new Date(currentMembership.endDate), new Date()))}</div>
              <div className="text-gray-500 text-xs">{t("أيام متبقية", "Days left")}</div>
            </div>
            <div className="bg-black/40 rounded-xl p-3 text-center">
              <div className="text-white font-black text-lg">{currentMembership.classesUsed}</div>
              <div className="text-gray-500 text-xs">{t("حصص حضرتها", "Attended sessions")}</div>
            </div>
            <div className="bg-black/40 rounded-xl p-3 text-center">
              <div className="text-blue-300 font-black text-lg">{currentMembership.sessionsReserved}</div>
              <div className="text-gray-500 text-xs">{t("محجوزة", "Reserved")}</div>
            </div>
            <div className="bg-black/40 rounded-xl p-3 text-center">
              <div className="text-green-400 font-black text-lg">{currentMembership.sessionsRemaining == null ? "∞" : currentMembership.sessionsRemaining}</div>
              <div className="text-gray-500 text-xs">{t("متاح للحجز", "Available to book")}</div>
            </div>
            <div className="bg-black/40 rounded-xl p-3 text-center">
              <div className="text-pink-300 font-black text-lg">{formatMoney(currentMembership.paymentAmount, lang)}</div>
              <div className="text-gray-500 text-xs">{t("المدفوع", "Paid")}</div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-3 text-xs text-gray-300">
            <span>{t("من", "From")} {format(new Date(currentMembership.startDate), "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}</span>
            <span>{t("إلى", "To")} {format(new Date(currentMembership.endDate), "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}</span>
            <span>{t("الدفع:", "Payment:")} {getPaymentMethodLabel(currentMembership.paymentMethod, lang)}</span>
          </div>
        </div>
      ) : hasOtherRights ? null : (
        <div className={CARD + " text-center py-10"}>
          <div className="text-5xl mb-4">💳</div>
          <h3 className="text-white font-black text-xl mb-2">{t("لا يوجد اشتراك نشط حالياً", "No active membership right now")}</h3>
          <p className="text-gray-400 mb-6">{t("لكن ستجدين هنا كل اشتراكاتك وعروضك وباقاتك السابقة.", "You will still find all your previous memberships, offers, and packages here.")}</p>
          <a href="/?page=memberships" className="inline-block bg-red-600 hover:bg-red-700 text-white font-black px-8 py-3 rounded-xl transition-colors">
            {t("عرض الاشتراكات", "Browse memberships")}
          </a>
        </div>
      )}

      <AttendanceQrPanel />

      <div className={CARD}>
        <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
          <h3 className="text-white font-black">{t("كل اشتراكاتك وعروضك وباقاتك", "All memberships, offers, and packages")}</h3>
          <span className="text-xs text-[#d7aabd]">{membershipHistory.length} {t("عنصر", "items")}</span>
        </div>
        {membershipHistory.length === 0 ? (
          <p className="text-sm text-[#d7aabd]">{t("لا توجد سجلات اشتراك حتى الآن.", "No membership records yet.")}</p>
        ) : (
          <div className="space-y-4">
            {membershipHistory.map((item) => (
              <div key={item.id} className={`rounded-2xl border p-4 space-y-4 ${item.status === "pending_payment" ? "border-amber-500/40 bg-amber-950/20" : "border-[#ffbcdb]/15 bg-white/5"}`}>
                {/* Pending payment notice */}
                {item.status === "pending_payment" && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
                    <div>
                      <div className="text-xs font-bold text-amber-300">
                        ⏳ {t("لم يكتمل الدفع بعد", "Payment not completed yet")}
                      </div>
                      <div className="text-sm text-amber-200 mt-0.5">
                        {t(`المبلغ المطلوب: ${item.paymentAmount.toLocaleString("ar-EG")} ج.م`, `Amount due: ${item.paymentAmount.toLocaleString("en-US")} EGP`)}
                      </div>
                    </div>
                    <a
                      href={
                        item.transactionId
                          ? `/payment/verify?transactionId=${encodeURIComponent(item.transactionId)}`
                          : item.checkoutUrl ?? "/#plans"
                      }
                      className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-black text-black hover:bg-amber-400 transition-colors whitespace-nowrap"
                    >
                      {t("⚡ متابعة الدفع", "⚡ Complete payment")}
                    </a>
                  </div>
                )}
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex items-start gap-3">
                    {item.image ? (
                      <img src={item.image} alt={item.plan} className="h-16 w-16 rounded-xl object-cover" />
                    ) : (
                      <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-pink-500/10 text-2xl">🎟️</div>
                    )}
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-black text-white">{item.plan}</h4>
                        <span className="rounded-full bg-pink-500/15 px-2.5 py-1 text-[11px] font-bold text-pink-200">
                          {getMembershipKindLabel(item.kind, lang)}
                        </span>
                        {item.offerTitle ? (
                          <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-200">
                            {item.offerTitle}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-3 text-xs text-[#d7aabd]">
                        <span>{t("من", "From")} {format(new Date(item.startDate), "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}</span>
                        <span>{t("إلى", "To")} {format(new Date(item.endDate), "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}</span>
                        <span>{t("الدفع:", "Payment:")} {getPaymentMethodLabel(item.paymentMethod, lang)}</span>
                        <span>{t("القيمة:", "Amount:")} {formatMoney(item.paymentAmount, lang)} {lang === "en" ? "EGP" : "ج.م"}</span>
                      </div>
                    </div>
                  </div>
                  {item.status === "pending_payment" ? (
                    <a
                      href={
                        item.transactionId
                          ? `/payment/verify?transactionId=${encodeURIComponent(item.transactionId)}`
                          : item.checkoutUrl ?? "/#plans"
                      }
                      className="shrink-0 rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-black text-center hover:bg-amber-400 transition-colors"
                    >
                      {t("⚡ متابعة الدفع", "⚡ Complete payment")}
                    </a>
                  ) : (
                    <span className={`text-xs px-3 py-1.5 rounded-full font-black ${STATUS_MAP[item.status]?.color ?? "text-white bg-gray-700"}`}>
                      {STATUS_MAP[item.status]?.label ?? item.status}
                    </span>
                  )}
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3">
                    <div className="text-xs text-[#d7aabd]">{t("الحصص المستخدمة", "Used sessions")}</div>
                    <div className="mt-1 text-sm font-bold text-white">{item.classesUsed}</div>
                  </div>
                  <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3">
                    <div className="text-xs text-[#d7aabd]">{t("الحصص المتبقية", "Remaining sessions")}</div>
                    <div className="mt-1 text-sm font-bold text-white">{item.sessionsRemaining == null ? t("غير محدود", "Unlimited") : item.sessionsRemaining}</div>
                  </div>
                  <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3">
                    <div className="text-xs text-[#d7aabd]">{t("الحجوزات المرتبطة", "Linked bookings")}</div>
                    <div className="mt-1 text-sm font-bold text-white">{item.bookedCount}</div>
                  </div>
                </div>

                {item.features.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {item.features.map((feature, index) => (
                      <span key={`${item.id}-feature-${index}`} className="rounded-full border border-[#ffbcdb]/15 bg-[#2f111d] px-3 py-1 text-xs text-[#ffdbe7]">
                        {feature}
                      </span>
                    ))}
                  </div>
                ) : null}

                {item.productRewards.length > 0 ? (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[#ffd6e7]">{t("المنتجات المرفقة", "Included products")}</div>
                    {item.productRewards.map((reward) => (
                      <div key={`${item.id}-${reward.productId}`} className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 px-3 py-2 text-sm text-gray-200">
                        {reward.name} × {reward.quantity}
                      </div>
                    ))}
                  </div>
                ) : null}

                {item.bookings.length > 0 ? (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[#ffd6e7]">{t("الحصص المحجوزة ضمن هذا الاشتراك", "Booked classes under this membership")}</div>
                    {item.bookings.slice(0, 4).map((booking) => (
                      <div key={booking.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#ffbcdb]/10 bg-black/20 px-3 py-2 text-sm">
                        <div>
                          <div className="font-bold text-white">{booking.className}</div>
                          <div className="text-xs text-[#d7aabd]">{booking.trainerName} • {format(new Date(booking.date), "d MMM yyyy", { locale: lang === "en" ? enUS : ar })} • {formatTime12Hour(booking.time, { meridiem: "en" })}</div>
                        </div>
                        <span className={`text-[11px] px-2 py-1 rounded-full font-bold ${STATUS_MAP[booking.status]?.color ?? "bg-gray-700 text-gray-300"}`}>
                          {STATUS_MAP[booking.status]?.label ?? booking.status}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={CARD}>
        <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
          <h3 className="text-white font-black">{t("جلسات البرايفيت والميني برايفيت", "Private and mini-private sessions")}</h3>
          <span className="text-xs text-[#d7aabd]">{privateApplications.length} {t("طلب", "requests")}</span>
        </div>
        {privateApplications.length === 0 ? (
          <p className="text-sm text-[#d7aabd]">{t("لا توجد جلسات خاصة مسجلة بعد.", "No private sessions recorded yet.")}</p>
        ) : (
          <div className="space-y-3">
            {privateApplications.map((application) => (
              <div key={application.id} className="rounded-2xl border border-[#ffbcdb]/15 bg-white/5 p-4 space-y-3">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3">
                    {application.trainerImage ? (
                      <img src={application.trainerImage} alt={application.trainerName} className="h-12 w-12 rounded-full object-cover" />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-pink-500/15">🎯</div>
                    )}
                    <div>
                      <div className="font-black text-white">{application.type === "mini_private" ? t("ميني برايفيت", "Mini-private") : t("برايفيت", "Private")}</div>
                      <div className="text-xs text-[#d7aabd]">{application.trainerName} • {application.trainerSpecialty}</div>
                    </div>
                  </div>
                  <span className={`text-xs px-3 py-1.5 rounded-full font-black ${STATUS_MAP[application.status]?.color ?? "bg-gray-700 text-gray-300"}`}>
                    {STATUS_MAP[application.status]?.label ?? application.status}
                  </span>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3 text-sm text-gray-200">
                    <div className="text-xs text-[#d7aabd] mb-1">{t("تاريخ الطلب", "Request date")}</div>
                    {format(new Date(application.createdAt), "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}
                  </div>
                  <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3 text-sm text-gray-200">
                    <div className="text-xs text-[#d7aabd] mb-1">{t("السعر", "Price")}</div>
                    {application.trainerPrice != null ? `${formatMoney(application.trainerPrice, lang)} ${lang === "en" ? "EGP" : "ج.م"}` : t("سيحدده المدرب", "Trainer will set it")}
                  </div>
                </div>
                {application.goals.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {application.goals.map((goal, index) => (
                      <span key={`${application.id}-goal-${index}`} className="rounded-full bg-pink-500/10 px-3 py-1 text-xs text-pink-100">
                        {goal}
                      </span>
                    ))}
                  </div>
                ) : null}
                {application.trainerNote ? (
                  <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3 text-sm text-gray-200">{application.trainerNote}</div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}


// ─── Tab: Bookings ────────────────────────────────────────────────────────────
function BookingsTabLegacy({ bookings }: { bookings: AccountData["bookings"] }) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "en" ? enText : arText);
  const [items, setItems] = useState(bookings);
  const [filter, setFilter] = useState<"upcoming" | "past">("upcoming");

  useEffect(() => {
    fetch("/api/me/bookings", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: AccountData["bookings"]) => { if (Array.isArray(data)) setItems(data); })
      .catch(() => {});
  }, []);
  const today = new Date();
  const upcoming = items.filter((b) => new Date(b.date) >= today && b.status === "confirmed");
  const past     = items.filter((b) => new Date(b.date) < today  || b.status === "attended" || b.status === "cancelled");
  const shown    = filter === "upcoming" ? upcoming : past;
  const TYPE_EMOJI: Record<string, string> = { cardio: "🏃", strength: "🏋️", yoga: "🧘", boxing: "🥊", swimming: "🏊", dance: "💃" };
  return (
    <div className="space-y-4">
      <div className="bg-pink-500/10 border border-pink-400/20 rounded-2xl p-4 text-xs text-pink-100">
        {t("لتعديل الموعد، استخدمي طلب تغيير الموعد. إلغاء الحجز يتم من خلال الإدارة فقط.", "To change your booking, use the reschedule request. Booking cancellation is available through administration only.")}
      </div>
      {/* Tabs */}
      <div className="flex gap-2">
        {[["upcoming", t(`القادمة (${upcoming.length})`, `Upcoming (${upcoming.length})`)], ["past", t(`السابقة (${past.length})`, `Past (${past.length})`)]].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v as typeof filter)} className={`px-5 py-2 rounded-xl text-sm font-bold transition-colors ${filter === v ? "bg-red-600 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}>
            {l}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <div className={CARD + " text-center py-10"}>
          <div className="text-4xl mb-3">📅</div>
          <p className="text-gray-400">{filter === "upcoming" ? t("لا توجد حجوزات قادمة حاليًا.", "There are no upcoming bookings right now.") : t("لا توجد حجوزات سابقة حتى الآن.", "There are no past bookings yet.")}</p>
          {filter === "upcoming" && (
            <a href="/#classes" className="mt-4 inline-block bg-red-600 text-white font-bold px-5 py-2 rounded-xl text-sm">{t("استعرضي الكلاسات", "Browse classes")}</a>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {shown.map((b) => (
            <div key={b.id} className={CARD + " flex items-center gap-4"}>
              <div className="text-3xl shrink-0">{TYPE_EMOJI[b.type] ?? ""}</div>
              <div className="flex-1 min-w-0">
                <div className="text-white font-black">{b.className}</div>
                <div className="text-gray-400 text-xs">{t("مع", "With")} {b.trainerName}</div>
                <div className="text-gray-500 text-xs mt-1">
                  {format(new Date(b.date), "EEEE d MMMM", { locale: lang === "en" ? enUS : ar })} {formatTime12Hour(b.time, { meridiem: "en" })}
                </div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <span className={`text-xs px-2.5 py-1 rounded-full font-bold ${STATUS_MAP[b.status]?.color ?? "bg-gray-700 text-gray-300"}`}>
                  {STATUS_MAP[b.status]?.label ?? b.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Tab: Orders ──────────────────────────────────────────────────────────────
function WeeklyBookingsSchedule({
  bookings,
}: {
  bookings: AccountData["bookings"];
}) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) =>
    lang === "ar" ? arText : enText;
  const [weekOffset, setWeekOffset] = useState(0);

  // Booking dates are Cairo calendar dates stored at UTC midnight.
  // Keep calendar arithmetic in UTC to avoid browser timezone shifts.
  const cairoParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const part = (type: string) =>
    cairoParts.find((item) => item.type === type)?.value ?? "";

  const todayKey = `${part("year")}-${part("month")}-${part("day")}`;
  const today = new Date(`${todayKey}T00:00:00.000Z`);
  const start = new Date(today);

  // Egyptian weekly schedule: Saturday through Friday.
  start.setUTCDate(
    start.getUTCDate() - ((start.getUTCDay() + 1) % 7) + weekOffset * 7,
  );

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return {
      key: date.toISOString().slice(0, 10),
      date,
    };
  });

  const weekEnd = days[6].date;
  const firstKey = days[0].key;
  const lastKey = days[6].key;

  const visible = bookings.filter((booking) => {
    const dateKey = booking.date.slice(0, 10);
    return (
      ["confirmed", "attended", "noshow"].includes(booking.status) &&
      dateKey >= firstKey &&
      dateKey <= lastKey
    );
  });

  const formatDate = (date: Date) =>
    date.toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    });

  const dayLabel = (date: Date) =>
    date.toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", {
      timeZone: "UTC",
      weekday: "long",
      day: "numeric",
      month: "short",
    });

  const sections = [
    { key: "morning", ar: "الجدول الصباحي", en: "Morning schedule" },
    { key: "evening", ar: "الجدول المسائي", en: "Evening schedule" },
  ] as const;

  return (
    <div className="schedule-shell account-weekly-schedule space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-black text-white">
            {t("جدولي الأسبوعي", "My weekly schedule")}
          </h3>
          <p className="mt-1 text-sm text-amber-200">
            {formatDate(start)} - {formatDate(weekEnd)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button"
            onClick={() => setWeekOffset((value) => value - 1)}
            className="rounded-xl bg-gray-800 px-3 py-2 text-sm font-bold text-white hover:bg-gray-700">
            {t("الأسبوع السابق", "Previous week")}
          </button>
          <button type="button"
            onClick={() => setWeekOffset(0)}
            className="rounded-xl bg-amber-500/15 px-3 py-2 text-sm font-bold text-amber-200 hover:bg-amber-500/25">
            {t("الأسبوع الحالي", "This week")}
          </button>
          <button type="button"
            onClick={() => setWeekOffset((value) => value + 1)}
            className="rounded-xl bg-gray-800 px-3 py-2 text-sm font-bold text-white hover:bg-gray-700">
            {t("الأسبوع التالي", "Next week")}
          </button>
        </div>
      </div>

      <p className="text-xs text-gray-300">
        {t(
          "يظهر هنا فقط جدول حجوزاتك الفعلية. طلب تغيير الموعد لا يغيّر حجزك إلا بعد موافقة الإدارة.",
          "Only your actual bookings appear here. A reschedule request does not change your booking until approved.",
        )}
      </p>

      {visible.length === 0 && (
        <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-center text-sm text-gray-300">
          {t("لا توجد حصص محجوزة في هذا الأسبوع.", "No booked classes this week.")}
        </div>
      )}

      {sections.map((section) => {
        const group = visible.filter((booking) => {
          const hour = Number(booking.time.split(":")[0]);
          return section.key === "morning" ? hour < 12 : hour >= 12;
        });
        if (group.length === 0) return null;

        const times = [...new Set(group.map((booking) => booking.time))]
          .sort((a, b) => a.localeCompare(b));

        return (
          <div key={section.key} className="schedule-block">
            <div className="schedule-block-title">
              {t(section.ar, section.en)}
            </div>
            <div className="schedule-outer">
              <div className="schedule-scroll" dir="rtl">
                <table className="schedule-table">
                  <thead>
                    <tr>
                      <th className="schedule-cell day-head">
                        {t("اليوم", "Day")}
                      </th>
                      {times.map((time) => (
                        <th key={time} className="schedule-cell time">
                          {formatTime12Hour(time, { locale: lang === "ar" ? "ar-EG" : "en-US" })}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {days.map((day) => (
                      <tr key={day.key}>
                        <th scope="row" className="schedule-cell day">
                          {dayLabel(day.date)}
                        </th>
                        {times.map((time) => {
                          const matches = group.filter(
                            (booking) =>
                              booking.date.slice(0, 10) === day.key &&
                              booking.time === time,
                          );
                          return (
                            <td key={`${day.key}-${time}`} className="schedule-cell">
                              {matches.map((booking) => (
                                <div
                                  key={booking.id}
                                  className="schedule-slot-item mb-2 rounded-xl border border-amber-400/20 bg-amber-400/10 p-2 text-center"
                                >
                                  <div className="text-sm font-black text-white">
                                    {booking.className}
                                  </div>
                                  <div className="mt-1 text-xs text-amber-200">
                                    {booking.trainerName}
                                  </div>
                                  <div className="mt-1 text-xs text-gray-300">
                                    {formatTime12Hour(booking.time, { locale: lang === "ar" ? "ar-EG" : "en-US" })}
                                  </div>
                                  {booking.status === "attended" && (
                                    <div className="mt-1 text-xs text-green-300">
                                      {t("تم الحضور", "Attended")}
                                    </div>
                                  )}
                                  {booking.status === "noshow" && (
                                    <div className="mt-1 text-xs text-rose-300">
                                      {t("غياب", "No-show")}
                                    </div>
                                  )}
                                  {booking.pendingReschedule && (
                                    <div className="mt-1 text-xs text-amber-300">
                                      {t("طلب تعديل قيد المراجعة", "Reschedule pending")}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
function BookingsTab({ bookings }: {
  bookings: AccountData["bookings"];
}) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [items, setItems] = useState(bookings);
  const [filter, setFilter] = useState<"upcoming" | "past" | "weekly">("upcoming");

  useEffect(() => {
    fetch("/api/me/bookings", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: AccountData["bookings"]) => { if (Array.isArray(data)) setItems(data); })
      .catch(() => {});
  }, []);
  const [editingBooking, setEditingBooking] = useState<AccountData["bookings"][number] | null>(null);
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(null);

  const [exchangeBooking, setExchangeBooking] =
    useState<AccountData["bookings"][number] | null>(null);
  const [exchangeScheduleId, setExchangeScheduleId] =
    useState<string | null>(null);
  const [exchangeNote, setExchangeNote] = useState("");
  const [exchangeSubmitting, setExchangeSubmitting] = useState(false);
  const [exchangeError, setExchangeError] = useState<string | null>(null);
  const [exchangeSuccess, setExchangeSuccess] = useState<string | null>(null);
  const [exchangeScheduleLoading, setExchangeScheduleLoading] = useState(false);
  const [exchangeScheduleEntries, setExchangeScheduleEntries] = useState<Array<{
    id: string;
    classId: string;
    className: string;
    trainer: string;
    type: string;
    subType: string | null;
    date: string;
    time: string;
    availableSpots: number;
    sameDayBookingCount: number;
    customerSelectable: boolean;
    sameDayBookings: Array<{
      id: string;
      scheduleId: string;
      className: string;
      date: string;
      time: string;
    }>;
  }>>([]);
  const [exchangeScheduleSearch, setExchangeScheduleSearch] =
    useState("");
  const [absenceReason, setAbsenceReason] = useState("");
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateSuccess, setUpdateSuccess] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleEntries, setScheduleEntries] = useState<Array<{
    id: string;
    classId: string;
    className: string;
    trainer: string;
    type: string;
    subType: string | null;
    date: string;
    time: string;
    day: string;
    availableSpots: number;
    alreadyBooked: boolean;
  }>>([]);

  const now = new Date();

  const bookingDateTime = (booking: AccountData["bookings"][number]) => {
    const date = new Date(booking.date);
    const [hour, minute] = booking.time.split(":").map((value) => Number(value));
    date.setHours(
      Number.isNaN(hour) ? 0 : hour,
      Number.isNaN(minute) ? 0 : minute,
      0,
      0,
    );
    return date;
  };

  const upcoming = items
    .filter(
      (b) =>
        b.status === "confirmed" &&
        bookingDateTime(b).getTime() >= now.getTime(),
    )
    .sort(
      (a, b) =>
        bookingDateTime(a).getTime() -
        bookingDateTime(b).getTime(),
    );

  const past = items
    .filter(
      (b) =>
        bookingDateTime(b).getTime() < now.getTime() ||
        b.status === "attended" ||
        b.status === "cancelled",
    )
    .sort(
      (a, b) =>
        bookingDateTime(b).getTime() -
        bookingDateTime(a).getTime(),
    );

  const shown = filter === "upcoming" ? upcoming : past;
  const TYPE_EMOJI: Record<string, string> = { cardio: "🏃", strength: "🏋️", yoga: "🧘", boxing: "🥊", swimming: "🏊", dance: "💃" };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setScheduleLoading(true);
      try {
        const res = await fetch("/api/me/booking-schedules", { cache: "no-store" });
        const data = await res.json();
        if (!mounted || !Array.isArray(data?.schedules)) return;
        const entries = (data.schedules as Array<{
          id: string;
          classId: string;
          className: string;
          trainer: string;
          type: string;
          subType?: string | null;
          date: string;
          time: string;
          availableSpots: number;
          alreadyBooked?: boolean;
        }>).map((schedule) => ({
          ...schedule,
          subType: schedule.subType ?? null,
          alreadyBooked: Boolean(schedule.alreadyBooked),
          day: format(new Date(schedule.date), "EEEE", { locale: lang === "en" ? enUS : ar }),
        })).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        // Reschedule picker: remove unusable targets first, then keep
        // the nearest genuinely available slot per recurring pattern.
        const availableEntries = entries.filter(
          (r) => !r.alreadyBooked && r.availableSpots > 0,
        );

        const seen = new Set<string>();
        const deduped = availableEntries.filter((r) => {
          const key = `${r.day}|${r.time}|${r.className}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        setScheduleEntries(deduped);
      } catch {
        if (mounted) setScheduleEntries([]);
      } finally {
        if (mounted) setScheduleLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [lang]);

  const parseScheduleTime = (value: string) => {
    const [h, m] = value.split(":").map((n) => Number(n));
    return (h || 0) * 60 + (m || 0);
  };

  const formatScheduleTimeLabel = (value: string) => {
    return formatTime12Hour(value, { locale: lang === "en" ? "en-US" : "ar-EG" });
  };

  // The authenticated endpoint already applies the central membership resolver.
  const allowedScheduleEntries = scheduleEntries;

  const scheduleSlots = useMemo(() => {
    const times = Array.from(new Set(allowedScheduleEntries.map((item) => item.time)));
    return times.sort((a, b) => parseScheduleTime(a) - parseScheduleTime(b));
  }, [allowedScheduleEntries]);

  const scheduleSplit = useMemo(() => {
    const cutoff = 15 * 60;
    const morning = scheduleSlots.filter((slot) => parseScheduleTime(slot) < cutoff);
    const evening = scheduleSlots.filter((slot) => parseScheduleTime(slot) >= cutoff);
    return { morning, evening };
  }, [scheduleSlots]);

  const scheduleDays = useMemo(() => {
    const daySet = new Set(allowedScheduleEntries.map((item) => item.day));
    const order = lang === "en" ? ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] : ["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];
    return order.filter((day) => daySet.has(day));
  }, [allowedScheduleEntries, lang]);

  const toScheduleDateTime = (dateIso: string, time: string) => {
    const date = new Date(dateIso);
    const [h, m] = time.split(":").map((n) => Number(n));
    date.setHours(Number.isNaN(h) ? 0 : h, Number.isNaN(m) ? 0 : m, 0, 0);
    return date;
  };

  const canEditBooking = (booking: AccountData["bookings"][number]) => {
    const scheduleDate = toScheduleDateTime(booking.date, booking.time);
    const now = new Date();
    if (scheduleDate <= now) return false;
    if (scheduleDate.getTime() - now.getTime() < 4 * 60 * 60 * 1000) return false;
    return true;
  };

  const isPastBooking = (booking: AccountData["bookings"][number]) =>
    toScheduleDateTime(booking.date, booking.time) <= new Date();

  const canRequestPastMakeup = (
    booking: AccountData["bookings"][number],
  ) =>
    isPastBooking(booking) &&
    ["confirmed", "noshow"].includes(booking.status) &&
    !booking.pendingReschedule;

  const filteredExchangeScheduleEntries =
    useMemo(() => {
      const query =
        exchangeScheduleSearch
          .trim()
          .toLocaleLowerCase(
            lang === "en" ? "en-US" : "ar-EG",
          );

      if (!query) {
        return exchangeScheduleEntries;
      }

      return exchangeScheduleEntries.filter(
        (entry) => {
          const dateLabel =
            new Intl.DateTimeFormat(
              lang === "en"
                ? "en-US"
                : "ar-EG",
              {
                weekday: "long",
                year: "numeric",
                month: "long",
                day: "numeric",
              },
            ).format(
              new Date(entry.date),
            );

          const timeLabel =
            formatTime12Hour(
              entry.time,
              {
                meridiem: "en",
              },
            );

          const sameDayClassNames =
            entry.sameDayBookings
              .map(
                (booking) =>
                  booking.className,
              )
              .join(" ");

          return [
            entry.className,
            entry.trainer,
            entry.date,
            dateLabel,
            entry.time,
            timeLabel,
            sameDayClassNames,
          ]
            .join(" ")
            .toLocaleLowerCase(
              lang === "en"
                ? "en-US"
                : "ar-EG",
            )
            .includes(query);
        },
      );
    }, [
      exchangeScheduleEntries,
      exchangeScheduleSearch,
      lang,
    ]);

  const openExchangeModal = async (
    booking: AccountData["bookings"][number],
  ) => {
    if (!booking.userMembershipId) return;

    setExchangeBooking(booking);
    setExchangeScheduleId(null);
    setExchangeNote("");
    setExchangeError(null);
    setExchangeSuccess(null);
    setExchangeScheduleEntries([]);
    setExchangeScheduleSearch("");
    setExchangeScheduleLoading(true);

    try {
      const res = await fetch(
        `/api/me/class-exchange-schedules?userMembershipId=${encodeURIComponent(
          booking.userMembershipId,
        )}`,
        { cache: "no-store" },
      );

      const data = (await res.json()) as {
        schedules?: typeof exchangeScheduleEntries;
        error?: string;
      };

      if (!res.ok) {
        setExchangeError(
          data.error ??
            t(
              "تعذر تحميل مواعيد الاستبدال.",
              "Unable to load exchange schedules.",
            ),
        );
        return;
      }

      setExchangeScheduleEntries(
        Array.isArray(data.schedules)
          ? data.schedules
          : [],
      );
    } catch {
      setExchangeError(
        t(
          "حدث خطأ أثناء تحميل مواعيد الاستبدال.",
          "An error occurred while loading exchange schedules.",
        ),
      );
    } finally {
      setExchangeScheduleLoading(false);
    }
  };

  const submitExchangeRequest = async () => {
    if (
      !exchangeBooking ||
      !exchangeBooking.userMembershipId ||
      !exchangeScheduleId
    ) {
      return;
    }

    setExchangeSubmitting(true);
    setExchangeError(null);
    setExchangeSuccess(null);

    try {
      const res = await fetch(
        "/api/me/class-exchange-requests",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            userMembershipId:
              exchangeBooking.userMembershipId,
            targetScheduleId:
              exchangeScheduleId,
            note:
              exchangeNote.trim() || undefined,
          }),
        },
      );

      const data = (await res.json()) as {
        error?: string;
        requestId?: string;
      };

      if (!res.ok) {
        setExchangeError(
          data.error ??
            t(
              "تعذر إرسال طلب الاستبدال حاليًا.",
              "Unable to submit the exchange request right now.",
            ),
        );
        return;
      }

      setExchangeSuccess(
        t(
          "تم إرسال طلب الاستبدال للإدارة للمراجعة. لن يتم خصم أو إلغاء أي حصة قبل موافقة الإدارة.",
          "Your exchange request was sent for admin review. No session will be deducted or cancelled before admin approval.",
        ),
      );
    } catch {
      setExchangeError(
        t(
          "حدث خطأ أثناء إرسال طلب الاستبدال.",
          "An error occurred while submitting the exchange request.",
        ),
      );
    } finally {
      setExchangeSubmitting(false);
    }
  };

  const openEditModal = (booking: AccountData["bookings"][number]) => {
    setEditingBooking(booking);
    setSelectedScheduleId(booking.scheduleId);
    setAbsenceReason("");
    setUpdateError(null);
    setUpdateSuccess(null);
  };

  const saveScheduleChange = async () => {
    if (!editingBooking || !selectedScheduleId) return;
    setUpdating(true);
    setUpdateError(null);
    try {
      const res = await fetch("/api/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: editingBooking.id,
          scheduleId: selectedScheduleId,
          requestType: isPastBooking(editingBooking)
            ? "past_absence_makeup"
            : "upcoming_change",
          absenceReason: isPastBooking(editingBooking)
            ? absenceReason.trim()
            : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setUpdateError(data.error ?? t("تعذر تعديل الموعد حاليًا.", "Unable to update the booking right now."));
        return;
      }

      const selected = scheduleEntries.find((entry) => entry.id === selectedScheduleId);

      if (selected) {
        setItems((current) =>
          current.map((item) =>
            item.id === editingBooking.id
              ? {
                  ...item,
                  pendingReschedule: {
                    requestType: isPastBooking(editingBooking)
                      ? "past_absence_makeup"
                      : "upcoming_change",
                    absenceReason: isPastBooking(editingBooking)
                      ? absenceReason.trim()
                      : null,
                    id:
                      typeof data === "object" &&
                      data !== null &&
                      "requestId" in data &&
                      typeof data.requestId === "string"
                        ? data.requestId
                        : "pending",
                    requestedAt: new Date().toISOString(),
                    targetSchedule: {
                      id: selected.id,
                      classId: selected.classId,
                      className: selected.className,
                      trainerName: selected.trainer,
                      date: selected.date,
                      time: selected.time,
                      type: selected.type,
                    },
                  },
                }
              : item,
          ),
        );
      }

      setUpdateSuccess(
        isPastBooking(editingBooking)
          ? t(
              "تم إرسال طلب تعويض الحصة السابقة للإدارة للمراجعة. إرسال الطلب لا يعني الموافقة عليه.",
              "Your missed-class makeup request was sent for admin review. Submission does not guarantee approval.",
            )
          : t(
              "تم إرسال طلب تغيير الموعد للإدارة للمراجعة.",
              "Your reschedule request was sent for admin approval.",
            ),
      );
      setTimeout(() => {
        setEditingBooking(null);
        setUpdateSuccess(null);
      }, 1200);
    } catch {
      setUpdateError(t("حدث خطأ أثناء تعديل الموعد.", "An error occurred while updating the booking."));
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-pink-500/10 border border-pink-400/20 rounded-2xl p-4 text-xs text-pink-100">
        {t("يمكنك طلب تغيير موعد الحجز من هنا. إلغاء الحجز يتم من خلال الإدارة فقط، وتغيير الموعد لا يتم إلا بعد موافقة الإدارة ولا يمكن إرسال الطلب قبل الموعد بأقل من 4 ساعات.", "You can request a booking reschedule here. Booking cancellation is available through administration only. A reschedule is applied only after admin approval and cannot be requested less than 4 hours before the class.")}
      </div>

      <div className="flex gap-2">
        {[["upcoming", `${t("القادمة", "Upcoming")} (${upcoming.length})`], ["past", `${t("السابقة", "Past")} (${past.length})`], ["weekly", t("جدولي الأسبوعي", "My weekly schedule")]].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v as typeof filter)} className={`px-5 py-2 rounded-xl text-sm font-bold transition-colors ${filter === v ? "bg-red-600 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700"}`}>
            {l}
          </button>
        ))}
      </div>

      {filter === "upcoming" && upcoming.length === 0 && (
        <div className="rounded-2xl border border-pink-400/20 bg-pink-500/10 p-4 text-xs text-pink-100">
          {t("لا توجد حجوزات قادمة حالياً لتعديلها. احجزي موعداً جديداً أولاً ثم يمكنك تعديل الموعد من هنا.", "There are no upcoming bookings to edit right now. Book a class first, then you can update it from here.")}
        </div>
      )}

      {filter === "weekly" ? (
        <WeeklyBookingsSchedule bookings={items} />
      ) : shown.length === 0 ? (
        <div className={CARD + " text-center py-10"}>
          <div className="text-4xl mb-3">📅</div>
          <p className="text-gray-400">{filter === "upcoming" ? t("لا توجد حجوزات قادمة حاليًا.", "No upcoming bookings right now.") : t("لا توجد حجوزات سابقة حتى الآن.", "No past bookings yet.")}</p>
          {filter === "upcoming" && (
            <a href="/#schedule" className="mt-4 inline-block bg-red-600 text-white font-bold px-5 py-2 rounded-xl text-sm">{t("اعرضي الجدول الأسبوعي", "View weekly schedule")}</a>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {shown.map((b) => {
            const editable = b.status === "confirmed" && canEditBooking(b);
            return (
              <div key={b.id} className={CARD + " flex items-center gap-4"}>
                <div className="text-3xl shrink-0">{TYPE_EMOJI[b.type] ?? ""}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-white font-black">{b.className}</div>
                  <div className="text-gray-400 text-xs">{t("مع", "With")} {b.trainerName}</div>
                  <div className="text-gray-500 text-xs mt-1">
                    {format(new Date(b.date), "EEEE d MMMM", { locale: lang === "en" ? enUS : ar })} {formatTime12Hour(b.time, { meridiem: "en" })}
                  </div>

                  {b.pendingReschedule && (
                    <div className="mt-2 rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                      <div className="font-bold">
                        {t("طلب تغيير الموعد قيد مراجعة الإدارة", "Reschedule request pending admin review")}
                      </div>
                      <div className="mt-1 opacity-90">
                        {t("الموعد المطلوب", "Requested slot")}:{" "}
                        {format(
                          new Date(b.pendingReschedule.targetSchedule.date),
                          "EEEE d MMMM",
                          { locale: lang === "en" ? enUS : ar },
                        )}{" "}
                        {formatTime12Hour(
                          b.pendingReschedule.targetSchedule.time,
                          { meridiem: "en" },
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex flex-col items-end gap-2">
                  <span className={`text-xs px-2.5 py-1 rounded-full font-bold ${STATUS_MAP[b.status]?.color ?? "bg-gray-700 text-gray-300"}`}>
                    {lang === "en"
                      ? ({
                          confirmed: "Confirmed",
                          attended: "Attended",
                          cancelled: "Cancelled",
                          noshow: "No show",
                          pending: "Pending",
                        } as Record<string, string>)[b.status] ?? b.status
                      : STATUS_MAP[b.status]?.label ?? b.status}
                  </span>
                  {b.status === "confirmed" && !isPastBooking(b) && (
                    <>
                      <button
                        onClick={() => openEditModal(b)}
                        disabled={!editable || Boolean(b.pendingReschedule)}
                        className="text-xs font-medium text-pink-200 hover:text-white transition-colors disabled:opacity-40"
                      >
                        {b.pendingReschedule
                          ? t("طلب التغيير قيد المراجعة", "Reschedule pending")
                          : t("طلب تغيير الموعد", "Request reschedule")}
                      </button>
                      {b.userMembershipId && (
                        <button
                          onClick={() => void openExchangeModal(b)}
                          className="text-xs font-bold text-violet-200 hover:text-white transition-colors"
                        >
                          {t("طلب استبدال كلاس", "Request class exchange")}
                        </button>
                      )}
                    </>
                  )}

                  {canRequestPastMakeup(b) && (
                    <button
                      onClick={() => openEditModal(b)}
                      className="text-xs font-bold text-amber-200 hover:text-amber-100 transition-colors"
                    >
                      {t("طلب تعويض الحصة", "Request missed-class makeup")}
                    </button>
                  )}

                  {isPastBooking(b) &&
                    ["confirmed", "noshow"].includes(b.status) &&
                    b.pendingReschedule && (
                      <button
                        disabled
                        className="text-xs font-medium text-amber-200 opacity-60"
                      >
                        {t("طلب التعويض قيد المراجعة", "Makeup request pending")}
                      </button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {exchangeBooking && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 310,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            background: "rgba(43,15,30,.55)",
            backdropFilter: "blur(8px)",
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: 22,
              maxWidth: 920,
              width: "100%",
              boxShadow: "0 30px 80px rgba(43,15,30,.3)",
              border: "1px solid #F5D0E0",
              maxHeight: "92vh",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "20px 24px 16px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexShrink: 0,
                borderBottom: "1px solid #F5D0E0",
              }}
            >
              <div>
                <h3 style={{ color: "#2B0F1E", fontWeight: 900, fontSize: 18 }}>
                  {t("طلب استبدال كلاس", "Request Class Exchange")}
                </h3>
                <p style={{ color: "#6E4A5C", fontSize: 13, marginTop: 4 }}>
                  {t(
                    "اختاري الكلاس المطلوب. الإدارة ستراجع الطلب وتحدد الحصتين اللتين سيتم استبدالهما.",
                    "Choose the requested class. Administration will review the request and select the two sessions to be exchanged.",
                  )}
                </p>
              </div>

              <button
                onClick={() => {
                  setExchangeBooking(null);
                  setExchangeScheduleId(null);
                  setExchangeNote("");
                  setExchangeError(null);
                  setExchangeSuccess(null);
                  setExchangeScheduleEntries([]);
                  setExchangeScheduleSearch("");
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "#6E4A5C",
                  fontSize: 26,
                  cursor: "pointer",
                  lineHeight: 1,
                  padding: "0 4px",
                }}
              >
                ×
              </button>
            </div>

            <div style={{ overflowY: "auto", flex: 1, padding: "16px 24px" }}>
              <div className="mb-4 rounded-xl border border-violet-400/30 bg-violet-500/10 p-3 text-sm leading-6 text-violet-100">
                {t(
                  "إرسال الطلب لا يخصم ولا يلغي أي حصة. عند موافقة الإدارة فقط سيتم اختيار حصتين مستقبليتين واستبدالهما بالكلاس المطلوب.",
                  "Submitting the request does not deduct or cancel any session. Only after admin approval will two future sessions be selected and exchanged for the requested class.",
                )}
              </div>

              {exchangeScheduleLoading ? (
                <div className="py-8 text-center text-sm text-gray-400">
                  {t("جارٍ تحميل المواعيد...", "Loading schedules...")}
                </div>
              ) : exchangeScheduleEntries.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-400">
                  {t(
                    "لا توجد حاليًا مواعيد خارج الاشتراك متاحة للاستبدال.",
                    "There are currently no outside-membership schedules available for exchange.",
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="sticky top-0 z-10 bg-white pb-2">
                    <input
                      type="search"
                      value={exchangeScheduleSearch}
                      onChange={(event) =>
                        setExchangeScheduleSearch(
                          event.target.value,
                        )
                      }
                      placeholder={t(
                        "ابحثي باسم الكلاس أو التاريخ أو الموعد...",
                        "Search by class, date, or time...",
                      )}
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-sm text-white outline-none placeholder:text-gray-500 focus:border-violet-400"
                    />
                  </div>

                  {filteredExchangeScheduleEntries.length === 0 ? (
                    <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-8 text-center text-sm text-gray-400">
                      {t(
                        "لا توجد نتائج مطابقة للبحث.",
                        "No schedules match your search.",
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredExchangeScheduleEntries.map((entry) => {
                        const blocked =
                          !entry.customerSelectable ||
                          entry.sameDayBookingCount >= 2;

                        return (
                          <label
                            key={entry.id}
                            className={`block rounded-2xl border p-4 transition-colors ${
                              blocked
                                ? "cursor-not-allowed border-red-500/30 bg-red-950/20"
                                : exchangeScheduleId === entry.id
                                  ? "cursor-pointer border-violet-400 bg-violet-500/15"
                                  : "cursor-pointer border-white/10 bg-white/5 hover:bg-white/10"
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <input
                                type="radio"
                                name="exchangeSchedule"
                                value={entry.id}
                                disabled={blocked}
                                checked={
                                  exchangeScheduleId === entry.id
                                }
                                onChange={() =>
                                  setExchangeScheduleId(
                                    entry.id,
                                  )
                                }
                                className="mt-1"
                              />

                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="font-black text-white">
                                      {entry.className}
                                    </div>

                                    <div className="mt-1 text-xs text-gray-400">
                                      {entry.trainer
                                        ? `${entry.trainer} · `
                                        : ""}
                                      {format(
                                        new Date(
                                          entry.date,
                                        ),
                                        "EEEE d MMMM yyyy",
                                        {
                                          locale:
                                            lang === "en"
                                              ? enUS
                                              : ar,
                                        },
                                      )}{" "}
                                      ·{" "}
                                      {formatTime12Hour(
                                        entry.time,
                                        {
                                          meridiem:
                                            "en",
                                        },
                                      )}
                                    </div>
                                  </div>

                                  <span
                                    className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-black ${
                                      entry.sameDayBookingCount >= 2
                                        ? "bg-red-500/20 text-red-200"
                                        : entry.sameDayBookingCount === 1
                                          ? "bg-amber-500/20 text-amber-200"
                                          : "bg-emerald-500/15 text-emerald-200"
                                    }`}
                                  >
                                    {t(
                                      `عندك ${entry.sameDayBookingCount} حصة في هذا اليوم`,
                                      `${entry.sameDayBookingCount} session(s) already booked that day`,
                                    )}
                                  </span>
                                </div>

                                {entry.sameDayBookings.length > 0 ? (
                                  <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
                                    <div className="mb-2 text-[11px] font-bold text-gray-400">
                                      {t(
                                        "حصصك الحالية في نفس اليوم:",
                                        "Your existing sessions that day:",
                                      )}
                                    </div>

                                    <div className="space-y-1.5">
                                      {entry.sameDayBookings.map(
                                        (booking) => (
                                          <div
                                            key={
                                              booking.id
                                            }
                                            className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-200"
                                          >
                                            <span className="font-bold">
                                              {
                                                booking.className
                                              }
                                            </span>
                                            <span className="text-gray-400">
                                              {formatTime12Hour(
                                                booking.time,
                                                {
                                                  meridiem:
                                                    "en",
                                                },
                                              )}
                                            </span>
                                          </div>
                                        ),
                                      )}
                                    </div>
                                  </div>
                                ) : null}

                                {blocked ? (
                                  <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-bold leading-5 text-red-200">
                                    {t(
                                      "لا يمكنك اختيار هذا اليوم لأن لديك حصتين بالفعل. اختاري يومًا آخر، أو تواصلي مع الإدارة إذا كنتِ تريدين استبدال حصتي هذا اليوم بالكلاس المطلوب.",
                                      "You cannot select this day because you already have two sessions. Choose another day, or contact administration if you want to replace those two sessions with this class.",
                                    )}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-5">
                <label className="mb-2 block text-sm font-bold text-white">
                  {t("ملاحظة للإدارة (اختياري)", "Note to administration (optional)")}
                </label>
                <textarea
                  value={exchangeNote}
                  onChange={(e) => setExchangeNote(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  className="w-full rounded-xl border border-gray-700 bg-gray-900 px-4 py-3 text-sm text-white outline-none focus:border-violet-400"
                />
              </div>

              {exchangeError && (
                <div className="mt-4 text-sm font-bold text-red-400">
                  {exchangeError}
                </div>
              )}

              {exchangeSuccess && (
                <div className="mt-4 text-sm font-bold text-green-400">
                  {exchangeSuccess}
                </div>
              )}

              <div className="mt-5 flex gap-3">
                <button
                  onClick={() => void submitExchangeRequest()}
                  disabled={
                    !exchangeScheduleId ||
                    exchangeSubmitting ||
                    Boolean(exchangeSuccess)
                  }
                  className="rounded-xl bg-violet-600 px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-violet-700 disabled:opacity-50"
                >
                  {exchangeSubmitting
                    ? t("جارٍ الإرسال...", "Sending...")
                    : t("إرسال طلب الاستبدال", "Send exchange request")}
                </button>

                <button
                  onClick={() => {
                    setExchangeBooking(null);
                    setExchangeScheduleId(null);
                    setExchangeNote("");
                    setExchangeError(null);
                    setExchangeSuccess(null);
                    setExchangeScheduleEntries([]);
                  }}
                  className="rounded-xl border border-violet-300/40 px-5 py-2 text-sm font-bold text-violet-200 transition-colors hover:bg-violet-500/10"
                >
                  {t("إغلاق", "Close")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingBooking && (
        <div style={{ position: "fixed", inset: 0, zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: "rgba(43,15,30,.55)", backdropFilter: "blur(8px)" }}>
          <div style={{ background: "#fff", borderRadius: 22, maxWidth: 920, width: "100%", boxShadow: "0 30px 80px rgba(43,15,30,.3)", border: "1px solid #F5D0E0", maxHeight: "92vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ padding: "20px 24px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0, borderBottom: "1px solid #F5D0E0" }}>
              <div>
                <h3 style={{ color: "#2B0F1E", fontWeight: 900, fontSize: 18 }}>
                  {editingBooking && isPastBooking(editingBooking)
                    ? t("طلب تعويض حصة سابقة", "Request Missed-Class Makeup")
                    : t("طلب تغيير موعد الحجز", "Request Booking Reschedule")}
                </h3>
                <p style={{ color: "#6E4A5C", fontSize: 13, marginTop: 4 }}>
                  {t("طلب تغيير", "Reschedule request")}: {editingBooking.className}
                </p>
              </div>
              <button
                onClick={() => { setEditingBooking(null); setSelectedScheduleId(null); setAbsenceReason(""); setUpdateError(null); }}
                style={{ background: "none", border: "none", color: "#6E4A5C", fontSize: 26, cursor: "pointer", lineHeight: 1, padding: "0 4px" }}
              >×</button>
            </div>

        <div style={{ overflowY: "auto", flex: 1, padding: "16px 24px" }}>

        {editingBooking && isPastBooking(editingBooking) && (
          <div className="mb-4 space-y-3">
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm font-bold leading-6 text-amber-100">
              {t(
                "طلب تعويض الحصة السابقة يخضع لمراجعة الإدارة حسب سبب الغياب وإمكانية التعويض وتوافر المواعيد. إرسال الطلب لا يعني الموافقة عليه.",
                "A missed-class makeup request is subject to admin review, the reason for absence, scheduling feasibility, and availability. Submission does not guarantee approval.",
              )}
            </div>

            <div>
              <label className="mb-2 block text-sm font-bold text-white">
                {t("سبب عدم الحضور", "Reason for absence")}
              </label>
              <textarea
                value={absenceReason}
                onChange={(event) => setAbsenceReason(event.target.value)}
                maxLength={1000}
                rows={3}
                placeholder={t(
                  "اكتبي سبب عدم حضور الحصة السابقة...",
                  "Explain why you missed the previous class...",
                )}
                className="w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none focus:border-amber-400/50"
              />
            </div>
          </div>
        )}

        {scheduleLoading ? (
          <div className="text-center text-gray-400 py-10">{t("جاري تحميل الجدول...", "Loading schedule...")}</div>
        ) : allowedScheduleEntries.length === 0 ? (
          <div className="text-center text-gray-400 py-10">
            {t("لا توجد مواعيد متاحة لكلاسات اشتراكك حاليًا.", "No schedule slots available for your plan's classes right now.")}
          </div>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8, background: "rgba(139,92,246,.08)", border: "1px solid rgba(139,92,246,.3)", borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 13, color: "#c4b5fd", fontWeight: 700, lineHeight: 1.6 }}>
              <span style={{ fontSize: 16, flexShrink: 0 }}>🔒</span>
              <span>{t("يظهر هنا فقط الكلاسات المتاحة ضمن اشتراكك الحالي.", "Only classes included in your current plan are shown here.")}</span>
            </div>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8, background: "rgba(245,197,66,.07)", border: "1px solid rgba(245,197,66,.25)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13, color: "#f5c542", fontWeight: 700, lineHeight: 1.6 }}>
              <span style={{ fontSize: 16, flexShrink: 0 }}>⚠️</span>
              <span>{t("لا يمكن حجز أكثر من كلاس واحد في نفس التوقيت ونفس اليوم.", "You cannot book more than one class at the same time on the same day.")}</span>
            </div>
            {scheduleSplit.morning.length > 0 && (
              <div className="schedule-block">
                <div className="schedule-block-title">{t("الجدول الصباحي", "Morning schedule")}</div>
                <div className="schedule-scroll" style={{ direction: "ltr" }}>
                  <div
                    className="schedule-grid"
                    style={{
                      gridTemplateColumns: `${scheduleSplit.morning
                        .map(() => "minmax(150px, 1fr)")
                        .join(" ")} 120px`,
                    }}
                  >
                    {scheduleSplit.morning.map((slot) => (
                      <div key={`morning-head-${slot}`} className="schedule-cell time sticky">
                        {formatScheduleTimeLabel(slot)}
                      </div>
                    ))}
                    <div className="schedule-cell sticky day-head">{t("اليوم", "Day")}</div>
                    {scheduleDays.map((day) => (
                      <div key={`morning-row-${day}`} style={{ display: "contents" }}>
                        {scheduleSplit.morning.map((slot) => {
                          const cellEntries = allowedScheduleEntries.filter(
                            (entry) => entry.day === day && entry.time === slot,
                          );
                          return (
                            <div key={`${day}-morning-${slot}`} className="schedule-cell">
                              {cellEntries.length === 0 ? (
                                <div className="schedule-empty">—</div>
                              ) : (
                                <div className="schedule-slot-box">
                                  {cellEntries.map((entry) => {
                                    const entryDate = toScheduleDateTime(entry.date, entry.time);
                                    const now = new Date();
                                    const sameDay = entryDate.toDateString() === now.toDateString();
                                    const tooSoon = sameDay && entryDate.getTime() - now.getTime() < 60 * 60 * 1000;
                                    const disabled =
                                      entry.availableSpots <= 0 ||
                                      entry.alreadyBooked ||
                                      entryDate <= now ||
                                      tooSoon ||
                                      !editingBooking;
                                    const selected = selectedScheduleId === entry.id;
                                    const current = editingBooking?.scheduleId === entry.id;
                                    return (
                                      <button
                                        key={entry.id}
                                        onClick={() => !disabled && setSelectedScheduleId(entry.id)}
                                        className={`schedule-slot-item${selected ? " selected" : ""}${disabled ? " disabled" : ""}`}
                                        disabled={disabled}
                                      >
                                        <div className="schedule-item-title">{entry.className}</div>
                                        <div className="schedule-item-sub" style={{ color: "#fff" }}>
                                          {entry.trainer}
                                        </div>
                                        <div className="schedule-item-tag">
                                          {entry.type}
                                          {entry.subType ? ` - ${entry.subType}` : ""}
                                        </div>
                                        {entry.availableSpots <= 0 && (
                                          <div className="schedule-item-tag" style={{ fontWeight: 900 }}>
                                            {t("ممتلئ - لا توجد أماكن", "Full - no spots available")}
                                          </div>
                                        )}
                                        {entry.alreadyBooked && !current && (
                                          <div className="schedule-item-tag" style={{ fontWeight: 900 }}>
                                            {t("محجوز بالفعل", "Already booked")}
                                          </div>
                                        )}
                                        {current && <div className="schedule-item-tag">{t("موعدك الحالي", "Current slot")}</div>}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        <div className="schedule-cell day">{day}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {scheduleSplit.evening.length > 0 && (
              <div className="schedule-block">
                <div className="schedule-block-title">{t("الجدول المسائي", "Evening schedule")}</div>
                <div className="schedule-scroll" style={{ direction: "ltr" }}>
                  <div
                    className="schedule-grid"
                    style={{
                      gridTemplateColumns: `${scheduleSplit.evening
                        .map(() => "minmax(150px, 1fr)")
                        .join(" ")} 120px`,
                    }}
                  >
                    {scheduleSplit.evening.map((slot) => (
                      <div key={`evening-head-${slot}`} className="schedule-cell time sticky">
                        {formatScheduleTimeLabel(slot)}
                      </div>
                    ))}
                    <div className="schedule-cell sticky day-head">{t("اليوم", "Day")}</div>
                    {scheduleDays.map((day) => (
                      <div key={`evening-row-${day}`} style={{ display: "contents" }}>
                        {scheduleSplit.evening.map((slot) => {
                          const cellEntries = allowedScheduleEntries.filter(
                            (entry) => entry.day === day && entry.time === slot,
                          );
                          return (
                            <div key={`${day}-evening-${slot}`} className="schedule-cell">
                              {cellEntries.length === 0 ? (
                                <div className="schedule-empty">—</div>
                              ) : (
                                <div className="schedule-slot-box">
                                  {cellEntries.map((entry) => {
                                    const entryDate = toScheduleDateTime(entry.date, entry.time);
                                    const now = new Date();
                                    const sameDay = entryDate.toDateString() === now.toDateString();
                                    const tooSoon = sameDay && entryDate.getTime() - now.getTime() < 60 * 60 * 1000;
                                    const disabled =
                                      entry.availableSpots <= 0 ||
                                      entry.alreadyBooked ||
                                      entryDate <= now ||
                                      tooSoon ||
                                      !editingBooking;
                                    const selected = selectedScheduleId === entry.id;
                                    const current = editingBooking?.scheduleId === entry.id;
                                    return (
                                      <button
                                        key={entry.id}
                                        onClick={() => !disabled && setSelectedScheduleId(entry.id)}
                                        className={`schedule-slot-item${selected ? " selected" : ""}${disabled ? " disabled" : ""}`}
                                        disabled={disabled}
                                      >
                                        <div className="schedule-item-title">{entry.className}</div>
                                        <div className="schedule-item-sub" style={{ color: "#fff" }}>
                                          {entry.trainer}
                                        </div>
                                        <div className="schedule-item-tag">
                                          {entry.type}
                                          {entry.subType ? ` - ${entry.subType}` : ""}
                                        </div>
                                        {entry.availableSpots <= 0 && (
                                          <div className="schedule-item-tag" style={{ fontWeight: 900 }}>
                                            {t("ممتلئ - لا توجد أماكن", "Full - no spots available")}
                                          </div>
                                        )}
                                        {entry.alreadyBooked && !current && (
                                          <div className="schedule-item-tag" style={{ fontWeight: 900 }}>
                                            {t("محجوز بالفعل", "Already booked")}
                                          </div>
                                        )}
                                        {current && <div className="schedule-item-tag">{t("موعدك الحالي", "Current slot")}</div>}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        <div className="schedule-cell day">{day}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        </div>

        <div style={{ padding: "16px 24px", borderTop: "1px solid rgba(255,255,255,.08)", flexShrink: 0 }}>
          {updateError && <div className="mb-3 text-sm text-red-400 font-bold">{updateError}</div>}
          {updateSuccess && <div className="mb-3 text-sm text-green-400 font-bold">{updateSuccess}</div>}
          <div className="flex gap-3">
            <button
              className="rounded-xl bg-red-600 text-white font-bold px-5 py-2 text-sm transition-colors hover:bg-red-700 disabled:opacity-50"
              onClick={() => void saveScheduleChange()}
              disabled={
                !selectedScheduleId ||
                updating ||
                selectedScheduleId === editingBooking?.scheduleId ||
                (Boolean(editingBooking) &&
                  isPastBooking(editingBooking) &&
                  absenceReason.trim().length < 3)
              }
            >
              {updating
                ? t("جارٍ الإرسال...", "Sending...")
                : editingBooking && isPastBooking(editingBooking)
                  ? t("إرسال طلب التعويض", "Send makeup request")
                  : t("إرسال طلب تغيير الموعد", "Send reschedule request")}
            </button>
            <button
              className="rounded-xl border border-pink-300/40 text-pink-200 px-5 py-2 text-sm font-bold transition-colors hover:bg-pink-500/10"
              onClick={() => {
                setEditingBooking(null);
                setSelectedScheduleId(null);
                setAbsenceReason("");
                setUpdateError(null);
                setUpdateSuccess(null);
              }}
            >
              {t("إلغاء", "Cancel")}
            </button>
          </div>
        </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Orders still moving: the page refreshes itself so she sees "delivered" without reloading.
const LIVE_ORDER_STATUSES = new Set(["pending", "confirmed", "preparing", "ready_to_ship", "shipped_to_courier", "in_transit"]);

function OrdersTab({ orders }: { orders: AccountData["orders"] }) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const router = useRouter();
  const [items, setItems] = useState(orders);
  // Fresh data from the server (after a refresh) replaces the list.
  const [shownOrders, setShownOrders] = useState(orders);
  if (orders !== shownOrders) {
    setShownOrders(orders);
    setItems(orders);
  }
  const hasLiveOrder = orders.some((order) => LIVE_ORDER_STATUSES.has(order.status));
  useEffect(() => {
    if (!hasLiveOrder) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 30_000);
    return () => clearInterval(timer);
  }, [hasLiveOrder, router]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const cancelOrder = async (orderId: string) => {
    if (cancellingId) return;
    setCancellingId(orderId);
    try {
      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) {
        alert(data.error ?? t("تعذر إلغاء الطلب حاليًا.", "Unable to cancel the order right now."));
        return;
      }
      setItems((current) =>
        current.map((item) =>
          item.id === orderId ? { ...item, status: "cancelled" } : item,
        ),
      );
    } catch {
      alert(t("حدث خطأ أثناء إلغاء الطلب.", "An error occurred while cancelling the order."));
    } finally {
      setCancellingId(null);
    }
  };
  if (items.length === 0) {
    return (
        <div className={CARD + " text-center py-10"}>
          <div className="text-4xl mb-3">🛍️</div>
        <p className="text-gray-400 mb-4">{t("لا توجد طلبات حتى الآن.", "No orders yet.")}</p>
        <a href="/#shop" className="inline-block bg-red-600 text-white font-bold px-5 py-2 rounded-xl text-sm">{t("اذهبي إلى المتجر", "Go to shop")}</a>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {items.map((o) => (
        <div key={o.id} className={CARD}>
          <div className="flex items-center gap-3 cursor-pointer" onClick={() => setExpanded(expanded === o.id ? null : o.id)}>
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-gray-500 text-xs font-mono">#{o.id.slice(-6).toUpperCase()}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${"courierOnWay" in o && o.courierOnWay ? "bg-cyan-500/20 text-cyan-300" : STATUS_MAP[o.status]?.color ?? "bg-gray-700 text-gray-300"}`}>
                  {"courierOnWay" in o && o.courierOnWay
                    ? t("🛵 المندوب جاي يستلم طلبك", "🛵 Courier picking up")
                    : lang === "en"
                    ? ({
                        pending:    "Pending",
                        confirmed:  "Confirmed",
                        in_transit: "Shipped",
                        delivered:  "Delivered",
                        cancelled:  "Cancelled",
                        active:     "Active",
                      } as Record<string, string>)[o.status] ?? o.status
                    : STATUS_MAP[o.status]?.label ?? o.status}
                </span>
              </div>
              <div className="text-gray-500 text-xs">
                {format(new Date(o.createdAt), "d MMMM yyyy", { locale: lang === "en" ? enUS : ar })} · {formatMoney(o.items.length, lang)} {t("منتج", "items")}
              </div>
            </div>
            <div className="text-yellow-400 font-black">{formatMoney(o.total, lang)} {lang === "en" ? "EGP" : "ج.م"}</div>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={`w-4 h-4 text-gray-500 transition-transform ${expanded === o.id ? "rotate-180" : ""}`}>
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
          {expanded === o.id && (
            <div className="mt-4 pt-4 border-t border-gray-800 space-y-2">
              {o.items.map((item, i) => (
                <div key={i} className="flex items-center justify-between text-sm">
                  <span className="text-gray-300">{item.name} × {item.quantity}</span>
                  <span className="text-gray-400">{formatMoney(item.price * item.quantity, lang)} {lang === "en" ? "EGP" : "ج.م"}</span>
                </div>
              ))}
              <div className="flex justify-between font-black text-sm pt-2 border-t border-gray-800">
                <span className="text-white">{t("الإجمالي", "Total")}</span>
                <span className="text-yellow-400">{formatMoney(o.total, lang)} {lang === "en" ? "EGP" : "ج.م"}</span>
              </div>
              {['pending', 'confirmed'].includes(o.status) && (
                <button
                  onClick={() => cancelOrder(o.id)}
                  disabled={cancellingId === o.id}
                  className="mt-3 text-red-500 hover:text-red-400 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  {cancellingId === o.id ? t("جارٍ الإلغاء...", "Cancelling...") : t("إلغاء الطلب", "Cancel order")}
                </button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function PendingGameGiftBanner() {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [pending, setPending] = useState<{ products: { id: string; name: string; image: string | null }[]; confirmedAt: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    fetch("/api/store/free-gifts/pending", { cache: "no-store" })
      .then(r => r.ok ? r.json() : null)
      .then((d: { pending: typeof pending } | null) => { if (d?.pending) setPending(d.pending); })
      .catch(() => {});
  }, []);

  if (!pending || pending.products.length === 0) return null;

  const addToCart = () => {
    if (adding || added) return;
    setAdding(true);
    try {
      const CART_KEY = "fitzone:cart";
      let cart: Array<{ productId: string; name: string; price: number; qty: number; size: string | null; type: string }> = [];
      try { cart = JSON.parse(localStorage.getItem(CART_KEY) ?? "[]") as typeof cart; } catch { cart = []; }
      for (const p of pending.products) {
        if (!cart.find(c => c.productId === p.id && c.type === "gift")) {
          cart.push({ productId: p.id, name: p.name, price: 0, qty: 1, size: null, type: "gift" });
        }
      }
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
      try { window.dispatchEvent(new Event("fitzone-cart-updated")); } catch { /* noop */ }
      setAdded(true);
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="rounded-2xl border border-pink-500/40 bg-gradient-to-r from-pink-900/20 to-purple-900/10 p-4 mb-4 flex items-start gap-4">
      <span className="text-3xl flex-shrink-0">🎁</span>
      <div className="flex-1 min-w-0">
        <p className="font-black text-pink-300 text-sm mb-1">
          {t("لديك هدية من لعبة الهدايا المجانية!", "You have a free gift from the game!")}
        </p>
        <p className="text-xs text-gray-400 mb-2">
          {t(`${pending.products.length} منتج مجاني بانتظار إتمام الطلب`, `${pending.products.length} free product(s) waiting for your order`)}
        </p>
        <div className="flex gap-2 flex-wrap">
          <button onClick={addToCart} disabled={adding || added}
            className="text-xs font-bold px-3 py-1.5 rounded-lg bg-pink-600 text-white disabled:opacity-60">
            {added ? t("✅ تمت الإضافة للسلة", "✅ Added to cart") : t("أضف الهدايا للسلة", "Add gifts to cart")}
          </button>
          {added && (
            <a href="/?page=cart" className="text-xs font-bold px-3 py-1.5 rounded-lg border border-pink-500/40 text-pink-300">
              {t("اذهب للسلة →", "Go to cart →")}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function AccountOrdersTab({ orders }: { orders: AccountData["orders"] }) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [items, setItems] = useState(orders);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [paymentRetryId, setPaymentRetryId] = useState<string | null>(null);

  const continueOrderPayment = async (orderId: string) => {
    if (paymentRetryId) return;

    setPaymentRetryId(orderId);

    try {
      const res = await fetch("/api/orders/retry-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });

      const data = await res.json() as {
        success?: boolean;
        paid?: boolean;
        checkoutUrl?: string | null;
        error?: string;
      };

      if (!res.ok) {
        alert(
          data.error ??
            t(
              "تعذر استكمال الدفع حاليًا.",
              "Unable to continue payment right now.",
            ),
        );
        return;
      }

      if (data.paid) {
        window.location.reload();
        return;
      }

      if (!data.checkoutUrl) {
        alert(
          t(
            "تعذر تجهيز رابط الدفع حاليًا.",
            "Unable to prepare the payment link right now.",
          ),
        );
        return;
      }

      window.location.assign(data.checkoutUrl);
    } catch {
      alert(
        t(
          "حدث خطأ أثناء تجهيز الدفع. لم يتم إنشاء طلب جديد.",
          "An error occurred while preparing payment. No new order was created.",
        ),
      );
    } finally {
      setPaymentRetryId(null);
    }
  };

  const cancelOrder = async (orderId: string) => {
    if (cancellingId) return;
    setCancellingId(orderId);
    try {
      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) {
        alert(data.error ?? t("تعذر إلغاء الطلب حالياً.", "Unable to cancel the order right now."));
        return;
      }
      setItems((current) => current.map((item) => (item.id === orderId ? { ...item, status: "cancelled" } : item)));
    } catch {
      alert(t("حدث خطأ أثناء إلغاء الطلب.", "An error occurred while cancelling the order."));
    } finally {
      setCancellingId(null);
    }
  };

  if (items.length === 0) {
    return (
      <div className="space-y-4">
        <PendingGameGiftBanner />
        <MyMealSubscriptions />
        <div className={CARD + " text-center py-10"}>
          <div className="text-4xl mb-3">🛍️</div>
          <p className="text-gray-400 mb-4">{t("لا توجد طلبات من المتجر حتى الآن.", "No store orders yet.")}</p>
          <a href="/?page=shop" className="inline-block bg-red-600 text-white font-bold px-5 py-2 rounded-xl text-sm">{t("اذهبي إلى المتجر", "Go to shop")}</a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PendingGameGiftBanner />
      <MyMealSubscriptions />
      {items.map((order) => (
        <div key={order.id} className={CARD}>
          <div className="flex items-center gap-3 cursor-pointer" onClick={() => setExpanded(expanded === order.id ? null : order.id)}>
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <span className="text-gray-500 text-xs font-mono">#{order.id.slice(-6).toUpperCase()}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${STATUS_MAP[order.status]?.color ?? "bg-gray-700 text-gray-300"}`}>
                  {STATUS_MAP[order.status]?.label ?? order.status}
                </span>
                {order.paymentStatus ? (
                  <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${STATUS_MAP[order.paymentStatus]?.color ?? "bg-slate-700 text-slate-200"}`}>
                    {t("الدفع:", "Payment:")} {STATUS_MAP[order.paymentStatus]?.label ?? order.paymentStatus}
                  </span>
                ) : null}
              </div>
              <div className="text-gray-500 text-xs flex flex-wrap gap-3">
                <span>{format(new Date(order.createdAt), "d MMMM yyyy", { locale: lang === "en" ? enUS : ar })}</span>
                <span>{order.items.length} {t("منتج", "items")}</span>
                <span>{t("طريقة الدفع:", "Method:")} {getPaymentMethodLabel(order.paymentMethod, lang)}</span>
              </div>
            </div>
            <div className="text-yellow-400 font-black">{formatMoney(order.total, lang)} {lang === "en" ? "EGP" : "ج.م"}</div>
          </div>

          {expanded === order.id ? (
            <div className="mt-4 pt-4 border-t border-gray-800 space-y-4">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3">
                  <div className="text-xs text-[#d7aabd]">{t("نوع الاستلام", "Delivery type")}</div>
                  <div className="mt-1 text-sm font-bold text-white">{order.isClubPickup ? t("استلام من الجيم", "Club pickup") : (order.deliveryLabel || t("توصيل", "Delivery"))}</div>
                </div>
                <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3">
                  <div className="text-xs text-[#d7aabd]">{t("المدة المتوقعة", "Estimated time")}</div>
                  <div className="mt-1 text-sm font-bold text-white">
                    {(order.orderType === "scheduled" || order.orderType === "subscription") && order.scheduledFor
                      ? `📅 ${new Intl.DateTimeFormat(lang === "en" ? "en-US" : "ar-EG", { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Cairo" }).format(new Date(order.scheduledFor))}`
                      : order.orderType === "instant"
                        ? t("⚡ طلب فوري — خلال دقايق من تأكيده", "⚡ Instant — minutes after it's confirmed")
                        : order.orderType === "meal_plan"
                          ? t("🥗 اشتراك وجبات — التوصيلات في «اشتراكات الوجبات» فوق", "🥗 Meal subscription — see «Meal subscriptions» above")
                        : order.estimatedDeliveryDays ? `${order.estimatedDeliveryDays} ${t("يوم", "days")}` : t("سيتم التحديد", "To be confirmed")}
                  </div>
                </div>
                <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3">
                  <div className="text-xs text-[#d7aabd]">{t("اسم المستلم", "Recipient")}</div>
                  <div className="mt-1 text-sm font-bold text-white">{order.recipientName || t("نفس العميل", "Same customer")}</div>
                </div>
                <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3">
                  <div className="text-xs text-[#d7aabd]">{t("رقم المستلم", "Recipient phone")}</div>
                  <div className="mt-1 text-sm font-bold text-white">{order.recipientPhone || t("غير مسجل", "Not provided")}</div>
                </div>
              </div>

              {order.address ? (
                <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3 text-sm text-gray-200">
                  <div className="text-xs text-[#d7aabd] mb-1">{t("عنوان الطلب", "Order address")}</div>
                  {order.address}
                </div>
              ) : null}

              <div className="space-y-2">
                {order.items.map((item, index) => (
                  <div key={`${order.id}-${index}`} className="flex items-center justify-between text-sm rounded-xl border border-[#ffbcdb]/10 bg-black/20 px-3 py-2">
                    <div>
                      <div className="text-gray-100">{item.name} × {item.quantity}</div>
                      {item.size ? <div className="text-xs text-[#d7aabd]">{t("المقاس", "Size")}: {item.size}</div> : null}
                    </div>
                    <span className="text-gray-300">{formatMoney(item.price * item.quantity, lang)} {lang === "en" ? "EGP" : "ج.م"}</span>
                  </div>
                ))}
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3 text-sm text-gray-200">
                  <div className="text-xs text-[#d7aabd]">{t("الإجمالي قبل الخصم", "Subtotal")}</div>
                  <div className="mt-1 font-bold text-white">{formatMoney(order.subtotal, lang)} {lang === "en" ? "EGP" : "ج.م"}</div>
                </div>
                <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3 text-sm text-gray-200">
                  <div className="text-xs text-[#d7aabd]">{t("الخصم + الشحن", "Discount + shipping")}</div>
                  <div className="mt-1 font-bold text-white">
                    -{formatMoney(order.discountTotal, lang)} / +{formatMoney(order.shippingFee, lang)} {lang === "en" ? "EGP" : "ج.م"}
                  </div>
                </div>
                <div className="rounded-xl border border-[#ffbcdb]/10 bg-black/20 p-3 text-sm text-gray-200">
                  <div className="text-xs text-[#d7aabd]">{t("الإجمالي النهائي", "Final total")}</div>
                  <div className="mt-1 font-bold text-yellow-300">{formatMoney(order.total, lang)} {lang === "en" ? "EGP" : "ج.م"}</div>
                </div>
              </div>

              {order.deliveryCode ? (
                <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4 text-center">
                  <div className="text-sm text-emerald-100">{t("المندوب في الطريق ليكي 🛵 — اديله الكود ده لما يسلّمك الطلب", "The courier is on the way 🛵 — give him this code when he hands you the order")}</div>
                  <div className="mt-2 font-mono text-3xl font-black tracking-[0.4em] text-white" dir="ltr">{order.deliveryCode}</div>
                </div>
              ) : null}
              <OrderTracking
                order={order}
                lang={lang}
                onChange={(next) => setItems((current) => current.map((item) => (item.id === next.id ? { ...item, ...next } : item)))}
              />

              <div className="flex items-center gap-3 flex-wrap">
                {order.paymentMethod === "paymob" &&
                order.paymentStatus !== "paid" &&
                order.status === "pending" ? (
                  <button
                    type="button"
                    onClick={() => void continueOrderPayment(order.id)}
                    disabled={paymentRetryId === order.id}
                    className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-black text-white hover:bg-pink-500 disabled:opacity-50"
                  >
                    {paymentRetryId === order.id
                      ? t("جارٍ تجهيز الدفع...", "Preparing payment...")
                      : t("استكمال الدفع", "Continue payment")}
                  </button>
                ) : null}
                {["pending", "confirmed"].includes(order.status) && order.orderType !== "subscription" && !(order.orderType === "meal_plan" && order.status !== "pending") ? (
                  <button
                    onClick={() => void cancelOrder(order.id)}
                    disabled={cancellingId === order.id}
                    className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm font-bold text-red-200 disabled:opacity-50"
                  >
                    {cancellingId === order.id ? t("جارٍ الإلغاء...", "Cancelling...") : t("إلغاء الطلب", "Cancel order")}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

// ─── Convert Points Card ──────────────────────────────────────────────────────
function ConvertPointsCard({ points, lang }: { points: number; lang: "ar" | "en" }) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [pointValueEGP, setPointValueEGP] = useState<number | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/me/checkout-options", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { pointValueEGP: number }) => setPointValueEGP(d.pointValueEGP))
      .catch(() => {});
  }, []);

  const pointsToConvert = Math.min(Math.floor(Number(input) || 0), points);
  const egpPreview = pointValueEGP != null ? Math.round(pointsToConvert * pointValueEGP * 100) / 100 : 0;

  const handleConvert = async () => {
    if (pointsToConvert <= 0) return;
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch("/api/me/convert-points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ points: pointsToConvert }),
      });
      const data = await res.json() as { success?: boolean; egpAmount?: number; error?: string };
      if (res.ok && data.success) {
        setMsg({ ok: true, text: t(`تم تحويل ${pointsToConvert} فيتزونة إلى ${data.egpAmount} ج.م في محفظتك`, `Converted ${pointsToConvert} pts to ${data.egpAmount} EGP in your wallet`) });
        setInput("");
        setTimeout(() => window.location.reload(), 1500);
      } else {
        setMsg({ ok: false, text: data.error ?? t("حدث خطأ", "Something went wrong") });
      }
    } catch {
      setMsg({ ok: false, text: t("تعذر الاتصال بالخادم", "Could not connect to server") });
    } finally {
      setLoading(false);
    }
  };

  if (pointValueEGP === null) return null;

  return (
    <div className="bg-yellow-950/20 border border-yellow-500/30 rounded-2xl p-5 space-y-3">
      <h4 className="text-white font-black">{t("💱 تحويل الفيتزونات إلى رصيد محفظة", "💱 Convert Points to Wallet Balance")}</h4>
      <p className="text-gray-400 text-sm">
        {t(`كل فيتزونة = ${pointValueEGP} ج.م — لديك ${points.toLocaleString("ar-EG")} فيتزونة`,
           `Each point = ${pointValueEGP} EGP — you have ${points.toLocaleString("en-US")} pts`)}
      </p>
      <div className="flex gap-2">
        <input
          type="number"
          min={1}
          max={points}
          step={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t("عدد الفيتزونات المراد تحويلها", "FitZonas to convert")}
          className="flex-1 rounded-xl border border-yellow-500/30 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-yellow-400"
        />
        <button
          onClick={handleConvert}
          disabled={loading || pointsToConvert <= 0}
          className="rounded-xl bg-yellow-500 px-4 py-2 text-sm font-black text-black hover:bg-yellow-400 disabled:opacity-50"
        >
          {loading ? "..." : t("تحويل", "Convert")}
        </button>
      </div>
      {pointsToConvert > 0 && egpPreview > 0 && (
        <p className="text-xs text-yellow-400">
          {t(`${pointsToConvert.toLocaleString("ar-EG")} فيتزونة = ${egpPreview} ج.م`, `${pointsToConvert} pts = ${egpPreview} EGP`)}
        </p>
      )}
      {msg && (
        <div className={`rounded-xl px-3 py-2 text-xs ${msg.ok ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300"}`}>
          {msg.text}
        </div>
      )}
    </div>
  );
}

const MIN_WALLET_TOPUP_AMOUNT = 10;

// ─── Tab: Wallet & Points ─────────────────────────────────────────────────────
function WalletTab({
  wallet, rewards, referral,
}: { wallet: AccountData["wallet"]; rewards: AccountData["rewards"]; referral: AccountData["referral"] | null }) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [activeSection, setActiveSection] = useState<"wallet" | "points">("wallet");
  const [pointValueEGP, setPointValueEGP] = useState<number>(0.05);
  useEffect(() => {
    fetch("/api/me/checkout-options", { cache: "no-store" })
      .then(r => r.json())
      .then((d: { pointValueEGP?: number }) => { if (typeof d.pointValueEGP === "number") setPointValueEGP(d.pointValueEGP); })
      .catch(() => {});
  }, []);
  const [copied, setCopied]   = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedAmount, setSelectedAmount] = useState<number | null>(null);
  const [customAmount, setCustomAmount] = useState("");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [lastTx, setLastTx] = useState<{ id: string; url?: string | null } | null>(null);

  const tier = TIER_CONFIG[rewards.tier as keyof typeof TIER_CONFIG] ?? TIER_CONFIG.bronze;

  const copyCode = () => {
    if (referral) { navigator.clipboard.writeText(referral.code); setCopied(true); setTimeout(() => setCopied(false), 2000); }
  };

  const copyLink = () => {
    if (referral) {
      const link = `${window.location.origin}/register?ref=${referral.code}`;
      navigator.clipboard.writeText(link).then(() => { setCopiedLink(true); setTimeout(() => setCopiedLink(false), 2000); });
    }
  };

  const TOPUP_AMOUNTS = [50, 100, 200, 500, 1000];
  const effectiveAmount = selectedAmount ?? (customAmount ? Number(customAmount) : 0);

  const startTopup = async () => {
    if (!Number.isFinite(effectiveAmount) || effectiveAmount < MIN_WALLET_TOPUP_AMOUNT) {
      setPayError(t("يرجى اختيار مبلغ صالح للشحن.", "Please choose a valid top-up amount."));
      return;
    }
    setPayError(null);
    setPaying(true);
    try {
      const res = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purpose: "wallet_topup",
          provider: "paymob",
          amount: effectiveAmount,
          currency: "EGP",
          paymentMethod: "paymob",
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error ?? t("تعذر بدء عملية الشحن.", "Unable to start the top-up process."));
      }
      const tx = payload.transaction;
      setLastTx({ id: tx?.id, url: tx?.checkoutUrl });
      if (tx?.checkoutUrl) {
        window.location.href = tx.checkoutUrl;
      }
    } catch (err: unknown) {
      setPayError(err instanceof Error ? err.message : t("تعذر بدء عملية الشحن.", "Unable to start the top-up process."));
    } finally {
      setPaying(false);
    }
  };

  const credits = wallet.transactions.filter((tx) => tx.type === "credit").reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
  const debits = wallet.transactions.filter((tx) => tx.type !== "credit").reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
  const cur = lang === "en" ? "EGP" : "ج.م";
  const pointsValue = Math.round(rewards.points * pointValueEGP * 100) / 100;
  const tierProgress = tier.next ? Math.min(100, (rewards.points / tier.next) * 100) : 100;

  return (
    <div className="fz-wallet space-y-5">
      {/* Hero: wallet balance + FitZonas side by side */}
      <div className="fz-wallet-hero">
        <div className="fz-wallet-card">
          <div className="fz-wallet-card-top">
            <span>{t("محفظة FIT ZONE", "FIT ZONE wallet")}</span>
            <span aria-hidden="true" className="fz-wallet-ico"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1" /><path d="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H5a2 2 0 0 1-2-2Z" /><circle cx="16.5" cy="13.5" r="1.2" /></svg></span>
          </div>
          <div className="fz-wallet-balance">
            <b>{formatMoney(wallet.balance, lang)}</b>
            <em>{lang === "en" ? "EGP" : "جنيه"}</em>
          </div>
          {(wallet.referralBalance ?? 0) > 0 ? (
            <div style={{ display: "grid", gap: 2, fontSize: 12, margin: "2px 0 8px", opacity: 0.95 }}>
              <span>💵 {t("رصيدك", "Your money")}: <b>{formatMoney(Math.max(0, wallet.balance - (wallet.referralBalance ?? 0)), lang)} {cur}</b> — {t("لأي اشتراك أو المتجر", "any subscription or the store")}</span>
              <span>🎁 {t("مكافآت الإحالة", "Referral rewards")}: <b>{formatMoney(wallet.referralBalance ?? 0, lang)} {cur}</b> — {t("لتجديد الاشتراك بس", "for renewals only")}</span>
            </div>
          ) : null}
          <div className="fz-wallet-card-foot">
            <span>▲ {t("إيداعات", "In")} {formatMoney(credits, lang)} {cur}</span>
            <span>▼ {t("مدفوعات", "Out")} {formatMoney(debits, lang)} {cur}</span>
          </div>
          <span className="fz-wallet-chip" aria-hidden="true" />
        </div>
        <button type="button" className={`fz-points-card${activeSection === "points" ? " is-on" : ""}`} onClick={() => setActiveSection("points")}>
          <span className="fz-points-top"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="9" r="6" /><path d="M8.5 14.5 7 22l5-3 5 3-1.5-7.5" /></svg> {t("فيتزونات الولاء", "FitZonas")}</span>
          <b>{formatMoney(rewards.points, lang)}</b>
          <small>{t(`تساوي ${formatMoney(pointsValue, lang)} ج.م`, `≈ ${formatMoney(pointsValue, lang)} EGP`)}</small>
          <span className="fz-points-tier">{getTierLabel(rewards.tier, lang)}</span>
        </button>
      </div>

      <div className="fz-wallet-tabs" role="tablist">
        {([["wallet", t("💳 المحفظة", "💳 Wallet")], ["points", t("🏅 الفيتزونات", "🏅 FitZonas")]] as const).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={activeSection === v} onClick={() => setActiveSection(v)} className={activeSection === v ? "is-on" : ""}>
            {l}
          </button>
        ))}
      </div>

      {activeSection === "wallet" && (
        <>
          <div className="fz-wallet-panel">
            <div className="fz-wallet-panel-head">
              <h4>{t("اشحني محفظتك", "Top up your wallet")}</h4>
              <span>{t("ادفعي بيها اشتراكاتك ومشترياتك بضغطة", "Pay for memberships and orders in one tap")}</span>
            </div>
            <div className="fz-topup-grid">
              {TOPUP_AMOUNTS.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    setSelectedAmount(v);
                    setCustomAmount("");
                    setLastTx(null);
                    setPayError(null);
                  }}
                  className={`fz-topup${selectedAmount === v && !customAmount ? " is-on" : ""}`}
                >
                  <b>{formatMoney(v, lang)}</b>
                  <small>{cur}</small>
                </button>
              ))}
            </div>
            <div className="fz-topup-custom">
              <input
                type="number"
                min={MIN_WALLET_TOPUP_AMOUNT}
                step="1"
                placeholder={t("أو اكتبي مبلغ تاني…", "Or type another amount…")}
                dir="ltr"
                value={customAmount}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomAmount(val);
                  setSelectedAmount(val ? Number(val) : null);
                  setLastTx(null);
                  setPayError(null);
                }}
              />
              <span>{cur}</span>
            </div>
            <button type="button" onClick={() => startTopup()} disabled={paying || effectiveAmount <= 0} className="fz-topup-pay">
              {paying
                ? t("جارٍ التحويل للدفع…", "Opening payment…")
                : effectiveAmount > 0
                  ? t(`اشحني ${formatMoney(effectiveAmount, lang)} ج.م`, `Top up ${formatMoney(effectiveAmount, lang)} EGP`)
                  : t("اختاري مبلغ", "Choose an amount")}
            </button>
            <p className="fz-topup-note">🔒 {t("الدفع آمن عن طريق Paymob (كارت أو محفظة إلكترونية).", "Secure payment via Paymob (card or e-wallet).")}</p>
            {payError && <div className="fz-wallet-err">{payError}</div>}
            {lastTx?.id && (
              <div className="fz-topup-note">
                {t("اتعملت عملية الشحن. تقدري تتابعي التأكيد من هنا:", "Top-up created. You can follow the confirmation here:")}{" "}
                <a className="text-pink-300 underline" href={`/payment/verify?transactionId=${lastTx.id}`}>
                  {t("صفحة التحقق من الدفع", "Payment verification page")}
                </a>
              </div>
            )}
          </div>

          <div className="fz-wallet-panel">
            <div className="fz-wallet-panel-head">
              <h4>{t("سجل المعاملات", "Transaction history")}</h4>
              <span>{wallet.transactions.length.toLocaleString(lang === "en" ? "en-US" : "ar-EG")} {t("عملية", "items")}</span>
            </div>
            <div className="fz-tx-list">
              {wallet.transactions.map((tx) => (
                <div key={tx.id} className={`fz-tx${tx.type === "credit" ? " is-in" : " is-out"}`}>
                  <span className="fz-tx-icon" aria-hidden="true">{tx.type === "credit" ? "↓" : "↑"}</span>
                  <div className="fz-tx-body">
                    <b>{tx.description}</b>
                    <small>{format(new Date(tx.createdAt), "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}</small>
                  </div>
                  <span className="fz-tx-amt" dir="ltr">
                    {tx.type === "credit" ? "+" : "−"}{formatMoney(Math.abs(tx.amount), lang)} {cur}
                  </span>
                </div>
              ))}
              {wallet.transactions.length === 0 && (
                <div className="fz-wallet-empty">
                  <span aria-hidden="true">🧾</span>
                  {t("لسه مفيش معاملات. أول ما تشحني أو تدفعي هتظهر هنا.", "No transactions yet. Top-ups and payments will appear here.")}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {activeSection === "points" && (
        <>
          <div className="fz-wallet-panel fz-tier">
            <div className="fz-tier-head">
              <div>
                <small>{t("مستواك", "Your tier")}</small>
                <b>
                  {getTierLabel(rewards.tier, lang)}
                  {rewards.tier === "platinum" && " 👑"}
                  {rewards.tier === "gold" && " 🥇"}
                  {rewards.tier === "silver" && " 🥈"}
                  {rewards.tier === "bronze" && " 🥉"}
                </b>
              </div>
              <div className="fz-tier-pts">
                <b>{formatMoney(rewards.points, lang)}</b>
                <small>{t("فيتزونة", "FitZonas")}</small>
              </div>
            </div>
            {tier.next ? (
              <>
                <div className="fz-tier-bar"><span style={{ width: `${tierProgress}%` }} /></div>
                <div className="fz-tier-meta">
                  <span>{t("تقدمك للمستوى الجاي", "Progress to next tier")}</span>
                  <span>{formatMoney(Math.max(0, tier.next - rewards.points), lang)} {t("فيتزونة فاضلين", "FitZonas to go")}</span>
                </div>
              </>
            ) : null}
            <div className="fz-tier-value">
              {t("قيمة فيتزوناتك", "Your FitZonas are worth")} <b>{formatMoney(pointsValue, lang)} {cur}</b>
            </div>
          </div>

          {rewards.points > 0 && <ConvertPointsCard points={rewards.points} lang={lang} />}

          <div className="fz-wallet-panel">
            <div className="fz-wallet-panel-head">
              <h4>{t("تاريخ الفيتزونات", "FitZonas history")}</h4>
            </div>
            <div className="fz-tx-list">
              {rewards.history.map((h) => (
                <div key={h.id} className={`fz-tx${h.points >= 0 ? " is-pts" : " is-out"}`}>
                  <span className="fz-tx-icon" aria-hidden="true">{h.points >= 0 ? "★" : "−"}</span>
                  <div className="fz-tx-body">
                    <b>{REASON_LABELS[h.reason] ?? h.reason}</b>
                    <small>{format(new Date(h.createdAt), "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}</small>
                  </div>
                  <span className="fz-tx-amt" dir="ltr">{h.points >= 0 ? "+" : ""}{h.points}</span>
                </div>
              ))}
              {rewards.history.length === 0 && (
                <div className="fz-wallet-empty">
                  <span aria-hidden="true">🏅</span>
                  {t("احضري كلاساتك واشتركي وهتلاقي فيتزوناتك هنا.", "Attend classes and subscribe to collect FitZonas.")}
                </div>
              )}
            </div>
          </div>

          {referral && (
            <div className="fz-wallet-panel fz-ref">
              <div className="fz-wallet-panel-head">
                <h4>🎁 {t("كود الإحالة بتاعك", "Your referral code")}</h4>
                <span>{t("إجمالي اللي كسبتيه", "Total earned")}: <b>{formatMoney(referral.totalEarned, lang)} {cur}</b></span>
              </div>
              <div className="fz-ref-row">
                <div className="fz-ref-code" dir="ltr">{referral.code}</div>
                <button type="button" onClick={copyCode} className="fz-ref-btn">{copied ? t("✅ اتنسخ", "✅ Copied") : t("📋 الكود", "📋 Code")}</button>
                <button type="button" onClick={copyLink} className="fz-ref-btn">{copiedLink ? t("✅ اتنسخ", "✅ Copied") : t("🔗 اللينك", "🔗 Link")}</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ─── Tab: Complaints ──────────────────────────────────────────────────────────
type ReviewItem = {
  id: string;
  displayName: string | null;
  content: string;
  rating: number;
  status: "pending" | "approved" | "rejected";
  adminNote?: string | null;
  createdAt: string;
};

/** Google review link of the club (Google Business Profile). */
const GOOGLE_REVIEW_URL = "https://g.page/r/CR7rlAmWUdvjEBM/review";

function GoogleReviewCard() {
  const { lang } = useLang();
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  return (
    <div className={`${CARD} flex flex-wrap items-center gap-4`}>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white shadow">
        <svg width="26" height="26" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
      </span>
      <div className="min-w-[180px] flex-1">
        <p className="font-black text-white">{t("عجبتك تجربتك في FitZone؟", "Enjoying FitZone?")}</p>
        <p className="mt-1 text-sm text-gray-400">{t("قيّمينا على جوجل في دقيقة — رأيك بيساعد بنات تانية يلاقونا 💖", "Rate us on Google in a minute — it helps other women find us 💖")}</p>
      </div>
      <a
        href={GOOGLE_REVIEW_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-black text-white transition-colors hover:bg-red-700"
      >
        ★ {t("قيّمينا على جوجل", "Rate us on Google")}
      </a>
    </div>
  );
}

function ReviewsTab({ user }: { user: AccountData["user"] }) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ id: "", displayName: user.name, content: "", rating: 5 });

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/testimonials", { cache: "no-store" });
      if (res.ok) setItems(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.content.trim()) return;
    setSaving(true);
    try {
      await fetch("/api/testimonials", {
        method: form.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      setForm({ id: "", displayName: user.name, content: "", rating: 5 });
      await load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <GoogleReviewCard />
      <div className={CARD}>
        <h3 className="text-white font-black mb-4">{t("أضيفي رأيك ليظهر بعد مراجعة الإدارة على الصفحة الرئيسية", "Add your review to appear on the homepage after admin approval")}</h3>
        <form onSubmit={submit} className="space-y-4">
          <input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} className={INPUT} placeholder={t("الاسم المعروض", "Display name")} />
          <select value={form.rating} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })} className={INPUT}>
            {[5,4,3,2,1].map((rating) => <option key={rating} value={rating}>{rating} {t("نجوم", "stars")}</option>)}
          </select>
          <textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} rows={4} className={`${INPUT} resize-none`} placeholder={t("اكتبي تجربتك...", "Write your review...")} />
          <button type="submit" disabled={saving} className="bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-black px-6 py-2.5 rounded-xl transition-colors text-sm">
            {saving ? t("جارٍ الحفظ...", "Saving...") : form.id ? t("تحديث الرأي", "Update review") : t("إضافة الرأي", "Add review")}
          </button>
        </form>
      </div>

      <div className={CARD}>
        <h3 className="text-white font-black mb-4">{t("آرائي السابقة", "My previous reviews")}</h3>
        {loading ? (
          <p className="text-gray-500 text-sm text-center py-6">{t("جارٍ تحميل الآراء...", "Loading reviews...")}</p>
        ) : items.length === 0 ? (
          <p className="text-gray-500 text-sm text-center py-6">{t("لا توجد آراء بعد", "No reviews yet")}</p>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div key={item.id} className="rounded-xl border border-gray-700 bg-gray-800/50 p-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <div className="text-white font-bold">{item.displayName || user.name}</div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${item.status === "approved" ? "bg-green-500/20 text-green-400" : item.status === "rejected" ? "bg-red-500/20 text-red-400" : "bg-yellow-500/20 text-yellow-400"}`}>
                    {item.status === "approved" ? t("منشور", "Published") : item.status === "rejected" ? t("مرفوض", "Rejected") : t("مراجعة", "Pending")}
                  </span>
                </div>
                <div className="mb-2 text-yellow-400">{"★".repeat(item.rating)}</div>
                <p className="text-sm leading-relaxed text-gray-300">{item.content}</p>
                {item.adminNote && <div className="mt-3 text-xs text-red-300">{t("ملاحظة الإدارة:", "Admin note:")} {item.adminNote}</div>}
                <div className="mt-3 flex gap-3">
                  <button type="button" onClick={() => setForm({ id: item.id, displayName: item.displayName || user.name, content: item.content, rating: item.rating })} className="text-sm font-bold text-yellow-400">{t("تعديل", "Edit")}</button>
                  <button type="button" onClick={async () => { await fetch("/api/testimonials", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id }) }); await load(); }} className="text-sm font-bold text-red-400">{t("حذف", "Delete")}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const COMPLAINT_STATUS_LABELS: Record<string, string> = {
  "open": "مفتوحة", "in-progress": "قيد المعالجة", "resolved": "تم الحل", "closed": "مغلقة",
};
const COMPLAINT_STATUS_COLORS: Record<string, string> = {
  "open": "bg-red-900/30 text-red-400", "in-progress": "bg-yellow-900/30 text-yellow-400",
  "resolved": "bg-green-900/30 text-green-400", "closed": "bg-gray-800 text-gray-500",
};

interface ComplaintItem {
  id: string; subject: string; message: string; status: string;
  adminNote?: string | null; createdAt: string;
}

function ComplaintsTab() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [loading, setLoading]       = useState(true);
  const [form, setForm]             = useState({ subject: "", message: "" });
  const [sending, setSending]       = useState(false);
  const [toast, setToast]           = useState("");
  const [expanded, setExpanded]     = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/complaints");
      if (res.ok) setComplaints(await res.json());
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.subject.trim() || !form.message.trim()) return;
    setSending(true);
    try {
      const res = await fetch("/api/complaints", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        setForm({ subject: "", message: "" });
        setToast(t("✅ تم إرسال شكواك بنجاح، سيتم الرد قريباً", "✅ Your complaint was sent successfully. We will respond soon."));
        setTimeout(() => setToast(""), 4000);
        await load();
      } else {
        setToast(t("❌ حدث خطأ، حاول مرة أخرى", "❌ Something went wrong. Please try again."));
        setTimeout(() => setToast(""), 3000);
      }
    } finally { setSending(false); }
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-800 border border-gray-600 text-white px-6 py-3 rounded-2xl shadow-2xl text-sm font-medium z-50">
          {toast}
        </div>
      )}

      {/* Submit form */}
        <div className={CARD}>
        <h3 className="text-white font-black mb-4">{t("📩 إرسال شكوى أو اقتراح", "📩 Send a complaint or suggestion")}</h3>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-gray-500 text-xs mb-1.5">{t("الموضوع", "Subject")}</label>
            <input
              value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))}
              placeholder={t("اكتب موضوع شكواك...", "Write the complaint subject...")}
              className={INPUT} required
            />
          </div>
          <div>
            <label className="block text-gray-500 text-xs mb-1.5">{t("تفاصيل الشكوى", "Complaint details")}</label>
            <textarea
              value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))}
              placeholder={t("اشرح شكواك بالتفصيل...", "Describe your complaint in detail...")}
              rows={4} required
              className="w-full bg-gray-800 border border-gray-700 focus:border-red-500 rounded-xl px-4 py-2.5 text-white text-sm outline-none transition-colors placeholder-gray-600 resize-none"
            />
          </div>
          <button type="submit" disabled={sending}
            className="bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-black px-6 py-2.5 rounded-xl transition-colors text-sm">
            {sending ? t("جارٍ الإرسال...", "Sending...") : t("إرسال الشكوى", "Send complaint")}
          </button>
        </form>
      </div>

      {/* Past complaints */}
      <div className={CARD}>
        <h3 className="text-white font-black mb-4">{t("شكاواي السابقة", "My previous complaints")}</h3>
        {loading ? (
          <p className="text-gray-500 text-sm text-center py-6">{t("جارٍ التحميل...", "Loading...")}</p>
        ) : complaints.length === 0 ? (
          <div className="text-center py-8">
            <div className="text-4xl mb-2">📭</div>
            <p className="text-gray-500 text-sm">{t("لا يوجد شكاوى بعد", "No complaints yet")}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {complaints.map((c) => (
              <div key={c.id} className="bg-gray-800/50 border border-gray-700 rounded-xl overflow-hidden">
                <div
                  className="flex items-center gap-3 p-4 cursor-pointer"
                  onClick={() => setExpanded(expanded === c.id ? null : c.id)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-white font-bold text-sm truncate">{c.subject}</div>
                    <div className="text-gray-500 text-xs mt-0.5">
                      {format(new Date(c.createdAt), "d MMMM yyyy", { locale: lang === "en" ? enUS : ar })}
                    </div>
                  </div>
                  <span className={`text-xs px-2.5 py-1 rounded-full font-bold shrink-0 ${COMPLAINT_STATUS_COLORS[c.status] ?? "bg-gray-800 text-gray-500"}`}>
                    {lang === "en"
                      ? ({ open: "Open", "in-progress": "In progress", resolved: "Resolved", closed: "Closed" } as Record<string, string>)[c.status] ?? c.status
                      : COMPLAINT_STATUS_LABELS[c.status] ?? c.status}
                  </span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
                    className={`w-4 h-4 text-gray-500 transition-transform shrink-0 ${expanded === c.id ? "rotate-180" : ""}`}>
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </div>
                {expanded === c.id && (
                  <div className="px-4 pb-4 border-t border-gray-700 pt-3 space-y-3">
                    <p className="text-gray-300 text-sm leading-relaxed">{c.message}</p>
                    {c.adminNote && (
                      <div className="bg-blue-950/30 border border-blue-800/50 rounded-xl p-3">
                        <div className="text-blue-400 text-xs font-bold mb-1">{t("💬 رد الإدارة:", "💬 Admin reply:")}</div>
                        <p className="text-gray-300 text-sm">{c.adminNote}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab: Notifications ───────────────────────────────────────────────────────
function NotificationsTab({ notifications: init }: { notifications: AccountData["notifications"] }) {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [notifs, setNotifs] = useState(init);
  const unread = notifs.filter((n) => !n.isRead).length;

  const markAll = async () => {
    setNotifs((ns) => ns.map((n) => ({ ...n, isRead: true })));
    await fetch("/api/notifications", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAllRead: true }),
    });
  };
  const markOne = async (id: string) => {
    setNotifs((ns) => ns.map((n) => n.id === id ? { ...n, isRead: true } : n));
    await fetch("/api/notifications", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId: id }),
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-gray-400 text-sm">{formatMoney(unread, lang)} {t("غير مقروءة", "unread")}</span>
        {unread > 0 && (
          <button onClick={markAll} className="text-red-500 hover:text-red-400 text-sm font-medium transition-colors">
            {t("تحديد الكل كمقروء", "Mark all as read")}
          </button>
        )}
      </div>

      <div className="space-y-2">
        {notifs.map((n) => (
          <div
            key={n.id}
            onClick={() => markOne(n.id)}
            className={`${CARD} flex items-start gap-4 cursor-pointer transition-all hover:border-gray-700 ${!n.isRead ? "border-red-600/30 bg-red-950/10" : ""}`}
          >
            <span className="text-xl shrink-0 mt-0.5">{NOTIF_ICONS[n.type] ?? ""}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className={`text-sm font-black ${n.isRead ? "text-gray-300" : "text-white"}`}>{n.title}</span>
                {!n.isRead && <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />}
              </div>
              <p className="text-gray-400 text-xs leading-relaxed">{n.body}</p>
              <span className="text-gray-600 text-xs mt-1 block">
                {format(new Date(n.createdAt), "d MMM yyyy", { locale: lang === "en" ? enUS : ar })}
              </span>
            </div>
          </div>
        ))}
        {notifs.length === 0 && (
          <div className={CARD + " text-center py-10"}>
            <div className="text-4xl mb-2">🔔</div>
            <p className="text-gray-400">{t("لا يوجد إشعارات", "No notifications")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab: Trainer Discount Codes ───────────────────────────────────────────────
type TrainerCode = {
  id: string;
  code: string;
  discountType: string;
  discountValue: number;
  maxDiscount?: number | null;
  note?: string | null;
  isUsed: boolean;
  usedAt?: string | null;
  createdAt: string;
  targetUser: { id: string; name: string; email: string };
};

function TrainerDiscountCodesTab() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);

  const [codes, setCodes] = useState<TrainerCode[]>([]);
  const [config, setConfig] = useState<{ discountType: string; discountValue: number; maxDiscount: number | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [clientSearch, setClientSearch] = useState("");
  const [clientResults, setClientResults] = useState<{ id: string; name: string; email: string }[]>([]);
  const [selectedClient, setSelectedClient] = useState<{ id: string; name: string; email: string } | null>(null);
  const [note, setNote] = useState("");

  const loadCodes = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/trainer/discount-codes");
      const json = await res.json().catch(() => ({}));
      setCodes(Array.isArray(json.codes) ? json.codes : []);
      if (json.config) setConfig(json.config as { discountType: string; discountValue: number; maxDiscount: number | null });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadCodes(); }, []);

  useEffect(() => {
    if (!clientSearch.trim()) { setClientResults([]); return; }
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/admin/users?search=${encodeURIComponent(clientSearch)}&limit=6`);
      const json = await res.json().catch(() => ({}));
      setClientResults(Array.isArray(json.users) ? json.users : []);
    }, 400);
    return () => clearTimeout(timer);
  }, [clientSearch]);

  const createCode = async () => {
    if (!selectedClient) { setMsg({ ok: false, text: t("اختاري العميل أولاً", "Select a client first") }); return; }
    setCreating(true);
    setMsg(null);
    try {
      const res = await fetch("/api/trainer/discount-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: selectedClient.id, note: note.trim() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? t("حدث خطأ", "An error occurred"));
      setMsg({ ok: true, text: t(`تم إنشاء الكود: ${json.code}`, `Code created: ${json.code}`) });
      setSelectedClient(null); setClientSearch(""); setNote("");
      await loadCodes();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : t("حدث خطأ", "An error occurred") });
    } finally {
      setCreating(false);
    }
  };

  const discountLabel = config && config.discountValue > 0
    ? config.discountType === "percentage"
      ? `${config.discountValue}%${config.maxDiscount ? ` (${t("حد أقصى", "max")} ${config.maxDiscount} ${t("ج.م", "EGP")})` : ""}`
      : `${config.discountValue} ${t("ج.م", "EGP")}`
    : null;

  if (loading) return <div className={CARD + " text-[#d7aabd]"}>{t("جارٍ التحميل...", "Loading...")}</div>;

  return (
    <div className="space-y-5">
      {/* Admin-configured discount — read only */}
      <div className="rounded-2xl border border-pink-500/20 bg-pink-950/20 p-4">
        <p className="text-xs text-[#d7aabd] mb-1">{t("الخصم المحدد من الإدارة", "Discount set by admin")}</p>
        {discountLabel
          ? <p className="text-xl font-black text-pink-300">{discountLabel}</p>
          : <p className="text-sm text-amber-400">{t("لم يتم تحديد خصم لك بعد، تواصلي مع الإدارة.", "No discount configured yet. Contact admin.")}</p>
        }
      </div>

      {/* Create form */}
      <div className={CARD + " space-y-4"}>
        <h3 className="text-lg font-black text-white">{t("إنشاء كود خصم جديد", "Create new discount code")}</h3>
        <p className="text-sm text-[#d7aabd]">{t("يمكنك إنشاء حتى 4 أكواد شهرياً، كل كود لعميل واحد مرة واحدة فقط.", "Up to 4 codes per month. Each code is for one client, one use only.")}</p>
        {msg && <div className={msg.ok ? "rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200" : "rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"}>{msg.text}</div>}

        {/* Client search */}
        <div>
          <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("اختاري العميل", "Select client")}</label>
          {selectedClient ? (
            <div className="flex items-center gap-3 rounded-xl border border-pink-400/30 bg-pink-900/20 px-4 py-2.5">
              <span className="flex-1 text-sm text-white">{selectedClient.name} <span className="text-[#d7aabd]">({selectedClient.email})</span></span>
              <button onClick={() => setSelectedClient(null)} className="text-xs text-red-400 hover:text-red-300">✕ {t("تغيير", "Change")}</button>
            </div>
          ) : (
            <div className="relative">
              <input value={clientSearch} onChange={(e) => setClientSearch(e.target.value)} placeholder={t("ابحثي بالاسم أو الإيميل...", "Search by name or email...")} className={INPUT} />
              {clientResults.length > 0 && (
                <div className="absolute top-full z-10 mt-1 w-full rounded-xl border border-[#ffbcdb]/20 bg-[#3f1426] shadow-xl">
                  {clientResults.map((u) => (
                    <button key={u.id} onClick={() => { setSelectedClient(u); setClientSearch(""); setClientResults([]); }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-white hover:bg-pink-900/30">
                      <span className="font-medium">{u.name}</span>
                      <span className="text-[#d7aabd] text-xs">{u.email}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("ملاحظة (اختياري)", "Note (optional)")}</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("ملاحظة للعميل", "Note for client")} className={INPUT} />
        </div>

        <button onClick={() => void createCode()} disabled={creating || !config || !config.discountValue} className="rounded-xl bg-gradient-to-r from-pink-600 to-pink-500 px-6 py-2.5 text-sm font-black text-white hover:opacity-90 disabled:opacity-50">
          {creating ? t("جاري الإنشاء...", "Creating...") : t("إنشاء الكود", "Create code")}
        </button>
      </div>

      {/* Existing codes */}
      <div className={CARD + " space-y-3"}>
        <h3 className="text-lg font-black text-white">{t("الأكواد المُنشأة", "Created codes")}</h3>
        {loading ? (
          <p className="text-sm text-[#d7aabd]">{t("جاري التحميل...", "Loading...")}</p>
        ) : codes.length === 0 ? (
          <p className="text-sm text-[#d7aabd]">{t("لم تقومي بإنشاء أي أكواد بعد.", "No codes created yet.")}</p>
        ) : (
          <div className="space-y-3">
            {codes.map((c) => (
              <div key={c.id} className="rounded-xl border border-[#ffbcdb]/15 bg-white/5 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-pink-300 font-mono tracking-wider">{c.code}</span>
                    <span className={c.isUsed ? "text-xs bg-gray-600/30 text-gray-400 rounded-full px-2 py-0.5" : "text-xs bg-emerald-500/20 text-emerald-400 rounded-full px-2 py-0.5"}>
                      {c.isUsed ? t("مستخدم", "Used") : t("متاح", "Active")}
                    </span>
                  </div>
                  <p className="text-sm text-white">
                    {c.discountType === "fixed" ? `${c.discountValue} ${t("جنيه", "EGP")}` : `${c.discountValue}%${c.maxDiscount ? ` (${t("بحد أقصى", "max")} ${c.maxDiscount} ${t("ج", "EGP")})` : ""}`}
                    <span className="text-[#d7aabd] mx-2">—</span>
                    {t("لـ", "for")} <span className="text-pink-300">{c.targetUser.name}</span>
                  </p>
                  {c.note && <p className="text-xs text-[#d7aabd]">{c.note}</p>}
                  {c.isUsed && c.usedAt && <p className="text-xs text-gray-400">{t("استُخدم في", "Used on")} {new Date(c.usedAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US")}</p>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab: Private Sessions (Trainer view) ──────────────────────────────────────
type PrivateApp = {
  id: string;
  type: string;
  status: string;
  goalsJson?: string | null;
  injuries?: string | null;
  notes?: string | null;
  availability?: string | null;
  trainerNote?: string | null;
  trainerPrice?: number | null;
  createdAt: string;
  user: { id: string; name: string; email: string; phone?: string | null };
};

function PrivateSessionsTab() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);

  const [apps, setApps] = useState<PrivateApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [actioning, setActioning] = useState<string | null>(null);
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>({});
  const [noteInputs, setNoteInputs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/trainer/private-sessions");
      const json = await res.json().catch(() => ({}));
      setApps(Array.isArray(json.applications) ? json.applications : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const action = async (appId: string, status: "approved" | "rejected") => {
    const price = parseFloat(priceInputs[appId] ?? "0");
    if (status === "approved" && (!price || price <= 0)) {
      setMsg({ ok: false, text: t("أدخلي السعر المطلوب قبل الموافقة", "Enter the price before approving") });
      return;
    }
    setActioning(appId);
    setMsg(null);
    try {
      const res = await fetch("/api/trainer/private-sessions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId: appId, status, trainerPrice: price || undefined, trainerNote: noteInputs[appId] || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? t("حدث خطأ", "An error occurred"));
      setMsg({ ok: true, text: status === "approved" ? t("تمت الموافقة وتم إرسال إشعار للعميل", "Approved and client notified") : t("تم رفض الطلب", "Application rejected") });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : t("حدث خطأ", "An error occurred") });
    } finally {
      setActioning(null);
    }
  };

  const TYPE_LABELS: Record<string, string> = { private: t("برايفيت", "Private"), mini_private: t("ميني برايفيت", "Mini-private") };
  const STATUS_LABELS: Record<string, { label: string; color: string }> = {
    pending: { label: t("في الانتظار", "Pending"), color: "bg-yellow-500/20 text-yellow-400" },
    approved: { label: t("مقبول", "Approved"), color: "bg-emerald-500/20 text-emerald-400" },
    rejected: { label: t("مرفوض", "Rejected"), color: "bg-red-500/20 text-red-400" },
    paid: { label: t("تم الدفع", "Paid"), color: "bg-blue-500/20 text-blue-400" },
  };

  return (
    <div className="space-y-5">
      <div className={CARD + " space-y-3"}>
        <h3 className="text-lg font-black text-white">{t("طلبات البرايفيت", "Private session applications")}</h3>
        {msg && <div className={msg.ok ? "rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200" : "rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"}>{msg.text}</div>}
        {loading ? (
          <p className="text-sm text-[#d7aabd]">{t("جاري التحميل...", "Loading...")}</p>
        ) : apps.length === 0 ? (
          <p className="text-sm text-[#d7aabd]">{t("لا توجد طلبات حتى الآن.", "No applications yet.")}</p>
        ) : (
          <div className="space-y-4">
            {apps.map((app) => {
              const statusInfo = STATUS_LABELS[app.status] ?? { label: app.status, color: "bg-gray-500/20 text-gray-400" };
              let goals: string[] = [];
              try { goals = JSON.parse(app.goalsJson ?? "[]"); } catch { /* empty */ }
              return (
                <div key={app.id} className="rounded-xl border border-[#ffbcdb]/15 bg-white/5 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <p className="font-black text-white">{app.user.name}</p>
                      <p className="text-xs text-[#d7aabd]">{app.user.email}{app.user.phone ? ` · ${app.user.phone}` : ""}</p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs rounded-full bg-pink-500/20 text-pink-300 px-2 py-0.5">{TYPE_LABELS[app.type] ?? app.type}</span>
                      <span className={`text-xs rounded-full px-2 py-0.5 ${statusInfo.color}`}>{statusInfo.label}</span>
                    </div>
                  </div>
                  {goals.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {goals.map((g) => <span key={g} className="text-xs bg-purple-500/20 text-purple-300 rounded-full px-2 py-0.5">{g}</span>)}
                    </div>
                  )}
                  {app.injuries && <p className="text-sm text-[#d7aabd]"><span className="font-bold text-white">{t("إصابات:", "Injuries:")} </span>{app.injuries}</p>}
                  {app.notes && <p className="text-sm text-[#d7aabd]"><span className="font-bold text-white">{t("ملاحظات:", "Notes:")} </span>{app.notes}</p>}
                  {app.availability && <p className="text-sm text-[#d7aabd]"><span className="font-bold text-white">{t("التوافر:", "Availability:")} </span>{app.availability}</p>}
                  {app.status === "approved" && app.trainerPrice && (
                    <p className="text-sm text-emerald-400 font-bold">{t("السعر المحدد:", "Set price:")} {app.trainerPrice} {t("جنيه", "EGP")}</p>
                  )}
                  {app.status === "pending" && (
                    <div className="grid gap-3 sm:grid-cols-2 pt-2 border-t border-white/10">
                      <div>
                        <label className="mb-1 block text-xs text-[#d7aabd]">{t("السعر (جنيه) *", "Price (EGP) *")}</label>
                        <input type="number" value={priceInputs[app.id] ?? ""} onChange={(e) => setPriceInputs((p) => ({ ...p, [app.id]: e.target.value }))} className={INPUT} min="0" />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[#d7aabd]">{t("ملاحظة (اختياري)", "Note (optional)")}</label>
                        <input value={noteInputs[app.id] ?? ""} onChange={(e) => setNoteInputs((p) => ({ ...p, [app.id]: e.target.value }))} className={INPUT} />
                      </div>
                      <div className="sm:col-span-2 flex gap-3">
                        <button disabled={actioning === app.id} onClick={() => void action(app.id, "approved")} className="flex-1 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white hover:opacity-90 disabled:opacity-50">
                          {actioning === app.id ? "..." : t("موافقة", "Approve")}
                        </button>
                        <button disabled={actioning === app.id} onClick={() => void action(app.id, "rejected")} className="flex-1 rounded-xl bg-red-700/70 px-4 py-2 text-sm font-black text-white hover:opacity-90 disabled:opacity-50">
                          {actioning === app.id ? "..." : t("رفض", "Reject")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab: My Private Sessions (Client view) ────────────────────────────────────
type MyPrivateApp = {
  id: string;
  type: string;
  status: string;
  trainerNote?: string | null;
  trainerPrice?: number | null;
  trainerSlots?: string[] | null;
  selectedSlot?: string | null;
  paidAt?: string | null;
  createdAt: string;
  trainer: { id: string; name: string; image?: string | null };
};

function MyPrivateSessionsTab() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);

  const [apps, setApps] = useState<MyPrivateApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState<string | null>(null);
  const [payMsg, setPayMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectingSlot, setSelectingSlot] = useState<string | null>(null);
  const [pendingSlot, setPendingSlot] = useState<Record<string, string>>({});
  const [savingSlot, setSavingSlot] = useState<string | null>(null);
  const [cancellingApp, setCancellingApp] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const load = async () => {

    setLoading(true);
    try {
      const res = await fetch("/api/private-sessions");
      const json = await res.json().catch(() => ({}));
      setApps(Array.isArray(json.applications) ? json.applications : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const payNow = async (appId: string) => {
    setPaying(appId);
    setPayMsg(null);
    try {
      const res = await fetch("/api/private-sessions/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId: appId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? t("حدث خطأ", "An error occurred"));
      if (json.redirectUrl) {
        window.location.href = json.redirectUrl;
      } else {
        setPayMsg({ ok: true, text: t("تم الدفع بنجاح!", "Payment successful!") });
        await load();
      }
    } catch (err) {
      setPayMsg({ ok: false, text: err instanceof Error ? err.message : t("حدث خطأ", "An error occurred") });
    } finally {
      setPaying(null);
    }
  };

  const cancelApp = async (appId: string) => {
    setCancellingApp(appId);
    setConfirmCancelId(null);
    try {
      const res = await fetch("/api/private-sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId: appId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as { error?: string }).error ?? t("حدث خطأ", "An error occurred"));
      await load();
    } catch (err) {
      setPayMsg({ ok: false, text: err instanceof Error ? err.message : t("حدث خطأ", "An error occurred") });
    } finally {
      setCancellingApp(null);
    }
  };

  const confirmSlot = async (appId: string) => {
    const slot = pendingSlot[appId];
    if (!slot) return;
    setSavingSlot(appId);
    try {
      const res = await fetch("/api/private-sessions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId: appId, selectedSlot: slot }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as { error?: string }).error ?? t("حدث خطأ", "An error occurred"));
      setSelectingSlot(null);
      await load();
    } catch (err) {
      setPayMsg({ ok: false, text: err instanceof Error ? err.message : t("حدث خطأ", "An error occurred") });
    } finally {
      setSavingSlot(null);
    }
  };

  const TYPE_LABELS: Record<string, string> = { private: t("برايفيت", "Private"), mini_private: t("ميني برايفيت", "Mini-private") };
  const getStatusInfo = (app: MyPrivateApp) => {
    if (app.status === "approved") {
      const hasSlots = (app.trainerSlots?.length ?? 0) > 0;
      if (hasSlots && !app.selectedSlot)
        return { label: t("مقبول — اختاري موعدك", "Approved — select your slot"), color: "bg-orange-500/20 text-orange-400" };
      return { label: t("مقبول — في انتظار الدفع", "Approved — awaiting payment"), color: "bg-emerald-500/20 text-emerald-400" };
    }
    const map: Record<string, { label: string; color: string }> = {
      pending: { label: t("في انتظار الموافقة", "Awaiting approval"), color: "bg-yellow-500/20 text-yellow-400" },
      rejected: { label: t("مرفوض", "Rejected"), color: "bg-red-500/20 text-red-400" },
      paid: { label: t("مدفوع ✓", "Paid ✓"), color: "bg-blue-500/20 text-blue-400" },
      cancelled: { label: t("ملغي", "Cancelled"), color: "bg-gray-500/20 text-gray-400" },
    };
    return map[app.status] ?? { label: app.status, color: "bg-gray-500/20 text-gray-400" };
  };

  return (
    <div className="space-y-5">
      <div className={CARD + " space-y-3"}>
        <h3 className="text-lg font-black text-white">{t("طلبات البرايفيت الخاصة بي", "My private session applications")}</h3>
        {payMsg && <div className={payMsg.ok ? "rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200" : "rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"}>{payMsg.text}</div>}
        {loading ? (
          <p className="text-sm text-[#d7aabd]">{t("جاري التحميل...", "Loading...")}</p>
        ) : apps.length === 0 ? (
          <div className="text-center py-8">
            <div className="text-4xl mb-3">🎯</div>
            <p className="text-sm text-[#d7aabd]">{t("لم تقدمي على أي جلسة برايفيت بعد.", "No private session applications yet.")}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {apps.map((app) => {
              const statusInfo = getStatusInfo(app);
              const hasSlots = (app.trainerSlots?.length ?? 0) > 0;
              const needsSlotSelection = app.status === "approved" && hasSlots && !app.selectedSlot;
              const readyToPay = app.status === "approved" && app.trainerPrice && (!hasSlots || app.selectedSlot);
              const isPickingSlot = selectingSlot === app.id;
              return (
                <div key={app.id} className="rounded-xl border border-[#ffbcdb]/15 bg-white/5 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3">
                      {app.trainer.image && <img src={app.trainer.image} alt={app.trainer.name} className="w-10 h-10 rounded-full object-cover" />}
                      <div>
                        <p className="font-black text-white">{app.trainer.name}</p>
                        <p className="text-xs text-[#d7aabd]">{TYPE_LABELS[app.type] ?? app.type}</p>
                      </div>
                    </div>
                    <span className={`text-xs rounded-full px-2 py-0.5 ${statusInfo.color}`}>{statusInfo.label}</span>
                  </div>

                  {/* Slot selection required */}
                  {needsSlotSelection && (
                    <div className="rounded-xl border border-orange-500/30 bg-orange-900/10 px-4 py-3 space-y-3">
                      <p className="text-sm font-bold text-orange-300">{t("وافقت المدربة على طلبك! اختاري الموعد المناسب:", "Your trainer approved! Choose your preferred slot:")}</p>
                      {app.trainerNote && <p className="text-sm text-[#d7aabd]">{app.trainerNote}</p>}
                      {isPickingSlot ? (
                        <div className="space-y-2">
                          {app.trainerSlots!.map((slot) => (
                            <label key={slot} className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${pendingSlot[app.id] === slot ? "border-pink-500 bg-pink-500/10" : "border-gray-700 bg-gray-800/50 hover:border-gray-600"}`}>
                              <input type="radio" name={`slot-${app.id}`} value={slot} checked={pendingSlot[app.id] === slot} onChange={() => setPendingSlot({ ...pendingSlot, [app.id]: slot })} className="accent-pink-500" />
                              <span className="text-sm text-white">{slot}</span>
                            </label>
                          ))}
                          <div className="flex gap-2 pt-1">
                            <button disabled={!pendingSlot[app.id] || savingSlot === app.id} onClick={() => void confirmSlot(app.id)} className="flex-1 rounded-xl bg-gradient-to-r from-pink-600 to-pink-500 py-2.5 text-sm font-black text-white hover:opacity-90 disabled:opacity-50">
                              {savingSlot === app.id ? t("جاري الحفظ...", "Saving...") : t("تأكيد الموعد", "Confirm slot")}
                            </button>
                            <button onClick={() => setSelectingSlot(null)} className="rounded-xl bg-gray-800 px-4 py-2.5 text-sm font-bold text-gray-300">{t("رجوع", "Back")}</button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <button onClick={() => setSelectingSlot(app.id)} className="rounded-xl bg-orange-600 px-6 py-2.5 text-sm font-black text-white hover:bg-orange-500">
                            {t("اختاري موعدك", "Choose your slot")}
                          </button>
                          <button onClick={() => setConfirmCancelId(app.id)} className="rounded-xl border border-red-500/40 bg-red-900/20 px-4 py-2.5 text-sm font-bold text-red-400 hover:bg-red-900/40">
                            {t("المواعيد لا تناسبني — إلغاء", "Slots don't work — Cancel")}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Approved + slot chosen (or no slots) → show price & pay */}
                  {readyToPay && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-900/20 px-4 py-3 space-y-2">
                      <p className="text-sm text-emerald-300">{t("وافقت المدربة على طلبك! السعر:", "Approved! Price:")} <span className="font-black text-white">{app.trainerPrice} {t("جنيه", "EGP")}</span></p>
                      {app.selectedSlot && (
                        <div className="flex items-center gap-2 rounded-lg bg-emerald-900/30 px-3 py-2">
                          <span className="text-emerald-400 text-xs">📅</span>
                          <span className="text-sm text-emerald-200">{app.selectedSlot}</span>
                          {hasSlots && (
                            <button onClick={() => setSelectingSlot(app.id)} className="mr-auto text-xs text-gray-400 hover:text-white underline">{t("تغيير", "Change")}</button>
                          )}
                        </div>
                      )}
                      {app.trainerNote && <p className="text-sm text-[#d7aabd]">{app.trainerNote}</p>}
                      <button disabled={paying === app.id} onClick={() => void payNow(app.id)} className="mt-1 rounded-xl bg-gradient-to-r from-pink-600 to-pink-500 px-6 py-2.5 text-sm font-black text-white hover:opacity-90 disabled:opacity-50">
                        {paying === app.id ? t("جاري الدفع...", "Processing...") : t("ادفعي الآن", "Pay now")}
                      </button>
                    </div>
                  )}

                  {app.status === "rejected" && app.trainerNote && (
                    <p className="text-sm text-[#d7aabd]">{t("ملاحظة:", "Note:")} {app.trainerNote}</p>
                  )}
                  {app.status === "paid" && app.paidAt && (
                    <p className="text-xs text-blue-400">{t("تم الدفع في", "Paid on")} {new Date(app.paidAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US")}</p>
                  )}

                  {/* Cancel for pending applications */}
                  {app.status === "pending" && (
                    <button onClick={() => setConfirmCancelId(app.id)} className="text-xs text-gray-500 hover:text-red-400 underline underline-offset-2">
                      {t("إلغاء الطلب", "Cancel application")}
                    </button>
                  )}

                  {/* Cancel confirmation dialog */}
                  {confirmCancelId === app.id && (
                    <div className="rounded-xl border border-red-500/30 bg-red-900/20 px-4 py-3 space-y-3">
                      <p className="text-sm font-bold text-red-300">{t("هل أنتِ متأكدة من إلغاء الطلب؟", "Are you sure you want to cancel this application?")}</p>
                      <p className="text-xs text-gray-400">{t("لا يمكن التراجع عن هذا الإجراء.", "This action cannot be undone.")}</p>
                      <div className="flex gap-2">
                        <button disabled={cancellingApp === app.id} onClick={() => void cancelApp(app.id)} className="flex-1 rounded-xl bg-red-700 py-2 text-sm font-black text-white hover:bg-red-600 disabled:opacity-50">
                          {cancellingApp === app.id ? t("جاري الإلغاء...", "Cancelling...") : t("نعم، إلغاء الطلب", "Yes, cancel")}
                        </button>
                        <button onClick={() => setConfirmCancelId(null)} className="rounded-xl bg-gray-800 px-4 py-2 text-sm font-bold text-gray-300">{t("لا، رجوع", "No, go back")}</button>
                      </div>
                    </div>
                  )}

                  <p className="text-xs text-gray-500">{t("تاريخ الطلب:", "Applied:")} {new Date(app.createdAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US")}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Staff Discount Codes Tab ──────────────────────────────────────────────────
type StaffCode = {
  id: string;
  code: string;
  discountType: string;
  discountValue: number;
  maxDiscount: number | null;
  note: string | null;
  isUsed: boolean;
  usedAt: string | null;
  createdAt: string;
  targetUser: { id: string; name: string; email: string };
};
function StaffDiscountCodesTab() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);

  const [codes, setCodes] = useState<StaffCode[]>([]);
  const [config, setConfig] = useState<{ discountType: string; discountValue: number; maxDiscount: number | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [clientSearch, setClientSearch] = useState("");
  const [clientResults, setClientResults] = useState<{ id: string; name: string; email: string }[]>([]);
  const [selectedClient, setSelectedClient] = useState<{ id: string; name: string; email: string } | null>(null);
  const [note, setNote] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/staff/discount-codes");
      const json = await res.json().catch(() => ({}));
      setCodes(Array.isArray(json.codes) ? json.codes : []);
      setConfig(json.config ?? null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (!clientSearch.trim()) { setClientResults([]); return; }
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/admin/users?search=${encodeURIComponent(clientSearch)}&limit=6`);
      const json = await res.json().catch(() => ({}));
      setClientResults(Array.isArray(json.users) ? json.users : []);
    }, 400);
    return () => clearTimeout(timer);
  }, [clientSearch]);

  const createCode = async () => {
    if (!selectedClient) { setMsg({ ok: false, text: t("اختار العميل أولاً", "Select a client first") }); return; }
    setCreating(true); setMsg(null);
    try {
      const res = await fetch("/api/staff/discount-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: selectedClient.id, note: note.trim() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? t("حدث خطأ", "An error occurred"));
      setMsg({ ok: true, text: t(`تم إنشاء الكود: ${json.code}`, `Code created: ${json.code}`) });
      setSelectedClient(null); setClientSearch(""); setNote("");
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : t("حدث خطأ", "An error occurred") });
    } finally {
      setCreating(false);
    }
  };

  if (loading) return <div className={CARD + " text-[#d7aabd]"}>{t("جارٍ التحميل...", "Loading...")}</div>;

  const discountLabel = config
    ? config.discountType === "percentage"
      ? `${config.discountValue}%${config.maxDiscount ? ` (حد أقصى ${config.maxDiscount} ج.م)` : ""}`
      : `${config.discountValue} ج.م`
    : null;

  return (
    <div className="space-y-5">
      <div className={CARD + " space-y-4"}>
        <h3 className="text-lg font-black text-white">{t("إنشاء كود خصم لعميل", "Create discount code for client")}</h3>
        {discountLabel ? (
          <div className="rounded-xl border border-pink-400/20 bg-pink-900/20 px-4 py-3 text-sm text-pink-200">
            {t(`قيمة الخصم المحددة من الإدارة: ${discountLabel}`, `Admin-configured discount: ${discountLabel}`)}
          </div>
        ) : (
          <div className="rounded-xl border border-yellow-400/20 bg-yellow-900/20 px-4 py-3 text-sm text-yellow-200">
            {t("لم يتم تحديد إعدادات الخصم بعد. تواصل مع الإدارة.", "Discount settings not configured yet. Contact admin.")}
          </div>
        )}
        {msg && <div className={msg.ok ? "rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200" : "rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"}>{msg.text}</div>}
        <div>
          <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("اختار العميل", "Select client")}</label>
          {selectedClient ? (
            <div className="flex items-center gap-3 rounded-xl border border-pink-400/30 bg-pink-900/20 px-4 py-2.5">
              <span className="flex-1 text-sm text-white">{selectedClient.name} <span className="text-[#d7aabd]">({selectedClient.email})</span></span>
              <button onClick={() => setSelectedClient(null)} className="text-xs text-red-400 hover:text-red-300">✕ {t("تغيير", "Change")}</button>
            </div>
          ) : (
            <div className="relative">
              <input value={clientSearch} onChange={(e) => setClientSearch(e.target.value)} placeholder={t("ابحث بالاسم أو الإيميل...", "Search by name or email...")} className={INPUT} />
              {clientResults.length > 0 && (
                <div className="absolute top-full z-10 mt-1 w-full rounded-xl border border-[#ffbcdb]/20 bg-[#3f1426] shadow-xl">
                  {clientResults.map((u) => (
                    <button key={u.id} onClick={() => { setSelectedClient(u); setClientSearch(""); setClientResults([]); }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-white hover:bg-pink-900/30">
                      <span className="font-medium">{u.name}</span>
                      <span className="text-[#d7aabd] text-xs">{u.email}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div>
          <label className="mb-1.5 block text-xs text-[#d7aabd]">{t("ملاحظة (اختياري)", "Note (optional)")}</label>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("ملاحظة للعميل", "Note for client")} className={INPUT} />
        </div>
        <button onClick={createCode} disabled={creating || !config || !config.discountValue} className="rounded-xl bg-pink-600 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
          {creating ? t("جارٍ الإنشاء...", "Creating...") : t("إنشاء الكود", "Create code")}
        </button>
      </div>
      <div className={CARD}>
        <h3 className="mb-4 text-base font-black text-white">{t("الأكواد الصادرة", "Issued codes")}</h3>
        {codes.length === 0 ? (
          <p className="text-sm text-[#d7aabd]">{t("لا توجد أكواد بعد.", "No codes yet.")}</p>
        ) : (
          <div className="space-y-3">
            {codes.map((c) => (
              <div key={c.id} className="flex flex-col gap-1 rounded-xl border border-[#ffbcdb]/10 bg-black/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="font-mono text-sm font-bold text-pink-300">{c.code}</div>
                  <div className="text-xs text-[#d7aabd]">{t("لـ", "For")} {c.targetUser.name}</div>
                  {c.note && <div className="text-xs text-[#d7aabd]">{c.note}</div>}
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className={c.isUsed ? "text-emerald-400" : "text-yellow-400"}>{c.isUsed ? t("✅ مستخدم", "✅ Used") : t("⏳ لم يُستخدم", "⏳ Unused")}</span>
                  <span className="text-[#d7aabd]">{new Date(c.createdAt).toLocaleDateString("ar-EG")}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Agent Commissions Tab ─────────────────────────────────────────────────────
type AgentCommission = {
  id: string;
  amount: number;
  status: string;
  settledAt: string | null;
  createdAt: string;
  customerName: string;
  membershipName: string;
};
function AgentCommissionsTab() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [commissions, setCommissions] = useState<AgentCommission[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/me/commissions", { cache: "no-store" }).then((r) => r.json()).then((json) => {
      setCommissions(Array.isArray(json.commissions) ? json.commissions : []);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  if (loading) return <div className={CARD + " text-[#d7aabd]"}>{t("جارٍ التحميل...", "Loading...")}</div>;

  const totalEarned = commissions.filter((c) => c.status === "earned").reduce((s, c) => s + c.amount, 0);
  const totalSettled = commissions.filter((c) => c.status === "settled").reduce((s, c) => s + c.amount, 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className={CARD + " text-center"}>
          <div className="text-2xl font-black text-pink-300">{totalEarned.toFixed(0)} <span className="text-base font-medium text-[#d7aabd]">ج.م</span></div>
          <div className="mt-1 text-sm text-[#d7aabd]">{t("عمولة مستحقة", "Pending commissions")}</div>
        </div>
        <div className={CARD + " text-center"}>
          <div className="text-2xl font-black text-emerald-300">{totalSettled.toFixed(0)} <span className="text-base font-medium text-[#d7aabd]">ج.م</span></div>
          <div className="mt-1 text-sm text-[#d7aabd]">{t("تم صرفها", "Settled")}</div>
        </div>
      </div>
      <div className={CARD}>
        <h3 className="mb-4 text-base font-black text-white">{t("سجل العمولات", "Commission history")}</h3>
        {commissions.length === 0 ? (
          <p className="text-sm text-[#d7aabd]">{t("لا توجد عمولات بعد. أنشئ كوداً لعميل ليشترك ويبدأ السجل.", "No commissions yet. Create a code for a client to get started.")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-right text-sm">
              <thead className="text-xs text-[#d7aabd]">
                <tr>
                  <th className="py-2 px-3">{t("العميل", "Client")}</th>
                  <th className="py-2 px-3">{t("الباقة", "Plan")}</th>
                  <th className="py-2 px-3">{t("العمولة", "Commission")}</th>
                  <th className="py-2 px-3">{t("الحالة", "Status")}</th>
                  <th className="py-2 px-3">{t("التاريخ", "Date")}</th>
                </tr>
              </thead>
              <tbody>
                {commissions.map((c) => (
                  <tr key={c.id} className="border-t border-white/10 text-white">
                    <td className="py-2.5 px-3">{c.customerName}</td>
                    <td className="py-2.5 px-3 text-[#d7aabd]">{c.membershipName}</td>
                    <td className="py-2.5 px-3 font-bold text-pink-300">{c.amount.toFixed(0)} ج.م</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                          c.status === "settled"
                            ? "bg-emerald-900/40 text-emerald-300"
                            : c.status === "ineligible"
                              ? "bg-gray-800 text-gray-300"
                              : "bg-yellow-900/40 text-yellow-300"
                        }`}
                      >
                        {c.status === "settled"
                          ? t("تم الصرف", "Settled")
                          : c.status === "ineligible"
                            ? t("إحالة غير مستحقة", "Referral not eligible")
                            : t("مستحقة", "Pending")}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#d7aabd]">{new Date(c.createdAt).toLocaleDateString("ar-EG")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Tab: Nutrition ───────────────────────────────────────────────────────────
type NutritionSessionItem = {
  id: string;
  type: "consultation" | "followup";
  status: string;
  isGymMember: boolean;
  price: number;
  selectedSlot: string | null;
  proposedSlots: string[];
  doctorNote: string | null;
  paidAt: string | null;
  createdAt: string;
  nutritionist: { id: string; name: string; image: string | null };
};

// ─── NutritionistProfileTab ───────────────────────────────────────────────────

type NutritionQuestion = { id: string; label: string; type: string; required: boolean; options?: string[] };
type NutritionReferralLink = { id: string; token: string; label: string | null; clickCount: number; isActive: boolean; createdAt: string };
type NutritionCommissionItem = {
  id: string;
  amount: number;
  status: string;
  createdAt: string;
  userMembership?: { user?: { name?: string } };
  nutritionSession?: { id: string; type: string; price: number; user?: { name?: string } };
};

function NutritionistProfileTab() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<"slots" | "questions" | "links">("slots");

  // Slots
  const [slots, setSlots] = useState<{ label: string; day: string; time: string }[]>([]);
  const [slotsMsg, setSlotsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [slotsSaving, setSlotsSaving] = useState(false);
  const [newSlotLabel, setNewSlotLabel] = useState("");
  const [newSlotDay, setNewSlotDay] = useState("الأحد");
  const [newSlotTime, setNewSlotTime] = useState("10:00");

  // Questions
  const [questions, setQuestions] = useState<NutritionQuestion[]>([]);
  const [questionsMsg, setQuestionsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [questionsSaving, setQuestionsSaving] = useState(false);
  const [newQLabel, setNewQLabel] = useState("");
  const [newQType, setNewQType] = useState("text");
  const [newQRequired, setNewQRequired] = useState(false);
  const [newQOptions, setNewQOptions] = useState("");

  // Links
  const [links, setLinks] = useState<NutritionReferralLink[]>([]);
  const [commissions, setCommissions] = useState<NutritionCommissionItem[]>([]);
  const [referralCommissions, setReferralCommissions] = useState<NutritionCommissionItem[]>([]);
  const [sessionCommissions, setSessionCommissions] = useState<NutritionCommissionItem[]>([]);
  const [commissionSummary, setCommissionSummary] = useState({ totalEarned: 0, pendingEarned: 0, referralEarned: 0, sessionEarned: 0 });
  const [commissionRate, setCommissionRate] = useState(0);
  const [commissionType, setCommissionType] = useState("percentage");
  const [sessionCommissionRate, setSessionCommissionRate] = useState(0);
  const [sessionCommissionType, setSessionCommissionType] = useState("percentage");
  const [linksMsg, setLinksMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [linkCreating, setLinkCreating] = useState(false);
  const [newLinkLabel, setNewLinkLabel] = useState("");

  const loadAll = async () => {
    setLoading(true);
    try {
      const [slotsRes, linksRes] = await Promise.all([
        fetch("/api/nutritionist/slots", { cache: "no-store" }),
        fetch("/api/nutritionist/links", { cache: "no-store" }),
      ]);
      const slotsData = await slotsRes.json().catch(() => ({}));
      const linksData = await linksRes.json().catch(() => ({}));
      if (slotsData.profile) {
        setSlots(slotsData.profile.slots ?? []);
        setQuestions(slotsData.profile.questions ?? []);
        setCommissionRate(slotsData.profile.commissionRate ?? 0);
        setCommissionType(slotsData.profile.commissionType ?? "percentage");
        setSessionCommissionRate(slotsData.profile.sessionCommissionRate ?? 0);
        setSessionCommissionType(slotsData.profile.sessionCommissionType ?? "percentage");
      }
      if (linksData.links) {
        setLinks(linksData.links);
        setCommissions(linksData.commissions ?? []);
        setReferralCommissions(linksData.referralCommissions ?? []);
        setSessionCommissions(linksData.sessionCommissions ?? []);
        setCommissionSummary(linksData.summary ?? { totalEarned: 0, pendingEarned: 0, referralEarned: 0, sessionEarned: 0 });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadAll(); }, []);

  const saveSlots = async () => {
    setSlotsSaving(true); setSlotsMsg(null);
    const res = await fetch("/api/nutritionist/slots", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slots }) });
    const d = await res.json().catch(() => ({}));
    setSlotsMsg(res.ok ? { ok: true, text: t("تم حفظ المواعيد", "Slots saved") } : { ok: false, text: d.error ?? t("خطأ", "Error") });
    setSlotsSaving(false);
  };

  const addSlot = () => {
    if (!newSlotLabel.trim()) return;
    setSlots((prev) => [...prev, { label: newSlotLabel.trim(), day: newSlotDay, time: newSlotTime }]);
    setNewSlotLabel("");
  };

  const removeSlot = (i: number) => setSlots((prev) => prev.filter((_, idx) => idx !== i));

  const saveQuestions = async () => {
    setQuestionsSaving(true); setQuestionsMsg(null);
    const res = await fetch("/api/nutritionist/slots", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questions }) });
    const d = await res.json().catch(() => ({}));
    setQuestionsMsg(res.ok ? { ok: true, text: t("تم حفظ الأسئلة", "Questions saved") } : { ok: false, text: d.error ?? t("خطأ", "Error") });
    setQuestionsSaving(false);
  };

  const addQuestion = () => {
    if (!newQLabel.trim()) return;
    const opts = newQOptions.split(",").map((s) => s.trim()).filter(Boolean);
    setQuestions((prev) => [...prev, { id: Date.now().toString(), label: newQLabel.trim(), type: newQType, required: newQRequired, options: opts.length ? opts : undefined }]);
    setNewQLabel(""); setNewQOptions(""); setNewQRequired(false);
  };

  const removeQuestion = (i: number) => setQuestions((prev) => prev.filter((_, idx) => idx !== i));

  const createLink = async () => {
    setLinkCreating(true); setLinksMsg(null);
    const res = await fetch("/api/nutritionist/links", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: newLinkLabel.trim() || null }) });
    const d = await res.json().catch(() => ({}));
    if (res.ok) { setLinks((prev) => [d.link, ...prev]); setNewLinkLabel(""); }
    else setLinksMsg({ ok: false, text: d.error ?? t("خطأ", "Error") });
    setLinkCreating(false);
  };

  const toggleLink = async (link: NutritionReferralLink) => {
    const res = await fetch("/api/nutritionist/links", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: link.id, isActive: !link.isActive }) });
    if (res.ok) setLinks((prev) => prev.map((l) => l.id === link.id ? { ...l, isActive: !l.isActive } : l));
  };

  const deleteLink = async (id: string) => {
    if (!confirm(t("هل أنت متأكد من حذف هذا الرابط؟", "Delete this link?"))) return;
    const res = await fetch(`/api/nutritionist/links?id=${id}`, { method: "DELETE" });
    if (res.ok) setLinks((prev) => prev.filter((l) => l.id !== id));
  };

  const inp: React.CSSProperties = { width: "100%", background: "transparent", border: "1px solid #e5e7eb", borderRadius: 8, padding: "8px 12px", fontSize: 14, outline: "none", boxSizing: "border-box" };

  if (loading) return <div className="p-6 text-gray-500">{t("جارٍ التحميل...", "Loading...")}</div>;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5">
        <div className="font-black text-lg mb-4">🥗 {t("ملف دكتورة التغذية", "Nutritionist Profile")}</div>

        {/* Section nav */}
        <div className="flex gap-2 mb-5 flex-wrap">
          {(["slots", "questions", "links"] as const).map((s) => (
            <button key={s} onClick={() => setSection(s)}
              className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${section === s ? "bg-red-600 text-white" : "bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200"}`}
            >
              {s === "slots" ? t("📅 المواعيد المتاحة", "📅 Available Slots") : s === "questions" ? t("❓ أسئلة الحجز", "❓ Booking Questions") : t("🔗 روابط الإحالة", "🔗 Referral Links")}
            </button>
          ))}
        </div>

        {/* SLOTS */}
        {section === "slots" && (
          <div className="space-y-4">
            <div className="text-sm text-gray-500 mb-3">{t("حددي المواعيد المتاحة للعملاء للحجز.", "Set your available appointment slots for clients.")}</div>
            {slots.length === 0 && <div className="text-gray-400 text-sm">{t("لا توجد مواعيد حالياً", "No slots yet")}</div>}
            <div className="space-y-2">
              {slots.map((slot, i) => (
                <div key={i} className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700">
                  <div className="flex-1">
                    <div className="font-bold text-sm">{slot.label}</div>
                    <div className="text-xs text-gray-400">{slot.day} — {formatTime12Hour(slot.time, { meridiem: "en" })}</div>
                  </div>
                  <button onClick={() => removeSlot(i)} className="text-red-500 hover:text-red-600 text-sm px-2">🗑</button>
                </div>
              ))}
            </div>
            <div className="border-t border-gray-100 dark:border-gray-800 pt-4 space-y-2">
              <div className="text-sm font-bold text-gray-600 dark:text-gray-300">{t("إضافة موعد جديد", "Add new slot")}</div>
              <input style={inp} placeholder={t("تسمية الموعد (مثال: الأحد 10 صباحاً)", "Slot label (e.g. Sunday 10 AM)")} value={newSlotLabel} onChange={(e) => setNewSlotLabel(e.target.value)} />
              <div className="flex gap-2">
                <select style={{ ...inp, flex: 1 }} value={newSlotDay} onChange={(e) => setNewSlotDay(e.target.value)}>
                  {["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"].map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <input style={{ ...inp, flex: 1 }} type="time" value={newSlotTime} onChange={(e) => setNewSlotTime(e.target.value)} />
              </div>
              <button onClick={addSlot} className="bg-gray-900 dark:bg-gray-700 text-white rounded-lg px-4 py-2 text-sm font-bold hover:bg-gray-700 dark:hover:bg-gray-600">+ {t("إضافة", "Add")}</button>
            </div>
            {slotsMsg && <div className={`text-sm p-3 rounded-lg ${slotsMsg.ok ? "bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300" : "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300"}`}>{slotsMsg.text}</div>}
            <button onClick={() => void saveSlots()} disabled={slotsSaving} className="w-full bg-red-600 hover:bg-red-500 text-white font-bold py-2.5 rounded-xl text-sm disabled:opacity-60">
              {slotsSaving ? t("جارٍ الحفظ...", "Saving...") : t("💾 حفظ المواعيد", "💾 Save slots")}
            </button>
          </div>
        )}

        {/* QUESTIONS */}
        {section === "questions" && (
          <div className="space-y-4">
            <div className="text-sm text-gray-500 mb-3">{t("أضيفي أسئلة مخصصة تظهر للعملاء أثناء الحجز.", "Add custom questions shown to clients during booking.")}</div>
            {questions.length === 0 && <div className="text-gray-400 text-sm">{t("لا توجد أسئلة حالياً", "No questions yet")}</div>}
            <div className="space-y-2">
              {questions.map((q, i) => (
                <div key={q.id} className="flex items-start gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700">
                  <div className="flex-1">
                    <div className="font-bold text-sm">{q.label}</div>
                    <div className="text-xs text-gray-400">{q.type} {q.required ? "— " + t("مطلوب", "required") : ""} {q.options?.length ? `— [${q.options.join(", ")}]` : ""}</div>
                  </div>
                  <button onClick={() => removeQuestion(i)} className="text-red-500 hover:text-red-600 text-sm px-2">🗑</button>
                </div>
              ))}
            </div>
            <div className="border-t border-gray-100 dark:border-gray-800 pt-4 space-y-2">
              <div className="text-sm font-bold text-gray-600 dark:text-gray-300">{t("إضافة سؤال جديد", "Add new question")}</div>
              <input style={inp} placeholder={t("نص السؤال", "Question text")} value={newQLabel} onChange={(e) => setNewQLabel(e.target.value)} />
              <div className="flex gap-2">
                <select style={{ ...inp, flex: 1 }} value={newQType} onChange={(e) => setNewQType(e.target.value)}>
                  <option value="text">{t("نص قصير", "Short text")}</option>
                  <option value="textarea">{t("نص طويل", "Long text")}</option>
                  <option value="select">{t("قائمة منسدلة", "Dropdown")}</option>
                  <option value="radio">{t("اختيار واحد", "Single choice")}</option>
                  <option value="checkbox">{t("اختيار متعدد", "Multi choice")}</option>
                </select>
                <label className="flex items-center gap-2 text-sm whitespace-nowrap">
                  <input type="checkbox" checked={newQRequired} onChange={(e) => setNewQRequired(e.target.checked)} />
                  {t("مطلوب", "Required")}
                </label>
              </div>
              {["select", "radio", "checkbox"].includes(newQType) && (
                <input style={inp} placeholder={t("الخيارات مفصولة بفاصلة (مثال: نعم، لا، أحياناً)", "Options comma-separated")} value={newQOptions} onChange={(e) => setNewQOptions(e.target.value)} />
              )}
              <button onClick={addQuestion} className="bg-gray-900 dark:bg-gray-700 text-white rounded-lg px-4 py-2 text-sm font-bold hover:bg-gray-700 dark:hover:bg-gray-600">+ {t("إضافة سؤال", "Add question")}</button>
            </div>
            {questionsMsg && <div className={`text-sm p-3 rounded-lg ${questionsMsg.ok ? "bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300" : "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300"}`}>{questionsMsg.text}</div>}
            <button onClick={() => void saveQuestions()} disabled={questionsSaving} className="w-full bg-red-600 hover:bg-red-500 text-white font-bold py-2.5 rounded-xl text-sm disabled:opacity-60">
              {questionsSaving ? t("جارٍ الحفظ...", "Saving...") : t("💾 حفظ الأسئلة", "💾 Save questions")}
            </button>
          </div>
        )}

        {/* REFERRAL LINKS */}
        {section === "links" && (
          <div className="space-y-5">
            {/* Commission summary */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/20 p-4">
                <div className="text-xs text-green-600 dark:text-green-400 mb-1">{t("إجمالي العمولات", "Total commissions")}</div>
                <div className="text-xl font-black text-green-700 dark:text-green-300">{commissionSummary.totalEarned.toFixed(2)} {t("ج.م", "EGP")}</div>
              </div>
              <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-4">
                <div className="text-xs text-amber-600 dark:text-amber-400 mb-1">{t("في الانتظار", "Pending")}</div>
                <div className="text-xl font-black text-amber-700 dark:text-amber-300">{commissionSummary.pendingEarned.toFixed(2)} {t("ج.م", "EGP")}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-3">
                <div className="text-xs text-blue-600 dark:text-blue-400 mb-1">{t("🔗 عمولات الإحالات", "🔗 Referral commissions")}</div>
                <div className="text-lg font-black text-blue-700 dark:text-blue-300">{commissionSummary.referralEarned.toFixed(2)} {t("ج.م", "EGP")}</div>
                <div className="text-xs text-blue-500 mt-1">{referralCommissions.length} {t("إحالة", "referrals")}</div>
              </div>
              <div className="rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-900/20 p-3">
                <div className="text-xs text-purple-600 dark:text-purple-400 mb-1">{t("💼 عمولات الجلسات", "💼 Session commissions")}</div>
                <div className="text-lg font-black text-purple-700 dark:text-purple-300">{commissionSummary.sessionEarned.toFixed(2)} {t("ج.م", "EGP")}</div>
                <div className="text-xs text-purple-500 mt-1">{sessionCommissions.length} {t("جلسة", "sessions")}</div>
              </div>
            </div>
            <div className="text-xs text-gray-400 bg-gray-50 dark:bg-gray-800 rounded-lg p-3 space-y-1">
              <div>{t(`🔗 عمولة الإحالات: ${commissionRate}${commissionType === "percentage" ? "%" : " ج.م"}`, `🔗 Referral commission: ${commissionRate}${commissionType === "percentage" ? "%" : " EGP"}`)}</div>
              <div>{t(`💼 عمولة الجلسات: ${sessionCommissionRate}${sessionCommissionType === "percentage" ? "%" : " ج.م"}`, `💼 Session commission: ${sessionCommissionRate}${sessionCommissionType === "percentage" ? "%" : " EGP"}`)}</div>
              <div className="text-gray-500 text-xs mt-1">{t("(يحددها الإدارة)", "(set by admin)")}</div>
            </div>

            {/* Create new link */}
            <div className="border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-3">
              <div className="font-bold text-sm">{t("إنشاء رابط إحالة جديد", "Create new referral link")}</div>
              <input style={inp} placeholder={t("تسمية اختيارية (للمرجعية)", "Optional label")} value={newLinkLabel} onChange={(e) => setNewLinkLabel(e.target.value)} />
              <button onClick={() => void createLink()} disabled={linkCreating} className="bg-red-600 hover:bg-red-500 text-white font-bold py-2 px-4 rounded-lg text-sm disabled:opacity-60">
                {linkCreating ? t("جارٍ الإنشاء...", "Creating...") : t("+ إنشاء رابط", "+ Create link")}
              </button>
            </div>

            {linksMsg && <div className={`text-sm p-3 rounded-lg ${linksMsg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>{linksMsg.text}</div>}

            {/* Links list */}
            {links.length === 0 ? (
              <div className="text-gray-400 text-sm">{t("لا توجد روابط حالياً", "No links yet")}</div>
            ) : (
              <div className="space-y-3">
                {links.map((link) => {
                  const url = typeof window !== "undefined" ? `${window.location.origin}/register?nutritionRef=${link.token}` : `https://fitzone.app/register?nutritionRef=${link.token}`;
                  return (
                    <div key={link.id} className="border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-bold text-sm">{link.label ?? link.token}</div>
                          <div className="text-xs text-gray-400">{link.token} — {link.clickCount} {t("اشتراك", "subscriptions")}</div>
                        </div>
                        <div className="flex gap-2">
                          <button onClick={() => void toggleLink(link)} className={`text-xs px-3 py-1.5 rounded-lg font-bold ${link.isActive ? "bg-red-100 text-red-600 hover:bg-red-200" : "bg-green-100 text-green-700 hover:bg-green-200"}`}>
                            {link.isActive ? t("تعطيل", "Disable") : t("تفعيل", "Enable")}
                          </button>
                          <button onClick={() => void deleteLink(link.id)} className="text-xs px-2 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-800 text-red-500 hover:text-red-600">🗑</button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 bg-gray-50 dark:bg-gray-800 rounded-lg p-2 text-xs">
                        <span className="text-gray-400 truncate flex-1">{url}</span>
                        <button onClick={() => void navigator.clipboard.writeText(url).then(() => setLinksMsg({ ok: true, text: t("تم النسخ!", "Copied!") }))} className="text-blue-500 hover:text-blue-600 font-bold shrink-0">📋 {t("نسخ", "Copy")}</button>
                      </div>
                      {!link.isActive && <div className="text-xs text-amber-500">{t("⚠ هذا الرابط معطل — لن يُسجَّل العملاء الجدد به", "⚠ Disabled — new signups won't be tracked")}</div>}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Session Commissions */}
            {sessionCommissions.length > 0 && (
              <div className="mt-4">
                <div className="font-bold text-sm mb-3 flex items-center justify-between">
                  <span>{t("💼 عمولات الجلسات (مكسبك)", "💼 Session commissions (your earnings)")}</span>
                  <span className="text-xs bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 px-2 py-1 rounded-full">{sessionCommissions.length} {t("جلسة", "sessions")}</span>
                </div>
                <div className="space-y-2">
                  {sessionCommissions.slice(0, 20).map((c) => (
                    <div key={c.id} className="flex items-center justify-between p-3 rounded-lg border border-purple-100 dark:border-purple-900/30 bg-purple-50/50 dark:bg-purple-900/10">
                      <div className="flex-1">
                        <div className="text-sm font-bold">{c.nutritionSession?.user?.name ?? "—"}</div>
                        <div className="text-xs text-gray-500 mt-0.5">
                          {c.nutritionSession?.type === "consultation" ? t("كشف", "Consultation") : t("إعادة كشف", "Followup")}
                        </div>
                        <div className="text-xs text-gray-400 mt-1">
                          {t("سعر الجلسة:", "Session price:")} {c.nutritionSession?.price.toFixed(0)} {t("ج.م", "EGP")} • {new Date(c.createdAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US")}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs text-purple-600 dark:text-purple-400 mb-0.5">{t("مكسبك", "Your earning")}</div>
                        <div className="text-lg font-black text-purple-600 dark:text-purple-400">{c.amount.toFixed(2)} {t("ج.م", "EGP")}</div>
                        <div className={`text-xs ${c.status === "settled" ? "text-gray-400" : "text-amber-500"}`}>{c.status === "settled" ? t("✓ مسدد", "✓ Settled") : t("⏳ في الانتظار", "⏳ Pending")}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Referral Commissions */}
            {referralCommissions.length > 0 && (
              <div className="mt-4">
                <div className="font-bold text-sm mb-3">{t("🔗 عمولات الإحالات", "🔗 Referral commissions")}</div>
                <div className="space-y-2">
                  {referralCommissions.slice(0, 20).map((c) => (
                    <div key={c.id} className="flex items-center justify-between p-3 rounded-lg border border-blue-100 dark:border-blue-900/30 bg-blue-50/50 dark:bg-blue-900/10">
                      <div>
                        <div className="text-sm font-bold">{c.userMembership?.user?.name ?? "—"}</div>
                        <div className="text-xs text-gray-400">{new Date(c.createdAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US")}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-blue-600">{c.amount.toFixed(2)} {t("ج.م", "EGP")}</div>
                        <div className={`text-xs ${c.status === "settled" ? "text-gray-400" : "text-amber-500"}`}>{c.status === "settled" ? t("مسدد", "Settled") : t("في الانتظار", "Pending")}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function NutritionTab() {
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const [sessions, setSessions] = useState<NutritionSessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [selectingSlot, setSelectingSlot] = useState<{ sessionId: string; slots: string[] } | null>(null);
  const [chosenSlot, setChosenSlot] = useState<string | null>(null);
  const [slotSaving, setSlotSaving] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rescheduleRequests, setRescheduleRequests] = useState<Array<{
    id: string;
    proposedNewSlot: string | null;
    doctorReason: string | null;
    session: {
      id: string;
      selectedSlot: string | null;
      nutritionist: { id: string; name: string; image: string | null };
    };
  }>>([]);
  const [respondingRequest, setRespondingRequest] = useState<string | null>(null);
  const [alternativeSlots, setAlternativeSlots] = useState<string[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const [sessionsRes, requestsRes] = await Promise.all([
        fetch("/api/me/nutrition", { cache: "no-store" }),
        fetch("/api/me/nutrition/reschedule", { cache: "no-store" }),
      ]);
      const sessionsData = await sessionsRes.json() as { sessions?: NutritionSessionItem[]; error?: string };
      const requestsData = await requestsRes.json() as { requests?: typeof rescheduleRequests; error?: string };
      if (sessionsRes.ok) setSessions(sessionsData.sessions ?? []);
      if (requestsRes.ok) setRescheduleRequests(requestsData.requests ?? []);
      if (!sessionsRes.ok) setError(sessionsData.error ?? t("حدث خطأ", "An error occurred"));
    } catch { setError(t("تعذر تحميل البيانات", "Failed to load")); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  const startPayment = async (sessionId: string) => {
    setPayingId(sessionId);
    setActionMsg(null);
    try {
      const res = await fetch("/api/payments/nutrition-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, returnUrl: `${window.location.origin}/account?tab=nutrition`, cancelUrl: `${window.location.origin}/account?tab=nutrition` }),
      });
      const data = await res.json() as { checkoutUrl?: string; error?: string };
      if (data.checkoutUrl) { window.location.href = data.checkoutUrl; }
      else { setActionMsg({ ok: false, text: data.error ?? t("تعذر بدء الدفع", "Payment failed") }); }
    } catch { setActionMsg({ ok: false, text: t("تعذر بدء الدفع", "Payment failed") }); }
    finally { setPayingId(null); }
  };

  const confirmSlot = async () => {
    if (!selectingSlot || !chosenSlot) return;
    setSlotSaving(true);
    setActionMsg(null);
    try {
      const res = await fetch("/api/me/nutrition", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: selectingSlot.sessionId, selectedSlot: chosenSlot }),
      });
      const data = await res.json() as { error?: string };
      if (res.ok) { setSelectingSlot(null); setChosenSlot(null); await load(); }
      else { setActionMsg({ ok: false, text: data.error ?? t("حدث خطأ", "An error occurred") }); }
    } catch { setActionMsg({ ok: false, text: t("حدث خطأ", "An error occurred") }); }
    finally { setSlotSaving(false); }
  };

  const respondToReschedule = async (requestId: string, action: "accept" | "reject" | "refund", clientChosenSlot?: string, clientReason?: string) => {
    setRespondingRequest(requestId);
    setActionMsg(null);
    try {
      const res = await fetch("/api/me/nutrition/reschedule", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action, clientChosenSlot, clientReason }),
      });
      const data = await res.json() as { error?: string };
      if (res.ok) {
        if (action === "accept") setActionMsg({ ok: true, text: t("تم قبول الموعد الجديد", "New appointment accepted") });
        else if (action === "refund") setActionMsg({ ok: true, text: t("تم إرسال طلب استرجاع المبلغ للدكتورة", "Refund request sent to doctor") });
        else setActionMsg({ ok: true, text: t("تم اختيار موعد بديل", "Alternative slot selected") });
        await load();
      } else { setActionMsg({ ok: false, text: data.error ?? t("حدث خطأ", "An error occurred") }); }
    } catch { setActionMsg({ ok: false, text: t("حدث خطأ", "An error occurred") }); }
    finally { setRespondingRequest(null); }
  };

  const statusLabel: Record<string, { ar: string; en: string; color: string }> = {
    pending: { ar: "في انتظار التأكيد", en: "Pending confirmation", color: "#f59e0b" },
    awaiting_slot: { ar: "اختاري موعدك", en: "Choose your slot", color: "#3b82f6" },
    approved: { ar: "مؤكد — في انتظار الدفع", en: "Confirmed — awaiting payment", color: "#10b981" },
    paid: { ar: "مدفوع ✅", en: "Paid ✅", color: "#4ade80" },
    completed: { ar: "مكتمل", en: "Completed", color: "#6ee7b7" },
    rejected: { ar: "مرفوض", en: "Rejected", color: "#f87171" },
    cancelled: { ar: "ملغي", en: "Cancelled", color: "#9ca3af" },
  };

  if (loading) return <div className="py-10 text-center text-[#d7aabd]">{t("جارٍ التحميل...", "Loading...")}</div>;
  if (error) return <div className="py-10 text-center text-red-400">{error}</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-black text-[#fff7fb]">🥗 {t("جلسات دكتورة التغذية", "Nutrition Doctor Sessions")}</h2>
      </div>

      {actionMsg && (
        <div className={`rounded-xl border px-4 py-3 text-sm ${actionMsg.ok ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : "border-rose-400/30 bg-rose-500/10 text-rose-300"}`}>
          {actionMsg.text}
        </div>
      )}

      {/* Reschedule Requests */}
      {rescheduleRequests.length > 0 && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 space-y-3">
          <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
            <span className="text-lg">⚠️</span>
            <span>{t("طلبات تغيير مواعيد", "Reschedule Requests")} ({rescheduleRequests.length})</span>
          </div>
          {rescheduleRequests.map((req) => (
            <div key={req.id} className={`${CARD} border-amber-400/20`}>
              <div className="flex items-start justify-between gap-3 mb-3">
                <div>
                  <div className="font-bold text-[#fff7fb] text-sm">{t("مع دكتورة", "with Dr.")} {req.session.nutritionist.name}</div>
                  {req.session.nutritionist.image && (
                    <img src={req.session.nutritionist.image} alt={req.session.nutritionist.name} className="w-12 h-12 rounded-full object-cover mt-2" />
                  )}
                </div>
                <span className="text-amber-400 text-2xl">📅</span>
              </div>

              <div className="space-y-2 mb-3">
                <div className="rounded-lg bg-black/20 px-3 py-2">
                  <div className="text-xs text-[#9a7a88]">{t("الموعد الحالي:", "Current appointment:")}</div>
                  <div className="text-sm font-bold text-[#ffb7d0]">{req.session.selectedSlot ?? "—"}</div>
                </div>
                {req.proposedNewSlot && (
                  <div className="rounded-lg bg-amber-500/10 border border-amber-400/20 px-3 py-2">
                    <div className="text-xs text-amber-300">{t("الموعد الجديد المقترح:", "Proposed new appointment:")}</div>
                    <div className="text-sm font-bold text-amber-200">{req.proposedNewSlot}</div>
                  </div>
                )}
                {req.doctorReason && (
                  <div className="rounded-lg bg-black/20 px-3 py-2">
                    <div className="text-xs text-[#9a7a88] mb-1">{t("سبب التغيير:", "Reason:")}</div>
                    <div className="text-xs text-[#d7aabd]">{req.doctorReason}</div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <button
                  onClick={() => void respondToReschedule(req.id, "accept")}
                  disabled={respondingRequest === req.id}
                  className="w-full rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {t("✓ موافقة على الموعد الجديد", "✓ Accept new appointment")}
                </button>

                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      const slot = prompt(t("أدخلي موعد بديل تفضليه:", "Enter your preferred alternative slot:"));
                      if (slot?.trim()) void respondToReschedule(req.id, "reject", slot.trim());
                    }}
                    disabled={respondingRequest === req.id}
                    className="flex-1 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    {t("📅 اختيار موعد آخر", "📅 Choose another slot")}
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(t("هل تريدين استرجاع المبلغ بدلاً من تغيير الموعد؟", "Do you want a refund instead of rescheduling?"))) {
                        void respondToReschedule(req.id, "refund");
                      }
                    }}
                    disabled={respondingRequest === req.id}
                    className="flex-1 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    {t("💰 استرجاع المبلغ", "💰 Request refund")}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {sessions.length === 0 ? (
        <div className={`${CARD} text-center py-10`}>
          <div className="text-4xl mb-3">🥗</div>
          <div className="text-[#d7aabd] text-sm">{t("لا توجد جلسات بعد. يمكنك حجز موعد من الصفحة الرئيسية.", "No sessions yet. Book from the home page.")}</div>
        </div>
      ) : (
        sessions.map((session) => {
          const status = statusLabel[session.status] ?? { ar: session.status, en: session.status, color: "#9ca3af" };
          const typeLabel = session.type === "consultation" ? t("حجز كشف", "Consultation") : t("إعادة كشف", "Follow-up");
          return (
            <div key={session.id} className={CARD}>
              <div className="flex items-start justify-between gap-3 mb-3">
                <div>
                  <div className="font-bold text-[#fff7fb] text-sm">{typeLabel}</div>
                  <div className="text-xs text-[#d7aabd] mt-0.5">{t("مع دكتورة", "with Dr.")} {session.nutritionist.name}</div>
                  <div className="text-xs text-[#9a7a88] mt-0.5">{new Date(session.createdAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US")}</div>
                </div>
                <div style={{ color: status.color }} className="text-xs font-bold bg-black/20 rounded-lg px-2.5 py-1 text-right shrink-0">
                  {lang === "ar" ? status.ar : status.en}
                </div>
              </div>

              {session.selectedSlot && (
                <div className="flex items-center gap-2 mb-2 rounded-lg bg-black/20 px-3 py-2">
                  <span className="text-base">📅</span>
                  <div>
                    <div className="text-xs font-bold text-[#ffb7d0]">{t("الموعد المحجوز", "Booked Appointment")}</div>
                    <div className="text-xs text-[#d7aabd] mt-0.5">{session.selectedSlot.includes("|") ? session.selectedSlot.replace("|", " — ") : session.selectedSlot}</div>
                  </div>
                </div>
              )}
              {session.paidAt && (
                <div className="text-xs text-emerald-400 mb-2">✅ {t("تم الدفع في", "Paid on")} {new Date(session.paidAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US")}</div>
              )}
              {session.doctorNote && (
                <div className="rounded-xl border border-[#ffbcdb]/20 bg-[#3f1426]/60 px-3 py-2 text-xs text-[#d7aabd] mb-3">
                  <span className="font-bold text-pink-300">{t("ملاحظة الدكتورة: ", "Doctor note: ")}</span>{session.doctorNote}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-[#ffbcdb]/10">
                <div className="font-black text-pink-200 text-base">{session.price} {t("ج.م", "EGP")}</div>
                <div className="flex gap-2">
                  {session.status === "awaiting_slot" && session.proposedSlots.length > 0 && (
                    <button
                      onClick={() => { setSelectingSlot({ sessionId: session.id, slots: session.proposedSlots }); setChosenSlot(null); }}
                      className="rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
                    >
                      {t("اختاري موعدك", "Choose slot")}
                    </button>
                  )}
                  {session.status === "approved" && !session.paidAt && (
                    <button
                      onClick={() => void startPayment(session.id)}
                      disabled={payingId === session.id}
                      className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {payingId === session.id ? t("جارٍ...", "...") : `💳 ${t("ادفعي الآن", "Pay now")}`}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })
      )}

      {/* Slot selection overlay */}
      {selectingSlot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-lg p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[#ffbcdb]/20 bg-[#2a0f1b] p-5 shadow-2xl">
            <div className="mb-4 font-black text-[#fff7fb]">{t("اختاري الموعد المناسب", "Choose your appointment")}</div>
            <div className="space-y-2 mb-4">
              {selectingSlot.slots.map((slot) => (
                <button key={slot} onClick={() => setChosenSlot(slot)} className={`w-full rounded-xl border px-4 py-2.5 text-sm text-right font-medium transition-colors ${chosenSlot === slot ? "border-emerald-400 bg-emerald-500/15 text-emerald-300" : "border-[#ffbcdb]/20 text-[#d7aabd] hover:bg-[#3f1426]"}`}>
                  {slot.replace("|", " — ")}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button onClick={() => setSelectingSlot(null)} className="flex-1 rounded-xl border border-[#ffbcdb]/20 py-2 text-sm text-[#d7aabd]">{t("إلغاء", "Cancel")}</button>
              <button onClick={() => void confirmSlot()} disabled={!chosenSlot || slotSaving} className="flex-1 rounded-xl bg-emerald-600 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50">
                {slotSaving ? t("جارٍ...", "...") : t("تأكيد", "Confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────────

type FriendBookingSchedule = {
  id: string;
  classId: string;
  className: string;
  trainer: string;
  type: string;
  subType: string | null;
  date: string;
  time: string;
  availableSpots: number;
  alreadyBooked: boolean;
};

type AccountFriendOffer = {
  participantId: string;
  role: string;
  participantStatus: string;
  shareAmountMinor: number;
  paidAt: string | null;
  financialReviewRequired: boolean;
  membership: {
    id: string;
    status: string;
    bookingConfigured: boolean;
    sessionsCount: number | null;
    durationDays: number;
    bookingPolicy: {
      maxSessionsPerDay: number;
      minRequiredSelection: number | null;
      minSessionsPerWeek: number | null;
      requireSingleCalendarDay: boolean;
      requireDistinctClassesPerDay: boolean;
    };
  } | null;
  payment: {
    id: string;
    status: string;
    checkoutUrl: string | null;
    amount: number;
  } | null;
  group: {
    id: string;
    token: string;
    individualInvitesEnabled: boolean;
    pendingInvites: Array<{ id: string; createdAt: string; expiresAt: string }>;
    status: string;
    matchingEnabled: boolean;
    requiredMembers: number;
    joinedCount: number;
    remainingPlaces: number;
    expiresAt: string;
  };
  offer: {
    id: string;
    title: string;
    titleEn: string | null;
    requiresBirthDate: boolean;
    requiresEgyptianNationalId: boolean;
    minAgeYears: number | null;
    maxAgeYears: number | null;
  };
};

type FriendOfferCarryoverPreview = {
  eligible: boolean;
  reason: string;
  baseSessions: number | null;
  freeCarryoverSessions: number;
  transferredReservedUnits: number;
  carryoverSessions: number;
  expectedTotalSessions: number | null;
  blocking: boolean;
  targetMembershipId: string;
  targetOfferId: string;
  previewedAt: string;
};

async function fetchFriendOfferCarryoverPreview(
  token: string,
): Promise<FriendOfferCarryoverPreview> {
  const response = await fetch(
    `/api/friend-offers/checkout?token=${encodeURIComponent(token)}`,
    { cache: "no-store" },
  );

  const payload = (await response.json().catch(() => null)) as {
    carryover?: FriendOfferCarryoverPreview;
    error?: string;
  } | null;

  if (!response.ok || !payload?.carryover) {
    throw new Error(
      payload?.error ||
        "تعذر التحقق من رصيد الجلسات المرحل قبل الدفع.",
    );
  }

  return payload.carryover;
}

export default function AccountClient({ data }: { data: AccountData }) {
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [heroAvatar, setHeroAvatar] = useState<string | null>(data.user.avatar ?? null);
  const { lang } = useLang();
  const t = (arText: string, enText: string) => (lang === "ar" ? arText : enText);
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const [hasMyCommissions, setHasMyCommissions] = useState(false);

  const availableTabs = useMemo(() => {
    const role = data.user.role;
    const isNutritionist =
      role === "nutritionist" ||
      !!(data.user.adminPermissions as string[] | undefined)?.includes("nutrition");

    if (role === "admin") return TABS;

    let tabs: Array<(typeof TABS)[number]> = [...TABS];

    if (isNutritionist) {
      tabs = TABS.filter(
        (tab) =>
          !["trainerProfile", "trainerDiscountCodes", "privateSessions", "staffDiscountCodes"].includes(tab.id)
      );
    } else if (role === "trainer") {
      tabs = TABS.filter(
        (tab) => !["staffDiscountCodes", "nutritionistProfile"].includes(tab.id)
      );
    } else if (role === "staff") {
      tabs = TABS.filter(
        (tab) =>
          !["trainerProfile", "trainerDiscountCodes", "privateSessions", "nutritionistProfile"].includes(tab.id)
      );
    } else {
      tabs = TABS.filter(
        (tab) =>
          !["trainerProfile", "nutritionistProfile", "trainerDiscountCodes", "privateSessions", "staffDiscountCodes"].includes(tab.id)
      );
    }

    const alwaysShowCommissionTab =
      role === "staff" || role === "trainer";

    if (!alwaysShowCommissionTab && !hasMyCommissions) {
      tabs = tabs.filter((tab) => tab.id !== "agentCommissions");
    }

    return tabs;
  }, [data.user.role, data.user.adminPermissions, hasMyCommissions]);
  const resolveTab = (value: string | null): TabId => (availableTabs.some((tab) => tab.id === value) ? (value as TabId) : "profile");
  const [activeTab, setActiveTab]     = useState<TabId>(resolveTab(requestedTab));
  const [loggingOut, setLoggingOut]   = useState(false);
  const [congratsMsg, setCongratsMsg] = useState<string | null>(null);
  const [ctaDismissed, setCtaDismissed] = useState(false);
  const [pointValueEGP, setPointValueEGP] = useState<number | null>(null);
  const [friendOffers, setFriendOffers] = useState<AccountFriendOffer[]>([]);
  const [friendOffersLoading, setFriendOffersLoading] = useState(true);
  const [friendCheckoutId, setFriendCheckoutId] = useState<string | null>(null);
  const [friendNationalIds, setFriendNationalIds] =
    useState<Record<string, string>>({});
  const [friendOfferError, setFriendOfferError] = useState<string | null>(null);
  const [friendInviteCopiedId, setFriendInviteCopiedId] =
    useState<string | null>(null);
  const [friendInviteCancellingId, setFriendInviteCancellingId] = useState<string | null>(null);
  const [friendCarryoverPreviews, setFriendCarryoverPreviews] = useState<
    Record<string, FriendOfferCarryoverPreview | null>
  >({});
  const [friendCarryoverPreviewLoading, setFriendCarryoverPreviewLoading] =
    useState<Record<string, boolean>>({});
  const [friendCancelId, setFriendCancelId] =
    useState<string | null>(null);
  const [friendScheduleOffer, setFriendScheduleOffer] = useState<AccountFriendOffer | null>(null);
  const [friendSchedules, setFriendSchedules] = useState<FriendBookingSchedule[]>([]);
  const [friendScheduleSelection, setFriendScheduleSelection] = useState<string[]>([]);
  const [friendSchedulesLoading, setFriendSchedulesLoading] = useState(false);
  const [friendScheduleSaving, setFriendScheduleSaving] = useState(false);

  useEffect(() => {
    fetch("/api/me/commissions", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setHasMyCommissions(
          Array.isArray(d?.commissions) && d.commissions.length > 0
        );
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/me/checkout-options", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { pointValueEGP: number }) => setPointValueEGP(d.pointValueEGP))
      .catch(() => {});
  }, []);

  const loadFriendOffers = async () => {
    setFriendOffersLoading(true);

    try {
      const response = await fetch("/api/me/friend-offers", {
        cache: "no-store",
      });

      const payload = (await response.json().catch(() => ({}))) as {
        offers?: AccountFriendOffer[];
      };

      if (response.ok) {
        setFriendOffers(
          Array.isArray(payload.offers) ? payload.offers : [],
        );
      }
    } catch {
      // Friend-offer card failure must not break the account page.
    } finally {
      setFriendOffersLoading(false);
    }
  };

  useEffect(() => {
    void loadFriendOffers();
  }, []);

  const refreshFriendCarryoverPreview = async (
    friendOffer: AccountFriendOffer,
  ) => {
    setFriendCarryoverPreviewLoading((current) => ({
      ...current,
      [friendOffer.participantId]: true,
    }));

    try {
      const preview = await fetchFriendOfferCarryoverPreview(
        friendOffer.group.token,
      );

      setFriendCarryoverPreviews((current) => ({
        ...current,
        [friendOffer.participantId]: preview,
      }));

      return preview;
    } catch (error) {
      setFriendCarryoverPreviews((current) => ({
        ...current,
        [friendOffer.participantId]: null,
      }));
      throw error;
    } finally {
      setFriendCarryoverPreviewLoading((current) => ({
        ...current,
        [friendOffer.participantId]: false,
      }));
    }
  };

  useEffect(() => {
    for (const friendOffer of friendOffers) {
      const paidOrActivated =
        friendOffer.participantStatus === "paid" ||
        friendOffer.participantStatus === "activated" ||
        friendOffer.payment?.status === "paid";

      if (!paidOrActivated) {
        void refreshFriendCarryoverPreview(friendOffer).catch(() => {});
      }
    }
    // Recheck whenever the server refreshes the customer's Friend Offer rows.
    // The checkout POST performs another authoritative check before new payment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [friendOffers]);


  const openFriendSchedulePicker = async (
    friendOffer: AccountFriendOffer,
  ) => {
    if (!friendOffer.membership?.id) return;

    setFriendScheduleOffer(friendOffer);
    setFriendSchedules([]);
    setFriendScheduleSelection([]);
    setFriendOfferError(null);
    setFriendSchedulesLoading(true);

    try {
      const response = await fetch(
        "/api/me/booking-schedules",
        { cache: "no-store" },
      );

      const payload = (await response.json().catch(() => ({}))) as {
        schedules?: FriendBookingSchedule[];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(
          payload.error || "تعذر تحميل المواعيد.",
        );
      }

      const available = Array.isArray(payload.schedules)
        ? payload.schedules
            .filter(
              (schedule) =>
                !schedule.alreadyBooked &&
                schedule.availableSpots > 0,
            )
            .sort((a, b) => {
              const dateA = new Date(a.date).getTime();
              const dateB = new Date(b.date).getTime();

              if (dateA !== dateB) {
                return dateA - dateB;
              }

              return a.time.localeCompare(b.time);
            })
        : [];

      /*
       * Same seed-slot rule used by the normal subscription UI:
       * keep only the nearest upcoming occurrence for each
       * recurring (weekday + time + class) pattern.
       *
       * The server booking engine will freeze this first selection
       * into bookingPatternSnapshot and expand the recurrence.
       */
      const seenPatterns = new Set<string>();

      const nearestSeedSchedules = available.filter(
        (schedule) => {
          const date = new Date(schedule.date);

          if (Number.isNaN(date.getTime())) {
            return false;
          }

          const key = [
            date.getDay(),
            schedule.time,
            schedule.className,
          ].join("|");

          if (seenPatterns.has(key)) {
            return false;
          }

          seenPatterns.add(key);
          return true;
        },
      );

      setFriendSchedules(nearestSeedSchedules);
    } catch (error) {
      setFriendOfferError(
        error instanceof Error
          ? error.message
          : "تعذر تحميل المواعيد.",
      );
    } finally {
      setFriendSchedulesLoading(false);
    }
  };

  const toggleFriendSchedule = (scheduleId: string) => {
    const policy =
      friendScheduleOffer?.membership?.bookingPolicy ?? null;

    const target = friendSchedules.find(
      (schedule) => schedule.id === scheduleId,
    );

    if (!target) return;

    setFriendOfferError(null);

    setFriendScheduleSelection((current) => {
      if (current.includes(scheduleId)) {
        return current.filter((id) => id !== scheduleId);
      }

      const targetDate = new Date(target.date);
      const targetDayKey = Number.isNaN(targetDate.getTime())
        ? target.date
        : targetDate.toISOString().slice(0, 10);

      const sameTimeConflict = current.some((id) => {
        const selected = friendSchedules.find(
          (schedule) => schedule.id === id,
        );

        if (!selected) return false;

        const selectedDate = new Date(selected.date);
        const selectedDayKey = Number.isNaN(selectedDate.getTime())
          ? selected.date
          : selectedDate.toISOString().slice(0, 10);

        return (
          selectedDayKey === targetDayKey &&
          selected.time === target.time
        );
      });

      if (sameTimeConflict) {
        setFriendOfferError(
          t(
            "لا يمكن اختيار حصتين في نفس اليوم ونفس التوقيت.",
            "You cannot choose two classes at the same day and time.",
          ),
        );
        return current;
      }

      if (policy) {
        const sameDayCount = current.filter((id) => {
          const selected = friendSchedules.find(
            (schedule) => schedule.id === id,
          );

          if (!selected) return false;

          const selectedDate = new Date(selected.date);
          const selectedDayKey = Number.isNaN(selectedDate.getTime())
            ? selected.date
            : selectedDate.toISOString().slice(0, 10);

          return selectedDayKey === targetDayKey;
        }).length;

        if (sameDayCount >= policy.maxSessionsPerDay) {
          setFriendOfferError(
            t(
              `الحد الأقصى ${policy.maxSessionsPerDay} حصة في اليوم الواحد.`,
              `Maximum ${policy.maxSessionsPerDay} sessions per day.`,
            ),
          );
          return current;
        }

        const required = policy.minRequiredSelection;

        if (
          required != null &&
          current.length >= required
        ) {
          setFriendOfferError(
            t(
              `المطلوب اختيار ${required} موعد فقط لهذا الاشتراك.`,
              `Please choose only ${required} schedules for this membership.`,
            ),
          );
          return current;
        }
      }

      return [...current, scheduleId];
    });
  };

  const saveFriendSchedule = async () => {
    if (
      !friendScheduleOffer?.membership?.id ||
      friendScheduleSaving
    ) {
      return;
    }

    const required =
      friendScheduleOffer.membership.bookingPolicy
        .minRequiredSelection;

    if (
      required != null &&
      friendScheduleSelection.length !== required
    ) {
      setFriendOfferError(
        t(
          `اختاري ${required} موعد بالضبط قبل تأكيد الجدول.`,
          `Choose exactly ${required} schedules before confirming.`,
        ),
      );
      return;
    }

    setFriendScheduleSaving(true);
    setFriendOfferError(null);

    try {
      const response = await fetch(
        "/api/me/friend-offers/schedule",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            userMembershipId:
              friendScheduleOffer.membership.id,
            selectedScheduleIds:
              friendScheduleSelection,
          }),
        },
      );

      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!response.ok || !payload.success) {
        throw new Error(
          payload.error || "تعذر تثبيت المواعيد.",
        );
      }

      setFriendScheduleOffer(null);
      setFriendScheduleSelection([]);
      await loadFriendOffers();

      window.location.reload();
    } catch (error) {
      setFriendOfferError(
        error instanceof Error
          ? error.message
          : "تعذر تثبيت المواعيد.",
      );
    } finally {
      setFriendScheduleSaving(false);
    }
  };

  const cancelFriendOfferInvite = async (
    friendOffer: AccountFriendOffer,
  ) => {
    if (friendCancelId) return;

    if (
      !window.confirm(
        t(
          "هل تريدين إلغاء دعوة عرض الصحاب؟",
          "Cancel this Friends Offer invitation?",
        ),
      )
    ) {
      return;
    }

    setFriendCancelId(
      friendOffer.participantId,
    );
    setFriendOfferError(null);

    try {
      const response = await fetch(
        "/api/me/friend-offers",
        {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            participantId:
              friendOffer.participantId,
          }),
        },
      );

      const payload =
        await response.json().catch(() => ({}));

      if (!response.ok) {
        setFriendOfferError(
          payload.error ||
            t(
              "تعذر إلغاء الدعوة.",
              "Could not cancel the invitation.",
            ),
        );
        return;
      }

      await loadFriendOffers();
    } catch (error) {
      console.error(
        "[ACCOUNT_FRIEND_OFFER_CANCEL]",
        error,
      );

      setFriendOfferError(
        t(
          "تعذر إلغاء الدعوة.",
          "Could not cancel the invitation.",
        ),
      );
    } finally {
      setFriendCancelId(null);
    }
  };

  const cancelSingleFriendInvite = async (friendOffer: AccountFriendOffer, invitationId: string) => {
    if (friendInviteCancellingId) return;
    if (!window.confirm(t("إلغاء رابط الدعوة ده؟ لن تتمكن صاحبته من استخدامه.",
                           "Cancel this invitation link? It will stop working."))) return;
    setFriendInviteCancellingId(invitationId);
    try {
      const response = await fetch("/api/me/friend-offers/invitations", {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({groupId: friendOffer.group.id, invitationId}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error ?? "تعذر إلغاء الرابط.");
      await loadFriendOffers();
    } catch(error) {
      setFriendOfferError(error instanceof Error ? error.message : "تعذر إلغاء الدعوة.");
    } finally {setFriendInviteCancellingId(null);}
  };

  const copyFriendOfferInvite = async (
    friendOffer: AccountFriendOffer,
  ) => {
    try {
      let token = friendOffer.group.token;
      if (friendOffer.group.individualInvitesEnabled) {
        const response = await fetch("/api/me/friend-offers/invitations", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ groupId: friendOffer.group.id }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.invitation?.token) {
          throw new Error(payload.error ?? "تعذر إنشاء رابط فردي.");
        }
        token = payload.invitation.token;
        await loadFriendOffers();
      }
      const url = new URL("/", window.location.origin);
      url.searchParams.set("page", "offers");
      url.searchParams.set("friendOffer", token);

      await navigator.clipboard.writeText(url.toString());

      setFriendInviteCopiedId(friendOffer.participantId);
      setFriendOfferError(null);
    } catch {
      setFriendInviteCopiedId(null);
      setFriendOfferError(
        t(
          "تعذر نسخ رابط الدعوة. يمكنك فتح رابط الدعوة ومشاركته من المتصفح.",
          "Could not copy the invite link. Open it and share it from your browser.",
        ),
      );
    }
  };

  const startFriendCheckout = async (
    friendOffer: AccountFriendOffer,
  ) => {
    if (friendCheckoutId) return;

    if (
      friendOffer.group.remainingPlaces > 0 ||
      friendOffer.group.status !== "ready"
    ) {
      setFriendOfferError(
        t(
          `لا يمكن بدء الدفع قبل اكتمال المجموعة. عدد الصديقات الناقصات: ${friendOffer.group.remainingPlaces}.`,
          `Payment is unavailable until the group is complete. Missing friends: ${friendOffer.group.remainingPlaces}.`,
        ),
      );
      return;
    }

    setFriendCheckoutId(friendOffer.participantId);
    setFriendOfferError(null);

    try {
      const checkoutAlreadyStarted =
        friendOffer.participantStatus === "checkout_started" ||
        friendOffer.payment?.status === "pending" ||
        friendOffer.payment?.status === "requires_action";

      if (!checkoutAlreadyStarted) {
        const freshPreview = await refreshFriendCarryoverPreview(friendOffer);

        if (freshPreview.blocking) {
          setFriendOfferError(
            t(
              "التجديد يحتاج مراجعة قبل بدء دفع جديد بسبب تعارض في ترحيل الجلسات.",
              "This renewal needs review before starting a new payment because carryover is currently blocked.",
            ),
          );
          return;
        }
      }

      const returnUrl = `${window.location.origin}/account`;
      const cancelUrl = `${window.location.origin}/account`;

      const checkoutBody = buildFriendOfferAccountCheckoutPayload({
        token: friendOffer.group.token,
        returnUrl,
        cancelUrl,
        requiresBirthDate: friendOffer.offer.requiresBirthDate,
        requiresEgyptianNationalId:
          friendOffer.offer.requiresEgyptianNationalId,
        minAgeYears: friendOffer.offer.minAgeYears,
        maxAgeYears: friendOffer.offer.maxAgeYears,
        egyptianNationalId:
          friendNationalIds[friendOffer.participantId] ?? "",
      });

      const response = await fetch("/api/friend-offers/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(checkoutBody),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        status?: string;
        checkoutUrl?: string | null;
        error?: string;
      };

      if (!response.ok || !payload.success) {
        throw new Error(
          payload.error || "تعذر بدء دفع عرض الصحاب.",
        );
      }

      setFriendNationalIds((current) => {
        const next = { ...current };
        delete next[friendOffer.participantId];
        return next;
      });

      if (payload.status === "paid") {
        await loadFriendOffers();
        return;
      }

      if (!payload.checkoutUrl) {
        throw new Error("رابط الدفع غير متاح حاليًا.");
      }

      window.location.assign(payload.checkoutUrl);
    } catch (error) {
      setFriendOfferError(
        error instanceof Error
          ? error.message
          : "تعذر بدء دفع عرض الصحاب.",
      );
    } finally {
      setFriendCheckoutId(null);
    }
  };

  const scrollToProfileForm = () => {
    setCtaDismissed(true);
    setActiveTab("profile");
    setTimeout(() => {
      document.getElementById("profile-edit-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 160);
  };

  useEffect(() => {
    setActiveTab(resolveTab(searchParams.get("tab")));
  }, [availableTabs, searchParams]);

  const unreadCount = data.notifications.filter((n) => !n.isRead).length;

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin", cache: "no-store" });
    } finally {
      /*
       * Cart contents must never leak to the next authenticated user
       * on the same browser/device.
       */
      try {
        window.localStorage.removeItem("fitzone:cart");
        window.dispatchEvent(new Event("fitzone-cart-updated"));
      } catch {}

      window.location.replace(`/?logout=${Date.now()}`);
    }
  };

  const membershipDaysLeft = data.membership
    ? Math.max(0, differenceInDays(new Date(data.membership.endDate), new Date()))
    : 0;
  const lifecycleLabel =
    lang === "en"
      ? ({
          active: "Active",
          suspended: "Suspended",
          pending_payment: "Pending payment",
          cancelled: "Cancelled",
          expired: "Expired",
          unsubscribed: "Not subscribed",
        } as Record<string, string>)[data.lifecycleStatus] ?? data.lifecycleStatus
      : STATUS_MAP[data.lifecycleStatus]?.label ?? "غير مشترك";

  const lifecycleTextColor =
    ({
      active: "text-green-400",
      suspended: "text-amber-300",
      pending_payment: "text-amber-300",
      cancelled: "text-red-400",
      expired: "text-red-400",
      unsubscribed: "text-gray-400",
    } as Record<string, string>)[data.lifecycleStatus] ?? "text-gray-400";

  const otherRights = data.otherRights ?? [];
  const headRight = data.membership
    ? null
    : otherRights.find((r) => r.state === "active") ?? otherRights.find((r) => r.state === "not_activated") ?? otherRights[0] ?? null;
  const headRightDays = headRight?.state === "active" && headRight.endDate
    ? Math.max(0, differenceInDays(new Date(headRight.endDate), new Date()))
    : 0;

  const membershipActionLabel = headRight
    ? headRight.state === "not_activated"
      ? t("فعّليه دلوقتي", "Activate now")
      : undefined
    : !data.membership
    ? data.lifecycleStatus === "pending_payment" ||
      data.lifecycleStatus === "suspended"
      ? undefined
      : t("اشترك الآن", "Subscribe now")
    : membershipDaysLeft <= 0
      ? t("تجديد الاشتراك", "Renew membership")
      : undefined;

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} className="account-theme fz-acct min-h-screen bg-[radial-gradient(circle_at_top,rgba(255,140,190,0.22),transparent_34%),radial-gradient(circle_at_bottom_left,rgba(255,186,216,0.16),transparent_30%),linear-gradient(180deg,#2a0f1b_0%,#391320_48%,#4a1b2d_100%)] text-[#fff4f8]">
      {/* ── Header ── */}
      <div className="fz-acct-head border-b border-[#ffbcdb]/20 bg-[#14060d]/92 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto px-4 py-6">
          <div className="flex items-center gap-4">
            {(() => {
              const tier = data.rewards?.tier;
              const hasMembership = !!data.membership || !!headRight;
              const ringColor = !hasMembership
                ? "#ec4899"
                : tier === "platinum" ? "#a855f7"
                : tier === "gold"     ? "#eab308"
                : tier === "silver"   ? "#9ca3af"
                : "#b45309";
              return (
                <button
                  type="button"
                  onClick={() => setAvatarOpen(true)}
                  className="fz-acct-avatar relative shrink-0"
                  style={{ width: 72, height: 72 }}
                  title={t("غيّري صورتك", "Change your photo")}
                  aria-label={t("غيّري صورتك", "Change your photo")}
                >
                  <AvatarDisplay avatar={heroAvatar} name={data.user.name} size={72} />
                  <span className="absolute inset-0 rounded-full pointer-events-none"
                    style={{ border: `3px solid ${ringColor}`, boxShadow: `0 0 14px ${ringColor}80` }}
                  />
                  <span className="fz-acct-avatar-cam" aria-hidden="true">📷</span>
                </button>
              );
            })()}
            <div className="flex-1">
              <h1 className="text-xl font-black text-[#fff7fb]">{data.user.name}</h1>
              <div className="flex items-center gap-3 mt-1 flex-wrap">
                {data.membership && (
                  <span className="rounded-full border border-pink-300/20 bg-pink-500/15 px-2.5 py-0.5 text-xs font-bold text-pink-200">
                    {data.membership.plan}
                  </span>
                )}
                {headRight && (
                  <span className="rounded-full border border-pink-300/20 bg-pink-500/15 px-2.5 py-0.5 text-xs font-bold text-pink-200">
                    {headRight.title}
                  </span>
                )}
                {data.rewards && (
                  <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${TIER_CONFIG[data.rewards.tier as keyof typeof TIER_CONFIG]?.bg ?? ""} ${TIER_CONFIG[data.rewards.tier as keyof typeof TIER_CONFIG]?.color ?? "text-gray-400"}`}>
                    {getTierLabel(data.rewards.tier, lang)}
                  </span>
                )}
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-2">
              <a href="/" className="flex items-center gap-1.5 text-[#d7aabd] transition-colors text-sm hover:text-white">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
                {t("الرئيسية", "Home")}
              </a>
              <button
                onClick={handleLogout}
                disabled={loggingOut}
                className="flex items-center gap-1.5 text-[#c896aa] transition-colors text-sm hover:text-pink-300 disabled:opacity-50"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4">
                  <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {loggingOut ? t("جارٍ الخروج...", "Logging out...") : t("تسجيل الخروج", "Log out")}
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 sm:hidden">
            <a
              href="/"
              className="flex items-center gap-1.5 rounded-xl border border-[#ffbcdb]/20 bg-white/5 px-3 py-2 text-sm text-[#d7aabd] transition-colors hover:text-white"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
                {t("الرئيسية", "Home")}
            </a>
            <button
              onClick={handleLogout}
              disabled={loggingOut}
              className="flex items-center gap-1.5 rounded-xl border border-pink-300/20 bg-pink-500/10 px-3 py-2 text-sm text-[#ffd6e7] transition-colors hover:bg-pink-500/15 disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-4 w-4">
                <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {loggingOut ? t("جاري الخروج...", "Logging out...") : t("تسجيل الخروج", "Log out")}
            </button>
            <PushNotificationToggle />
          </div>

          {/* Quick stats */}
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon="💳" label={t("رصيد المحفظة", "Wallet balance")} value={`${formatMoney(data.wallet.balance, lang)} ${lang === "en" ? "EGP" : "ج.م"}`} color="text-blue-400" />
            <StatCard
              icon="🏅"
              label={t("فيتزونات الولاء", "FitZonas")}
              value={formatMoney(data.rewards.points, lang)}
              color="text-yellow-400"
              sub={pointValueEGP != null && data.rewards.points > 0
                ? t(`تساوي ${formatMoney(Math.round(data.rewards.points * pointValueEGP * 100) / 100, lang)} ج.م`, `≈ ${formatMoney(Math.round(data.rewards.points * pointValueEGP * 100) / 100, lang)} EGP`)
                : undefined}
            />
            <StatCard
              icon="📅"
              label={t("أيام الاشتراك", "Membership days")}
              value={headRight
                ? headRight.state === "active"
                  ? headRight.endDate ? `${formatMoney(headRightDays, lang)} ${t("يوم", "days")}` : t("شغال", "Active")
                  : headRight.state === "not_activated" ? t("لسه ماتفعّلش", "Not activated yet") : t("مستني التأكيد", "Awaiting confirmation")
                : !data.membership ? lifecycleLabel : membershipDaysLeft > 0 ? `${formatMoney(membershipDaysLeft, lang)} ${t("يوم", "days")}` : t("منتهي", "Expired")}
              color={headRight
                ? headRight.state === "active" ? (headRight.endDate && headRightDays <= 7 ? "text-red-400" : "text-green-400") : "text-amber-300"
                : !data.membership ? lifecycleTextColor : membershipDaysLeft > 7 ? "text-green-400" : "text-red-400"}
              actionLabel={membershipActionLabel}
              actionHref={membershipActionLabel ? (headRight ? "/account?tab=offerBox" : "/?page=memberships") : undefined}
            />
            <StatCard icon="🔔" label={t("إشعارات جديدة", "New notifications")} value={unreadCount.toString()} color={unreadCount > 0 ? "text-red-400" : "text-gray-400"} />
          </div>
        </div>
      </div>

      {avatarOpen ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={() => setAvatarOpen(false)}>
          <div className="fz-avatar-modal w-full max-w-md" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t("صورتك الشخصية", "Your profile photo")}>
            <div className="fz-avatar-modal-head">
              <AvatarDisplay avatar={heroAvatar} name={data.user.name} size={88} />
              <div>
                <h3>{t("صورتك الشخصية", "Your profile photo")}</h3>
                <p>{t("اختاري أفاتار جاهز أو ارفعي صورتك بإطار FIT ZONE.", "Pick a ready avatar or upload your photo with a FIT ZONE frame.")}</p>
              </div>
              <button type="button" onClick={() => setAvatarOpen(false)} aria-label={t("إغلاق", "Close")}>✕</button>
            </div>
            <AvatarSection
              avatar={heroAvatar}
              name={data.user.name}
              onAvatarChange={(next) => {
                setHeroAvatar(next);
                window.setTimeout(() => setAvatarOpen(false), 900);
              }}
            />
          </div>
        </div>
      ) : null}

      {friendScheduleOffer ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#ffbcdb]/20 bg-[#2a0f1b] p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-white">
                  {t(
                    "اختاري مواعيد اشتراكك",
                    "Choose your membership schedule",
                  )}
                </h3>
                <p className="mt-1 text-sm text-[#d7aabd]">
                  {t(
                    "اختيارك الأول سيحدد نمط الحجز المتكرر لهذا الاشتراك.",
                    "Your first selection will define the recurring booking pattern for this membership.",
                  )}
                </p>

                <div className="mt-2 text-sm font-bold text-pink-200">
                  {t("المواعيد المختارة", "Selected schedules")}:{" "}
                  {friendScheduleSelection.length}
                  {friendScheduleOffer.membership?.bookingPolicy
                    ?.minRequiredSelection != null
                    ? ` / ${friendScheduleOffer.membership.bookingPolicy.minRequiredSelection}`
                    : ""}
                </div>

                {friendScheduleOffer.membership ? (
                  <div className="mt-3 rounded-2xl border border-sky-300/20 bg-sky-500/10 p-3 text-sm text-sky-100">
                    <div className="font-black">
                      {t("شروط اختيار المواعيد", "Schedule rules")}
                    </div>

                    <ul className="mt-2 space-y-1">
                      {friendScheduleOffer.membership.sessionsCount != null ? (
                        <li>
                          •{" "}
                          {t(
                            `إجمالي الاشتراك ${friendScheduleOffer.membership.sessionsCount} حصة خلال ${friendScheduleOffer.membership.durationDays} يوم.`,
                            `This membership includes ${friendScheduleOffer.membership.sessionsCount} sessions over ${friendScheduleOffer.membership.durationDays} days.`,
                          )}
                        </li>
                      ) : null}

                      {friendScheduleOffer.membership.bookingPolicy
                        .minRequiredSelection != null ? (
                        <li>
                          •{" "}
                          {t(
                            `اختاري ${friendScheduleOffer.membership.bookingPolicy.minRequiredSelection} موعد كجدول أسبوعي متكرر.`,
                            `Choose ${friendScheduleOffer.membership.bookingPolicy.minRequiredSelection} schedules as your recurring weekly pattern.`,
                          )}
                        </li>
                      ) : null}

                      <li>
                        •{" "}
                        {t(
                          `الحد الأقصى ${friendScheduleOffer.membership.bookingPolicy.maxSessionsPerDay} حصة في اليوم الواحد.`,
                          `Maximum ${friendScheduleOffer.membership.bookingPolicy.maxSessionsPerDay} sessions per day.`,
                        )}
                      </li>

                      <li>
                        •{" "}
                        {t(
                          "لا يمكن اختيار حصتين في نفس اليوم ونفس التوقيت.",
                          "You cannot choose two classes at the same day and time.",
                        )}
                      </li>

                      <li>
                        •{" "}
                        {t(
                          "اختيارك الأول يثبت نمط الحجز المتكرر لباقي مدة الاشتراك.",
                          "Your first selection locks the recurring schedule pattern for the rest of the membership.",
                        )}
                      </li>
                    </ul>
                  </div>
                ) : null}

                {friendOfferError ? (
                  <div className="mt-3 rounded-xl border border-red-300/25 bg-red-500/10 px-3 py-2 text-sm font-bold text-red-200">
                    {friendOfferError}
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => setFriendScheduleOffer(null)}
                className="rounded-xl px-3 py-2 text-[#d7aabd] hover:bg-white/5"
              >
                ✕
              </button>
            </div>

            {friendSchedulesLoading ? (
              <div className="py-10 text-center text-[#d7aabd]">
                {t("جارٍ تحميل المواعيد...", "Loading schedules...")}
              </div>
            ) : friendSchedules.length === 0 ? (
              <div className="rounded-2xl border border-amber-300/20 bg-amber-500/10 p-4 text-sm text-amber-200">
                {t(
                  "لا توجد مواعيد متاحة حاليًا لهذا الاشتراك.",
                  "No eligible schedules are currently available.",
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {friendSchedules.map((schedule) => {
                  const selected =
                    friendScheduleSelection.includes(
                      schedule.id,
                    );

                  return (
                    <button
                      type="button"
                      key={schedule.id}
                      onClick={() =>
                        toggleFriendSchedule(schedule.id)
                      }
                      aria-pressed={selected}
                      className={`relative w-full rounded-2xl border p-4 text-start transition ${
                        selected
                          ? "border-pink-300 bg-pink-500/25 ring-2 ring-pink-400/70"
                          : "border-[#ffbcdb]/15 bg-white/[0.03] hover:bg-white/[0.06]"
                      }`}
                    >
                      {selected ? (
                        <div className="absolute left-3 top-3 rounded-full bg-pink-500 px-2 py-1 text-xs font-black text-white">
                          ✓ {t("تم الاختيار", "Selected")}
                        </div>
                      ) : null}

                      <div className="font-black text-white">
                        {schedule.className}
                      </div>

                      <div className="mt-1 text-sm text-[#d7aabd]">
                        {new Date(
                          schedule.date,
                        ).toLocaleDateString(
                          lang === "ar"
                            ? "ar-EG"
                            : "en-US",
                        )}{" "}
                        —{" "}
                          {formatTime12Hour(
                            schedule.time,
                            {
                              locale:
                                lang === "ar"
                                  ? "ar-EG"
                                  : "en-US",
                            },
                          )}
                      </div>

                      {schedule.trainer ? (
                        <div className="mt-1 text-xs text-[#a98997]">
                          {schedule.trainer}
                        </div>
                      ) : null}

                      <div className="mt-2 text-xs text-emerald-300">
                        {t("أماكن متاحة", "Available spots")}:{" "}
                        {schedule.availableSpots}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="sticky bottom-0 z-10 mt-5 flex gap-2 border-t border-[#ffbcdb]/15 bg-[#2a0f1b]/95 pt-4 pb-1 backdrop-blur">
              <button
                type="button"
                onClick={() => setFriendScheduleOffer(null)}
                className="flex-1 rounded-2xl border border-[#ffbcdb]/20 px-4 py-3 text-sm font-bold text-[#d7aabd]"
              >
                {t("إلغاء", "Cancel")}
              </button>

              <button
                type="button"
                disabled={
                  friendScheduleSaving ||
                  friendScheduleSelection.length === 0
                }
                onClick={() => void saveFriendSchedule()}
                className="flex-1 rounded-2xl bg-gradient-to-r from-pink-600 to-fuchsia-600 px-4 py-3 text-sm font-black text-white disabled:opacity-50"
              >
                {friendScheduleSaving
                  ? t(
                      "جارٍ تثبيت الجدول...",
                      "Saving schedule...",
                    )
                  : t(
                      "تأكيد المواعيد",
                      "Confirm schedules",
                    )}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ── Congrats Popup ── */}
      {congratsMsg && (
        <>
          <CongratsPopup msg={congratsMsg} onClose={() => setCongratsMsg(null)} />
        </>
      )}

      {/* ── Floating profile-complete CTA (mobile + desktop) ── */}
      {!data.onboarding.profileComplete && !ctaDismissed && activeTab !== "profile" && (
        <div className="fz-pcta" role="status">
          <span className="fz-pcta-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
          </span>
          <div className="fz-pcta-text">
            <b>{t("كمّلي بياناتك", "Complete your profile")}</b>
            <span>{t(`واكسبي ${data.onboarding.profilePoints} فيتزونة هدية`, `and earn ${data.onboarding.profilePoints} FitZonas`)}</span>
          </div>
          <button type="button" onClick={scrollToProfileForm} className="fz-pcta-go">
            {t("كمّلي دلوقتي", "Complete now")}
          </button>
          <button type="button" onClick={() => setCtaDismissed(true)} aria-label={t("إغلاق", "Close")} className="fz-pcta-x">
            ×
          </button>
        </div>
      )}

      {/* ── Body ── */}
      <div className="max-w-7xl mx-auto px-4 py-6 w-full">
        {/* Pending Friend Offer */}
        {friendOffers.length > 0 && (
          <div className="mb-5 space-y-3">
            {friendOffers.map((friendOffer) => {
              const isActivated =
                friendOffer.participantStatus === "activated";

              const isPaid =
                !isActivated &&
                (friendOffer.participantStatus === "paid" ||
                  friendOffer.payment?.status === "paid");

              const checkoutStarted =
                friendOffer.participantStatus ===
                  "checkout_started" ||
                friendOffer.payment?.status === "pending" ||
                friendOffer.payment?.status ===
                  "requires_action";

              const carryoverPreview =
                friendCarryoverPreviews[friendOffer.participantId];
              const carryoverPreviewLoading =
                friendCarryoverPreviewLoading[friendOffer.participantId] === true;
              const carryoverPreviewLoaded = Object.prototype.hasOwnProperty.call(
                friendCarryoverPreviews,
                friendOffer.participantId,
              );

              return (
                <div
                  key={friendOffer.participantId}
                  className="rounded-[24px] border border-pink-300/20 bg-[linear-gradient(135deg,rgba(190,24,93,0.22),rgba(91,33,182,0.14))] p-5 shadow-[0_18px_55px_rgba(17,5,10,0.22)]"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xl">👭</span>

                        <h2 className="text-lg font-black text-[#fff7fb]">
                          {friendOffer.role === "creator"
                            ? t(
                                "عرض الصحاب الخاص بك",
                                "Your Friends Offer",
                              )
                            : t(
                                "تم اختيارك كشريكة في عرض الصحاب",
                                "You were matched to a Friends Offer",
                              )}
                        </h2>
                      </div>

                      <div className="mt-2 font-bold text-pink-100">
                        {lang === "en" &&
                        friendOffer.offer.titleEn
                          ? friendOffer.offer.titleEn
                          : friendOffer.offer.title}
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2 text-sm">
                        <span className="rounded-xl bg-white/7 px-3 py-2 text-[#f6dbe7]">
                          {t("حصتك", "Your share")}:{" "}
                          <strong className="text-white">
                            {(
                              friendOffer.shareAmountMinor / 100
                            ).toLocaleString(
                              lang === "ar"
                                ? "ar-EG"
                                : "en-US",
                            )}{" "}
                            {t("ج.م", "EGP")}
                          </strong>
                        </span>

                        <span className="rounded-xl bg-white/7 px-3 py-2 text-[#f6dbe7]">
                          {t("المجموعة", "Group")}:{" "}
                          <strong className="text-white">
                            {friendOffer.group.joinedCount} /{" "}
                            {friendOffer.group.requiredMembers}
                          </strong>
                        </span>
                      </div>

                      {friendOffer.group.remainingPlaces > 0 &&
                      ["waiting", "ready"].includes(
                        friendOffer.group.status,
                      ) &&
                      !isActivated ? (
                        <div
                          role="status"
                          className="mt-3 rounded-xl border border-amber-300/30 bg-amber-500/10 p-4 text-sm text-amber-100"
                        >
                          <div className="font-black text-amber-100">
                            {t(
                              friendOffer.group.remainingPlaces === 1
                                ? "مجموعتك ناقصها صديقة واحدة"
                                : friendOffer.group.remainingPlaces === 2
                                  ? "مجموعتك ناقصها صديقتين"
                                  : `مجموعتك ناقصها ${friendOffer.group.remainingPlaces} صديقات`,
                              `Your group needs ${friendOffer.group.remainingPlaces} more friend(s)`,
                            )}
                          </div>

                          <p className="mt-2 leading-6">
                            {t(
                              isPaid
                                ? "حصتك مدفوعة ومحفوظة. ادعي باقي الصديقات، ولن يُطلب منك دفعها مرة ثانية. تفعيل الاشتراكات بعد سداد الجميع."
                                : "ادعي الصديقات الناقصات أولًا. الدفع مش متاح قبل اكتمال المجموعة، والاشتراكات تتفعل بعد سداد الجميع.",
                              isPaid
                                ? "Your share is already paid and recorded. Invite the remaining friends; you will not be charged for it again. Memberships activate after everyone pays."
                                : "Invite the missing friends first. Payment becomes available only when the group is full. Memberships activate after everyone pays.",
                            )}
                          </p>

                          <div className="mt-3 flex flex-wrap gap-2">
                            {(!friendOffer.group.individualInvitesEnabled ||
                              friendOffer.role === "creator") ? <button
                              type="button"
                              onClick={() =>
                                void copyFriendOfferInvite(friendOffer)
                              }
                              className="rounded-lg border border-amber-200/30 bg-white/10 px-3 py-2 font-bold text-white hover:bg-white/15"
                            >
                              {friendInviteCopiedId === friendOffer.participantId
                                ? t("تم نسخ رابط الدعوة", "Invite link copied")
                                : t("إنشاء ونسخ رابط دعوة", "Create and copy invite link")}
                            </button> : null}

                            {!friendOffer.group.individualInvitesEnabled ? <a
                              href={`/?page=offers&friendOffer=${encodeURIComponent(friendOffer.group.token)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-lg border border-white/20 px-3 py-2 font-bold text-white"
                            >
                              {t("فتح رابط الدعوة", "Open invitation")}
                            </a> : null}
                          </div>
                          {friendOffer.role === "creator" &&
                            friendOffer.group.individualInvitesEnabled &&
                            friendOffer.group.pendingInvites.length > 0 ? (
                              <div className="mt-3 space-y-2">
                                {friendOffer.group.pendingInvites.map((invite, index) => (
                                  <div key={invite.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/15 p-2 text-xs">
                                    <span>{t(`دعوة معلقة ${index + 1}`, `Pending invitation ${index + 1}`)}</span>
                                    <button type="button"
                                      disabled={friendInviteCancellingId !== null}
                                      onClick={() => void cancelSingleFriendInvite(friendOffer, invite.id)}
                                      className="rounded-lg border border-red-400/40 px-3 py-1.5 text-red-200 disabled:opacity-50">
                                      {friendInviteCancellingId === invite.id ? t("جارٍ الإلغاء", "Cancelling") : t("إلغاء الدعوة", "Cancel invitation")}
                                    </button>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                        </div>
                      ) : null}

                      {carryoverPreview?.eligible &&
                      carryoverPreview.carryoverSessions > 0 ? (
                        <div className="mt-3 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-100">
                          <div className="font-black text-emerald-200">
                            {t(
                              "سيتم ترحيل رصيد جلساتك عند تفعيل المجموعة",
                              "Your remaining sessions are expected to carry over when the group activates",
                            )}
                          </div>
                          <div className="mt-2 grid grid-cols-3 gap-2">
                            <div>
                              {t("الجديدة", "New")}: {carryoverPreview.baseSessions ?? "—"}
                            </div>
                            <div>
                              {t("المرحلة", "Carried")}: {carryoverPreview.carryoverSessions}
                            </div>
                            <div>
                              {t("المتوقع", "Expected")}: {carryoverPreview.expectedTotalSessions ?? "—"}
                            </div>
                          </div>
                          <div className="mt-2 leading-5 text-emerald-100/80">
                            {t(
                              "التقدير مبني على شروط المجموعة المجمدة الآن، وسيتم التحقق مرة أخرى قبل الدفع وعند التفعيل الفعلي.",
                              "This estimate uses the group's frozen terms now and is checked again before payment and at actual activation.",
                            )}
                          </div>
                        </div>
                      ) : null}

                      {carryoverPreview?.blocking && !checkoutStarted ? (
                        <div className="mt-3 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-100">
                          <div className="font-black text-amber-200">
                            {t(
                              "التجديد يحتاج مراجعة قبل دفع جديد",
                              "Renewal needs review before a new payment",
                            )}
                          </div>
                          <div className="mt-1 leading-5">
                            {t(
                              "لن يتم إنشاء عملية دفع جديدة بينما مانع ترحيل الجلسات قائم.",
                              "No new payment will be created while the carryover blocker is present.",
                            )}
                          </div>
                        </div>
                      ) : null}

                      {carryoverPreviewLoaded &&
                      carryoverPreview === null &&
                      !checkoutStarted ? (
                        <div className="mt-3 rounded-xl border border-white/10 bg-black/15 px-3 py-3 text-xs text-[#d7aabd]">
                          {t(
                            "تعذر التحقق من ترحيل الجلسات. أعيدي التحقق قبل الدفع.",
                            "Carryover could not be verified. Recheck before payment.",
                          )}
                          <button
                            type="button"
                            disabled={carryoverPreviewLoading}
                            onClick={() =>
                              void refreshFriendCarryoverPreview(friendOffer).catch(
                                (error) =>
                                  setFriendOfferError(
                                    error instanceof Error
                                      ? error.message
                                      : t(
                                          "تعذر التحقق من ترحيل الجلسات.",
                                          "Carryover verification failed.",
                                        ),
                                  ),
                              )
                            }
                            className="mt-2 block rounded-lg border border-white/15 px-3 py-1.5 font-bold text-white disabled:opacity-50"
                          >
                            {t("إعادة التحقق", "Recheck")}
                          </button>
                        </div>
                      ) : null}

                      {friendOffer.financialReviewRequired ? (
                        <div
                          role="status"
                          className="mt-3 rounded-xl border border-amber-300/30 bg-amber-500/10 p-3 text-sm text-amber-100"
                        >
                          <div className="font-black">
                            {isPaid
                              ? t(
                                  "تم تسجيل سداد حصتك، لكن المجموعة انتهت أو أُغلقت قبل التفعيل.",
                                  "Your share is recorded as paid, but the group closed before activation.",
                                )
                              : t(
                                  "توجد محاولة دفع لم تُحسم حالتها المالية بعد انتهاء المجموعة.",
                                  "A payment attempt remains unresolved after the group closed.",
                                )}
                          </div>
                          <div className="mt-2">
                            {t(
                              "الحالة تحتاج مراجعة مالية. لن نطلب منك دفعًا جديدًا قبل التأكد من نتيجة العملية.",
                              "Financial review is required. No new payment will be requested until the transaction is resolved.",
                            )}
                          </div>
                        </div>
                      ) : null}

                      {isPaid && !friendOffer.financialReviewRequired ? (
                        <div className="mt-3 text-sm font-bold text-emerald-300">
                          ✓{" "}
                          {t(
                            friendOffer.group.remainingPlaces > 0
                              ? "تم دفع حصتك. في انتظار اكتمال باقي المجموعة."
                              : "تم دفع حصتك. في انتظار إتمام دفع باقي المشاركات والتفعيل.",
                            friendOffer.group.remainingPlaces > 0
                              ? "Your share is paid. Waiting for the rest of the group."
                              : "Your share is paid. Waiting for the remaining payments and activation.",
                          )}
                        </div>
                      ) : null}

                      {isActivated ? (
                        <div className="mt-3 text-sm font-bold text-emerald-300">
                          ✓{" "}
                          {t(
                            "تم تفعيل اشتراك عرض الصحاب.",
                            "Your Friends Offer membership is active.",
                          )}
                        </div>
                      ) : null}

                      {friendOffer.participantStatus === "activated" &&
                      friendOffer.membership?.status === "active" &&
                      !friendOffer.membership.bookingConfigured ? (
                        <button
                          type="button"
                          onClick={() =>
                            void openFriendSchedulePicker(
                              friendOffer,
                            )
                          }
                          className="mt-4 rounded-2xl border border-sky-300/30 bg-sky-500/10 px-4 py-2.5 text-sm font-black text-sky-200 transition hover:bg-sky-500/20"
                        >
                          {t(
                            "اختاري مواعيد اشتراكك",
                            "Choose your membership schedule",
                          )}
                        </button>
                      ) : null}
                    </div>

                    {!isPaid &&
                    !isActivated &&
                    !friendOffer.financialReviewRequired ? (
                      <div className="flex shrink-0 flex-col gap-2">
                          {friendOffer.role === "creator" &&
                          ["waiting", "ready"].includes(
                            friendOffer.group.status,
                          ) &&
                          !checkoutStarted &&
                          !isActivated ? (
                            <button
                              type="button"
                              onClick={() =>
                                void cancelFriendOfferInvite(
                                  friendOffer,
                                )
                              }
                              disabled={
                                friendCancelId ===
                                friendOffer.participantId
                              }
                              className="rounded-2xl border border-red-400/30 bg-red-500/10 px-5 py-2.5 text-sm font-black text-red-200 transition hover:bg-red-500/20 disabled:opacity-50"
                            >
                              {friendCancelId ===
                              friendOffer.participantId
                                ? t(
                                    "جارٍ الإلغاء...",
                                    "Cancelling...",
                                  )
                                : t(
                                    "إلغاء الدعوة",
                                    "Cancel invitation",
                                  )}
                            </button>
                          ) : null}

                        {friendOffer.offer.requiresEgyptianNationalId ? (
                          <label className="block text-xs font-bold text-pink-100">
                            {t(
                              "الرقم القومي المصري للتحقق من سن عرض الطلبة",
                              "Egyptian national ID for student offer age verification",
                            )}
                            <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="off"
                              maxLength={14}
                              value={friendNationalIds[friendOffer.participantId] ?? ""}
                              onChange={(event) => {
                                const value = event.target.value
                                  .replace(/[^0-9٠-٩۰-۹]/g, "")
                                  .slice(0, 14);
                                setFriendNationalIds((current) => ({
                                  ...current,
                                  [friendOffer.participantId]: value,
                                }));
                              }}
                              placeholder={t("14 رقمًا", "14 digits")}
                              className="mt-2 w-full rounded-xl border border-white/20 bg-black/25 px-3 py-2 text-white outline-none focus:border-pink-300"
                            />
                          </label>
                        ) : null}

                        <button
                        type="button"
                        disabled={
                          friendCheckoutId === friendOffer.participantId ||
                          friendOffer.group.remainingPlaces > 0 ||
                          friendOffer.group.status !== "ready" ||
                          (!checkoutStarted &&
                            (carryoverPreviewLoading ||
                              !carryoverPreviewLoaded ||
                              !carryoverPreview ||
                              carryoverPreview.blocking))
                        }
                        onClick={() =>
                          void startFriendCheckout(friendOffer)
                        }
                        className="shrink-0 rounded-2xl bg-gradient-to-r from-pink-600 to-fuchsia-600 px-5 py-3 text-sm font-black text-white shadow-[0_10px_30px_rgba(190,24,93,0.3)] transition hover:brightness-110 disabled:opacity-50"
                      >
                        {friendCheckoutId ===
                        friendOffer.participantId
                          ? t(
                              "جارٍ تجهيز الدفع...",
                              "Preparing payment...",
                            )
                          : friendOffer.group.remainingPlaces > 0
                            ? t(
                                "كمّلي المجموعة أولًا",
                                "Complete your group first",
                              )
                            : checkoutStarted
                              ? t(
                                  "استكمال الدفع",
                                  "Continue payment",
                                )
                              : t(
                                "ادفعي حصتك",
                                "Pay your share",
                              )}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {friendOfferError ? (
              <div className="rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {friendOfferError}
              </div>
            ) : null}
          </div>
        )}

        {friendOffersLoading ? null : null}

        {/* Onboarding card — shown above tabs */}
        <ProfileJourney
          lang={lang}
          user={data.user}
          onboarding={data.onboarding}
          referralCode={data.referral?.code ?? null}
          onRewardClaimed={setCongratsMsg}
        />

        <div className="flex flex-col gap-6 lg:flex-row">
          {/* Sidebar tabs */}
          <aside className="shrink-0 lg:w-56">
            <nav className="grid grid-cols-2 gap-2 lg:flex lg:flex-col lg:gap-1">
              {availableTabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  style={{ touchAction: "manipulation" }}
                  className={`flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-medium transition-all w-full lg:px-4 lg:py-2.5 lg:gap-2.5 ${lang === "ar" ? "text-right" : "text-left"} ${
                    activeTab === tab.id
                      ? "bg-gradient-to-r from-pink-600 to-pink-500 text-white shadow-[0_18px_40px_rgba(190,24,93,0.34)]"
                      : "text-[#d7aabd] bg-[rgba(255,255,255,0.04)] hover:bg-[rgba(255,130,186,0.14)] hover:text-white"
                  }`}
                >
                  <AccountTabIcon id={tab.id} fallback={tab.icon} active={activeTab === tab.id} />
                  <span className="truncate">{getTabLabel(tab.id, lang)}</span>
                  {tab.id === "notifications" && unreadCount > 0 && (
                    <span className="mr-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-500 text-xs font-black text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>
              ))}
            </nav>
          </aside>

          {/* Content */}
          <main className="flex-1 min-w-0">
            {activeTab === "profile"              && <ProfileTab              user={data.user} profileComplete={data.onboarding.profileComplete} profilePoints={data.onboarding.profilePoints} />}
            {activeTab === "profile" && <BodyMeasurementsPanel mode="self" />}
            {activeTab === "trainerProfile"       && <TrainerProfileTab />}
            {activeTab === "nutritionistProfile"  && <NutritionistProfileTab />}
            {activeTab === "trainerDiscountCodes" && <TrainerDiscountCodesTab />}
            {activeTab === "staffDiscountCodes"   && <StaffDiscountCodesTab />}
            {activeTab === "agentCommissions"     && <AgentCommissionsTab />}
            {activeTab === "privateSessions"      && <PrivateSessionsTab />}
            {activeTab === "myPrivateSessions"    && <MyPrivateSessionsTab />}
            {activeTab === "membership"           && <AccountFriendEntitlements />}
            {activeTab === "membership" && (data.membership || otherRights.some((r) => r.state === "active")) && <div className="mb-5"><GoogleReviewCard /></div>}
            {activeTab === "membership" && otherRights.length > 0 && <AccountOtherRights rights={otherRights} onOpenOffers={() => setActiveTab("offerBox")} />}
            {activeTab === "membership"           && <AccountMembershipTab membership={data.membership} membershipHistory={data.membershipHistory} privateApplications={data.privateApplications} pendingPayment={data.pendingPayment} hasOtherRights={otherRights.length > 0} />}
            {activeTab === "offerBox" && (
              <div className="rounded-2xl bg-white p-5 text-slate-900">
                <AccountOfferBoxPurchases />
              </div>
            )}
            {activeTab === "bookings"      && <BookingsTab      bookings={data.bookings} />}
            {activeTab === "nutrition"     && <NutritionTab />}
            {activeTab === "orders"        && <AccountOrdersTab orders={data.orders} />}
            {activeTab === "wallet"        && <WalletTab        wallet={data.wallet} rewards={data.rewards} referral={data.referral} />}
            {activeTab === "reviews"       && <ReviewsTab      user={data.user} />}
            {activeTab === "notifications" && <NotificationsTab notifications={data.notifications} />}
            {activeTab === "complaints"    && <ComplaintsTab />}
          </main>
        </div>
      </div>
    </div>
  );
}

