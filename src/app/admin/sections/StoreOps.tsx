"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { matchesSearch } from "@/lib/search-match";
import { normalizeAdminPermissions } from "@/lib/admin-permissions";
import {
  BadgeCheck,
  Banknote,
  ChartNoAxesCombined,
  ClipboardList,
  KeyRound,
  PackageSearch,
  Receipt,
  RotateCcw,
  Store,
  Truck,
  PhoneCall,
  Bike,
  IdCard,
  ListChecks,
  HandCoins,
  UtensilsCrossed,
} from "lucide-react";
import { CodConfirmations, CourierDispatch, Couriers } from "./StoreCouriers";
import { CancelledRefunds, StoreTasks } from "./StoreOpsTasks";
import Products from "./Products";
import RestaurantsAdmin from "./RestaurantsAdmin";

/**
 * Store operations: the whole store cycle in one place —
 * shop orders, shops & portal logins, product approvals, cash on delivery, courier statements,
 * shop statements, returns & refunds, and real profit.
 */

const money = (n: number | null | undefined) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(Number(n ?? 0))} ج.م`;
const day = (at: string | null | undefined) => (at ? new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short", year: "numeric" }).format(new Date(at)) : "—");
const isoDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "حصل خطأ");
  return data as T;
}

const card = "rounded-2xl border border-gray-800 bg-gray-950 p-4";
const input = "rounded-xl border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white placeholder:text-gray-500 focus:border-pink-500 focus:outline-none";
const btn = "rounded-xl px-3 py-2 text-sm font-bold disabled:opacity-50";

function ErrorBox({ error }: { error: string | null }) {
  return error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null;
}

function useLoader<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await api<T>(url));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [url]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, setError, load };
}

// ── 1. Shop orders ─────────────────────────────────────────────────────────────
const F_STATUS: Record<string, { label: string; cls: string }> = {
  new: { label: "جديد عند المحل", cls: "bg-pink-500/20 text-pink-200" },
  accepted: { label: "المحل أكّد", cls: "bg-sky-500/15 text-sky-200" },
  rejected: { label: "المحل رفض", cls: "bg-red-500/20 text-red-200" },
  ready: { label: "جاهز", cls: "bg-emerald-500/15 text-emerald-200" },
  handed_over: { label: "اتسلّم للشحن", cls: "bg-violet-500/15 text-violet-200" },
  delivered: { label: "وصل", cls: "bg-emerald-600/20 text-emerald-200" },
  cancelled: { label: "ملغي", cls: "bg-gray-700 text-gray-300" },
  returned: { label: "مرتجع", cls: "bg-amber-500/15 text-amber-200" },
};

type Fulfillment = {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  status: string;
  mode: string;
  supplierTotal: number;
  salesTotal: number;
  rejectReason: string | null;
  createdAt: string;
  supplier: { id: string; name: string };
  delivery: { recipientName: string | null; recipientPhone: string | null; governorate: string | null; address: string | null; collectOnDelivery: number; courier: string | null; trackingNumber: string | null };
  lines: Array<{ id: string; name: string; quantity: number; size: string | null; color: string | null }>;
};

export function ShopOrders() {
  const [status, setStatus] = useState("");
  const { data, error, setError, load } = useLoader<{ fulfillments: Fulfillment[] }>(`/api/admin/store-ops/fulfillments${status ? `?status=${status}` : ""}`);
  const act = async (id: string, action: string) => {
    try {
      await api("/api/admin/store-ops/fulfillments", { method: "PATCH", body: JSON.stringify({ id, action }) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const minutes = (at: string) => Math.round((Date.now() - new Date(at).getTime()) / 60000);
  const cancelOrder = async (orderId: string) => {
    try {
      await api("/api/admin/orders", { method: "PATCH", body: JSON.stringify({ id: orderId, status: "cancelled" }) });
      await load();
    } catch (e) {
      setError(e instanceof Error && e.message === "Forbidden" ? "إلغاء الطلب محتاج صلاحية «الطلبات». كلّم موظف الطلبات." : e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {[["", "المفتوحة"], ["new", "مستنية المحل"], ["rejected", "مرفوضة"], ["ready", "جاهزة"], ["delivered", "وصلت"], ["cancelled", "ملغية"]].map(([key, label]) => (
          <button key={key} type="button" onClick={() => setStatus(key)} className={`${btn} ${status === key ? "bg-pink-600 text-white" : "bg-gray-800 text-gray-300"}`}>{label}</button>
        ))}
      </div>
      <ErrorBox error={error} />
      {data?.fulfillments.length === 0 ? <div className={card + " text-sm text-gray-400"}>مفيش طلبات محلات هنا.</div> : null}
      {data?.fulfillments.map((f) => (
        <div key={f.id} className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <b className="font-mono text-white">{f.orderNumber}</b>
              <span className="text-sm text-gray-300">{f.supplier.name}</span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${F_STATUS[f.status]?.cls}`}>{F_STATUS[f.status]?.label ?? f.status}</span>
              <span className="rounded-full bg-gray-800 px-2.5 py-1 text-xs text-gray-300">{f.mode === "ship_direct" ? "المحل بيشحن" : f.mode === "courier_pickup" ? "مندوبنا يستلم من المحل" : "عن طريق النادي"}</span>
              {f.status === "new" && minutes(f.createdAt) > 30 ? <span className="rounded-full bg-amber-500/20 px-2.5 py-1 text-xs font-bold text-amber-200">متأخر {minutes(f.createdAt)} دقيقة</span> : null}
            </div>
            <div className="text-sm text-gray-300">بيع {money(f.salesTotal)} · للمحل <b className="text-emerald-300">{money(f.supplierTotal)}</b></div>
          </div>
          <div className="mt-2 text-sm text-gray-300">{f.lines.map((l) => `${l.name}${l.size ? ` (${l.size})` : ""} × ${l.quantity}`).join(" · ")}</div>
          <div className="mt-1 text-xs text-gray-500">
            {f.delivery.recipientName} · <span dir="ltr">{f.delivery.recipientPhone}</span> · {f.delivery.governorate} {f.delivery.collectOnDelivery > 0 ? `· تحصيل ${money(f.delivery.collectOnDelivery)}` : "· مدفوع"}
          </div>
          {f.rejectReason ? <div className="mt-2 rounded-xl bg-red-500/10 p-2 text-sm text-red-200">سبب الرفض: {f.rejectReason}</div> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {["new", "rejected"].includes(f.status) ? <button type="button" className={`${btn} bg-emerald-600/20 text-emerald-200`} onClick={() => void act(f.id, "accept")}>أكّد نيابة عن المحل</button> : null}
            {["new", "accepted"].includes(f.status) ? <button type="button" className={`${btn} bg-sky-600/20 text-sky-200`} onClick={() => void act(f.id, "ready")}>جاهز</button> : null}
            {["accepted", "ready"].includes(f.status) ? <button type="button" className={`${btn} bg-violet-600/20 text-violet-200`} onClick={() => void act(f.id, "handed_over")}>اتسلّم للشحن</button> : null}
            {["rejected", "cancelled"].includes(f.status) ? <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => void act(f.id, "reopen")}>ابعته للمحل تاني</button> : null}
            {f.status === "rejected" && !["cancelled", "delivered", "returned"].includes(f.orderStatus) ? (
              <button type="button" className={`${btn} bg-red-600 text-white`} onClick={() => { if (confirm("إلغاء الطلب كله؟ العميلة هيوصلها إشعار، المندوب هيتبلّغ، ولو كانت دافعة هيظهر في «استرداد الملغي».")) void cancelOrder(f.orderId); }}>الغي الطلب كله وبلّغ العميلة</button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── 2. Shops & portal logins ───────────────────────────────────────────────────
type Shop = {
  consignment?: { openLots: number; units: number; reservedUnits: number; doubleOrders: Array<{ orderId: string; orderNumber: string; consignment: number; statement: number }> } | null;
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  pickupAddress: string | null;
  pickupLat?: number | null;
  pickupLng?: number | null;
  fulfillmentMode: string;
  settlementMode: string;
  commissionRate: number | null;
  commissionType: string | null;
  portalEnabled: boolean;
  portalCanAddProducts: boolean;
  portalCanEditPrices: boolean;
  portalCanEditSellingPrices?: boolean;
  portalCanEditStock?: boolean;
  productsWithoutSupplyPrice?: number;
  portalUsers: Array<{ id: string; name: string | null; email: string | null; isActive: boolean }>;
  productCount: number;
  unsettledDue: number;
  openOrders: number;
};

function ShopSettlement({ shop, save }: { shop: Shop; save: (id: string, body: Record<string, unknown>) => Promise<void> }) {
  // Picking «commission» needs a commission first, so it opens the fields and saves them together.
  const [draftMode, setDraftMode] = useState<string | null>(null);
  const [rate, setRate] = useState(shop.commissionRate != null ? String(shop.commissionRate) : "");
  const [type, setType] = useState(shop.commissionType ?? "percentage");
  const mode = draftMode ?? shop.settlementMode;
  const pick = (next: string) => {
    if (next === shop.settlementMode) return setDraftMode(null);
    if (next === "commission" && !(Number(shop.commissionRate) > 0)) return setDraftMode("commission");
    if (!confirm(next === "commission"
      ? "تغيير حساب المحل لـ «سعر البيع ناقص عمولة»؟ الطلبات القديمة بتفضل بحسابها القديم، والجديدة بس اللي تتحسب بالعمولة."
      : "تغيير حساب المحل لـ «سعر توريد ثابت»؟ الطلبات القديمة بتفضل بحسابها القديم. اتأكد إن كل منتجات المحل ليها سعر توريد.")) return;
    setDraftMode(null);
    void save(shop.id, { settlementMode: next });
  };
  const saveCommission = () => {
    const n = Number(rate);
    if (!(n > 0)) return alert("اكتب العمولة (رقم أكبر من صفر)");
    if (type === "percentage" && n >= 100) return alert("النسبة لازم تكون أقل من 100%");
    void save(shop.id, { settlementMode: "commission", commissionRate: n, commissionType: type }).then(() => setDraftMode(null));
  };
  return (
    <>
      <label className="text-xs text-gray-400">حساب المحل
        <select className={input + " mt-1 w-full"} value={mode} onChange={(e) => pick(e.target.value)}>
          <option value="cost_price">سعر توريد ثابت لكل منتج</option>
          <option value="commission">سعر البيع ناقص عمولة</option>
        </select>
      </label>
      {mode === "commission" ? (
        <label className="text-xs text-gray-400">العمولة
          <div className="mt-1 flex flex-wrap gap-2">
            <input className={input + " w-24"} value={rate} inputMode="decimal" onChange={(e) => setRate(e.target.value)} />
            <select className={input} value={type} onChange={(e) => setType(e.target.value)}>
              <option value="percentage">%</option>
              <option value="fixed">ج.م للقطعة</option>
            </select>
            {draftMode === "commission" || rate !== String(shop.commissionRate ?? "") || type !== (shop.commissionType ?? "percentage") ? (
              <button type="button" className={`${btn} bg-pink-600 text-white`} onClick={saveCommission}>حفظ</button>
            ) : null}
            {draftMode ? <button type="button" className={`${btn} bg-gray-800 text-gray-300`} onClick={() => setDraftMode(null)}>إلغاء</button> : null}
          </div>
        </label>
      ) : null}
    </>
  );
}

/** Shop address + map spot, so our courier gets a Google Maps link straight to the shop. */
function ShopLocation({ shop, save }: { shop: Shop; save: (id: string, body: Record<string, unknown>) => Promise<void> }) {
  const [address, setAddress] = useState(shop.pickupAddress ?? "");
  const [spot, setSpot] = useState(shop.pickupLat != null && shop.pickupLng != null ? `${shop.pickupLat},${shop.pickupLng}` : "");
  const pinned = shop.pickupLat != null && shop.pickupLng != null;
  return (
    <div className="space-y-1 text-xs text-gray-400 md:col-span-3">
      <div>مكان المحل (للمندوب)</div>
      <div className="flex flex-wrap gap-2">
        <input className={input + " min-w-[220px] flex-1"} placeholder="العنوان بالتفصيل" value={address} onChange={(e) => setAddress(e.target.value)} />
        <input className={input + " min-w-[220px] flex-1"} dir="ltr" placeholder="لينك Google Maps أو lat,lng" value={spot} onChange={(e) => setSpot(e.target.value)} />
        <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => void save(shop.id, { pickupAddress: address, pickupLocation: spot })}>حفظ المكان</button>
        {pinned ? <a className={`${btn} bg-emerald-600/20 text-emerald-200`} href={`https://www.google.com/maps/search/?api=1&query=${shop.pickupLat},${shop.pickupLng}`} target="_blank" rel="noreferrer">📍 شوف على الخريطة</a> : <span className="self-center text-amber-300">لسه مالوش مكان على الخريطة</span>}
      </div>
    </div>
  );
}

export function Shops() {
  const { data, error, setError, load } = useLoader<{ shops: Shop[] }>("/api/admin/store-ops/shops");
  const [newLogin, setNewLogin] = useState<Record<string, { login: string; password: string }>>({});
  const [search, setSearch] = useState("");
  const save = async (id: string, body: Record<string, unknown>) => {
    try {
      await api("/api/admin/store-ops/shops", { method: "PATCH", body: JSON.stringify({ id, ...body }) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const createLogin = async (supplierId: string) => {
    const form = newLogin[supplierId];
    try {
      await api("/api/admin/store-ops/shops", { method: "POST", body: JSON.stringify({ supplierId, login: form?.login, password: form?.password }) });
      setNewLogin((m) => ({ ...m, [supplierId]: { login: "", password: "" } }));
      await load();
      alert("اتعمل الحساب. المحل يدخل من صفحة دخول الإدارة بنفس الاسم وكلمة المرور.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const updateLogin = async (userId: string, body: Record<string, unknown>) => {
    try {
      await api("/api/admin/store-ops/shops", { method: "PUT", body: JSON.stringify({ userId, ...body }) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const toggle = (label: string, on: boolean, onClick: () => void) => (
    <button type="button" onClick={onClick} className={`${btn} ${on ? "bg-emerald-600/20 text-emerald-200" : "bg-gray-800 text-gray-400"}`}>{on ? "✓ " : "✕ "}{label}</button>
  );
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-400">المحلات هنا هي الموردين. فعّل «بوابة المحل» عشان المحل يستلم طلبات منتجاته ويرن عنده الأوردر. المحل يدخل من صفحة دخول الإدارة بالإيميل أو اسم المستخدم.</p>
      <ErrorBox error={error} />
      {data && data.shops.length > 0 ? (
        <input className="w-full max-w-md rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔍 دوّر على محل بالاسم أو رقم التليفون" />
      ) : null}
      {data && search && !data.shops.some((s) => matchesSearch(search, [s.name, s.email], [s.phone])) ? <div className="text-sm text-gray-400">مفيش محل بالاسم أو الرقم ده.</div> : null}
      {data?.shops.filter((s) => matchesSearch(search, [s.name, s.email], [s.phone])).map((s) => (
        <div key={s.id} className={card + " space-y-3"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><Store size={18} className="text-pink-300" /><b className="text-white">{s.name}</b>{!s.isActive ? <span className="text-xs text-red-300">(موقوف)</span> : null}</div>
            <div className="text-xs text-gray-400">{s.productCount} منتج · {s.openOrders} طلب مفتوح · مستحق غير متسوّى <b className="text-emerald-300">{money(s.unsettledDue)}</b></div>
          </div>
          {s.consignment && s.consignment.units > 0 ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">
              <b>📦 {s.consignment.units} قطعة مسجّلة «أمانات» للمحل ده</b>
              {s.portalEnabled ? (
                <>
                  <div className="mt-1 text-amber-100/85">
                    المحل بيبيع من بوابته والبضاعة عنده هو، فالأمانات دي مابقتش بتتخصم ولا بتتحسب مستحق (المحل بياخد حقه من «تسويات المحلات» بس).
                    اقفلها علشان المخزون يبقى مظبوط.{s.consignment.reservedUnits > 0 ? ` (${s.consignment.reservedUnits} قطعة محجوزة لطلب قديم هتفضل لحد ما يخلص)` : ""}
                  </div>
                  <button type="button" className={`${btn} mt-2 bg-amber-500 text-gray-950`} onClick={() => {
                    if (!confirm(`هتتقفل أمانات ${s.name} على إنها «رجعت للمحل» (البضاعة عنده أصلاً). مفيش فلوس بتتحرك. متأكد؟`)) return;
                    void (async () => {
                      try {
                        const r = await api<{ closed: number; units: number; skipped: number }>("/api/admin/store-ops/shops", { method: "PATCH", body: JSON.stringify({ id: s.id, closeConsignment: true }) });
                        alert(`اتقفل ${r.closed} دفعة (${r.units} قطعة)${r.skipped ? ` — ${r.skipped} دفعة محجوزة لطلبات لسه شغالة` : ""}.`);
                        await load();
                      } catch (e) {
                        setError(e instanceof Error ? e.message : String(e));
                      }
                    })();
                  }}>اقفل أمانات المحل (البضاعة عنده)</button>
                </>
              ) : (
                <div className="mt-1 text-amber-100/85">البوابة مقفولة: البضاعة دي محسوبة عندنا في الجيم وبتتباع منها.</div>
              )}
            </div>
          ) : null}
          {s.consignment && s.consignment.doubleOrders.length > 0 ? (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-100">
              <b>⚠️ طلبات قديمة اتسجّل فيها مستحق للمحل مرتين</b>
              <div className="mt-1 text-red-100/85">مرة في حساب الأمانات ومرة في كشف الطلبات. راجعها قبل ما تدفع للمحل علشان ماتدفعش مرتين:</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {s.consignment.doubleOrders.map((d) => (
                  <span key={d.orderId} className="rounded-lg bg-black/30 px-2 py-1 font-mono text-xs">{d.orderNumber}: أمانات {money(d.consignment)} + كشف {money(d.statement)}</span>
                ))}
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {toggle("بوابة المحل", s.portalEnabled, () => void save(s.id, { portalEnabled: !s.portalEnabled }))}
            {toggle("يضيف منتجات (بموافقة)", s.portalCanAddProducts, () => void save(s.id, { portalCanAddProducts: !s.portalCanAddProducts }))}
            {toggle("يعدّل سعر التوريد", s.portalCanEditPrices, () => void save(s.id, { portalCanEditPrices: !s.portalCanEditPrices }))}
            {toggle("يعدّل سعر البيع", Boolean(s.portalCanEditSellingPrices), () => void save(s.id, { portalCanEditSellingPrices: !s.portalCanEditSellingPrices }))}
            {toggle("يعدّل الكمية المتاحة", Boolean(s.portalCanEditStock), () => void save(s.id, { portalCanEditStock: !s.portalCanEditStock }))}
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            <label className="text-xs text-gray-400">طريقة الشحن
              <select className={input + " mt-1 w-full"} value={s.fulfillmentMode} onChange={(e) => void save(s.id, { fulfillmentMode: e.target.value })}>
                <option value="via_club">المحل يسلّم للنادي، والنادي يشحن</option>
                <option value="ship_direct">المحل يشحن للعميلة على طول</option>
                <option value="courier_pickup">مندوب FitZone يستلم من المحل ويوصّل للعميلة</option>
              </select>
            </label>
            <ShopLocation key={`${s.id}-${s.pickupLat}-${s.pickupLng}-${s.pickupAddress}`} shop={s} save={save} />
            <ShopSettlement key={`${s.id}-${s.settlementMode}-${s.commissionRate}-${s.commissionType}`} shop={s} save={save} />
          </div>
          {s.settlementMode === "cost_price" && (s.productsWithoutSupplyPrice ?? 0) > 0 ? (
            <div className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              ⚠️ {s.productsWithoutSupplyPrice} منتج من منتجات المحل ده مالوش سعر توريد — طلباتهم هتتحسب للمحل بصفر. اكتب سعر التوريد من «المنتجات» أو خلّي المحل يكتبه من البوابة.
            </div>
          ) : null}
          <div className="space-y-2 rounded-xl bg-gray-900 p-3">
            <div className="flex items-center gap-2 text-xs font-bold text-gray-300"><KeyRound size={14} /> حسابات الدخول</div>
            {s.portalUsers.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-mono text-white" dir="ltr">{u.email}</span>
                <span className={u.isActive ? "text-emerald-300" : "text-red-300"}>{u.isActive ? "شغال" : "موقوف"}</span>
                <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => { const p = prompt("كلمة المرور الجديدة (8 حروف على الأقل)"); if (p) void updateLogin(u.id, { password: p }); }}>تغيير كلمة المرور</button>
                <button type="button" className={`${btn} ${u.isActive ? "bg-red-500/10 text-red-300" : "bg-emerald-600/20 text-emerald-200"}`} onClick={() => void updateLogin(u.id, { isActive: !u.isActive })}>{u.isActive ? "إيقاف" : "تشغيل"}</button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <input className={input} dir="ltr" placeholder="email أو username" value={newLogin[s.id]?.login ?? ""} onChange={(e) => setNewLogin((m) => ({ ...m, [s.id]: { login: e.target.value, password: m[s.id]?.password ?? "" } }))} />
              <input className={input} dir="ltr" type="password" autoComplete="new-password" placeholder="كلمة مرور" value={newLogin[s.id]?.password ?? ""} onChange={(e) => setNewLogin((m) => ({ ...m, [s.id]: { login: m[s.id]?.login ?? "", password: e.target.value } }))} />
              <button type="button" className={`${btn} bg-pink-600 text-white`} onClick={() => void createLogin(s.id)}>+ حساب جديد</button>
            </div>
          </div>
        </div>
      ))}
      {data?.shops.length === 0 ? <div className={card + " text-sm text-gray-400"}>ضيف المحلات الأول من قسم «الموردين».</div> : null}
    </div>
  );
}

// ── 3. Product approvals ───────────────────────────────────────────────────────
type ReviewDetails = { name: string; description: string; category: string; categoryLabel: string; sku: string; images: string[]; sizes: string[]; colors: string[] };
type PendingProduct = ReviewDetails & {
  id: string;
  kind: "new" | "edit";
  resubmitted: boolean;
  previousNote: string | null;
  current: ReviewDetails | null;
  price: number;
  costPrice: number | null;
  sentAt: string | null;
  supplier: { id: string; name: string; settlementMode: string } | null;
  missing: string[];
};
type ApprovalsData = {
  counts: { total: number; new: number; edits: number; missing: number };
  shops: Array<{ id: string; name: string; count: number }>;
  filteredCount: number;
  page: number;
  pages: number;
  products: PendingProduct[];
};

/** Old → new for a change request, only the fields the shop actually changed. */
function EditDiff({ p }: { p: PendingProduct }) {
  if (!p.current) return null;
  const c = p.current;
  const same = (x: string[], y: string[]) => x.join("|") === y.join("|");
  const rows: Array<[string, string, string]> = [];
  if (c.name !== p.name) rows.push(["الاسم", c.name, p.name]);
  if (c.category !== p.category) rows.push(["التصنيف", c.categoryLabel, p.categoryLabel]);
  if (c.description !== p.description) rows.push(["الوصف", c.description || "—", p.description || "—"]);
  if (!same(c.sizes, p.sizes)) rows.push(["المقاسات", c.sizes.join("، ") || "—", p.sizes.join("، ") || "—"]);
  if (!same(c.colors, p.colors)) rows.push(["الألوان", c.colors.join("، ") || "—", p.colors.join("، ") || "—"]);
  if (c.sku !== p.sku) rows.push(["كود المحل", c.sku || "—", p.sku || "—"]);
  const imagesChanged = !same(c.images, p.images);
  if (!rows.length && !imagesChanged) return <div className="text-xs text-gray-400">مفيش فرق عن المنشور.</div>;
  return (
    <div className="space-y-2 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 text-xs">
      <b className="text-sky-200">اللي اتغيّر (المنشور ← الجديد):</b>
      {rows.map(([k, from, to]) => (
        <div key={k} className="grid gap-1 md:grid-cols-[90px_1fr_1fr]">
          <span className="text-gray-400">{k}</span>
          <span className="whitespace-pre-line text-red-200/80 line-through decoration-red-400/50">{from}</span>
          <span className="whitespace-pre-line text-emerald-200">{to}</span>
        </div>
      ))}
      {imagesChanged ? (
        <div className="grid gap-1 md:grid-cols-[90px_1fr_1fr]">
          <span className="text-gray-400">الصور</span>
          <div className="flex flex-wrap gap-1 opacity-60">{c.images.map((u) => <img key={u} src={u} alt="" className="h-10 w-10 rounded object-cover" />)}{c.images.length ? null : "—"}</div>
          <div className="flex flex-wrap gap-1">{p.images.map((u) => <img key={u} src={u} alt="" className="h-10 w-10 rounded object-cover" />)}{p.images.length ? null : "—"}</div>
        </div>
      ) : null}
    </div>
  );
}

export function Approvals() {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [shop, setShop] = useState("");
  const [kind, setKind] = useState<"all" | "new" | "edit">("all");
  const [missing, setMissing] = useState(false);
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);
  const url = `/api/admin/store-ops/product-approvals?${new URLSearchParams({ q: search, shop, kind, missing: missing ? "1" : "", page: String(page) })}`;
  const { data, error, setError, load } = useLoader<ApprovalsData>(url);
  const [price, setPrice] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const previewHref = (p: PendingProduct) => `/?page=productDetail&previewProduct=${encodeURIComponent(p.id)}${p.kind === "edit" ? "&previewEdit=1" : ""}`;
  const decide = async (p: PendingProduct, decision: "approve" | "reject" | "approve_edit" | "reject_edit") => {
    const rejecting = decision === "reject" || decision === "reject_edit";
    const note = rejecting ? prompt(decision === "reject" ? "سبب الرفض (المحل هيشوفه)" : "سبب رفض التعديل (المحل هيشوفه، والمنتج المنشور يفضل زي ما هو)") : undefined;
    if (rejecting && !note) return;
    setBusy(p.id);
    try {
      await api("/api/admin/store-ops/product-approvals", {
        method: "PATCH",
        body: JSON.stringify({ id: p.id, decision, note, price: decision === "approve" && price[p.id] ? Number(price[p.id]) : undefined }),
      });
      if (open === p.id) setOpen(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const chip = (active: boolean) => `rounded-full px-3 py-1.5 text-xs font-bold ${active ? "bg-pink-600 text-white" : "bg-white/5 text-gray-300 hover:bg-white/10"}`;
  const c = data?.counts;
  return (
    <div className="space-y-3">
      <ErrorBox error={error} />
      {editingId ? (
        <Products
          editOnlyProductId={editingId}
          onEditorClosed={() => {
            setEditingId(null);
            void load();
          }}
        />
      ) : null}

      <div className={card + " space-y-3"}>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(kind === "all" && !missing)} onClick={() => { setKind("all"); setMissing(false); setPage(1); }}>الكل {c?.total ?? "…"}</button>
          <button type="button" className={chip(kind === "new" && !missing)} onClick={() => { setKind("new"); setMissing(false); setPage(1); }}>🆕 منتجات جديدة {c?.new ?? "…"}</button>
          <button type="button" className={chip(kind === "edit" && !missing)} onClick={() => { setKind("edit"); setMissing(false); setPage(1); }}>✏️ تعديلات على منتجات منشورة {c?.edits ?? "…"}</button>
          <button type="button" className={chip(missing)} onClick={() => { setMissing((m) => !m); setPage(1); }}>⚠️ ناقصها بيانات {c?.missing ?? "…"}</button>
        </div>
        <div className="flex flex-wrap gap-2">
          <input className={input + " min-w-[200px] flex-1"} placeholder="دوّر باسم المنتج أو المحل أو الكود" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select className={input} value={shop} onChange={(e) => { setShop(e.target.value); setPage(1); }}>
            <option value="">كل المحلات</option>
            {data?.shops.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.count})</option>)}
          </select>
        </div>
        <div className="text-xs text-gray-500">الأقدم فوق · {data ? `${data.filteredCount} منتج` : "…"}{data && data.pages > 1 ? ` · صفحة ${data.page} من ${data.pages}` : ""}</div>
      </div>

      {data?.products.length === 0 ? <div className={card + " text-sm text-gray-400"}>{c?.total ? "مفيش حاجة بالفلتر ده." : "مفيش منتجات مستنية موافقة."}</div> : null}
      <div className="overflow-hidden rounded-2xl border border-gray-800">
        {data?.products.map((p) => {
          const expanded = open === p.id;
          return (
            <div key={p.id} className={`border-b border-gray-800 bg-gray-950 last:border-b-0 ${busy === p.id ? "opacity-50" : ""}`}>
              <button type="button" onClick={() => setOpen(expanded ? null : p.id)} className="flex w-full items-center gap-3 p-3 text-right hover:bg-white/[0.03]">
                {p.images[0] ? <img src={p.images[0]} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" /> : <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-dashed border-amber-400/50 text-[10px] text-amber-200">بدون صورة</div>}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="truncate text-sm text-white">{p.name}</b>
                    {p.kind === "edit" ? <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">تعديل على منتج منشور</span> : p.resubmitted ? <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-200">رجع بعد الرفض</span> : <span className="rounded-full bg-pink-500/15 px-2 py-0.5 text-[10px] font-bold text-pink-200">جديد</span>}
                    {p.missing.length ? <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">⚠️ ناقص: {p.missing.join(" · ")}</span> : null}
                  </div>
                  <div className="truncate text-xs text-gray-400">{p.supplier?.name} · {p.categoryLabel} · {money(p.price)} · {day(p.sentAt)}</div>
                </div>
                <span className="shrink-0 text-xs text-gray-500">{expanded ? "▲" : "▼"}</span>
              </button>
              {expanded ? (
                <div className="space-y-3 border-t border-gray-800 bg-black/20 p-4 text-sm text-gray-300">
                  {p.previousNote && p.resubmitted ? <div className="rounded-xl bg-violet-500/10 px-3 py-2 text-xs text-violet-200">سبب الرفض اللي فات: {p.previousNote}</div> : null}
                  {p.kind === "edit" ? (
                    <EditDiff p={p} />
                  ) : (
                    <>
                      {p.images.length ? <div className="flex flex-wrap gap-2">{p.images.map((u) => <img key={u} src={u} alt="" className="h-24 w-24 rounded-xl object-cover" />)}</div> : null}
                      {p.description ? <p className="whitespace-pre-line text-xs">{p.description}</p> : <p className="text-xs text-gray-500">مفيش وصف.</p>}
                      <div className="text-xs">مقاسات: {p.sizes.join("، ") || "—"} · ألوان: {p.colors.join("، ") || "—"}{p.sku ? ` · كود المحل ${p.sku}` : ""}</div>
                      <div>سعر مقترح {money(p.price)} {p.costPrice !== null ? `· توريد ${money(p.costPrice)} · هامش ${money(p.price - p.costPrice)}` : "· بالعمولة"}</div>
                      {p.missing.length ? <div className="text-xs font-bold text-amber-300">⚠️ ناقص: {p.missing.join(" · ")} — كمّلها من «مراجعة وتعديل» قبل النشر</div> : null}
                    </>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={previewHref(p)} target="_blank" rel="noreferrer" className={`${btn} bg-amber-500/10 text-amber-200`}>👁 {p.kind === "edit" ? "معاينة بعد التعديل" : "معاينة في المتجر"}</a>
                    {p.kind === "new" ? (
                      <>
                        <button type="button" className={`${btn} bg-pink-600/20 text-pink-100`} onClick={() => setEditingId(p.id)}>✏️ مراجعة وتعديل كل التفاصيل</button>
                        <input className={input + " w-36"} inputMode="decimal" placeholder={`سعر البيع (${p.price})`} value={price[p.id] ?? ""} onChange={(e) => setPrice((m) => ({ ...m, [p.id]: e.target.value }))} />
                        <button type="button" disabled={busy === p.id} className={`${btn} bg-emerald-600 text-white`} onClick={() => void decide(p, "approve")}>موافقة ونشر</button>
                        <button type="button" disabled={busy === p.id} className={`${btn} bg-red-500/10 text-red-300`} onClick={() => void decide(p, "reject")}>رفض</button>
                      </>
                    ) : (
                      <>
                        <button type="button" disabled={busy === p.id} className={`${btn} bg-emerald-600 text-white`} onClick={() => void decide(p, "approve_edit")}>موافقة على التعديل</button>
                        <button type="button" disabled={busy === p.id} className={`${btn} bg-red-500/10 text-red-300`} onClick={() => void decide(p, "reject_edit")}>رفض التعديل</button>
                      </>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {data && data.pages > 1 ? (
        <div className="flex items-center justify-center gap-2">
          <button type="button" disabled={data.page <= 1} className={`${btn} bg-white/5 text-gray-200`} onClick={() => setPage(data.page - 1)}>السابق</button>
          <span className="text-xs text-gray-400">صفحة {data.page} من {data.pages}</span>
          <button type="button" disabled={data.page >= data.pages} className={`${btn} bg-white/5 text-gray-200`} onClick={() => setPage(data.page + 1)}>التالي</button>
        </div>
      ) : null}
    </div>
  );
}

// ── 4. Cash on delivery ────────────────────────────────────────────────────────
const COD: Record<string, string> = { pending: "لسه ماوصلش", collected: "مع شركة الشحن", remitted: "وصلنا", short: "ناقص", written_off: "اتشطب", cancelled: "ملغي" };

export function CashOnDelivery() {
  const [status, setStatus] = useState("collected");
  const { data, error, setError, load } = useLoader<{
    summary: Array<{ status: string; orders: number; expected: number; collected: number }>;
    orders: Array<{ id: string; orderNumber: string; total: number; status: string; codStatus: string; codCollectedAmount: number | null; deliveredAt: string | null; trackingNumber: string | null; recipientName: string | null; isClubPickup: boolean; deliveryCompany: { name: string } | null }>;
  }>(`/api/admin/store-ops/cod?status=${status}`);
  const mark = async (id: string, codStatus: string) => {
    let amount: number | undefined;
    if (codStatus === "short") {
      const v = prompt("المبلغ اللي وصل فعلًا");
      if (!v) return;
      amount = Number(v);
    }
    try {
      await api("/api/admin/store-ops/cod", { method: "PATCH", body: JSON.stringify({ id, codStatus, amount }) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const sum = (key: string) => data?.summary.find((s) => s.status === key);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(["pending", "collected", "remitted", "short"] as const).map((key) => (
          <button key={key} type="button" onClick={() => setStatus(key)} className={`${card} text-right ${status === key ? "ring-2 ring-pink-500" : ""}`}>
            <div className="text-xs text-gray-400">{COD[key]}</div>
            <div className="text-lg font-black text-white">{money(key === "remitted" || key === "short" ? sum(key)?.collected : sum(key)?.expected)}</div>
            <div className="text-xs text-gray-500">{sum(key)?.orders ?? 0} طلب</div>
          </button>
        ))}
      </div>
      <p className="text-xs text-gray-500">«مع شركة الشحن» = الطلب اتسلّم والفلوس لسه عند شركة الشحن. بتتحوّل «وصلنا» لوحدها لما تأكّد كشف شركة الشحن من التبويب اللي بعده.</p>
      <ErrorBox error={error} />
      <div className="overflow-x-auto rounded-2xl border border-gray-800">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-gray-900 text-xs text-gray-400"><tr><th className="p-3 text-right">الطلب</th><th className="p-3 text-right">العميلة</th><th className="p-3 text-right">الشحن</th><th className="p-3 text-right">المطلوب</th><th className="p-3 text-right">اتحصّل</th><th className="p-3" /></tr></thead>
          <tbody>
            {data?.orders.map((o) => (
              <tr key={o.id} className="border-t border-gray-800 text-gray-200">
                <td className="p-3 font-mono">{o.orderNumber}<div className="text-[11px] text-gray-500">{day(o.deliveredAt)}</div></td>
                <td className="p-3">{o.recipientName}</td>
                <td className="p-3">{o.isClubPickup ? "استلام من النادي" : o.deliveryCompany?.name ?? "—"}<div className="font-mono text-[11px] text-gray-500" dir="ltr">{o.trackingNumber}</div></td>
                <td className="p-3">{money(o.total)}</td>
                <td className="p-3">{o.codCollectedAmount !== null ? money(o.codCollectedAmount) : "—"}</td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-1">
                    {o.codStatus !== "remitted" ? <button type="button" className={`${btn} bg-emerald-600/20 text-emerald-200`} onClick={() => void mark(o.id, "remitted")}>وصلنا</button> : null}
                    {o.codStatus !== "short" ? <button type="button" className={`${btn} bg-amber-500/10 text-amber-200`} onClick={() => void mark(o.id, "short")}>ناقص</button> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.orders.length === 0 ? <div className="p-6 text-center text-sm text-gray-500">مفيش طلبات في الحالة دي.</div> : null}
      </div>
    </div>
  );
}

// ── 5. Courier statements ──────────────────────────────────────────────────────
type MatchedLine = { reference: string; orderNumber: string | null; collectedAmount: number; shippingFee: number; codFee: number; netAmount: number; expectedAmount: number | null; matchStatus: string };
type Remittance = { id: string; number: string; reference: string | null; statementDate: string; status: string; grossCollected: number; totalFees: number; netTransferred: number; deliveryCompany: { name: string }; lines: MatchedLine[] };
const MATCH: Record<string, { label: string; cls: string }> = {
  matched: { label: "مطابق", cls: "text-emerald-300" },
  amount_mismatch: { label: "المبلغ مختلف", cls: "text-amber-300" },
  not_found: { label: "طلب مش معروف", cls: "text-red-300" },
  duplicate: { label: "متكرر / اتحاسب قبل كده", cls: "text-red-300" },
  not_cod: { label: "الطلب مدفوع أونلاين", cls: "text-amber-300" },
};

function parseStatement(text: string) {
  return text
    .split(/\r?\n/)
    .map((row) => row.split(/\t|,|;/).map((c) => c.trim()))
    .filter((cells) => cells[0] && !/^(ref|رقم|order|الطلب)/i.test(cells[0]))
    .map((cells) => ({ reference: cells[0], collectedAmount: Number(cells[1] || 0), shippingFee: Number(cells[2] || 0), codFee: Number(cells[3] || 0) }));
}

export function CourierStatements() {
  const { data, error, setError, load } = useLoader<{ remittances: Remittance[]; companies: Array<{ id: string; name: string }> }>("/api/admin/store-ops/remittances");
  const [companyId, setCompanyId] = useState("");
  const [text, setText] = useState("");
  const [reference, setReference] = useState("");
  const [transferred, setTransferred] = useState("");
  const [preview, setPreview] = useState<{ lines: MatchedLine[]; totals: { grossCollected: number; totalFees: number; expectedNet: number } } | null>(null);
  const lines = useMemo(() => parseStatement(text), [text]);

  const run = async (action: "preview" | "create") => {
    try {
      setError(null);
      const out = await api<{ lines?: MatchedLine[]; totals?: { grossCollected: number; totalFees: number; expectedNet: number } }>("/api/admin/store-ops/remittances", {
        method: "POST",
        body: JSON.stringify({ action, deliveryCompanyId: companyId, lines, reference, netTransferred: transferred ? Number(transferred) : undefined }),
      });
      if (action === "preview") setPreview({ lines: out.lines ?? [], totals: out.totals! });
      else {
        setPreview(null);
        setText("");
        setReference("");
        setTransferred("");
        await load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const act = async (id: string, action: "confirm" | "delete") => {
    if (action === "confirm" && !confirm("تأكيد الكشف؟ الطلبات المطابقة هتتسجّل «وصلنا» والكشف هيتقفل.")) return;
    try {
      await api("/api/admin/store-ops/remittances", { method: "POST", body: JSON.stringify({ action, id }) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-4">
      <div className={card + " space-y-3"}>
        <b className="text-white">كشف جديد من شركة الشحن</b>
        <p className="text-xs text-gray-400">انسخ الجدول من ملف الإكسيل بتاع شركة الشحن والصقه هنا. كل سطر: رقم الطلب (ORD-…) أو رقم الشحنة، المبلغ المحصّل، مصاريف الشحن، رسوم التحصيل.</p>
        <div className="flex flex-wrap gap-2">
          <select className={input} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="">شركة الشحن</option>
            {data?.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input className={input} placeholder="رقم الكشف / التحويل" value={reference} onChange={(e) => setReference(e.target.value)} />
          <input className={input} inputMode="decimal" placeholder="المبلغ اللي اتحوّل فعلًا" value={transferred} onChange={(e) => setTransferred(e.target.value)} />
        </div>
        <textarea className={input + " w-full font-mono"} dir="ltr" rows={6} placeholder={"ORD-AB12CD34\t450\t35\t5\nTRK778899\t300\t35\t3"} value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} />
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!companyId || lines.length === 0} className={`${btn} bg-gray-800 text-white`} onClick={() => void run("preview")}>طابق مع الطلبات ({lines.length} سطر)</button>
          {preview ? <button type="button" className={`${btn} bg-pink-600 text-white`} onClick={() => void run("create")}>احفظ كمسودة</button> : null}
        </div>
        {preview ? (
          <div className="space-y-2">
            <div className="text-sm text-gray-300">
              إجمالي المحصّل {money(preview.totals.grossCollected)} − مصاريف {money(preview.totals.totalFees)} = المفروض يتحوّل <b className="text-white">{money(preview.totals.expectedNet)}</b>
              {transferred && Math.abs(Number(transferred) - preview.totals.expectedNet) >= 0.01 ? <span className="mr-2 font-bold text-amber-300">· الفرق {money(Number(transferred) - preview.totals.expectedNet)}</span> : null}
            </div>
            <MatchTable lines={preview.lines} />
          </div>
        ) : null}
      </div>
      <ErrorBox error={error} />
      {data?.remittances.map((r) => (
        <details key={r.id} className={card}>
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2"><b className="font-mono text-white">{r.number}</b> {r.deliveryCompany.name} {r.reference ? `· ${r.reference}` : ""} · {day(r.statementDate)}</span>
            <span className="flex items-center gap-2">
              <span className="text-gray-300">صافي {money(r.netTransferred)}</span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${r.status === "confirmed" ? "bg-emerald-500/15 text-emerald-200" : "bg-amber-500/15 text-amber-200"}`}>{r.status === "confirmed" ? "مؤكَّد" : "مسودة"}</span>
            </span>
          </summary>
          <div className="mt-3 space-y-2">
            <MatchTable lines={r.lines} />
            {r.status === "draft" ? (
              <div className="flex gap-2">
                <button type="button" className={`${btn} bg-emerald-600 text-white`} onClick={() => void act(r.id, "confirm")}>تأكيد الكشف</button>
                <button type="button" className={`${btn} bg-red-500/10 text-red-300`} onClick={() => void act(r.id, "delete")}>مسح المسودة</button>
              </div>
            ) : null}
          </div>
        </details>
      ))}
    </div>
  );
}

function MatchTable({ lines }: { lines: MatchedLine[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-800">
      <table className="w-full min-w-[620px] text-xs">
        <thead className="bg-gray-900 text-gray-400"><tr><th className="p-2 text-right">المرجع</th><th className="p-2 text-right">الطلب</th><th className="p-2 text-right">محصّل</th><th className="p-2 text-right">المفروض</th><th className="p-2 text-right">شحن + تحصيل</th><th className="p-2 text-right">النتيجة</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-t border-gray-800 text-gray-200">
              <td className="p-2 font-mono" dir="ltr">{l.reference}</td>
              <td className="p-2 font-mono">{l.orderNumber ?? "—"}</td>
              <td className="p-2">{money(l.collectedAmount)}</td>
              <td className="p-2">{l.expectedAmount === null ? "—" : money(l.expectedAmount)}</td>
              <td className="p-2">{money(l.shippingFee + l.codFee)}</td>
              <td className={`p-2 font-bold ${MATCH[l.matchStatus]?.cls}`}>{MATCH[l.matchStatus]?.label ?? l.matchStatus}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── 6. Shop statements ─────────────────────────────────────────────────────────
type Settlement = { id: string; number: string; supplier: { id: string; name: string }; periodFrom: string; periodTo: string; status: string; supplierDue: number; returnsDeduction: number; adjustments: number; netPayable: number; paidAmount: number; orders: number; paymentReference: string | null };

export function ShopStatements() {
  const { data, error, setError, load } = useLoader<{ settlements: Settlement[]; shops: Array<{ id: string; name: string; isActive?: boolean; portalEnabled?: boolean }> }>("/api/admin/store-ops/settlements");
  const [supplierId, setSupplierId] = useState("");
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(isoDay(new Date()));
  const [adjust, setAdjust] = useState("");
  const [preview, setPreview] = useState<null | { salesTotal: number; supplierDue: number; commissionTotal: number; returnsDeduction: number; netPayable: number; orders: Array<{ id: string; orderNumber: string; deliveredAt: string | null; pieces: number; returned: number; supplierAmount: number }> }>(null);

  const post = async (body: Record<string, unknown>) => api<{ preview?: typeof preview }>("/api/admin/store-ops/settlements", { method: "POST", body: JSON.stringify(body) });
  const doPreview = async () => {
    try {
      setError(null);
      setPreview((await post({ action: "preview", supplierId, from, to })).preview ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const create = async () => {
    try {
      await post({ action: "create", supplierId, from, to, adjustments: adjust ? Number(adjust) : 0 });
      setPreview(null);
      setAdjust("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const move = async (id: string, action: "issue" | "pay" | "void", s: Settlement) => {
    let amount: number | undefined;
    let reference: string | undefined;
    if (action === "pay") {
      const v = prompt("المبلغ المدفوع للمحل", String(s.netPayable));
      if (!v) return;
      amount = Number(v);
      reference = prompt("رقم التحويل أو الإيصال (اختياري)") ?? undefined;
    }
    if (action === "void" && !confirm("إلغاء الكشف؟ طلباته هترجع تتسوّى في كشف جديد.")) return;
    try {
      await post({ action, id, amount, reference });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="space-y-4">
      <div className={card + " space-y-3"}>
        <b className="text-white">كشف حساب جديد لمحل</b>
        <div className="flex flex-wrap gap-2">
          <select className={input} value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setPreview(null); }}>
            <option value="">المحل</option>
            {data?.shops?.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isActive === false ? " (موقوف)" : s.portalEnabled === false ? " (بدون بوابة)" : ""}</option>)}
          </select>
          <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} />
          <button type="button" disabled={!supplierId} className={`${btn} bg-gray-800 text-white`} onClick={() => void doPreview()}>احسب</button>
        </div>
        <p className="text-xs text-gray-500">بيتحسب كل طلب وصل للعميلة ولسه ماتسوّاش لحد آخر الفترة، ناقص القطع المرتجعة، ناقص مرتجعات اتدفعت للمحل في كشف قديم.</p>
        {preview ? (
          <div className="space-y-2 text-sm text-gray-300">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
              <div>المبيعات: <b>{money(preview.salesTotal)}</b></div>
              <div>مستحق المحل: <b>{money(preview.supplierDue)}</b></div>
              <div>عمولتنا: <b>{money(preview.commissionTotal)}</b></div>
              <div>خصم مرتجعات: <b>{money(preview.returnsDeduction)}</b></div>
              <div>الصافي: <b className="text-emerald-300">{money(preview.netPayable + (Number(adjust) || 0))}</b></div>
            </div>
            <div className="max-h-48 overflow-y-auto rounded-xl bg-gray-900 p-2 text-xs">
              {preview.orders.map((o) => <div key={o.id} className="flex justify-between py-0.5"><span className="font-mono">{o.orderNumber}</span><span>{o.pieces} قطعة{o.returned ? ` (رجع ${o.returned})` : ""}</span><span>{money(o.supplierAmount)}</span></div>)}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input className={input + " w-44"} inputMode="decimal" placeholder="تسوية + أو − (اختياري)" value={adjust} onChange={(e) => setAdjust(e.target.value)} />
              <button type="button" className={`${btn} bg-pink-600 text-white`} onClick={() => void create()}>اعمل الكشف</button>
            </div>
          </div>
        ) : null}
      </div>
      <ErrorBox error={error} />
      {data?.settlements.map((s) => (
        <div key={s.id} className={card + " flex flex-wrap items-center justify-between gap-3 text-sm"}>
          <div>
            <div className="flex items-center gap-2"><b className="font-mono text-white">{s.number}</b><span className="text-gray-300">{s.supplier.name}</span></div>
            <div className="text-xs text-gray-500">{day(s.periodFrom)} ← {day(s.periodTo)} · {s.orders} طلب {s.paymentReference ? `· ${s.paymentReference}` : ""}</div>
          </div>
          <div className="text-gray-300">صافي <b className="text-white">{money(s.netPayable)}</b>{s.status === "paid" ? ` · اتدفع ${money(s.paidAmount)}` : ""}</div>
          <div className="flex flex-wrap gap-2">
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${s.status === "paid" ? "bg-emerald-500/15 text-emerald-200" : s.status === "void" ? "bg-gray-700 text-gray-300" : "bg-amber-500/15 text-amber-200"}`}>{{ draft: "مسودة", issued: "اتبعت للمحل", paid: "اتدفع", void: "ملغي" }[s.status] ?? s.status}</span>
            {s.status === "draft" ? <button type="button" className={`${btn} bg-gray-800 text-white`} onClick={() => void move(s.id, "issue", s)}>ابعته للمحل</button> : null}
            {s.status === "draft" || s.status === "issued" ? <button type="button" className={`${btn} bg-emerald-600 text-white`} onClick={() => void move(s.id, "pay", s)}>اتدفع</button> : null}
            {s.status === "draft" || s.status === "issued" ? <button type="button" className={`${btn} bg-red-500/10 text-red-300`} onClick={() => void move(s.id, "void", s)}>إلغاء</button> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── 7. Returns ─────────────────────────────────────────────────────────────────
type ReturnRow = {
  id: string;
  number: string;
  orderId: string;
  orderNumber: string;
  status: string;
  reason: string;
  customerNote: string | null;
  adminNote: string | null;
  refundAmount: number;
  supplierDeduction: number;
  createdAt: string;
  pickupBy?: string | null;
  pickupCourier?: string | null;
  pickedFromCustomerAt?: string | null;
  order: { total: number; paymentMethod: string; recipientName: string | null; recipientPhone: string | null; userId: string | null; user: { name: string | null; phone: string | null } | null };
  items: Array<{ id: string; quantity: number; unitPrice: number; restocked: boolean; orderItem: { size: string | null; color: string | null; product: { name: string } } }>;
};
const R_STATUS: Record<string, string> = { requested: "جديد", approved: "اتوافق — مستني الاستلام", rejected: "مرفوض", received: "اتستلم — مستني الاسترداد", refunding: "الاسترداد بيتنفذ", refunded: "اتسترد", closed: "مقفول" };
const REASON: Record<string, string> = { wrong_size: "المقاس", damaged: "فيه عيب", not_as_described: "مش زي الوصف", wrong_item: "منتج غلط", changed_mind: "غيّرت رأيها", other: "سبب تاني" };

export function Returns() {
  const [status, setStatus] = useState("");
  const { data, error, setError, load } = useLoader<{ returns: ReturnRow[]; couriers?: Array<{ id: string; name: string }> }>(`/api/admin/store-ops/returns${status ? `?status=${status}` : ""}`);
  const pickCourier = (r: ReturnRow) => {
    const list = data?.couriers ?? [];
    if (list.length === 0) {
      alert("مفيش مناديب مفعّلين.");
      return;
    }
    const choice = prompt(`مين يستلم المرتجع ${r.number} من العميلة؟ اكتب الرقم:\n${list.map((c, i) => `${i + 1}. ${c.name}`).join("\n")}`);
    const n = Number(choice);
    if (!choice || !Number.isInteger(n) || n < 1 || n > list.length) return;
    void post({ action: "pickup", id: r.id, courierId: list[n - 1].id });
  };
  const post = async (body: Record<string, unknown>) => {
    try {
      setError(null);
      await api("/api/admin/store-ops/returns", { method: "POST", body: JSON.stringify(body) });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {[["", "المفتوحة"], ["refunded", "اتستردت"], ["rejected", "مرفوضة"], ["all", "الكل"]].map(([key, label]) => (
          <button key={key} type="button" onClick={() => setStatus(key)} className={`${btn} ${status === key ? "bg-pink-600 text-white" : "bg-gray-800 text-gray-300"}`}>{label}</button>
        ))}
      </div>
      <ErrorBox error={error} />
      {data?.returns.length === 0 ? <div className={card + " text-sm text-gray-400"}>مفيش طلبات إرجاع هنا.</div> : null}
      {data?.returns.map((r) => (
        <div key={r.id} className={card + " space-y-2 text-sm text-gray-300"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <b className="font-mono text-white">{r.number}</b>
              <span className="font-mono text-gray-400">{r.orderNumber}</span>
              <span className="rounded-full bg-gray-800 px-2.5 py-1 text-xs">{R_STATUS[r.status] ?? r.status}</span>
              <span className="text-xs text-gray-500">{day(r.createdAt)}</span>
            </div>
            <div>قيمة المرتجع <b className="text-white">{money(r.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0))}</b></div>
          </div>
          <div>{r.order.user?.name ?? r.order.recipientName} · <span dir="ltr">{r.order.user?.phone ?? r.order.recipientPhone}</span> · دفع {r.order.paymentMethod === "cod" ? "عند الاستلام" : "أونلاين"}</div>
          <div>{r.items.map((i) => `${i.orderItem.product.name}${i.orderItem.size ? ` (${i.orderItem.size})` : ""} × ${i.quantity}${i.restocked ? " ✓ رجع المخزون" : ""}`).join(" · ")}</div>
          <div className="text-xs text-gray-400">السبب: {REASON[r.reason] ?? r.reason}{r.customerNote ? ` — «${r.customerNote}»` : ""}</div>
          {r.supplierDeduction > 0 ? <div className="text-xs text-amber-300">هيتخصم من المحل في الكشف الجاي: {money(r.supplierDeduction)}</div> : null}
          {r.adminNote ? <div className="text-xs text-gray-400">ملاحظة: {r.adminNote}</div> : null}
          {r.status === "approved" ? (
            <div className="text-xs text-sky-200">
              {r.pickupBy === "courier"
                ? `المندوب ${r.pickupCourier ?? ""} ${r.pickedFromCustomerAt ? "استلم المرتجع من العميلة — استلمه منه" : "رايح يستلمه من العميلة"}`
                : r.pickupBy === "dropoff"
                  ? "العميلة هتسلّمه في الجيم"
                  : "لسه ماتحددش المرتجع هيرجع إزاي"}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {r.status === "requested" ? (
              <>
                <button type="button" className={`${btn} bg-emerald-600 text-white`} onClick={() => void post({ action: "approve", id: r.id })}>موافقة</button>
                <button type="button" className={`${btn} bg-red-500/10 text-red-300`} onClick={() => { const note = prompt("سبب الرفض (العميلة هتشوفه)"); if (note) void post({ action: "reject", id: r.id, note }); }}>رفض</button>
              </>
            ) : null}
            {r.status === "approved" && !r.pickedFromCustomerAt ? (
              <>
                <button type="button" className={`${btn} bg-sky-600/20 text-sky-200`} onClick={() => pickCourier(r)}>مندوب يستلمه من العميلة</button>
                <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => void post({ action: "pickup", id: r.id, courierId: null })}>العميلة تسلّمه في الجيم</button>
              </>
            ) : null}
            {r.status === "approved" ? (
              <>
                <button type="button" className={`${btn} bg-sky-600 text-white`} onClick={() => void post({ action: "receive", id: r.id, restock: true, chargeSupplier: true })}>استلمنا — رجّعه المخزون</button>
                <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => void post({ action: "receive", id: r.id, restock: false, chargeSupplier: true })}>استلمنا — تالف (من غير مخزون)</button>
                <button type="button" className={`${btn} bg-red-500/10 text-red-300`} onClick={() => { const note = prompt("سبب الرفض"); if (note) void post({ action: "reject", id: r.id, note }); }}>رفض</button>
              </>
            ) : null}
            {r.status === "received" ? (
              <>
                {r.order.userId ? <button type="button" className={`${btn} bg-pink-600 text-white`} onClick={() => void post({ action: "refund", id: r.id, method: "wallet" })}>رجّع الفلوس على المحفظة</button> : null}
                <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => { const v = prompt("مبلغ الاسترداد كاش", String(r.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0))); if (v) void post({ action: "refund", id: r.id, method: "cash", amount: Number(v) }); }}>استرداد كاش</button>
                {r.order.paymentMethod !== "cod" ? <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => { if (confirm("هيترجع المبلغ لكارت/محفظة العميلة عن طريق Paymob (لازم يكون فيه رصيد كفاية في Paymob). متأكد؟")) void post({ action: "refund", id: r.id, method: "original" }); }}>رجّع على Paymob</button> : null}
                <button type="button" className={`${btn} bg-gray-800 text-gray-400`} onClick={() => void post({ action: "refund", id: r.id, method: "none" })}>استبدال من غير فلوس</button>
              </>
            ) : null}
            {r.status === "refunded" ? <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => void post({ action: "close", id: r.id })}>قفل</button> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── 8. Profit ──────────────────────────────────────────────────────────────────
type ProfitRow = { key: string; label: string; orders: number; pieces: number; revenue: number; cost: number; courier: number; profit: number; margin: number };

export function Profit() {
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(isoDay(new Date()));
  const [view, setView] = useState<"byProduct" | "bySupplier" | "byOrder">("byProduct");
  const { data, error } = useLoader<{ totals: ProfitRow & { shippingCharged: number; refunds: number; courierCostMissing: number }; byOrder: ProfitRow[]; byProduct: ProfitRow[]; bySupplier: ProfitRow[] }>(`/api/admin/store-ops/profit?from=${from}&to=${to}`);
  const rows = data?.[view] ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} />
        <span className="text-xs text-gray-500">حسب تاريخ وصول الطلب</span>
      </div>
      <ErrorBox error={error} />
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {[
              ["الإيراد", data.totals.revenue],
              ["تكلفة البضاعة", data.totals.cost],
              ["مصاريف الشحن الفعلية", data.totals.courier],
              ["صافي الربح", data.totals.profit],
              ["هامش الربح", null],
            ].map(([label, value]) => (
              <div key={String(label)} className={card}>
                <div className="text-xs text-gray-400">{label}</div>
                <div className={`text-lg font-black ${label === "صافي الربح" ? (data.totals.profit >= 0 ? "text-emerald-300" : "text-red-300") : "text-white"}`}>{value === null ? `${data.totals.margin}%` : money(value as number)}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-gray-500">
            {data.totals.orders} طلب · {data.totals.pieces} قطعة · شحن محصّل {money(data.totals.shippingCharged)}
            {data.totals.courierCostMissing > 0 ? ` · ${data.totals.courierCostMissing} طلب لسه مصاريف شحنه الفعلية مش معروفة (بتتسجّل لما تأكّد كشف شركة الشحن)` : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            {([["byProduct", "حسب المنتج"], ["bySupplier", "حسب المحل"], ["byOrder", "حسب الطلب (الأقل ربحًا الأول)"]] as const).map(([key, label]) => (
              <button key={key} type="button" onClick={() => setView(key)} className={`${btn} ${view === key ? "bg-pink-600 text-white" : "bg-gray-800 text-gray-300"}`}>{label}</button>
            ))}
          </div>
          <div className="overflow-x-auto rounded-2xl border border-gray-800">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-gray-900 text-xs text-gray-400"><tr><th className="p-3 text-right">{view === "byOrder" ? "الطلب" : view === "bySupplier" ? "المحل" : "المنتج"}</th><th className="p-3 text-right">قطع</th><th className="p-3 text-right">الإيراد</th><th className="p-3 text-right">التكلفة</th><th className="p-3 text-right">الشحن</th><th className="p-3 text-right">الربح</th><th className="p-3 text-right">الهامش</th></tr></thead>
              <tbody>
                {rows.slice(0, 300).map((r) => (
                  <tr key={r.key} className="border-t border-gray-800 text-gray-200">
                    <td className="p-3">{r.label}</td>
                    <td className="p-3">{r.pieces}</td>
                    <td className="p-3">{money(r.revenue)}</td>
                    <td className="p-3">{money(r.cost)}</td>
                    <td className="p-3">{money(r.courier)}</td>
                    <td className={`p-3 font-bold ${r.profit >= 0 ? "text-emerald-300" : "text-red-300"}`}>{money(r.profit)}</td>
                    <td className="p-3">{r.margin}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 ? <div className="p-6 text-center text-sm text-gray-500">مفيش طلبات واصلة في الفترة دي.</div> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

// Groups of the store cycle, each with its own color, in the order the work happens.
const GROUPS = {
  tasks: { title: "المهام", who: "اللي مستنيك دلوقتي", dot: "bg-pink-500", ring: "ring-pink-500/60", on: "bg-pink-600 text-white", soft: "border-pink-500/30 bg-pink-500/[0.07]", text: "text-pink-200" },
  orders: { title: "١ · الطلبات", who: "موظف الطلبات", dot: "bg-violet-500", ring: "ring-violet-500/60", on: "bg-violet-600 text-white", soft: "border-violet-500/30 bg-violet-500/[0.07]", text: "text-violet-200" },
  shops: { title: "٢ · المحلات", who: "مسؤول المحلات", dot: "bg-amber-500", ring: "ring-amber-500/60", on: "bg-amber-500 text-gray-950", soft: "border-amber-500/30 bg-amber-500/[0.07]", text: "text-amber-200" },
  delivery: { title: "٣ · التوصيل والمناديب", who: "مسؤول التوصيل", dot: "bg-sky-500", ring: "ring-sky-500/60", on: "bg-sky-600 text-white", soft: "border-sky-500/30 bg-sky-500/[0.07]", text: "text-sky-200" },
  returns: { title: "٤ · المرتجعات", who: "مسؤول المرتجعات", dot: "bg-rose-500", ring: "ring-rose-500/60", on: "bg-rose-600 text-white", soft: "border-rose-500/30 bg-rose-500/[0.07]", text: "text-rose-200" },
  money: { title: "٥ · الفلوس والحسابات", who: "المحاسب", dot: "bg-emerald-500", ring: "ring-emerald-500/60", on: "bg-emerald-600 text-white", soft: "border-emerald-500/30 bg-emerald-500/[0.07]", text: "text-emerald-200" },
} as const;
type GroupKey = keyof typeof GROUPS;

const TABS = [
  { key: "tasks", group: "tasks", label: "المهام", Icon: ListChecks, C: null, feature: "*" },
  { key: "confirm", group: "orders", label: "تأكيد طلبات الدفع عند الاستلام", Icon: PhoneCall, C: CodConfirmations, feature: "orders" },
  { key: "orders", group: "shops", label: "طلبات المحلات", Icon: ClipboardList, C: ShopOrders, feature: "store-ops" },
  { key: "shops", group: "shops", label: "المحلات والبوابة", Icon: Store, C: Shops, feature: "store-ops-shops" },
  { key: "approvals", group: "shops", label: "موافقات المنتجات", Icon: BadgeCheck, C: Approvals, feature: "store-ops-shops" },
  { key: "restaurants", group: "shops", label: "المطاعم الهيلثي", Icon: UtensilsCrossed, C: RestaurantsAdmin, feature: "store-ops-shops" },
  { key: "dispatch", group: "delivery", label: "توزيع الطلبات على المناديب", Icon: Bike, C: CourierDispatch, feature: "orders" },
  { key: "couriers", group: "delivery", label: "المناديب", Icon: IdCard, C: Couriers, feature: "store-ops-shops" },
  { key: "returns", group: "returns", label: "طلبات الإرجاع", Icon: RotateCcw, C: Returns, feature: "store-ops-returns" },
  { key: "refunds", group: "returns", label: "استرداد الطلبات الملغية", Icon: HandCoins, C: CancelledRefunds, feature: "store-ops-finance|store-ops-returns" },
  { key: "cod", group: "money", label: "تحصيل فلوس المناديب", Icon: Banknote, C: CashOnDelivery, feature: "store-ops-finance" },
  { key: "statements", group: "money", label: "تسويات المحلات", Icon: Receipt, C: ShopStatements, feature: "store-ops-finance" },
  { key: "courier", group: "money", label: "كشوف شركات الشحن", Icon: Truck, C: CourierStatements, feature: "store-ops-finance" },
  { key: "profit", group: "money", label: "الربحية", Icon: ChartNoAxesCombined, C: Profit, feature: "store-ops-finance" },
] as const;

export default function StoreOps() {
  const [allowed, setAllowed] = useState<string[] | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]["key"] | null>(null);
  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/admin/session", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { user?: { role?: string; permissions?: string[] } };
      const role = data.user?.role;
      const perms = Array.isArray(data.user?.permissions) ? data.user.permissions : [];
      // Same rules as the server: role templates apply when nothing is stored on the account.
      setAllowed(normalizeAdminPermissions(role, perms));
    })();
  }, []);
  const STORE = ["orders", "store-ops", "store-ops-shops", "store-ops-finance", "store-ops-returns"];
  const tabs = useMemo(
    () =>
      allowed
        ? TABS.filter((t) => (t.feature === "*" ? STORE.some((f) => allowed.includes(f)) : t.feature.split("|").some((f) => allowed.includes(f))))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowed],
  );
  // Links from alerts/pushes open a tab: /admin?section=store-ops&tab=returns
  useEffect(() => {
    let fromUrl = new URLSearchParams(window.location.search).get("tab");
    try {
      fromUrl = fromUrl || window.sessionStorage.getItem("fz-store-tab");
    } catch {
      /* storage unavailable */
    }
    if (fromUrl && TABS.some((t) => t.key === fromUrl)) {
      const timer = setTimeout(() => {
        setTab(fromUrl as (typeof TABS)[number]["key"]);
        try {
          window.sessionStorage.removeItem("fz-store-tab");
        } catch {
          /* storage unavailable */
        }
      }, 0);
      return () => clearTimeout(timer);
    }
  }, []);
  const current = tabs.find((t) => t.key === tab) ?? tabs[0];
  if (!allowed) return <div className="text-sm text-gray-400">جاري التحميل...</div>;
  if (!current) return <div className={card + " text-sm text-gray-400"}>مفيش صلاحيات على أي جزء من عمليات المتجر.</div>;
  const Active = current.C;
  const g = GROUPS[current.group as GroupKey];
  const groups = (Object.keys(GROUPS) as GroupKey[]).filter((k) => k !== "tasks" && tabs.some((t) => t.group === k));
  const hasTasks = tabs.some((t) => t.key === "tasks");
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-gray-400"><PackageSearch size={16} /> دورة المتجر: الطلب ← المحل ← المندوب ← العميلة ← الفلوس.</div>
        {hasTasks ? (
          <button type="button" onClick={() => setTab("tasks")} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black ${current.key === "tasks" ? GROUPS.tasks.on : "bg-pink-600/15 text-pink-200 hover:bg-pink-600/25"}`}>
            <ListChecks size={16} /> المهام
          </button>
        ) : null}
      </div>
      <nav className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {groups.map((key) => {
          const G = GROUPS[key];
          const items = tabs.filter((t) => t.group === key);
          const active = current.group === key;
          return (
            <div key={key} className={`rounded-2xl border p-3 ${G.soft} ${active ? `ring-2 ${G.ring}` : ""}`}>
              <div className="mb-2 flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${G.dot}`} />
                <b className={`text-sm ${G.text}`}>{G.title}</b>
              </div>
              <div className="mb-2 text-[11px] text-gray-400">{G.who}</div>
              <div className="flex flex-col gap-1.5">
                {items.map(({ key: tk, label, Icon }) => (
                  <button key={tk} type="button" onClick={() => setTab(tk)} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-start text-sm font-bold transition ${current.key === tk ? G.on : "bg-black/20 text-gray-200 hover:bg-black/35"}`}>
                    <Icon size={15} className="shrink-0" /> {label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </nav>
      <section className={`rounded-2xl border p-4 ${g.soft}`}>
        <div className="mb-4 flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${g.dot}`} />
          <b className={`text-base ${g.text}`}>{current.label}</b>
          {current.group !== "tasks" ? <span className="text-xs text-gray-400">· {g.title} — {g.who}</span> : null}
        </div>
        {Active ? <Active /> : <StoreTasks allowed={allowed} openTab={(k) => setTab(k as (typeof TABS)[number]["key"])} />}
      </section>
    </div>
  );
}
