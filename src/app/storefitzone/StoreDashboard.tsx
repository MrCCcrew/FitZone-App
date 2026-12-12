"use client";

import { useCallback, useEffect, useMemo, useState, type ComponentType } from "react";
import {
  Bell,
  Bike,
  Boxes,
  CheckCircle2,
  Clock3,
  ClipboardList,
  CalendarDays,
  Expand,
  Home,
  LayoutDashboard,
  ListChecks,
  MapPin,
  Package,
  PauseCircle,
  PhoneCall,
  Radio,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  Users,
  Wallet,
  AlertCircle,
  Layers,
  Moon,
  Sun, UtensilsCrossed } from "lucide-react";
import { normalizeAdminPermissions } from "@/lib/admin-permissions";
import { STORE_FEATURES } from "@/lib/storefitzone/features";
import StoreTeam from "./StoreTeam";
import CourierCallButton from "../admin/sections/CourierCallButton";
import LiveMap, { STATE, scooterSvg } from "./LiveMap";
import type { Overview } from "./types";
import StoreOpsAlert from "../admin/StoreOpsAlert";
import StoreLiveAlerts from "./StoreLiveAlerts";
import Orders from "../admin/sections/Orders";
import Products from "../admin/sections/Products";
import Inventory from "../admin/sections/Inventory";
import Suppliers from "../admin/sections/Suppliers";
import DeliveryOptions from "../admin/sections/DeliveryOptions";
import DeliveryCompanies from "../admin/sections/DeliveryCompanies";
import StoreGiftCampaign from "../admin/sections/StoreGiftCampaign";
import { StoreFreeGiftsGameSection } from "../admin/sections/StoreFreeGiftsGame";
import { CodConfirmations, CourierDispatch, Couriers } from "../admin/sections/StoreCouriers";
import { Approvals, CashOnDelivery, CourierStatements, Profit, Returns, ShopOrders, ShopStatements, Shops } from "../admin/sections/StoreOps";
import { CancelledRefunds, StoreTasks } from "../admin/sections/StoreOpsTasks";
import RestaurantsAdmin from "../admin/sections/RestaurantsAdmin";

/**
 * /storefitzone — the store team's own dashboard. Every screen here is the same screen (and the same
 * data) as in the admin dashboard, so numbers always match; it only gathers the store's work in one
 * place, by role, with the live map as home.
 */

type Tab = { key: string; label: string; feature: string; C: ComponentType | null; Icon: ComponentType<{ size?: number; className?: string }> };
type SectionDef = { key: string; label: string; short: string; Icon: ComponentType<{ size?: number; className?: string }>; color: string; who: string; tabs: Tab[] };

const SECTIONS: SectionDef[] = [
  { key: "home", label: "الرئيسية", short: "الرئيسية", Icon: Home, color: "#ff2d87", who: "الصورة الكاملة لحظة بلحظة", tabs: [] },
  {
    key: "tasks", label: "المهام والتنبيهات", short: "المهام", Icon: ListChecks, color: "#ff2d87", who: "اللي مستنيك دلوقتي",
    tabs: [{ key: "tasks", label: "المهام", feature: "*", C: null, Icon: ListChecks }],
  },
  {
    key: "orders", label: "الطلبات", short: "الطلبات", Icon: ClipboardList, color: "#a78bfa", who: "موظف الطلبات",
    tabs: [
      { key: "confirm", label: "تأكيد طلبات الدفع عند الاستلام", feature: "orders", C: CodConfirmations, Icon: PhoneCall },
      { key: "all", label: "كل الطلبات", feature: "orders", C: Orders, Icon: ClipboardList },
    ],
  },
  {
    key: "shops", label: "المحلات", short: "المحلات", Icon: Store, color: "#f59e0b", who: "مسؤول المحلات",
    tabs: [
      { key: "shop-orders", label: "طلبات المحلات", feature: "store-ops", C: ShopOrders, Icon: ClipboardList },
      { key: "shops", label: "المحلات والبوابة", feature: "store-ops-shops", C: Shops, Icon: Store },
      { key: "approvals", label: "موافقات المنتجات", feature: "store-ops-shops", C: Approvals, Icon: CheckCircle2 },
      { key: "restaurants", label: "المطاعم الهيلثي", feature: "store-ops-shops", C: RestaurantsAdmin, Icon: UtensilsCrossed },
      { key: "suppliers", label: "الموردين", feature: "suppliers", C: Suppliers, Icon: Users },
    ],
  },
  {
    key: "couriers", label: "المناديب والتوصيل", short: "المناديب", Icon: Bike, color: "#3b82f6", who: "مسؤول التوصيل",
    tabs: [
      { key: "dispatch", label: "توزيع الطلبات على المناديب", feature: "orders", C: CourierDispatch, Icon: Bike },
      { key: "couriers", label: "المناديب", feature: "store-ops-shops", C: Couriers, Icon: Users },
      { key: "companies", label: "شركات الشحن", feature: "delivery-companies", C: DeliveryCompanies, Icon: Truck },
    ],
  },
  {
    key: "products", label: "المنتجات", short: "المنتجات", Icon: ShoppingBag, color: "#ec4899", who: "مسؤول المنتجات",
    tabs: [
      { key: "products", label: "المنتجات", feature: "products", C: Products, Icon: ShoppingBag },
      { key: "campaign", label: "حملة هدايا المتجر", feature: "store-campaigns", C: StoreGiftCampaign, Icon: Package },
      { key: "game", label: "لعبة الهدايا المجانية", feature: "store-free-gifts", C: StoreFreeGiftsGameSection, Icon: Package },
    ],
  },
  {
    key: "inventory", label: "المخزون والمشتريات والأمانات", short: "المخزون", Icon: Boxes, color: "#14b8a6", who: "أمين المخزن",
    tabs: [{ key: "inventory", label: "المخزون والمشتريات والأمانات", feature: "inventory", C: Inventory as ComponentType, Icon: Boxes }],
  },
  {
    key: "returns", label: "المرتجعات والاسترداد", short: "المرتجعات", Icon: RotateCcw, color: "#f43f5e", who: "مسؤول المرتجعات",
    tabs: [
      { key: "returns", label: "طلبات الإرجاع", feature: "store-ops-returns", C: Returns, Icon: RotateCcw },
      { key: "refunds", label: "استرداد الطلبات الملغية", feature: "store-ops-finance|store-ops-returns", C: CancelledRefunds, Icon: Wallet },
    ],
  },
  {
    key: "money", label: "الفلوس والتقارير", short: "الحسابات", Icon: Wallet, color: "#22c55e", who: "المحاسب",
    tabs: [
      { key: "cod", label: "تحصيل فلوس المناديب", feature: "store-ops-finance", C: CashOnDelivery, Icon: Wallet },
      { key: "statements", label: "تسويات المحلات", feature: "store-ops-finance", C: ShopStatements, Icon: Store },
      { key: "courier-statements", label: "كشوف شركات الشحن", feature: "store-ops-finance", C: CourierStatements, Icon: Truck },
      { key: "profit", label: "الربحية", feature: "store-ops-finance", C: Profit, Icon: LayoutDashboard },
    ],
  },
  {
    key: "settings", label: "الإعدادات والفريق", short: "الإعدادات", Icon: Settings, color: "#94a3b8", who: "مدير المتجر",
    tabs: [
      { key: "team", label: "الفريق والصلاحيات", feature: "store-team", C: StoreTeam, Icon: ShieldCheck },
      { key: "delivery", label: "خيارات التوصيل والمناطق", feature: "orders", C: DeliveryOptions, Icon: MapPin },
    ],
  },
];

const STATUS_AR: Record<string, string> = {
  pending: "طلب جديد مستني التأكيد",
  confirmed: "الطلب اتأكد",
  preparing: "الطلب بيتجهز",
  ready_to_ship: "الطلب جاهز للشحن",
  shipped_to_courier: "الطلب مع شركة الشحن",
  in_transit: "الطلب في الطريق",
  delivered: "الطلب اتسلّم",
  cancelled: "الطلب اتلغى",
  returned: "الطلب رجع",
};
const money = (n: number) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 0 }).format(n)} ج.م`;
const num = (n: number) => new Intl.NumberFormat("ar-EG").format(n);
const STORE = STORE_FEATURES as string[];

export default function StoreDashboard() {
  const [me, setMe] = useState<{ name: string; allowed: string[] } | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "denied">("loading");
  const [section, setSection] = useState("home");
  const [tab, setTab] = useState<Record<string, string>>({});
  const [data, setData] = useState<Overview | null>(null);
  const [online, setOnline] = useState(true);
  const [area, setArea] = useState("");
  const [cards, setCards] = useState(true);
  const [fitKey, setFitKey] = useState(0);
  const [now, setNow] = useState<Date | null>(null);

  // Who is signed in (same session as the admin dashboard).
  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/admin/session", { cache: "no-store" }).catch(() => null);
      if (!res || res.status === 401) {
        window.location.href = "/admin/login?next=/storefitzone";
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { user?: { name?: string; role?: string; permissions?: string[] } };
      const role = body.user?.role;
      if (!res.ok || !role || role === "supplier") {
        setState("denied");
        return;
      }
      const allowed = normalizeAdminPermissions(role, Array.isArray(body.user?.permissions) ? body.user!.permissions! : []).filter((f) => STORE.includes(f));
      if (allowed.length === 0) {
        setState("denied");
        return;
      }
      setMe({ name: body.user?.name || "فريق المتجر", allowed });
      setState("ok");
    })();
  }, []);

  // Live picture, every 10 seconds.
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/storefitzone/overview${area ? `?area=${encodeURIComponent(area)}` : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as Overview);
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, [area]);
  useEffect(() => {
    if (state !== "ok") return;
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => void load(), 10_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [state, load]);

  useEffect(() => {
    const first = setTimeout(() => setNow(new Date()), 0);
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  // Alerts' toast opens the tasks.
  useEffect(() => {
    const go = () => setSection("tasks");
    window.addEventListener("fitzone-admin-navigate", go);
    return () => window.removeEventListener("fitzone-admin-navigate", go);
  }, []);

  const allowedTabs = useCallback(
    (s: SectionDef) => s.tabs.filter((t) => t.feature === "*" || t.feature.split("|").some((f) => me?.allowed.includes(f))),
    [me],
  );
  const sections = useMemo(() => SECTIONS.filter((s) => s.key === "home" || allowedTabs(s).length > 0), [allowedTabs]);
  const open = (key: string, sub?: string) => {
    setSection(key);
    if (sub) setTab((t) => ({ ...t, [key]: sub }));
    window.scrollTo({ top: 0 });
  };

  if (state === "loading") return <div className="sfz grid place-items-center text-[var(--sfz-muted)]">جاري التحميل...</div>;
  if (state === "denied")
    return (
      <div className="sfz grid place-items-center p-6 text-center">
        <div className="sfz-glass max-w-md p-8">
          <div className="text-xl font-black">مفيش صلاحية</div>
          <p className="mt-2 text-sm text-[var(--sfz-muted)]">الصفحة دي لفريق تشغيل المتجر. اطلب من الإدارة تديك صلاحية على جزء من المتجر.</p>
          <a href="/admin" className="mt-5 inline-block rounded-xl bg-[var(--sfz-pink)] px-5 py-2.5 font-bold text-white">لوحة الإدارة</a>
        </div>
      </div>
    );

  const current = sections.find((s) => s.key === section) ?? sections[0];
  const tabs = allowedTabs(current);
  const activeTab = tabs.find((t) => t.key === tab[current.key]) ?? tabs[0];
  const dateLabel = now ? new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Cairo" }).format(now) : "";
  const timeLabel = now ? new Intl.DateTimeFormat("ar-EG", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Cairo" }).format(now) : "";

  return (
    <div className="sfz flex min-h-screen" dir="rtl">
      {/* Right rail */}
      <aside className="sticky top-0 hidden h-screen w-[92px] shrink-0 flex-col items-center gap-1.5 border-l border-[var(--sfz-line)] bg-[rgba(13,4,18,0.65)] px-2 py-4 backdrop-blur-xl md:flex">
        <div className="mb-3 text-center leading-none" dir="ltr">
          <span className="text-lg font-black text-red-500">FIT</span>
          <span className="text-lg font-black text-pink-300">ZONE</span>
          <div className="mt-1 text-[10px] font-bold tracking-widest text-[var(--sfz-muted)]">STORE</div>
        </div>
        <nav className="sfz-scroll flex w-full flex-1 flex-col gap-1.5 overflow-y-auto">
          {sections.map((s) => (
            <button key={s.key} type="button" onClick={() => open(s.key)} className={`sfz-rail-btn ${current.key === s.key ? "is-on" : ""}`} title={s.label}>
              <span className="relative">
                <s.Icon size={22} />
                {s.key === "tasks" && (data?.alerts.open ?? 0) > 0 ? <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] text-white">{data!.alerts.open}</span> : null}
              </span>
              {s.short}
            </button>
          ))}
        </nav>
        <a href="/admin" className="sfz-rail-btn mt-2" title="لوحة الإدارة الكاملة"><LayoutDashboard size={20} />الإدارة</a>
      </aside>

      <div className="min-w-0 flex-1 px-3 pb-24 pt-4 md:px-5 md:pb-6">
        {/* Top bar */}
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black md:text-[28px]">لوحة تشغيل المتجر</h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-[var(--sfz-muted)]"><MapPin size={14} className="text-[var(--sfz-pink-2)]" /> إدارة الطلبات والمحلات والمناديب لحظة بلحظة</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="sfz-chip"><CalendarDays size={16} className="text-[var(--sfz-pink-2)]" />{dateLabel}</span>
            <span className="sfz-chip"><Clock3 size={16} className="text-[var(--sfz-pink-2)]" />{timeLabel}</span>
            {data && data.areas.length > 0 ? (
              <label className="sfz-chip">
                <MapPin size={16} className="text-[var(--sfz-pink-2)]" />
                المنطقة:
                <select value={area} onChange={(e) => setArea(e.target.value)} className="bg-transparent font-bold outline-none">
                  <option value="" className="bg-[#1a0820]">كل المناطق</option>
                  {data.areas.map((a) => <option key={a} value={a} className="bg-[#1a0820]">{a}</option>)}
                </select>
              </label>
            ) : null}
            <span className="sfz-chip"><span className={`h-2.5 w-2.5 rounded-full ${online ? "bg-emerald-400 shadow-[0_0_10px_#34d399]" : "bg-red-500"}`} />{online ? "النظام متصل" : "انقطع الاتصال"}</span>
            <StoreLiveAlerts canAnswer={Boolean(me?.allowed.some((f) => f === "orders" || f === "store-ops-shops"))} />
            <button type="button" onClick={() => open("tasks")} className="sfz-chip relative" title="التنبيهات">
              <Bell size={18} />
              {(data?.alerts.open ?? 0) > 0 ? <span className="absolute -left-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-500 px-1 text-[11px] text-white">{data!.alerts.open}</span> : null}
            </button>
            <span className="sfz-chip"><span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--sfz-pink)] text-sm font-black">{me?.name.charAt(0)}</span>{me?.name}</span>
          </div>
        </header>

        {current.key === "home" ? (
          <HomeView data={data} cards={cards} setCards={setCards} fitKey={fitKey} setFitKey={setFitKey} open={open} canMoney={Boolean(me?.allowed.includes("store-ops-finance"))} canCall={Boolean(me?.allowed.some((f) => f === "orders" || f === "store-ops-shops"))} />
        ) : (
          <section>
            <div className="sfz-glass mb-4 p-4" style={{ borderColor: `${current.color}55` }}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="h-3 w-3 rounded-full" style={{ background: current.color, boxShadow: `0 0 12px ${current.color}` }} />
                <b className="text-lg">{current.label}</b>
                <span className="text-xs text-[var(--sfz-muted)]">· {current.who}</span>
              </div>
              {tabs.length > 1 ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {tabs.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setTab((m) => ({ ...m, [current.key]: t.key }))}
                      className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-bold transition"
                      style={activeTab?.key === t.key ? { background: current.color, color: "#fff", boxShadow: `0 8px 24px ${current.color}55` } : { background: "rgba(0,0,0,0.25)", color: "#f5d9e6" }}
                    >
                      <t.Icon size={16} /> {t.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="sfz-admin admin-theme">
              {activeTab?.C ? <activeTab.C key={activeTab.key} /> : <StoreTasks allowed={me?.allowed ?? []} openTab={(k) => jumpFromTask(k, open)} />}
            </div>
          </section>
        )}
      </div>

      {/* Mobile bottom bar */}
      <nav className="sfz-scroll fixed inset-x-0 bottom-0 z-40 flex gap-1 overflow-x-auto border-t border-[var(--sfz-line)] bg-[rgba(13,4,18,0.92)] px-2 py-2 backdrop-blur-xl md:hidden">
        {sections.map((s) => (
          <button key={s.key} type="button" onClick={() => open(s.key)} className={`sfz-rail-btn min-w-[72px] ${current.key === s.key ? "is-on" : ""}`}>
            <s.Icon size={20} />
            {s.short}
          </button>
        ))}
      </nav>
      <StoreOpsAlert />
    </div>
  );
}

/** Tasks' "open" buttons use the admin tab names: send them to the matching section here. */
function jumpFromTask(k: string, open: (section: string, tab?: string) => void) {
  const map: Record<string, [string, string?]> = {
    confirm: ["orders", "confirm"],
    dispatch: ["couriers", "dispatch"],
    orders: ["shops", "shop-orders"],
    returns: ["returns", "returns"],
    refunds: ["returns", "refunds"],
    cod: ["money", "cod"],
  };
  const [s, t] = map[k] ?? ["home"];
  open(s, t);
}

function Kpi({ tone, title, value, sub, Icon }: { tone: string; title: string; value: string; sub?: string; Icon: ComponentType<{ size?: number; className?: string }> }) {
  return (
    <div className={`sfz-kpi sfz-kpi-${tone}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[15px] font-bold">{title}</div>
          <div className="mt-1 text-3xl font-black">{value}</div>
          {sub ? <div className="mt-0.5 text-xs text-[var(--sfz-muted)]">{sub}</div> : null}
        </div>
        <Icon size={30} className="sfz-kpi-icon shrink-0" />
      </div>
    </div>
  );
}

function HomeView({
  data,
  cards,
  setCards,
  fitKey,
  setFitKey,
  open,
  canMoney,
  canCall,
}: {
  data: Overview | null;
  cards: boolean;
  setCards: (v: boolean) => void;
  fitKey: number;
  setFitKey: (n: number) => void;
  open: (s: string, t?: string) => void;
  canMoney: boolean;
  canCall: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  // Light map (original colors) or night map; remembered on this device.
  const [light, setLight] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setLight(localStorage.getItem("sfz-map-light") === "1");
      } catch {}
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const toggleLight = () => {
    const next = !light;
    setLight(next);
    try {
      localStorage.setItem("sfz-map-light", next ? "1" : "0");
    } catch {}
  };
  const courier = picked ? data?.couriers.find((c) => c.id === picked) ?? null : null;
  const s = data?.summary;
  const pct = (n: number) => (s && s.couriers ? `${Math.round((n / s.couriers) * 100)}% من الإجمالي` : "");
  const ring = s?.activity ?? 0;
  const queues = data
    ? [
        { n: data.queues.confirm, label: "طلبات مستنية تأكيد بالتليفون", go: () => open("orders", "confirm"), color: "#a78bfa" },
        { n: data.queues.shopNew, label: "طلبات مستنية رد المحل", go: () => open("shops", "shop-orders"), color: "#f59e0b" },
        { n: data.queues.shopRejected, label: "المحل رفضها — محتاجة قرار", go: () => open("shops", "shop-orders"), color: "#ef4444" },
        { n: data.queues.noCourier, label: "جاهزة ومفيش مندوب خدها", go: () => open("couriers", "dispatch"), color: "#3b82f6" },
      ].filter((q) => q.n > 0)
    : [];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
        {/* Operating summary (right) */}
        <div className="sfz-glass space-y-3 p-4">
          <div>
            <div className="text-xl font-black">الملخص التشغيلي</div>
            <div className="text-sm text-[var(--sfz-muted)]">حالة المناديب والطلبات دلوقتي</div>
          </div>
          <Kpi tone="violet" title="إجمالي المناديب" value={num(s?.couriers ?? 0)} Icon={Users} />
          <Kpi tone="green" title="المناديب النشطين" value={num(s?.online ?? 0)} sub={pct(s?.online ?? 0)} Icon={Radio} />
          <Kpi tone="amber" title="مناديب معاهم طلبات" value={num(s?.withOrders ?? 0)} sub={pct(s?.withOrders ?? 0)} Icon={Package} />
          <Kpi tone="blue" title="مناديب في الانتظار" value={num(s?.waiting ?? 0)} sub="جاهزين ياخدوا طلبات" Icon={PauseCircle} />
          <Kpi tone="rose" title="توصيل شغال دلوقتي" value={num(s?.delivering ?? 0)} sub="في الطريق للعميلات" Icon={MapPin} />
          <div className="sfz-kpi flex items-center gap-4">
            <div
              className="grid h-24 w-24 shrink-0 place-items-center rounded-full"
              style={{ background: `conic-gradient(#22c55e ${ring * 3.6}deg, rgba(255,255,255,0.08) 0deg)` }}
            >
              <div className="grid h-[76px] w-[76px] place-items-center rounded-full bg-[#1a0820] text-xl font-black">{num(ring)}%</div>
            </div>
            <div>
              <div className="text-lg font-black">معدل النشاط</div>
              <div className="text-xs text-[var(--sfz-muted)]">نسبة المناديب الأونلاين من الإجمالي</div>
            </div>
          </div>
        </div>

        {/* Live map */}
        <div className="sfz-glass relative min-h-[560px] p-1.5">
          <LiveMap data={data} showCards={cards} fitKey={fitKey} onSelect={setPicked} light={light} />
          {courier && <CourierPanel c={courier} canCall={canCall} onClose={() => setPicked(null)} openDispatch={() => open("couriers", "dispatch")} />}
          <div className="pointer-events-none absolute inset-x-4 top-4 z-[500] flex justify-start gap-2">
            <button type="button" onClick={() => setFitKey(fitKey + 1)} className="sfz-chip pointer-events-auto"><Expand size={16} /> كل المناديب</button>
            <button type="button" onClick={() => setCards(!cards)} className="sfz-chip pointer-events-auto"><Layers size={16} /> {cards ? "إخفاء البطاقات" : "إظهار البطاقات"}</button>
            <button type="button" onClick={toggleLight} className="sfz-chip pointer-events-auto">{light ? <Moon size={16} /> : <Sun size={16} />} {light ? "خريطة ليلية" : "خريطة فاتحة"}</button>
          </div>
          {/* Legend */}
          <div className="absolute bottom-4 left-4 z-[500] w-[280px] rounded-2xl border border-[var(--sfz-line)] bg-[rgba(13,4,18,0.85)] p-3 backdrop-blur-xl">
            <div className="mb-2 text-center text-sm font-black">دليل الحالات (حالة المناديب)</div>
            {(Object.keys(STATE) as Array<keyof typeof STATE>).map((k) => (
              <div key={k} className="flex items-center gap-2 py-0.5 text-xs">
                <span className="sfz-legend-bike shrink-0" style={{ filter: `drop-shadow(0 0 4px ${STATE[k].color})` }} dangerouslySetInnerHTML={{ __html: scooterSvg(STATE[k].color, { pin: false }) }} />
                <b>{STATE[k].label}</b>
                <span className="text-[var(--sfz-muted)]">({STATE[k].hint})</span>
              </div>
            ))}
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 border-t border-[var(--sfz-line)] pt-1.5 text-[11px] text-[var(--sfz-muted)]">
              <span>🏋️ الجيم</span><span>🏬 محل</span><span>📍 موقع التسليم</span><span><span className="inline-block h-2 w-2 rounded-full bg-[#a78bfa]" /> مستني مندوب</span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom bar: live updates */}
      <div className="sfz-glass grid gap-3 p-4 lg:grid-cols-[1fr_repeat(5,minmax(0,1fr))]">
        <div className="flex items-center gap-3">
          <Clock3 size={28} className="text-[var(--sfz-pink-2)]" />
          <div>
            <div className="text-lg font-black">آخر التحديثات اللحظية</div>
            <div className="text-xs text-[var(--sfz-muted)]">طلبات المتجر النهارده</div>
          </div>
        </div>
        {[
          { label: "طلبات اتعملت النهارده", v: data?.today.total ?? 0, Icon: Layers, c: "#c4b5fd", go: () => open("orders", "all") },
          { label: "اتسلّمت النهارده", v: data?.today.delivered ?? 0, Icon: CheckCircle2, c: "#4ade80", go: () => open("orders", "all") },
          { label: "بتتجهز دلوقتي", v: data?.today.preparing ?? 0, Icon: Package, c: "#60a5fa", go: () => open("shops", "shop-orders") },
          { label: "في الطريق دلوقتي", v: data?.today.inTransit ?? 0, Icon: MapPin, c: "#ff7ab8", go: () => open("couriers", "dispatch") },
          { label: "متأخرة دلوقتي", v: data?.today.late ?? 0, Icon: AlertCircle, c: "#f87171", go: () => open("tasks") },
        ].map((x) => (
          <button key={x.label} type="button" onClick={x.go} className="sfz-kpi text-start transition hover:brightness-125">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">{x.label}</span>
              <x.Icon size={22} className="shrink-0" />
            </div>
            <div className="mt-1 text-3xl font-black" style={{ color: x.c }}>{num(x.v)}</div>
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="sfz-glass p-4">
          <div className="mb-3 flex items-center gap-2 text-lg font-black"><ListChecks size={20} className="text-[var(--sfz-pink-2)]" /> شغلك دلوقتي</div>
          {data && queues.length === 0 ? <div className="text-sm text-emerald-300">مفيش حاجة مستنياك. 👌</div> : null}
          <div className="space-y-2">
            {queues.map((q) => (
              <button key={q.label} type="button" onClick={q.go} className="flex w-full items-center justify-between gap-3 rounded-xl bg-black/25 p-3 text-start hover:bg-black/40">
                <span className="text-sm font-bold">{q.label}</span>
                <span className="rounded-full px-3 py-0.5 text-sm font-black text-white" style={{ background: q.color }}>{num(q.n)}</span>
              </button>
            ))}
            <button type="button" onClick={() => open("tasks")} className="w-full rounded-xl border border-[var(--sfz-line)] p-2.5 text-sm font-bold text-[var(--sfz-pink-2)] hover:bg-black/20">
              كل المهام والتنبيهات ({num(data?.alerts.open ?? 0)})
            </button>
          </div>
        </div>

        <div className="sfz-glass p-4 lg:col-span-1">
          <div className="mb-3 flex items-center gap-2 text-lg font-black"><Clock3 size={20} className="text-[var(--sfz-pink-2)]" /> آخر الأحداث</div>
          <div className="sfz-scroll max-h-[300px] space-y-2 overflow-y-auto pl-1">
            {data?.events.map((e) => (
              <div key={e.id} className="rounded-xl bg-black/25 p-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <b className="font-mono text-xs text-[var(--sfz-pink-2)]">#{e.ref}</b>
                  <span className="text-[11px] text-[var(--sfz-muted)]">{new Intl.DateTimeFormat("ar-EG", { hour: "numeric", minute: "2-digit", hour12: true, day: "numeric", month: "short", timeZone: "Africa/Cairo" }).format(new Date(e.at))}</span>
                </div>
                <div className="mt-0.5 text-[13px] text-[#f5d9e6]">{e.text === e.status ? STATUS_AR[e.status] ?? e.status : e.text}</div>
              </div>
            ))}
            {data && data.events.length === 0 ? <div className="text-sm text-[var(--sfz-muted)]">لسه مفيش أحداث.</div> : null}
          </div>
        </div>

        {canMoney && data?.month ? (
        <div className="sfz-glass p-4">
          <div className="mb-3 flex items-center gap-2 text-lg font-black"><Wallet size={20} className="text-emerald-300" /> مبيعات المتجر المحصّلة الشهر ده</div>
          <div className="text-xs text-[var(--sfz-muted)]">الفلوس اللي دخلت فعلاً — نفس أرقام لوحة الإدارة والحسابات.</div>
          <div className="mt-2 text-3xl font-black text-emerald-300">{money(data.month.total)}</div>
          <div className="mt-1 flex justify-between text-xs"><span className="text-[var(--sfz-muted)]">صافي الإيراد بعد الإلغاءات والمرتجعات</span><b className="text-emerald-300">{money(data.month.netSales)}</b></div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-black/25 p-3"><div className="text-xs text-[var(--sfz-muted)]">مبيعات نقدية محصّلة</div><div className="mt-1 text-lg font-black text-amber-300">{money(data.month.cash)}</div></div>
            <div className="rounded-xl bg-black/25 p-3"><div className="text-xs text-[var(--sfz-muted)]">أونلاين (Paymob)</div><div className="mt-1 text-lg font-black text-sky-300">{money(data.month.online)}</div></div>
          </div>
          <div className="mt-2 flex items-center justify-between rounded-xl border border-dashed border-[var(--sfz-line)] p-3">
            <div>
              <div className="text-xs text-[var(--sfz-muted)]">مبيعات نقدية غير محصّلة</div>
              <div className="text-[11px] text-[var(--sfz-muted)]">{num(data.month.uncollectedOrders)} طلب اتأكد الشهر ده ولسه ماتحصّلش — مش داخلة في الإيراد</div>
            </div>
            <div className="text-lg font-black">{money(data.month.uncollectedCash)}</div>
          </div>
          {/* Where the cash-on-delivery money is right now */}
          <div className="mt-3 space-y-1.5 rounded-xl border border-[var(--sfz-line)] bg-black/20 p-3 text-xs">
            <div className="font-black">اتحصّلت ولسه ماتورّدتش للجيم (دلوقتي)</div>
            <div className="flex justify-between"><span className="text-[var(--sfz-muted)]">مع المناديب وشركات الشحن ({num(data.month.cod.withCouriersOrders)} طلب)</span><b className="text-amber-300">{money(data.month.cod.withCouriers)}</b></div>
          </div>
          <button type="button" onClick={() => open("money", "profit")} className="mt-3 w-full rounded-xl bg-emerald-600/20 p-2.5 text-sm font-bold text-emerald-200 hover:bg-emerald-600/30">افتح الربحية والتقارير</button>
        </div>
        ) : null}
      </div>
    </div>
  );
}

const AGO = (iso: string | null) => {
  if (!iso) return "مفيش";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "دلوقتي";
  if (m < 60) return `من ${num(m)} د`;
  const h = Math.round(m / 60);
  return h < 48 ? `من ${num(h)} س` : `من ${num(Math.round(h / 24))} يوم`;
};

/** The panel that opens when you click a courier on the map: who he is, his orders, and calling him. */
function CourierPanel({ c, canCall, onClose, openDispatch }: { c: Overview["couriers"][number]; canCall: boolean; onClose: () => void; openDispatch: () => void }) {
  const st = STATE[c.state];
  const k = c.cash;
  const holding = k.cashInHand + k.carrying;
  const overLimit = k.limit > 0 && holding > k.limit;
  return (
    <div className="absolute left-16 top-4 z-[600] w-[330px] max-w-[calc(100%-2rem)] overflow-hidden rounded-2xl border bg-[rgba(18,5,24,0.94)] shadow-[0_20px_60px_rgba(0,0,0,0.5)] backdrop-blur-xl" style={{ borderColor: `${st.color}88` }}>
      <div className="flex items-center gap-3 p-3" style={{ background: `linear-gradient(135deg, ${st.color}, ${st.color}99)` }}>
        <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-white/90 bg-black/20 text-lg font-black">
          {c.photoUrl ? <img src={c.photoUrl} alt="" className="h-full w-full object-cover" /> : c.name.trim().charAt(0) || "؟"}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-black">{c.name}</div>
          <div className="text-xs font-bold opacity-90">{st.label}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-8 w-8 place-items-center rounded-full bg-black/25 text-lg">×</button>
      </div>

      <div className="space-y-3 p-3">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-white/5 p-2"><div className="text-[var(--sfz-muted)]">التطبيق</div><b className={c.online ? "text-emerald-300" : "text-zinc-300"}>{c.online ? "متصل" : "غير متصل"}</b></div>
          <div className="rounded-xl bg-white/5 p-2"><div className="text-[var(--sfz-muted)]">آخر ظهور</div><b>{AGO(c.lastSeenAt)}</b></div>
          <div className="col-span-2 rounded-xl bg-white/5 p-2"><div className="text-[var(--sfz-muted)]">الطلبات المفتوحة معاه</div><b>{num(k.openOrders)}</b></div>
        </div>

        {/* Cash: same numbers as his wallet in the courier app */}
        <div className={`space-y-1 rounded-xl border p-2.5 text-xs ${overLimit ? "border-red-400/50 bg-red-950/30" : "border-[var(--sfz-line)] bg-white/5"}`}>
          <div className="mb-1 font-black">💵 الكاش مع المندوب</div>
          <div className="flex justify-between"><span className="text-[var(--sfz-muted)]">حصّله من طلبات اتسلّمت ولسه ماورّدهوش</span><b>{money(k.cashInHand)}</b></div>
          <div className="flex justify-between"><span className="text-[var(--sfz-muted)]">مستحقاته من التوصيل (بيخصمها)</span><b>− {money(k.feesOnCash)}</b></div>
          <div className="flex justify-between border-t border-[var(--sfz-line)] pt-1"><span className="font-bold">المطلوب يورّده دلوقتي</span><b className="text-emerald-300">{money(k.toHandOver)}</b></div>
          <div className="flex justify-between pt-1"><span className="text-[var(--sfz-muted)]">هيحصّله من طلبات استلمها</span><b>{money(k.carryingNow)}</b></div>
          {k.limit > 0 && (
            <div className={`flex justify-between ${overLimit ? "text-red-200" : ""}`}>
              <span className="text-[var(--sfz-muted)]">معاه + المكلف بيه / الحد</span>
              <b>{money(holding)} / {money(k.limit)}</b>
            </div>
          )}
        </div>

        {c.orders.length > 0 && (
          <div className="max-h-36 space-y-1.5 overflow-y-auto">
            {c.orders.map((o) => (
              <div key={o.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--sfz-line)] px-2.5 py-1.5 text-xs">
                <span className="font-mono font-bold">#{o.ref}</span>
                <span className="truncate text-[var(--sfz-muted)]">{o.customer.name}</span>
                <span className={o.pickedUp ? "text-pink-200" : "text-sky-200"}>{o.pickedUp ? "معاه" : "لسه هيستلم"}</span>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {c.active && canCall ? (
            <CourierCallButton
              courierId={c.id}
              name={c.name}
              label="اتصال على التطبيق"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-emerald-500 to-emerald-700 py-3 text-sm font-black text-white shadow-[0_10px_30px_rgba(16,185,129,0.3)] disabled:opacity-40"
            />
          ) : (
            <div className="rounded-xl bg-white/5 px-3 py-2 text-center text-xs text-[var(--sfz-muted)]">
              {!c.active ? "ده حساب شركة شحن، مفيش تطبيق نتصل عليه." : "مكالمة المندوب محتاجة صلاحية الطلبات أو المحلات والمناديب."}
            </div>
          )}
          {!c.online && c.active && canCall && <p className="text-center text-[11px] text-[var(--sfz-muted)]">التطبيق مقفول دلوقتي، هيوصله إشعار المكالمة على موبايله.</p>}
          <div className="flex gap-2">
            {c.phone && (
              <a href={`tel:${c.phone}`} className="sfz-chip flex-1 justify-center py-2 text-xs" dir="ltr">📱 {c.phone}</a>
            )}
            <button type="button" onClick={openDispatch} className="sfz-chip flex-1 justify-center py-2 text-xs">توزيع الطلبات</button>
          </div>
        </div>
      </div>
    </div>
  );
}
