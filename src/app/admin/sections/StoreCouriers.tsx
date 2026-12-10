"use client";

import { useCallback, useEffect, useState } from "react";
import { MapPin, MessageCircle, Phone, Printer } from "lucide-react";
import CourierCallButton from "./CourierCallButton";
import { matchesSearch } from "@/lib/search-match";

/**
 * Cash on delivery with our own couriers (phase 1):
 *  - CodConfirmations: a staff member calls the customer, then the order goes to the shop.
 *  - CourierDispatch: hand confirmed orders to a courier and send him the map links on WhatsApp.
 *  - Couriers: courier files (ID photos, signed declaration, cash limit) and the fee per delivery.
 * Staff-facing text is masculine; customer-facing text feminine.
 */

const money = (n: number | null | undefined) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(Number(n ?? 0))} ج.م`;
const when = (at: string | null | undefined) =>
  at
    ? new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(at))
    : "—";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "حصل خطأ");
  return data as T;
}

const card = "rounded-2xl border border-gray-800 bg-gray-950 p-4";
const input = "rounded-xl border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white placeholder:text-gray-500 focus:border-pink-500 focus:outline-none";
const btn = "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold disabled:opacity-50";

function ErrorBox({ error }: { error: string | null }) {
  return error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null;
}

const intlPhone = (phone: string) => {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits.slice(1);
  if (digits.startsWith("0")) return `2${digits}`;
  return digits;
};

// ── 1. Confirmation calls ──────────────────────────────────────────────────────
type AdminOrder = {
  id: string;
  total: number;
  shippingFee: number;
  status: string;
  paymentMethod: string;
  recipientName: string | null;
  recipientPhone: string | null;
  address: string | null;
  notes: string | null;
  customerLat: number | null;
  customerLng: number | null;
  isClubPickup: boolean;
  createdAt: string;
  customer: { name: string | null; phone: string | null } | null;
  items: Array<{ id: string; quantity: number; price: number; size: string | null; color: string | null; product: { name: string } }>;
};

export function CodConfirmations() {
  const [orders, setOrders] = useState<AdminOrder[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await api<{ orders: AdminOrder[] }>("/api/admin/orders?status=pending&paymentMethod=cod&limit=100");
      setOrders(data.orders.filter((o) => o.paymentMethod === "cod"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const decide = async (order: AdminOrder, status: "confirmed" | "cancelled") => {
    if (status === "cancelled" && !confirm("إلغاء الطلب ده؟ المنتجات هترجع للمخزون.")) return;
    setBusy(order.id);
    setError(null);
    try {
      await api("/api/admin/orders", { method: "PATCH", body: JSON.stringify({ id: order.id, status, staffCallNote: notes[order.id] ?? "" }) });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="text-sm text-gray-400">طلبات الدفع عند الاستلام الجديدة. كلّم العميلة وأكّد معاها الطلب والعنوان — الطلب مش هيوصل للمحل غير بعد ما تدوس «أكّدت».</div>
      <ErrorBox error={error} />
      {orders === null ? <div className="text-sm text-gray-400">جاري التحميل...</div> : null}
      {orders?.length === 0 ? <div className={card + " text-sm text-gray-400"}>مفيش طلبات مستنية تأكيد. 👌</div> : null}
      {orders?.map((o) => {
        const name = o.recipientName || o.customer?.name || "العميلة";
        const phone = o.recipientPhone || o.customer?.phone || "";
        const pin = o.customerLat != null && o.customerLng != null ? `https://www.google.com/maps/search/?api=1&query=${o.customerLat},${o.customerLng}` : null;
        const wa = phone
          ? `https://wa.me/${intlPhone(phone)}?text=${encodeURIComponent(`أهلاً ${name} 💗 معاكي FitZone بخصوص طلبك رقم ${o.id.slice(-8).toUpperCase()} بإجمالي ${o.total} ج بالدفع عند الاستلام. ممكن نأكد معاكي الطلب والعنوان؟`)}`
          : null;
        return (
          <div key={o.id} className={card + " space-y-3"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <b className="font-mono text-white">#{o.id.slice(-8).toUpperCase()}</b>
                <span className="ms-2 text-xs text-gray-400">{when(o.createdAt)}</span>
                {o.isClubPickup ? <span className="ms-2 rounded-full bg-violet-500/15 px-2 py-0.5 text-xs text-violet-200">استلام من الجيم</span> : null}
              </div>
              <b className="text-lg text-amber-300">{money(o.total)}</b>
            </div>
            <div className="grid gap-1 text-sm text-gray-200">
              <div>👤 {name} — <span dir="ltr">{phone || "—"}</span></div>
              {o.address ? <div className="text-gray-400">🏠 {o.address}</div> : null}
              {o.notes ? <div className="text-amber-200">📝 {o.notes}</div> : null}
              <div className="text-gray-400">{o.items.map((i) => `${i.product.name}${i.size ? ` (${i.size})` : ""} × ${i.quantity}`).join(" · ")}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {phone ? <a className={`${btn} bg-sky-600/20 text-sky-200`} href={`tel:${phone}`}><Phone size={15} /> اتصال</a> : null}
              {wa ? <a className={`${btn} bg-emerald-600/20 text-emerald-200`} href={wa} target="_blank" rel="noreferrer"><MessageCircle size={15} /> واتساب</a> : null}
              {pin ? <a className={`${btn} bg-gray-800 text-gray-200`} href={pin} target="_blank" rel="noreferrer"><MapPin size={15} /> مكانها على الخريطة</a> : <span className="self-center text-xs text-gray-500">ماحددتش مكانها على الخريطة</span>}
            </div>
            <textarea className={input + " w-full"} rows={2} placeholder="ملاحظة المكالمة (اختياري): مثلاً «أكدت، تستلم بعد العصر»" value={notes[o.id] ?? ""} onChange={(e) => setNotes((m) => ({ ...m, [o.id]: e.target.value }))} />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy === o.id} className={`${btn} bg-emerald-600 text-white`} onClick={() => void decide(o, "confirmed")}>✅ أكّدت مع العميلة — ابعت للمحل</button>
              <button type="button" disabled={busy === o.id} className={`${btn} bg-red-500/10 text-red-300`} onClick={() => void decide(o, "cancelled")}>❌ إلغاء الطلب</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── 2. Dispatch to couriers ────────────────────────────────────────────────────
type DispatchCourier = { id: string; name: string; phone: string; status: string; signed: boolean; cashLimit: number; cashInHand: number; carrying: number; openOrders: number };
type DispatchOrder = {
  id: string; ref: string; status: string; total: number; paymentMethod: string;
  recipientName: string | null; recipientPhone: string | null; address: string | null;
  dropLink: string | null; hasPin: boolean; items: number;
  pickups: Array<{ name: string; phone: string | null; address: string | null; link: string | null }>;
  shopsReady: boolean; blocker?: string | null; courierId: string | null; courierName: string | null; courierFee: number | null;
  assignedAt: string | null; pickedUpAt: string | null; createdAt: string; whatsapp: string | null;
  offeredTo?: string | null; deliveryCode?: string | null;
};
const ORDER_STATUS: Record<string, string> = {
  confirmed: "اتأكد", preparing: "بيتجهّز", ready_to_ship: "جاهز للتوصيل", shipped_to_courier: "مع المندوب", in_transit: "في الطريق للعميلة",
};

export function CourierDispatch() {
  const [data, setData] = useState<{ orders: DispatchOrder[]; couriers: DispatchCourier[] } | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api("/api/admin/couriers/dispatch"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const assign = async (order: DispatchOrder, courierId: string | null) => {
    setBusy(order.id);
    setError(null);
    try {
      const res = await api<{ whatsapp?: string }>("/api/admin/couriers/dispatch", { method: "POST", body: JSON.stringify({ orderId: order.id, courierId }) });
      if (res.whatsapp) window.open(res.whatsapp, "_blank", "noopener");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const move = async (order: DispatchOrder, status: "in_transit" | "delivered") => {
    const question = status === "delivered"
      ? (order.paymentMethod === "cod" ? `المندوب سلّم الطلب وحصّل ${order.total} ج؟` : "المندوب سلّم الطلب للعميلة؟")
      : "المندوب استلم الطلب من المحل/الجيم؟";
    if (!confirm(question)) return;
    setBusy(order.id);
    setError(null);
    try {
      await api("/api/admin/orders", { method: "PATCH", body: JSON.stringify({ id: order.id, status }) });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const active = data?.couriers.filter((c) => c.status === "active" && c.signed) ?? [];
  return (
    <div className="space-y-3">
      <div className="text-sm text-gray-400">الطلبات المتأكدة اللي محتاجة توصيل. اختار المندوب ودوس «تعيين» — هيتفتح واتساب برسالة فيها مكان الاستلام ومكان العميلة والمبلغ.</div>
      <ErrorBox error={error} />
      {data ? (
        <div className="flex flex-wrap gap-2">
          {data.couriers.map((c) => {
            const holding = c.cashInHand + c.carrying;
            const near = c.cashLimit > 0 && holding >= c.cashLimit * 0.8;
            return (
              <div key={c.id} className={`rounded-xl border px-3 py-2 text-xs ${c.status !== "active" ? "border-gray-800 text-gray-500" : near ? "border-amber-500/40 text-amber-200" : "border-gray-700 text-gray-300"}`}>
                <b className="text-white">{c.name}</b> · {c.openOrders} طلب · معاه كاش {money(c.cashInHand)} + طلبات مكلف بيها {money(c.carrying)} / الحد {money(c.cashLimit)}
                {c.status !== "active" ? " · موقوف" : !c.signed ? " · لسه ماوقّعش" : ""}
              </div>
            );
          })}
          {data.couriers.length === 0 ? <div className="text-xs text-amber-300">مفيش مناديب لسه — ضيفهم من تبويب «المناديب».</div> : null}
        </div>
      ) : null}
      {data === null && !error ? <div className="text-sm text-gray-400">جاري التحميل...</div> : null}
      {data?.orders.length === 0 ? <div className={card + " text-sm text-gray-400"}>مفيش طلبات محتاجة توصيل دلوقتي.</div> : null}
      {data?.orders.map((o) => (
        <div key={o.id} className={card + " space-y-3"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <b className="font-mono text-white">#{o.ref}</b>
              <span className="rounded-full bg-gray-800 px-2.5 py-1 text-xs text-gray-300">{ORDER_STATUS[o.status] ?? o.status}</span>
              {o.blocker ? <span className="rounded-full bg-red-500/20 px-2.5 py-1 text-xs font-bold text-red-200">⏸️ {o.blocker}</span> : o.shopsReady ? <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs text-emerald-200">المحل جهّز</span> : <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs text-amber-200">المحل لسه بيجهّز</span>}
              {o.courierName ? <span className="rounded-full bg-violet-500/15 px-2.5 py-1 text-xs text-violet-200">🛵 {o.courierName}{o.courierFee != null ? ` · أجرته ${money(o.courierFee)}` : ""}</span> : null}
              {!o.courierName && o.offeredTo ? <span className="rounded-full bg-pink-500/15 px-2.5 py-1 text-xs text-pink-200">📲 معروض على {o.offeredTo} في التطبيق</span> : null}
              {o.deliveryCode ? <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 font-mono text-xs text-emerald-200">كود التسليم: {o.deliveryCode}</span> : null}
            </div>
            <b className="text-amber-300">{o.paymentMethod === "cod" ? `تحصيل ${money(o.total)}` : "مدفوع"}</b>
          </div>
          <div className="grid gap-2 text-sm md:grid-cols-2">
            <div className="space-y-1 rounded-xl bg-gray-900 p-3">
              <div className="text-xs font-bold text-gray-400">📦 الاستلام من</div>
              {o.pickups.map((p, i) => (
                <div key={i} className="text-gray-200">
                  {p.name}{p.phone ? <span dir="ltr"> · {p.phone}</span> : null}
                  {p.link ? <a className="ms-2 text-sky-300 underline" href={p.link} target="_blank" rel="noreferrer">الخريطة</a> : <span className="ms-2 text-xs text-amber-300">(مالوش مكان على الخريطة)</span>}
                </div>
              ))}
            </div>
            <div className="space-y-1 rounded-xl bg-gray-900 p-3">
              <div className="text-xs font-bold text-gray-400">👤 التسليم لـ</div>
              <div className="text-gray-200">{o.recipientName ?? "—"} <span dir="ltr">· {o.recipientPhone ?? "—"}</span></div>
              {o.address ? <div className="text-xs text-gray-400">{o.address}</div> : null}
              {o.dropLink ? <a className="text-sky-300 underline" href={o.dropLink} target="_blank" rel="noreferrer">{o.hasPin ? "مكانها بالظبط على الخريطة" : "بحث بالعنوان على الخريطة"}</a> : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!o.pickedUpAt ? (
              <>
                <select className={input} value={pick[o.id] ?? o.courierId ?? ""} onChange={(e) => setPick((m) => ({ ...m, [o.id]: e.target.value }))}>
                  <option value="">— اختار المندوب —</option>
                  {active.map((c) => <option key={c.id} value={c.id}>{c.name} (معاه {c.cashInHand + c.carrying} ج)</option>)}
                </select>
                <button type="button" disabled={busy === o.id || !(pick[o.id] ?? o.courierId)} className={`${btn} bg-pink-600 text-white`} onClick={() => void assign(o, pick[o.id] ?? o.courierId)}>
                  <MessageCircle size={15} /> {o.courierId && (pick[o.id] ?? o.courierId) === o.courierId ? "ابعتله الرسالة تاني" : "تعيين وإرسال واتساب"}
                </button>
                {o.courierId ? <button type="button" disabled={busy === o.id} className={`${btn} bg-gray-800 text-gray-300`} onClick={() => void assign(o, null)}>شيل المندوب</button> : null}
                {o.courierId ? <button type="button" disabled={busy === o.id} className={`${btn} bg-sky-600/20 text-sky-200`} onClick={() => void move(o, "in_transit")}>استلم الطلب ✔</button> : null}
              </>
            ) : (
              <>
                <span className="text-xs text-gray-400">استلم {when(o.pickedUpAt)}</span>
                {o.whatsapp ? <a className={`${btn} bg-gray-800 text-gray-200`} href={o.whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={15} /> الرسالة</a> : null}
                <button type="button" disabled={busy === o.id} className={`${btn} bg-emerald-600 text-white`} onClick={() => void move(o, "delivered")}>اتسلّم للعميلة ✔</button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── 3. Couriers ────────────────────────────────────────────────────────────────
type Courier = {
  id: string; name: string; phone: string; nationalIdNumber: string | null; address: string | null; vehicle: string | null;
  hasIdFront: boolean; hasIdBack: boolean; status: string; declarationSignedAt: string | null; cashLimit: number; notes: string | null;
  cashInHand: number; carrying: number; openOrders: number; online?: boolean; lastSeenAt?: string | null; photoUrl?: string | null;
};
type Settings = { feePerDelivery: number; defaultCashLimit: number; adminPhone?: string; areaFees?: Array<{ area: string; fee: number }> };

/** The courier's fee per delivered order, as written in his declaration: one line per area when they differ. */
function feeText(settings: Settings): string {
  const areas = (settings.areaFees ?? []).filter((a) => a.fee !== settings.feePerDelivery);
  if (areas.length === 0) return `أجرًا قدره (${settings.feePerDelivery} جنيه) عن كل طلب يتم تسليمه بنجاح`;
  const parts = (settings.areaFees ?? []).map((a) => `${a.area}: (${a.fee} جنيه)`);
  return `أجرًا عن كل طلب يتم تسليمه بنجاح حسب منطقة التوصيل — ${parts.join("، ")}، وأي منطقة أخرى: (${settings.feePerDelivery} جنيه)`;
}
const VEHICLES: Record<string, string> = { motorcycle: "موتوسيكل", bicycle: "عجلة", car: "عربية", on_foot: "مشي" };
const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "مستني الورق والتوقيع", cls: "bg-amber-500/15 text-amber-200" },
  active: { label: "مفعّل", cls: "bg-emerald-500/15 text-emerald-200" },
  suspended: { label: "موقوف", cls: "bg-red-500/15 text-red-200" },
};

function printDeclaration(c: Courier, settings: Settings) {
  const w = window.open("", "_blank", "width=820,height=1000");
  if (!w) return;
  const esc = (s: string | null | undefined) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
  const today = new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>إقرار مندوب توصيل</title>
<style>body{font-family:Tahoma,Arial,sans-serif;font-size:15px;line-height:2;margin:40px;color:#111}h1{text-align:center;font-size:22px;margin:0 0 6px}
.sub{text-align:center;color:#555;margin-bottom:24px}.f{border-bottom:1px dotted #333;padding:0 6px;font-weight:bold}ol li{margin-bottom:6px}
.sign{display:flex;justify-content:space-between;margin-top:48px}.sign div{width:30%;text-align:center}.box{height:90px;border:1px solid #999;border-radius:6px;margin-top:8px}
@media print{button{display:none}}</style></head><body>
<h1>إقرار وتعهد مندوب توصيل</h1><div class="sub">FIT ZONE — بني سويف · بتاريخ ${today}</div>
<p>أقر أنا الموقع أدناه/ <span class="f">${esc(c.name)}</span>، الرقم القومي/ <span class="f">${esc(c.nationalIdNumber) || "................................"}</span>،
المقيم في/ <span class="f">${esc(c.address) || "........................................................"}</span>، رقم الموبايل/ <span class="f">${esc(c.phone)}</span>،
بأنني أعمل مندوب توصيل لطلبات متجر FIT ZONE، وأتعهد بما يلي:</p>
<ol>
<li>استلام الطلبات من المحلات أو من مقر FIT ZONE وتوصيلها بحالتها السليمة إلى العميلة صاحبة الطلب في العنوان المسجّل.</li>
<li>تحصيل قيمة طلبات الدفع عند الاستلام كاملة من العميلة، وتُعد المبالغ المحصّلة أمانة وعُهدة في ذمتي حتى أورّدها.</li>
<li>توريد المبالغ المحصّلة يوميًا، أو فور وصولها إلى الحد المسموح (${esc(String(c.cashLimit))} جنيه)، نقدًا في مقر FIT ZONE أو بالتحويل على الحساب المحدد من الإدارة.</li>
<li>تحمّل قيمة أي طلب أو مبلغ يُفقد أو يتلف بسبب إهمالي أو تقصيري.</li>
<li>الحفاظ على سرية بيانات العميلات (الأسماء والأرقام والعناوين) وعدم استخدامها لأي غرض آخر غير التوصيل.</li>
<li>الالتزام بحسن المعاملة مع العميلات وأصحاب المحلات.</li>
<li>أستحق ${esc(feeText(settings))}، يُخصم من المبالغ المحصّلة عند التوريد، ويجوز للإدارة تعديله بإخطار مسبق.</li>
</ol>
<p>وقد سلّمت صورة بطاقة الرقم القومي (وجه وظهر)، وهذا إقرار مني بذلك وتحت مسؤوليتي.</p>
<div class="sign"><div>المُقر بما فيه<div class="box"></div>الاسم والتوقيع</div><div>البصمة<div class="box"></div></div><div>عن FIT ZONE<div class="box"></div>الاسم والتوقيع</div></div>
<p style="margin-top:30px"><button onclick="window.print()">طباعة</button></p></body></html>`);
  w.document.close();
}

function CourierCard({ c, settings, reload }: { c: Courier; settings: Settings; reload: () => Promise<void> }) {
  const [form, setForm] = useState({ name: c.name, phone: c.phone, nationalIdNumber: c.nationalIdNumber ?? "", address: c.address ?? "", vehicle: c.vehicle ?? "", cashLimit: String(c.cashLimit), notes: c.notes ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/couriers", { method: "PATCH", body: JSON.stringify({ id: c.id, ...body }) });
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const upload = async (side: "front" | "back", file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("courierId", c.id);
      fd.set("side", side);
      fd.set("file", file);
      const res = await fetch("/api/admin/couriers/id-photo", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || "تعذر رفع الصورة");
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const st = STATUS[c.status] ?? STATUS.pending;
  return (
    <div className={card + " space-y-3"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {c.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.photoUrl} alt="" className="h-10 w-10 rounded-full object-cover" />
          ) : null}
          <b className="text-white">{c.name}</b>
          <span className={`rounded-full px-2.5 py-1 text-xs ${st.cls}`}>{st.label}</span>
          {c.declarationSignedAt ? <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-200">وقّع الإقرار {when(c.declarationSignedAt)}</span> : null}
          {c.online ? <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-xs text-emerald-100">🟢 متاح في التطبيق</span> : c.lastSeenAt ? <span className="rounded-full bg-gray-800 px-2.5 py-1 text-xs text-gray-400">آخر ظهور {when(c.lastSeenAt)}</span> : null}
        </div>
        <div className="text-xs text-gray-400">{c.openOrders} طلب مفتوح · معاه كاش {money(c.cashInHand)} · طلبات مكلف بيها {money(c.carrying)}</div>
      </div>
      <ErrorBox error={error} />
      <div className="grid gap-2 md:grid-cols-3">
        <label className="text-xs text-gray-400">الاسم<input className={input + " mt-1 w-full"} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="text-xs text-gray-400">الموبايل<input className={input + " mt-1 w-full"} dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
        <label className="text-xs text-gray-400">الرقم القومي<input className={input + " mt-1 w-full"} dir="ltr" inputMode="numeric" value={form.nationalIdNumber} onChange={(e) => setForm({ ...form, nationalIdNumber: e.target.value })} /></label>
        <label className="text-xs text-gray-400 md:col-span-2">العنوان<input className={input + " mt-1 w-full"} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
        <label className="text-xs text-gray-400">وسيلة التوصيل
          <select className={input + " mt-1 w-full"} value={form.vehicle} onChange={(e) => setForm({ ...form, vehicle: e.target.value })}>
            <option value="">—</option>
            {Object.entries(VEHICLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-400">أقصى كاش معاه (ج)<input className={input + " mt-1 w-full"} type="number" min={0} value={form.cashLimit} onChange={(e) => setForm({ ...form, cashLimit: e.target.value })} /></label>
        <label className="text-xs text-gray-400 md:col-span-2">ملاحظات<input className={input + " mt-1 w-full"} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} className={`${btn} bg-pink-600 text-white`} onClick={() => void run({ ...form, cashLimit: Number(form.cashLimit) })}>حفظ البيانات</button>
        {(["front", "back"] as const).map((side) => {
          const has = side === "front" ? c.hasIdFront : c.hasIdBack;
          return (
            <span key={side} className="inline-flex items-center gap-1">
              <label className={`${btn} cursor-pointer ${has ? "bg-gray-800 text-gray-200" : "bg-amber-500/15 text-amber-200"}`}>
                {has ? "تغيير" : "ارفع"} البطاقة ({side === "front" ? "وش" : "ضهر"})
                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void upload(side, e.target.files?.[0])} />
              </label>
              {has ? <a className="text-xs text-sky-300 underline" href={`/api/admin/couriers/id-photo?courierId=${c.id}&side=${side}`} target="_blank" rel="noreferrer">عرض</a> : null}
            </span>
          );
        })}
        {c.status === "active" ? <CourierCallButton courierId={c.id} name={c.name} /> : null}
        <button type="button" className={`${btn} bg-gray-800 text-gray-200`} onClick={() => printDeclaration(c, settings)}><Printer size={15} /> طباعة الإقرار</button>
        <button type="button" disabled={busy} className={`${btn} bg-gray-800 text-gray-400`} onClick={() => { if (confirm("تسجيل خروجه من التطبيق على كل الموبايلات؟")) void run({ signOut: true }); }}>خروج من التطبيق</button>
        {c.photoUrl ? (
          <button type="button" disabled={busy} className={`${btn} bg-gray-800 text-gray-400`} onClick={() => { if (confirm("مسح صورة البروفايل اللي رفعها؟")) void run({ removePhoto: true }); }}>مسح صورته</button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-gray-800 pt-3">
        {c.declarationSignedAt ? (
          <button type="button" disabled={busy} className={`${btn} bg-gray-800 text-gray-400`} onClick={() => { if (confirm("إلغاء تسجيل التوقيع؟ المندوب هيتوقف.")) void run({ declarationSigned: false, status: "pending" }); }}>إلغاء تسجيل التوقيع</button>
        ) : (
          <button type="button" disabled={busy} className={`${btn} bg-emerald-600/20 text-emerald-200`} onClick={() => void run({ declarationSigned: true })}>✍️ وقّع الإقرار في الشركة</button>
        )}
        {c.status !== "active" ? (
          <button type="button" disabled={busy || !c.declarationSignedAt} className={`${btn} bg-emerald-600 text-white`} onClick={() => void run({ status: "active" })}>تفعيل المندوب</button>
        ) : (
          <button type="button" disabled={busy} className={`${btn} bg-red-500/10 text-red-300`} onClick={() => void run({ status: "suspended" })}>إيقاف المندوب</button>
        )}
      </div>
    </div>
  );
}

export function Couriers() {
  const [data, setData] = useState<{ couriers: Courier[]; settings: Settings; areas?: string[] } | null>(null);
  // Courier fee per delivery area (empty = the general fee).
  const [areaFees, setAreaFees] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", nationalIdNumber: "", address: "", vehicle: "motorcycle" });
  const [fee, setFee] = useState("");
  const [limit, setLimit] = useState("");
  const [adminPhone, setAdminPhone] = useState("");
  const [search, setSearch] = useState("");
  const load = useCallback(async () => {
    setError(null);
    try {
      const d = await api<{ couriers: Courier[]; settings: Settings; areas?: string[] }>("/api/admin/couriers");
      setData(d);
      const fees: Record<string, string> = {};
      for (const a of d.settings.areaFees ?? []) fees[a.area] = String(a.fee);
      setAreaFees(fees);
      setFee(String(d.settings.feePerDelivery));
      setLimit(String(d.settings.defaultCashLimit));
      setAdminPhone(d.settings.adminPhone ?? "");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    setError(null);
    try {
      await api("/api/admin/couriers", { method: "POST", body: JSON.stringify(form) });
      setForm({ name: "", phone: "", nationalIdNumber: "", address: "", vehicle: "motorcycle" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const saveSettings = async () => {
    setError(null);
    try {
      const areaList = Array.from(new Set([...(data?.areas ?? []), ...Object.keys(areaFees)]));
      const bad = areaList.find((a) => (areaFees[a] ?? "").trim() !== "" && !(Number(areaFees[a]) >= 0));
      if (bad) throw new Error(`أجرة منطقة «${bad}» لازم تكون رقم.`);
      const fees = areaList
        .filter((a) => (areaFees[a] ?? "").trim() !== "")
        .map((a) => ({ area: a, fee: Number(areaFees[a]) }));
      await api("/api/admin/couriers", { method: "POST", body: JSON.stringify({ settings: { feePerDelivery: Number(fee), defaultCashLimit: Number(limit), adminPhone, areaFees: fees } }) });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <ErrorBox error={error} />
      {data && data.couriers.length > 0 ? (
        <input className={input + " w-full max-w-md"} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔍 دوّر على مندوب بالاسم أو رقم التليفون" />
      ) : null}
      <div className={card + " text-sm text-gray-300"}>
        📲 تطبيق المندوب: <a className="font-mono text-sky-300 underline" href="/courier" target="_blank" rel="noreferrer">fitzoneland.com/courier</a> — المندوب يفتحه من موبايله ويدخل برقمه (بيوصله كود). لازم يكون مفعّل وموقّع الإقرار.
      </div>
      <div className={card + " space-y-2"}>
        <div className="text-sm font-bold text-white">إعدادات المناديب</div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-gray-400">أجرة المندوب عن كل طلب (ج)<input className={input + " mt-1 block w-40"} type="number" min={0} value={fee} onChange={(e) => setFee(e.target.value)} /></label>
          <label className="text-xs text-gray-400">أقصى كاش لمندوب جديد (ج)<input className={input + " mt-1 block w-40"} type="number" min={0} value={limit} onChange={(e) => setLimit(e.target.value)} /></label>
          <label className="text-xs text-gray-400">رقم الإدارة لزرار «اتصل بالإدارة»<input className={input + " mt-1 block w-44"} dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" value={adminPhone} onChange={(e) => setAdminPhone(e.target.value)} /></label>
          <button type="button" className={`${btn} bg-pink-600 text-white`} onClick={() => void saveSettings()}>حفظ</button>
        </div>
        {(() => {
          const areaList = Array.from(new Set([...(data?.areas ?? []), ...Object.keys(areaFees)]));
          if (areaList.length === 0) return null;
          return (
            <div className="space-y-1.5 rounded-xl border border-white/10 p-3">
              <div className="text-xs font-bold text-gray-300">أجرة المندوب حسب منطقة التوصيل</div>
              <div className="flex flex-wrap gap-2">
                {areaList.map((a) => (
                  <label key={a} className="text-xs text-gray-400">
                    {a}
                    {data?.areas && !data.areas.includes(a) ? " (مش في طرق التوصيل دلوقتي)" : ""}
                    <input
                      className={input + " mt-1 block w-36"}
                      type="number"
                      min={0}
                      placeholder={`زي العامة (${fee || 0})`}
                      value={areaFees[a] ?? ""}
                      onChange={(e) => setAreaFees({ ...areaFees, [a]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <div className="text-xs text-gray-500">سيب الخانة فاضية لو المنطقة بأجرة المندوب العامة. المناطق دي جاية من «طرق التوصيل».</div>
            </div>
          );
        })()}
        <div className="text-xs text-gray-500">رسوم التوصيل اللي العميلة بتدفعها بتتحدد من «طرق التوصيل». الأجرة هنا هي اللي المندوب بياخدها حسب منطقة الطلب، وبتتثبت على الطلب وقت التعيين، وبتظهر في الإقرار.</div>
      </div>
      <div className={card + " space-y-2"}>
        <div className="text-sm font-bold text-white">+ مندوب جديد</div>
        <div className="grid gap-2 md:grid-cols-3">
          <input className={input} placeholder="الاسم" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className={input} dir="ltr" placeholder="01xxxxxxxxx" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <input className={input} dir="ltr" inputMode="numeric" placeholder="الرقم القومي (14 رقم)" value={form.nationalIdNumber} onChange={(e) => setForm({ ...form, nationalIdNumber: e.target.value })} />
          <input className={input + " md:col-span-2"} placeholder="العنوان" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <select className={input} value={form.vehicle} onChange={(e) => setForm({ ...form, vehicle: e.target.value })}>
            {Object.entries(VEHICLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <button type="button" className={`${btn} bg-pink-600 text-white`} onClick={() => void add()}>إضافة</button>
        <div className="text-xs text-gray-500">بعد الإضافة: ارفع صورة البطاقة وش وضهر، اطبع الإقرار وخليه يوقّع عليه في الشركة، دوس «وقّع الإقرار»، وبعدين «تفعيل».</div>
      </div>
      {data === null && !error ? <div className="text-sm text-gray-400">جاري التحميل...</div> : null}
      {data && search && !data.couriers.some((c) => matchesSearch(search, [c.name], [c.phone])) ? <div className="text-sm text-gray-400">مفيش مندوب بالاسم أو الرقم ده.</div> : null}
      {data?.couriers.filter((c) => matchesSearch(search, [c.name], [c.phone])).map((c) => <CourierCard key={`${c.id}-${c.status}-${c.declarationSignedAt}-${c.hasIdFront}-${c.hasIdBack}-${c.photoUrl ?? ""}`} c={c} settings={data.settings} reload={load} />)}
    </div>
  );
}
