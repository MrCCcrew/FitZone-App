"use client";

import { useEffect, useState, type ComponentType } from "react";
import { AdminNavIcon } from "./AdminNavIcon";
import { useRouter } from "next/navigation";
import SupportCallRinger, { SupportCallDeviceButton } from "./SupportCallRinger";
import type { Section } from "./types";
import {
  canAccessAdminSection,
  getDefaultAdminSection,
  isAdminRole,
} from "@/lib/admin-permissions";
import { canOpenStoreDashboard } from "@/lib/storefitzone/features";
import Overview from "./sections/Overview";
import Approvals from "./sections/Approvals";
import Analytics from "./sections/Analytics";
import Accounting from "./sections/Accounting";
import PagesContent from "./sections/PagesContent";
import BlogPending from "./sections/BlogPending";
import ChatKnowledge from "./sections/ChatKnowledge";
import Subscriptions from "./sections/Subscriptions";
import PinkFridayPopupAdmin from "./sections/PinkFridayPopupAdmin";
import FriendMatching from "./sections/FriendMatching";
import Packages from "./sections/Packages";
import Goals from "./sections/Goals";
import DeliveryOptions from "./sections/DeliveryOptions";
import HealthQuestions from "./sections/HealthQuestions";
import Payments from "./sections/Payments";
import Classes from "./sections/Classes";
import Trainers from "./sections/Trainers";
import EmployeesHR from "./sections/EmployeesHR";
import Nutrition from "./sections/Nutrition";
import Bookings from "./sections/Bookings";
import Products from "./sections/Products";
import Inventory from "./sections/Inventory";
import Testimonials from "./sections/Testimonials";
import Balance from "./sections/Balance";
import Customers from "./sections/Customers";
import LiveChat from "./sections/LiveChat";
import Complaints from "./sections/Complaints";
import DiscountCodes from "./sections/DiscountCodes";
import RewardSettings from "./sections/RewardSettings";
import DatabaseMaintenance from "./sections/DatabaseMaintenance";
import Settings from "./sections/Settings";
import PushNotifications from "./sections/PushNotifications";
import Partners from "./sections/Partners";
import Contracts from "./sections/Contracts";
import Suppliers from "./sections/Suppliers";
import StoreOps from "./sections/StoreOps";
import NewCustomers from "./sections/NewCustomers";
import NewCustomerAlert from "./NewCustomerAlert";
import StoreOpsAlert from "./StoreOpsAlert";
import SupplierPortal from "./sections/SupplierPortal";
import Orders from "./sections/Orders";
import DeliveryCompanies from "./sections/DeliveryCompanies";
import StoreGiftCampaign from "./sections/StoreGiftCampaign";
import { StoreFreeGiftsGameSection } from "./sections/StoreFreeGiftsGame";

const PROTECTED_SECTIONS = ["payments", "database"] as const;
const AFFILIATE_MARKETING_SECTIONS: Section[] = [
  "rewards",
  "partners",
  "contracts",
  "discounts",
];
const STORE_SECTIONS: Section[] = [
  "products",
  "orders",
  "store-ops",
  "inventory",
  "suppliers",
  "delivery-companies",
  "delivery",
  "store-campaigns",
  "store-free-gifts",
];
const GYM_SECTIONS: Section[] = [
  "subscriptions",
  "pink-friday-popup",
  "friend-matching",
  "packages",
  "goals",
  "health",
  "classes",
  "trainers",
  "employees",
  "bookings",
];

const NAV: { id: Section; label: string; icon: string }[] = [
  { id: "settings", label: "الإعدادات والصلاحيات", icon: "⚙️" },
  { id: "overview", label: "لوحة التحكم", icon: "📊" },
  { id: "approvals", label: "الطلبات والموافقات", icon: "🔔" },
  { id: "analytics", label: "تحليلات الموقع", icon: "📈" },
  { id: "accounting", label: "الحسابات والتقارير", icon: "💼" },
  { id: "pages", label: "الصفحات والمحتوى", icon: "📄" },
  { id: "blog-pending", label: "طلبات نشر المدونة", icon: "📝" },
  { id: "knowledge", label: "قاعدة معرفة البوت", icon: "KB" },
  { id: "subscriptions", label: "الاشتراكات والعروض", icon: "🎟️" },
  { id: "pink-friday-popup", label: "إدارة البوب اب", icon: "💗" },
  { id: "friend-matching", label: "طلبات عرض الصحاب", icon: "👭" },
  { id: "packages", label: "الباقات", icon: "🎁" },
  { id: "goals", label: "الأهداف", icon: "🎯" },
  { id: "delivery", label: "خيارات التوصيل", icon: "🔧" },
  { id: "health", label: "استبيان الإصابات", icon: "🩺" },
  { id: "payments", label: "المدفوعات", icon: "💳" },
  { id: "classes", label: "الكلاسات والجدول", icon: "🏋️" },
  { id: "trainers", label: "المدربات", icon: "👩‍🏫" },
  { id: "employees", label: "الموظفون والموارد البشرية", icon: "🧑‍💼" },
  { id: "products", label: "المنتجات", icon: "🛍️" },
  { id: "orders", label: "الطلبات", icon: "📋" },
  { id: "store-ops", label: "عمليات المتجر", icon: "🧾" },
  { id: "supplier-portal", label: "بوابة المحل", icon: "🏬" },
  { id: "inventory", label: "المخزون والمشتريات", icon: "📦" },
  { id: "suppliers", label: "الموردين", icon: "🏪" },
  { id: "delivery-companies", label: "شركات التوصيل", icon: "🚚" }, // store group
  { id: "store-campaigns", label: "حملة هدايا المتجر", icon: "🎁" },
  { id: "store-free-gifts", label: "لعبة الهدايا المجانية", icon: "🎰" },
  { id: "reviews", label: "آراء العملاء", icon: "⭐" },
  { id: "balance", label: "الرصيد والفيتزونات", icon: "💰" },
  { id: "chat", label: "الدردشة المباشرة", icon: "💬" },
  { id: "new-customers", label: "العميلات الجدد", icon: "🆕" },
  { id: "customers", label: "العملاء", icon: "👥" },
  { id: "complaints", label: "الشكاوى", icon: "📝" },
  { id: "discounts", label: "أكواد الخصم", icon: "🏷️" },
  { id: "rewards", label: "المكافآت والإحالة", icon: "🎁" },
  { id: "partners", label: "الشركاء والعمولات", icon: "🤝" },
  { id: "contracts", label: "التعاقدات والمناديب", icon: "📋" },
  { id: "push", label: "الإشعارات الفورية", icon: "🔔" },
];

const NUTRITION_NAV_ITEM = {
  id: "nutrition",
  label: "دكتورة التغذية",
  icon: "🥗",
} as const;
const BOOKINGS_NAV_ITEM = {
  id: "bookings",
  label: "الحجوزات",
  icon: "📆",
} as const;
if (!NAV.find((item) => item.id === "database")) {
  NAV.push({ id: "database", label: "إدارة قاعدة البيانات", icon: "🧰" });
}
const trainersInsertAt = NAV.findIndex((item) => item.id === "trainers");
if (trainersInsertAt >= 0) {
  NAV.splice(trainersInsertAt + 1, 0, NUTRITION_NAV_ITEM, BOOKINGS_NAV_ITEM);
} else {
  NAV.push(NUTRITION_NAV_ITEM, BOOKINGS_NAV_ITEM);
}

const TITLES: Record<string, string> = {
  settings: "إدارة الإعدادات والصلاحيات",
  overview: "لوحة التحكم",
  approvals: "الطلبات والموافقات",
  analytics: "تحليلات الموقع",
  accounting: "الحسابات وتقارير المتجر والجيم",
  pages: "إدارة الصفحات والمحتوى",
  "blog-pending": "طلبات نشر المقالات",
  knowledge: "قاعدة معرفة البوت",
  subscriptions: "إدارة الاشتراكات والعروض",
  "pink-friday-popup": "إدارة Pink Friday Pop-up",
  "friend-matching": "طلبات عرض الصحاب",
  packages: "إدارة الباقات",
  goals: "إدارة الأهداف",
  delivery: "إدارة شركات التوصيل",
  health: "إدارة استبيان الإصابات",
  payments: "المدفوعات",
  classes: "إدارة الكلاسات والجدول",
  trainers: "إدارة المدربات",
  employees: "إدارة الموظفين والموارد البشرية",
  nutrition: "إدارة دكتورة التغذية",
  bookings: "إدارة الحجوزات",
  products: "إدارة المنتجات",
  orders: "إدارة الطلبات",
  inventory: "إدارة المخزون والمشتريات",
  suppliers: "إدارة الموردين",
  "delivery-companies": "شركات التوصيل",
  "store-campaigns": "حملة هدايا المتجر",
  "store-free-gifts": "لعبة الهدايا المجانية",
  reviews: "إدارة آراء العملاء",
  balance: "إدارة الرصيد والفيتزونات",
  chat: "الدردشة المباشرة",
  customers: "إدارة العملاء",
  complaints: "إدارة الشكاوى",
  discounts: "أكواد الخصم",
  rewards: "إعدادات المكافآت والإحالة",
  partners: "الشركاء والعمولات",
  contracts: "التعاقدات والمناديب",
  database: "إدارة قاعدة البيانات",
  push: "الإشعارات الفورية (Web Push)",
};

const SECTIONS: Record<string, ComponentType> = {
  settings: Settings,
  overview: Overview,
  approvals: Approvals,
  analytics: Analytics,
  accounting: Accounting,
  pages: PagesContent,
  "blog-pending": BlogPending,
  knowledge: ChatKnowledge,
  subscriptions: Subscriptions,
  "pink-friday-popup": PinkFridayPopupAdmin,
  "friend-matching": FriendMatching,
  packages: Packages,
  goals: Goals,
  delivery: DeliveryOptions,
  health: HealthQuestions,
  payments: Payments,
  classes: Classes,
  trainers: Trainers,
  employees: EmployeesHR,
  nutrition: Nutrition,
  bookings: Bookings,
  products: Products,
  inventory: Inventory,
  orders: Orders,
  suppliers: Suppliers,
  "store-ops": StoreOps,
  "new-customers": NewCustomers,
  "supplier-portal": SupplierPortal,
  "delivery-companies": DeliveryCompanies,
  "store-campaigns": StoreGiftCampaign,
  "store-free-gifts": StoreFreeGiftsGameSection,
  reviews: Testimonials,
  balance: Balance,
  chat: LiveChat,
  customers: Customers,
  complaints: Complaints,
  discounts: DiscountCodes,
  rewards: RewardSettings,
  database: DatabaseMaintenance,
  push: PushNotifications,
  contracts: Contracts,
};

type AdminSessionUser = {
  id?: string;
  name?: string;
  email?: string;
  role?: string;
  jobTitle?: string | null;
  permissions?: string[];
};

function isProtectedSection(
  section: Section,
): section is (typeof PROTECTED_SECTIONS)[number] {
  return PROTECTED_SECTIONS.includes(
    section as (typeof PROTECTED_SECTIONS)[number],
  );
}

function MasterPasswordGate({
  sectionLabel,
  password,
  error,
  loading,
  onChange,
  onSubmit,
}: {
  sectionLabel: string;
  password: string;
  error: string | null;
  loading: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <div className="flex min-h-full items-center justify-center py-10">
      <div className="w-full max-w-md rounded-[28px] border border-[#ffbcdb]/20 bg-[#2a0f1b] p-6 shadow-[0_30px_120px_rgba(0,0,0,0.45)]">
        <div className="text-center">
          <div className="mb-3 text-3xl">🔒</div>
          <h2 className="text-xl font-black text-[#fff7fb]">{sectionLabel}</h2>
          <p className="mt-2 text-sm text-[#d7aabd]">
            أدخل كلمة مرور الماستر لعرض بيانات هذا القسم.
          </p>
        </div>

        <div className="mt-5">
          <label className="mb-2 block text-xs font-bold text-[#d7aabd]">
            كلمة مرور الماستر
          </label>
          <input
            type="password"
            value={password}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                onSubmit();
              }
            }}
            placeholder="اكتب كلمة المرور"
            className="w-full rounded-2xl border border-[rgba(255,188,219,0.18)] bg-[rgba(255,255,255,0.05)] px-4 py-3 text-sm text-[#fff4f8] outline-none transition focus:border-pink-400"
          />
        </div>

        {error ? (
          <div className="mt-4 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        ) : null}

        <button
          type="button"
          onClick={onSubmit}
          disabled={loading}
          className="mt-5 w-full rounded-2xl bg-pink-600 px-5 py-3 text-sm font-black text-white transition hover:bg-pink-500 disabled:opacity-50"
        >
          {loading ? "جارٍ التحقق..." : "عرض البيانات"}
        </button>
      </div>
    </div>
  );
}

export default function AdminPanel() {
  const router = useRouter();
  const [session, setSession] = useState<{ user?: AdminSessionUser } | null>(
    null,
  );
  const [status, setStatus] = useState<
    "loading" | "authenticated" | "unauthenticated"
  >("loading");
  const [active, setActive] = useState<Section>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [approvalPendingCount, setApprovalPendingCount] = useState(0);
  const [affiliateOpen, setAffiliateOpen] = useState(false);
  const [storeOpen, setStoreOpen] = useState(false);
  const [gymOpen, setGymOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [unlockedSections, setUnlockedSections] = useState<string[]>([]);
  const [loadingMasterAccess, setLoadingMasterAccess] = useState(true);
  const [masterPassword, setMasterPassword] = useState("");
  const [masterError, setMasterError] = useState<string | null>(null);
  const [unlockingSection, setUnlockingSection] = useState<string | null>(null);
  // 2027 shell: collapsible icon rail and a Ctrl+K quick search across every section the role can open.
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteIndex, setPaletteIndex] = useState(0);

  const role = session?.user?.role;
  const permissions = session?.user?.permissions;
  const defaultSection = getDefaultAdminSection(role, permissions);
  const allowedNav = NAV.filter((item) =>
    canAccessAdminSection(role, permissions, item.id),
  );
  const affiliateNav = allowedNav.filter((item) =>
    AFFILIATE_MARKETING_SECTIONS.includes(item.id),
  );
  const storeNav = allowedNav.filter((item) =>
    STORE_SECTIONS.includes(item.id),
  );
  const gymNav = allowedNav.filter((item) => GYM_SECTIONS.includes(item.id));
  const mainNav = allowedNav.filter(
    (item) =>
      !AFFILIATE_MARKETING_SECTIONS.includes(item.id) &&
      !STORE_SECTIONS.includes(item.id) &&
      !GYM_SECTIONS.includes(item.id),
  );
  const safeActive = canAccessAdminSection(role, permissions, active)
    ? active
    : defaultSection;
  const affiliateActive = AFFILIATE_MARKETING_SECTIONS.includes(safeActive);
  const storeActive = STORE_SECTIONS.includes(safeActive);
  const gymActive = GYM_SECTIONS.includes(safeActive);
  const ActiveSection = SECTIONS[safeActive];
  const protectedActive = isProtectedSection(safeActive);
  const isSafeActiveUnlocked =
    !protectedActive || unlockedSections.includes(safeActive);

  useEffect(() => {
    let cancelled = false;

    const loadSession = async () => {
      try {
        const response = await fetch("/api/admin/session", {
          cache: "no-store",
        });
        if (!response.ok) {
          if (!cancelled) {
            setSession(null);
            setStatus("unauthenticated");
          }
          return;
        }

        const payload = await response.json();
        if (!cancelled) {
          setSession({ user: payload.user });
          setStatus("authenticated");
        }
      } catch {
        if (!cancelled) {
          setSession(null);
          setStatus("unauthenticated");
        }
      }
    };

    void loadSession();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (status !== "authenticated" || !isAdminRole(role) || role === "supplier") {
      setApprovalPendingCount(0);
      return;
    }

    let cancelled = false;

    const loadApprovalCount = async () => {
      try {
        const response = await fetch("/api/admin/action-center", {
          cache: "no-store",
        });

        if (!response.ok) return;

        const payload = (await response.json().catch(() => ({}))) as {
          pendingCount?: number;
        };

        if (!cancelled) {
          setApprovalPendingCount(
            typeof payload.pendingCount === "number" ? payload.pendingCount : 0,
          );
        }
      } catch {
        // Badge failure must never break the admin panel.
      }
    };

    void loadApprovalCount();

    const timer = window.setInterval(() => void loadApprovalCount(), 60_000);

    const refresh = () => void loadApprovalCount();

    window.addEventListener("fitzone-admin-approvals-refresh", refresh);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("fitzone-admin-approvals-refresh", refresh);
    };
  }, [role, status]);

  useEffect(() => {
    if (status !== "authenticated" || !isAdminRole(role)) return;

    let cancelled = false;

    const loadMasterAccess = async () => {
      setLoadingMasterAccess(true);
      try {
        const response = await fetch("/api/admin/master-access", {
          cache: "no-store",
        });
        if (!response.ok) {
          if (!cancelled) setUnlockedSections([]);
          return;
        }
        const payload = (await response.json()) as {
          unlockedSections?: string[];
        };
        if (!cancelled) {
          setUnlockedSections(
            Array.isArray(payload.unlockedSections)
              ? payload.unlockedSections
              : [],
          );
        }
      } catch {
        if (!cancelled) setUnlockedSections([]);
      } finally {
        if (!cancelled) setLoadingMasterAccess(false);
      }
    };

    void loadMasterAccess();
    return () => {
      cancelled = true;
    };
  }, [role, status]);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/admin/login?callbackUrl=/admin");
      return;
    }

    if (status === "authenticated" && !isAdminRole(role)) {
      router.replace("/admin/login?callbackUrl=/admin");
    }
  }, [role, router, status]);

  useEffect(() => {
    if (!canAccessAdminSection(role, permissions, active)) {
      setActive(defaultSection);
    }
  }, [active, defaultSection, permissions, role]);

  const navigate = (section: Section) => {
    if (!canAccessAdminSection(role, permissions, section)) return;
    setMasterError(null);
    setActive(section);
    setSidebarOpen(false);
  };

  useEffect(() => {
    const handleExternalNavigation = (event: Event) => {
      const customEvent = event as CustomEvent<{
        section?: Section;
      }>;

      const section = customEvent.detail?.section;

      if (!section) return;
      if (!canAccessAdminSection(role, permissions, section)) return;

      setMasterError(null);
      setActive(section);
      setSidebarOpen(false);
    };

    window.addEventListener("fitzone-admin-navigate", handleExternalNavigation);

    return () => {
      window.removeEventListener(
        "fitzone-admin-navigate",
        handleExternalNavigation,
      );
    };
  }, [permissions, role]);

  useEffect(() => {
    if (affiliateActive) setAffiliateOpen(true);
  }, [affiliateActive]);

  useEffect(() => {
    if (storeActive) setStoreOpen(true);
  }, [storeActive]);

  useEffect(() => {
    if (gymActive) setGymOpen(true);
  }, [gymActive]);

  useEffect(() => {
    try {
      setRailCollapsed(window.localStorage.getItem("fz-admin-rail") === "1");
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteQuery("");
        setPaletteIndex(0);
        setPaletteOpen((open) => !open);
      } else if (event.key === "Escape") {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const canAnswerChat = canAccessAdminSection(role, permissions, "chat");

  // Open a chat straight from a call: the ringing screen, or the push notification link
  // (/admin?section=chat&session=…&answer=1).
  const openChatSession = (sessionId: string) => {
    try {
      window.sessionStorage.setItem("fz-admin-open-chat", sessionId);
    } catch {
      /* storage unavailable */
    }
    navigate("chat");
    window.dispatchEvent(new CustomEvent("fitzone-admin-open-chat", { detail: { sessionId } }));
  };

  useEffect(() => {
    if (status !== "authenticated" || !canAnswerChat) return;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("session");
    if (params.get("section") !== "chat" || !sessionId) return;
    if (params.get("answer") === "1") {
      void fetch("/api/chat/admin/session", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, assignToMe: true, mode: "live", status: "live" }),
      }).catch(() => null);
    }
    openChatSession(sessionId);
    window.history.replaceState(null, "", "/admin");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, canAnswerChat]);

  // Store alerts (push / toast) open /admin?section=store-ops&tab=…; the store screen reads the tab itself.
  useEffect(() => {
    if (status !== "authenticated") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("section") !== "store-ops" || !canAccessAdminSection(role, permissions, "store-ops")) return;
    try {
      const tab = params.get("tab");
      if (tab) window.sessionStorage.setItem("fz-store-tab", tab);
    } catch {
      /* storage unavailable */
    }
    window.history.replaceState(null, "", "/admin");
    const timer = setTimeout(() => navigate("store-ops"), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const toggleRail = () => {
    setRailCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem("fz-admin-rail", next ? "1" : "0");
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  };

  const unlockProtectedSection = async () => {
    if (!isProtectedSection(safeActive)) return;
    if (!masterPassword.trim()) {
      setMasterError("أدخل كلمة مرور الماستر أولًا.");
      return;
    }

    setUnlockingSection(safeActive);
    setMasterError(null);
    try {
      const response = await fetch("/api/admin/master-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: masterPassword, section: safeActive }),
      });
      const payload = (await response.json()) as {
        error?: string;
        unlockedSections?: string[];
      };
      if (!response.ok) {
        setMasterError(payload.error ?? "تعذر التحقق من كلمة المرور الرئيسية.");
        return;
      }

      setUnlockedSections(
        Array.isArray(payload.unlockedSections) ? payload.unlockedSections : [],
      );
      setMasterPassword("");
      setMasterError(null);
    } catch {
      setMasterError("تعذر التحقق من كلمة المرور الرئيسية.");
    } finally {
      setUnlockingSection(null);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/admin/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
    } finally {
      window.location.replace(`/admin/login?logout=${Date.now()}`);
    }
  };

  if (status === "loading") {
    return (
      <div
        dir="rtl"
        className="admin-theme flex min-h-screen items-center justify-center bg-[linear-gradient(180deg,#2a0f1b_0%,#391320_48%,#4a1b2d_100%)] text-[#fff4f8]"
      >
        <div className="text-center">
          <div className="mb-3 text-3xl">⌛</div>
          <div className="text-sm text-[#d7aabd]">
            جارٍ تحميل لوحة الإدارة...
          </div>
        </div>
      </div>
    );
  }

  if (!session?.user || !isAdminRole(role)) {
    return (
      <div
        dir="rtl"
        className="admin-theme flex min-h-screen items-center justify-center bg-[linear-gradient(180deg,#2a0f1b_0%,#391320_48%,#4a1b2d_100%)] text-[#fff4f8]"
      >
        <div className="text-center">
          <div className="mb-3 text-3xl">🔒</div>
          <div className="text-sm text-[#d7aabd]">
            جارٍ التحقق من صلاحيات الدخول...
          </div>
        </div>
      </div>
    );
  }

  const paletteNeedle = paletteQuery.trim().toLowerCase();
  const paletteResults = allowedNav
    .filter((item) =>
      paletteNeedle === ""
        ? true
        : `${item.label} ${item.id} ${TITLES[item.id] ?? ""}`.toLowerCase().includes(paletteNeedle),
    )
    .slice(0, 12);
  const openFromPalette = (section: Section) => {
    setPaletteOpen(false);
    setPaletteQuery("");
    navigate(section);
  };

  const adminName = session.user.name ?? "مدير النظام";
  const adminEmail = session.user.email ?? "admin@fitzoneland.com";
  const adminInitial = adminName.charAt(0);

  return (
    <div
      dir="rtl"
      className={`admin-theme fz-admin${railCollapsed ? " is-rail" : ""} flex min-h-screen overflow-hidden bg-[radial-gradient(circle_at_top,rgba(255,140,190,0.22),transparent_34%),radial-gradient(circle_at_bottom_left,rgba(255,186,216,0.16),transparent_30%),linear-gradient(180deg,#2a0f1b_0%,#391320_48%,#4a1b2d_100%)] text-[#fff4f8] lg:h-screen`}
    >
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fz-admin-side fixed inset-y-0 right-0 z-40 flex w-72 flex-col border-l border-[rgba(255,188,219,0.16)] bg-[rgba(41,13,25,0.82)] backdrop-blur-xl transition-transform duration-300 ease-in-out lg:static ${
          sidebarOpen ? "translate-x-0" : "translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="flex items-center justify-between border-b border-[rgba(255,188,219,0.16)] px-5 py-5">
          <div className="fz-admin-brand flex items-center gap-2" dir="ltr">
            <img src="/brand/logo-white.png" alt="FIT ZONE" className="fz-admin-logo" />
            <span className="fz-admin-badge rounded-full px-2 py-0.5 text-[10px] font-bold">ADMIN</span>
          </div>
          <button
            type="button"
            onClick={toggleRail}
            className="fz-admin-railbtn hidden lg:inline-flex"
            title={railCollapsed ? "توسيع القائمة" : "تصغير القائمة"}
            aria-label={railCollapsed ? "توسيع القائمة" : "تصغير القائمة"}
          >
            {railCollapsed ? "«" : "»"}
          </button>
          <button
            onClick={() => setSidebarOpen(false)}
            className="text-gray-500 transition-colors hover:text-white lg:hidden"
          >
            ×
          </button>
        </div>

        <div className="border-b border-[rgba(255,188,219,0.16)] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-pink-500 via-fuchsia-500 to-pink-800 text-sm font-black shadow-[0_18px_40px_rgba(190,24,93,0.35)]">
              {adminInitial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-[#fff7fb]">
                {adminName}
              </div>
              <div className="truncate text-xs text-[#d7aabd]">
                {adminEmail}
              </div>
            </div>
          </div>
        </div>

        <div className="px-3 pt-3">
          <button
            type="button"
            className="fz-admin-search"
            onClick={() => {
              setPaletteQuery("");
              setPaletteIndex(0);
              setPaletteOpen(true);
            }}
          >
            <span aria-hidden="true">⌕</span>
            <span className="fz-nav-label flex-1 text-right">ابحث عن قسم…</span>
            <kbd className="fz-nav-label" dir="ltr">Ctrl K</kbd>
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {mainNav.map((item) => (
            <button
              key={item.id}
              title={item.label}
              onClick={() => navigate(item.id)}
              className={`w-full rounded-xl px-4 py-2.5 text-right text-sm font-medium transition-all ${
                safeActive === item.id
                  ? "bg-gradient-to-r from-pink-600 to-pink-500 text-white shadow-[0_18px_40px_rgba(190,24,93,0.34)]"
                  : "text-[#d7aabd] hover:bg-[rgba(255,130,186,0.14)] hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                <AdminNavIcon id={item.id} fallback={item.icon} active={safeActive === item.id} />
                <span className="fz-nav-label flex-1">{item.label}</span>
                {item.id === "approvals" && approvalPendingCount > 0 ? (
                  <span className="min-w-6 rounded-full bg-rose-500 px-2 py-0.5 text-center text-[10px] font-black text-white shadow-lg">
                    {approvalPendingCount > 99 ? "99+" : approvalPendingCount}
                  </span>
                ) : null}
              </span>
            </button>
          ))}

          {gymNav.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setGymOpen((open) => !open)}
                className={`w-full rounded-xl px-4 py-2.5 text-right text-sm font-medium transition-all ${
                  gymActive
                    ? "bg-[rgba(255,130,186,0.18)] text-white"
                    : "text-[#d7aabd] hover:bg-[rgba(255,130,186,0.14)] hover:text-white"
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="text-base">🏋️</span>
                  <span className="fz-nav-label flex-1">إدارة الجيم</span>
                  <span
                    className={`fz-nav-label text-xs transition-transform ${gymOpen ? "rotate-180" : ""}`}
                  >
                    ⌄
                  </span>
                </span>
              </button>
              {gymOpen && (
                <div className="mt-1 space-y-1 pr-4">
                  {gymNav.map((item) => (
                    <button
                      key={item.id}
                      title={item.label}
                      onClick={() => navigate(item.id)}
                      className={`w-full rounded-xl px-4 py-2 text-right text-sm font-medium transition-all ${
                        safeActive === item.id
                          ? "bg-gradient-to-r from-pink-600 to-pink-500 text-white shadow-[0_18px_40px_rgba(190,24,93,0.34)]"
                          : "text-[#d7aabd] hover:bg-[rgba(255,130,186,0.14)] hover:text-white"
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <AdminNavIcon id={item.id} fallback={item.icon} active={safeActive === item.id} />
                        <span className="fz-nav-label flex-1">{item.label}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {storeNav.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setStoreOpen((open) => !open)}
                className={`w-full rounded-xl px-4 py-2.5 text-right text-sm font-medium transition-all ${
                  storeActive
                    ? "bg-[rgba(255,130,186,0.18)] text-white"
                    : "text-[#d7aabd] hover:bg-[rgba(255,130,186,0.14)] hover:text-white"
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="text-base">🛒</span>
                  <span className="fz-nav-label flex-1">المتجر</span>
                  <span
                    className={`fz-nav-label text-xs transition-transform ${storeOpen ? "rotate-180" : ""}`}
                  >
                    ⌄
                  </span>
                </span>
              </button>
              {storeOpen && (
                <div className="mt-1 space-y-1 pr-4">
                  {storeNav.map((item) => (
                    <button
                      key={item.id}
                      title={item.label}
                      onClick={() => navigate(item.id)}
                      className={`w-full rounded-xl px-4 py-2 text-right text-sm font-medium transition-all ${
                        safeActive === item.id
                          ? "bg-gradient-to-r from-pink-600 to-pink-500 text-white shadow-[0_18px_40px_rgba(190,24,93,0.34)]"
                          : "text-[#d7aabd] hover:bg-[rgba(255,130,186,0.14)] hover:text-white"
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <AdminNavIcon id={item.id} fallback={item.icon} active={safeActive === item.id} />
                        <span className="fz-nav-label flex-1">{item.label}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {affiliateNav.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setAffiliateOpen((open) => !open)}
                className={`w-full rounded-xl px-4 py-2.5 text-right text-sm font-medium transition-all ${
                  affiliateActive
                    ? "bg-[rgba(255,130,186,0.18)] text-white"
                    : "text-[#d7aabd] hover:bg-[rgba(255,130,186,0.14)] hover:text-white"
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="text-base">📣</span>
                  <span className="fz-nav-label flex-1">التسويق بالعمولة</span>
                  <span
                    className={`fz-nav-label text-xs transition-transform ${affiliateOpen ? "rotate-180" : ""}`}
                  >
                    ⌄
                  </span>
                </span>
              </button>
              {affiliateOpen && (
                <div className="mt-1 space-y-1 pr-4">
                  {affiliateNav.map((item) => (
                    <button
                      key={item.id}
                      title={item.label}
                      onClick={() => navigate(item.id)}
                      className={`w-full rounded-xl px-4 py-2 text-right text-sm font-medium transition-all ${
                        safeActive === item.id
                          ? "bg-gradient-to-r from-pink-600 to-pink-500 text-white shadow-[0_18px_40px_rgba(190,24,93,0.34)]"
                          : "text-[#d7aabd] hover:bg-[rgba(255,130,186,0.14)] hover:text-white"
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <AdminNavIcon id={item.id} fallback={item.icon} active={safeActive === item.id} />
                        <span className="fz-nav-label flex-1">{item.label}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </nav>

        <div className="space-y-1 border-t border-[rgba(255,188,219,0.16)] px-3 py-4">
          {canOpenStoreDashboard(role, permissions) && (
            <a
              href="/storefitzone"
              title="لوحة تشغيل المتجر: الخريطة والمناديب والطلبات والمحلات"
              className="flex items-center gap-3 rounded-xl border border-[rgba(255,130,186,0.35)] bg-[rgba(255,45,135,0.12)] px-4 py-2.5 text-sm font-bold text-white transition-all hover:bg-[rgba(255,45,135,0.24)]"
            >
              <span>🛵</span>
              <span className="fz-nav-label flex-1">لوحة تشغيل المتجر</span>
              <span className="text-xs text-[#ff7ab8]">↗</span>
            </a>
          )}
          <a
            href="/"
            className="flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm text-[#d7aabd] transition-all hover:bg-[rgba(255,130,186,0.14)] hover:text-white"
          >
            <span>↩</span>
            العودة إلى الموقع
          </a>
          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-sm text-red-400 transition-all hover:bg-red-950/40 hover:text-red-300 disabled:opacity-50"
          >
            <span>⇥</span>
            {loggingOut ? "جارٍ تسجيل الخروج..." : "تسجيل الخروج"}
          </button>
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="fz-admin-top flex items-center justify-between gap-3 border-b border-[#ffbcdb]/20 bg-[#14060d]/92 px-6 py-4 backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="text-gray-400 transition-colors hover:text-white lg:hidden"
            >
              ☰
            </button>
            <div>
              <div className="text-lg font-black text-[#fff7fb]">
                {TITLES[safeActive]}
              </div>
              <div className="text-xs text-[#d7aabd]">فيت زون - بني سويف</div>
            </div>
          </div>
          {canAnswerChat ? <SupportCallDeviceButton /> : null}
          <button
            type="button"
            className="fz-admin-search fz-admin-search--top hidden md:flex"
            onClick={() => {
              setPaletteQuery("");
              setPaletteIndex(0);
              setPaletteOpen(true);
            }}
          >
            <span aria-hidden="true">⌕</span>
            <span className="flex-1 text-right">ابحث في الأقسام…</span>
            <kbd dir="ltr">Ctrl K</kbd>
          </button>
          <div className="fz-admin-date text-xs text-[#d7aabd]">
            {new Intl.DateTimeFormat("ar-EG", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            }).format(new Date())}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-5 lg:px-6">
          {protectedActive && (loadingMasterAccess || !isSafeActiveUnlocked) ? (
            <MasterPasswordGate
              sectionLabel={TITLES[safeActive]}
              password={masterPassword}
              error={masterError}
              loading={loadingMasterAccess || unlockingSection === safeActive}
              onChange={setMasterPassword}
              onSubmit={() => void unlockProtectedSection()}
            />
          ) : safeActive === "partners" ? (
            <Partners viewMode={role === "partner" ? "partner" : "admin"} />
          ) : safeActive === "settings" ? (
            <Settings
              userRole={role ?? "staff"}
              permissions={permissions ?? []}
            />
          ) : safeActive === "employees" ? (
            <EmployeesHR
              userRole={role ?? "staff"}
              permissions={permissions ?? []}
            />
          ) : safeActive === "inventory" ? (
            <Inventory
              onNavigateSection={(section) =>
                navigate(section)
              }
            />
          ) : (
            <ActiveSection />
          )}
        </main>
      </div>

      {canAnswerChat ? <SupportCallRinger onAccept={openChatSession} /> : null}
      {role !== "supplier" && canAccessAdminSection(role, permissions, "new-customers") ? <NewCustomerAlert /> : null}
      {role !== "supplier" && (canAccessAdminSection(role, permissions, "store-ops") || canAccessAdminSection(role, permissions, "orders")) ? <StoreOpsAlert /> : null}

      {paletteOpen && (
        <div className="fz-admin-palette-backdrop" onClick={() => setPaletteOpen(false)}>
          <div
            className="fz-admin-palette"
            role="dialog"
            aria-modal="true"
            aria-label="البحث في الأقسام"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="fz-admin-palette-input">
              <span aria-hidden="true">⌕</span>
              <input
                autoFocus
                value={paletteQuery}
                placeholder="اكتب اسم القسم… (الاشتراكات، الحجوزات، المتجر…)"
                onChange={(event) => {
                  setPaletteQuery(event.target.value);
                  setPaletteIndex(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setPaletteIndex((i) => Math.min(i + 1, Math.max(0, paletteResults.length - 1)));
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setPaletteIndex((i) => Math.max(0, i - 1));
                  } else if (event.key === "Enter") {
                    const hit = paletteResults[paletteIndex];
                    if (hit) openFromPalette(hit.id);
                  }
                }}
              />
              <kbd dir="ltr">Esc</kbd>
            </div>
            <div className="fz-admin-palette-list">
              {paletteResults.length === 0 ? (
                <div className="fz-admin-palette-empty">مفيش قسم بالاسم ده</div>
              ) : (
                paletteResults.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`fz-admin-palette-item${index === paletteIndex ? " is-on" : ""}${item.id === safeActive ? " is-current" : ""}`}
                    onMouseEnter={() => setPaletteIndex(index)}
                    onClick={() => openFromPalette(item.id)}
                  >
                    <span className="fz-admin-palette-icon"><AdminNavIcon id={item.id} fallback={item.icon} /></span>
                    <span className="flex-1 text-right">{item.label}</span>
                    {item.id === safeActive ? <small>مفتوح دلوقتي</small> : <small>↵</small>}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
