"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CheckCircle2, ClipboardList, Link2, PackageCheck, PackagePlus, Receipt, Store, Truck, XCircle, CalendarDays } from "lucide-react";
import Partners from "./Partners";
import RestaurantPagePanel from "./RestaurantPagePanel";
import RestaurantPlansPanel from "./RestaurantPlansPanel";
import { SupportCallDeviceButton, playRingOnce, unlockSupportCallAudio } from "../SupportCallRinger";

/**
 * The shop's portal: its own orders (confirm availability, reject, ready, hand over), its products
 * (availability, supply price, new products for approval) and its statements. Everything here is
 * scoped to the shop on the server; this page only shows what the /api/supplier routes return.
 */

type Me = {
  supplier: { id: string; name: string; fulfillmentMode: string; settlementMode: string; portalCanAddProducts: boolean; portalCanEditPrices: boolean; kind?: string; publicName?: string | null };
  counts: { open: number; waiting: number; products: number; pendingProducts: number };
  unsettledDue: number;
  partner: { id: string; name: string; isActive: boolean } | null;
};

type ShopOrder = {
  id: string;
  orderNumber: string;
  status: string;
  mode: string;
  supplierTotal: number;
  rejectReason: string | null;
  supplierNote: string | null;
  createdAt: string;
  acceptedAt: string | null;
  readyAt: string | null;
  handedOverAt: string | null;
  deliveredAt: string | null;
  orderType?: string | null;
  scheduledFor?: string | null;
  delivery: null | {
    recipientName: string | null;
    recipientPhone: string | null;
    governorate: string | null;
    city: string | null;
    address: string | null;
    notes: string | null;
    collectOnDelivery: number;
    courier: string | null;
    trackingNumber: string | null;
  };
  lines: Array<{ id: string; name: string; sku: string | null; image: string | null; quantity: number; returnedQuantity: number; size: string | null; color: string | null; unitSupplierAmount: number }>;
};

type ShopProduct = {
  id: string;
  name: string;
  image: string | null;
  sellingPrice: number;
  oldPrice?: number | null;
  supplyPrice: number | null;
  sku: string | null;
  approvalStatus: string;
  approvalNote: string | null;
  available: boolean;
  onSale: boolean;
  stock: number | null;
  /** Why the shop can't set the quantity: stock held at the club, or sizes/colours. */
  stockLockedReason?: "club_stock" | "variants" | null;
  /** What the shop can change (a change waiting for approval already applied). */
  details?: { name: string; description: string; category: string; sku: string; images: string[]; sizes: string[]; colors: string[]; calories?: number | null; protein?: number | null; carbs?: number | null; fat?: number | null };
  editPending?: boolean;
  editNote?: string | null;
};

type Statement = {
  id: string;
  number: string;
  periodFrom: string;
  periodTo: string;
  status: string;
  supplierDue: number;
  returnsDeduction: number;
  adjustments: number;
  netPayable: number;
  paidAmount: number;
  paidAt: string | null;
  paymentReference: string | null;
};

const STATUS: Record<string, { label: string; cls: string }> = {
  new: { label: "جديد — أكّد التوفر", cls: "bg-pink-500/20 text-pink-200" },
  accepted: { label: "متأكد — جهّزه", cls: "bg-sky-500/15 text-sky-200" },
  ready: { label: "جاهز", cls: "bg-emerald-500/15 text-emerald-200" },
  handed_over: { label: "اتسلّم للشحن", cls: "bg-violet-500/15 text-violet-200" },
  delivered: { label: "وصل للعميلة", cls: "bg-emerald-600/20 text-emerald-200" },
  rejected: { label: "مرفوض", cls: "bg-red-500/15 text-red-200" },
  cancelled: { label: "اتلغى", cls: "bg-gray-700 text-gray-300" },
  returned: { label: "مرتجع", cls: "bg-amber-500/15 text-amber-200" },
};

const money = (n: number) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(n)} ج.م`;
const when = (at: string | null) => (at ? new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(at)) : "");

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "حصل خطأ");
  return data as T;
}

// ── Ringing for new orders while the portal is open ─────────────────────────────
function NewOrderRinger({ onOpen }: { onOpen: () => void }) {
  const [calls, setCalls] = useState<Array<{ id: string; orderNumber: string; pieces: number }>>([]);
  const ringTimer = useRef<number | null>(null);

  const poll = useCallback(async () => {
    try {
      const data = await api<{ calls: Array<{ id: string; orderNumber: string; pieces: number }> }>("/api/supplier/incoming");
      setCalls(data.calls);
    } catch {
      /* offline: try again next tick */
    }
  }, []);

  useEffect(() => {
    void poll();
    const id = window.setInterval(() => void poll(), document.visibilityState === "visible" ? 6000 : 15000);
    // The service worker tells open pages the moment a push for a new order lands.
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === "fitzone-supplier-order") void poll();
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      window.clearInterval(id);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [poll]);

  useEffect(() => {
    if (calls.length === 0) {
      if (ringTimer.current) window.clearInterval(ringTimer.current);
      ringTimer.current = null;
      return;
    }
    playRingOnce();
    if (navigator.vibrate) navigator.vibrate([500, 250, 500]);
    ringTimer.current = window.setInterval(() => {
      playRingOnce();
      if (navigator.vibrate) navigator.vibrate([500, 250, 500]);
    }, 2600);
    return () => {
      if (ringTimer.current) window.clearInterval(ringTimer.current);
    };
  }, [calls.length]);

  if (calls.length === 0) return null;
  const first = calls[0];
  const ack = async (open: boolean) => {
    unlockSupportCallAudio();
    await Promise.all(calls.map((c) => api("/api/supplier/incoming", { method: "POST", body: JSON.stringify({ id: c.id }) }).catch(() => null)));
    setCalls([]);
    if (open) onOpen();
  };
  return (
    <div className="fz-call" role="alertdialog" aria-modal="true" aria-label="أوردر جديد" onPointerDown={() => unlockSupportCallAudio()}>
      <div className="fz-call-card">
        <div className="fz-call-kicker"><Bell size={14} /> أوردر جديد من FitZone</div>
        <div className="fz-call-avatar">
          <span className="fz-call-wave" />
          <span className="fz-call-wave is-2" />
          <span className="fz-call-wave is-3" />
          <b><Store size={34} /></b>
        </div>
        <h2 className="fz-call-name">{first.orderNumber}</h2>
        <p className="fz-call-sub">{first.pieces} قطعة — أكّد التوفر عشان نبدأ التجهيز</p>
        {calls.length > 1 ? <div className="fz-call-more">+{calls.length - 1} أوردر تاني جديد</div> : null}
        <div className="fz-call-actions">
          <button type="button" className="fz-call-btn is-decline" onClick={() => void ack(false)}>
            <span aria-hidden="true"><XCircle size={26} /></span>
            <small>بعدين</small>
          </button>
          <button type="button" className="fz-call-btn is-accept" onClick={() => void ack(true)}>
            <span aria-hidden="true"><ClipboardList size={26} /></span>
            <small>افتح الطلب</small>
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Orders ───────────────────────────────────────────────────────────────────────
function OrdersPanel({ refreshKey, onChanged, restaurant = false }: { refreshKey: number; onChanged: () => void; restaurant?: boolean }) {
  const [group, setGroup] = useState<"open" | "done" | "closed">("open");
  const [orders, setOrders] = useState<ShopOrder[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ orders: ShopOrder[] }>(`/api/supplier/orders?group=${group}`);
      setOrders(data.orders);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [group]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const act = async (order: ShopOrder, action: "accept" | "reject" | "ready" | "handed_over" | "delivered") => {
    let reason: string | undefined;
    if (action === "reject") {
      reason = window.prompt(restaurant ? "سبب الرفض (مثلاً: الوجبة خلصت)" : "سبب الرفض (مثلاً: المقاس مش متوفر)") ?? undefined;
      if (!reason) return;
    }
    setBusy(order.id);
    setError(null);
    try {
      await api("/api/supplier/orders", { method: "PATCH", body: JSON.stringify({ id: order.id, action, reason }) });
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {([
          ["open", "محتاجة شغل"],
          ["done", "اتسلّمت"],
          ["closed", "مرفوضة / ملغية"],
        ] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setGroup(key)} className={`rounded-full px-4 py-2 text-sm font-bold ${group === key ? "bg-pink-600 text-white" : "bg-white/5 text-gray-300 hover:bg-white/10"}`}>
            {label}
          </button>
        ))}
      </div>
      {error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}
      {orders === null ? (
        <div className="text-sm text-gray-400">جارٍ التحميل…</div>
      ) : orders.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-8 text-center text-sm text-gray-400">مفيش طلبات هنا دلوقتي.</div>
      ) : (
        orders.map((order) => (
          <article key={order.id} className="rounded-2xl border border-white/10 bg-gray-950 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <b className="font-mono text-white">{order.orderNumber}</b>
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS[order.status]?.cls ?? "bg-white/10 text-gray-200"}`}>{STATUS[order.status]?.label ?? order.status}</span>
                  <span className="rounded-full bg-white/5 px-3 py-1 text-xs text-gray-300">{order.mode === "ship_direct" ? (restaurant ? "مندوبك بيوصّله للعميلة" : "إنت بتشحنه للعميلة") : order.mode === "courier_pickup" ? "مندوب FitZone هيستلمه منك" : "بيتسلّم للنادي"}</span>
                  {order.orderType === "instant" ? <span className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-bold text-amber-100">⚡ طلب فوري — جهّزه دلوقتي</span> : null}
                  {order.orderType === "scheduled" && order.scheduledFor ? (
                    <span className="rounded-full bg-sky-500/20 px-3 py-1 text-xs font-bold text-sky-100">📅 طلب مسبق — يوصل {when(order.scheduledFor)}</span>
                  ) : null}
                </div>
                <div className="mt-1 text-xs text-gray-500">{when(order.createdAt)}</div>
              </div>
              <div className="text-left">
                <div className="text-xs text-gray-400">مستحقك من الطلب</div>
                <div className="text-lg font-black text-emerald-300">{money(order.supplierTotal)}</div>
              </div>
            </div>

            <div className="mt-3 space-y-2">
              {order.lines.map((line) => (
                <div key={line.id} className="flex items-center gap-3 rounded-xl bg-white/5 p-2">
                  {line.image ? <img src={line.image} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <div className="grid h-12 w-12 place-items-center rounded-lg bg-white/10"><PackageCheck size={20} className="text-gray-400" /></div>}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-white">{line.name}</div>
                    <div className="text-xs text-gray-400">
                      {[line.size && `مقاس ${line.size}`, line.color && `لون ${line.color}`, line.sku && `كود ${line.sku}`].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <div className="text-sm font-black text-white">× {line.quantity}</div>
                </div>
              ))}
            </div>

            {order.delivery ? (
              <div className="mt-3 rounded-xl border border-sky-400/20 bg-sky-500/5 p-3 text-sm text-gray-200">
                <div className="mb-1 flex items-center gap-2 text-xs font-bold text-sky-200"><Truck size={14} /> بيانات التوصيل</div>
                <div>{order.delivery.recipientName} · <span dir="ltr">{order.delivery.recipientPhone}</span></div>
                <div className="text-gray-400">{[order.delivery.governorate, order.delivery.city, order.delivery.address].filter(Boolean).join("، ")}</div>
                {order.delivery.notes ? <div className="text-gray-400">ملاحظة: {order.delivery.notes}</div> : null}
                {order.delivery.collectOnDelivery > 0 ? <div className="mt-1 font-bold text-amber-200">يتحصّل من العميلة: {money(order.delivery.collectOnDelivery)}</div> : <div className="mt-1 text-emerald-200">مدفوع أونلاين — مفيش تحصيل</div>}
              </div>
            ) : null}
            {order.rejectReason ? <div className="mt-3 rounded-xl bg-red-500/10 p-3 text-sm text-red-200">سبب الرفض: {order.rejectReason}</div> : null}

            <div className="mt-3 flex flex-wrap gap-2">
              {order.status === "new" ? (
                <>
                  <button type="button" disabled={busy === order.id} onClick={() => void act(order, "accept")} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"><CheckCircle2 size={16} /> {restaurant ? "قبلت الطلب" : "متوفر — هجهّزه"}</button>
                  <button type="button" disabled={busy === order.id} onClick={() => void act(order, "reject")} className="inline-flex items-center gap-2 rounded-xl bg-red-500/15 px-4 py-2 text-sm font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-50"><XCircle size={16} /> {restaurant ? "مش هقدر" : "مش متوفر"}</button>
                </>
              ) : null}
              {order.status === "accepted" ? (
                <button type="button" disabled={busy === order.id} onClick={() => void act(order, "ready")} className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white hover:bg-sky-500 disabled:opacity-50"><PackageCheck size={16} /> الطلب جاهز</button>
              ) : null}
              {order.status === "ready" && order.mode === "ship_direct" ? (
                <button type="button" disabled={busy === order.id} onClick={() => void act(order, "handed_over")} className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50"><Truck size={16} /> {restaurant ? "خرج مع مندوب المطعم" : "سلّمته لشركة الشحن"}</button>
              ) : null}
              {restaurant && order.status === "handed_over" && order.mode === "ship_direct" ? (
                <button type="button" disabled={busy === order.id} onClick={() => void act(order, "delivered")} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"><CheckCircle2 size={16} /> وصل للعميلة</button>
              ) : null}
              {order.status === "ready" && order.mode === "courier_pickup" ? (
                <button type="button" disabled={busy === order.id} onClick={() => void act(order, "handed_over")} className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50"><Truck size={16} /> سلّمته لمندوب FitZone</button>
              ) : null}
              {order.status === "ready" && order.mode === "via_club" ? <div className="text-xs text-gray-400">النادي هيستلمه منك.</div> : null}
            </div>
          </article>
        ))
      )}
    </div>
  );
}

// ── Products ─────────────────────────────────────────────────────────────────────
/** A product photo from the phone as a JPEG of at most 1600px (~0.3–1 MB). Falls back to the original file. */
async function shrinkPhoto(file: File): Promise<File> {
  const small = file.size <= 1.5 * 1024 * 1024 && /^image\/(jpeg|png|webp)$/.test(file.type);
  if (small) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) return file;
    return new File([blob], (file.name.replace(/\.[^.]+$/, "") || "photo") + ".jpg", { type: "image/jpeg" });
  } catch {
    if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) {
      throw new Error("نوع الصورة ده مش مدعوم على الجهاز. من إعدادات الكاميرا اختار JPG، أو ابعت الصورة لنفسك على واتساب وارفعها من هناك.");
    }
    return file;
  }
}

function ProductsPanel({ onChanged }: { onChanged: () => void }) {
  const [data, setData] = useState<null | { permissions: { canAddProducts: boolean; canEditPrices: boolean; canEditSellingPrices?: boolean; canEditStock?: boolean; settlementMode: string }; kind?: string; categories: Array<{ key: string; label: string }>; products: ShopProduct[] }>(null);
  const [error, setError] = useState<string | null>(null);
  // null = closed, "new" = a new product, otherwise the product being changed.
  const [editing, setEditing] = useState<null | "new" | ShopProduct>(null);
  const adding = editing !== null;
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", description: "", category: "", suggestedPrice: "", supplyPrice: "", sku: "", sizes: "", colors: "", calories: "", protein: "", carbs: "", fat: "" });
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api("/api/supplier/products"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const patch = async (productId: string, body: Record<string, unknown>) => {
    setError(null);
    try {
      await api("/api/supplier/products", { method: "PATCH", body: JSON.stringify({ productId, ...body }) });
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const upload = async (files: File[]) => {
    setUploading(true);
    setError(null);
    try {
      for (const original of files.slice(0, 8)) {
        // Phone photos are large (and some phones save HEIC): shrink to a JPEG first, so the upload is small and accepted.
        const file = await shrinkPhoto(original);
        const fd = new FormData();
        fd.append("file", file);
        fd.append("folder", "products");
        const res = await fetch("/api/admin/uploads", { method: "POST", body: fd });
        const out = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok || !out.url) {
          throw new Error(
            out.error ||
              (res.status === 413 ? "الصورة كبيرة جدًا. جرّب صورة تانية أو صوّرها تاني." : res.status === 401 || res.status === 403 ? "انتهت الجلسة. اخرج وادخل تاني وجرّب." : `تعذر رفع الصورة (${res.status})`),
          );
        }
        setImages((list) => [...list, out.url!].slice(0, 8));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  };

  const emptyForm = { name: "", description: "", category: "", suggestedPrice: "", supplyPrice: "", sku: "", sizes: "", colors: "", calories: "", protein: "", carbs: "", fat: "" };
  const isRestaurant = data?.kind === "restaurant";
  const numText = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  const startNew = () => {
    setForm(emptyForm);
    setImages([]);
    setNotice(null);
    setEditing("new");
  };
  const startEdit = (p: ShopProduct) => {
    const d = p.details;
    setForm({
      name: d?.name ?? p.name,
      description: d?.description ?? "",
      category: d?.category ?? "",
      suggestedPrice: String(p.sellingPrice),
      supplyPrice: p.supplyPrice !== null ? String(p.supplyPrice) : "",
      sku: d?.sku ?? p.sku ?? "",
      sizes: (d?.sizes ?? []).join("، "),
      colors: (d?.colors ?? []).join("، "),
      calories: numText(d?.calories),
      protein: numText(d?.protein),
      carbs: numText(d?.carbs),
      fat: numText(d?.fat),
    });
    setImages(d?.images ?? (p.image ? [p.image] : []));
    setNotice(null);
    setEditing(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const editingProduct = editing && editing !== "new" ? editing : null;
  const editingLive = editingProduct?.approvalStatus === "approved";

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const fields = {
        ...form,
        suggestedPrice: Number(form.suggestedPrice),
        supplyPrice: Number(form.supplyPrice),
        sizes: form.sizes.split(/[,،]/).map((x) => x.trim()).filter(Boolean),
        colors: form.colors.split(/[,،]/).map((x) => x.trim()).filter(Boolean),
        images,
      };
      if (editingProduct) {
        await api("/api/supplier/products", {
          method: "PUT",
          body: JSON.stringify(
            editingLive
              ? { productId: editingProduct.id, name: fields.name, description: fields.description, category: fields.category, sku: fields.sku, sizes: fields.sizes, colors: fields.colors, images, calories: form.calories, protein: form.protein, carbs: form.carbs, fat: form.fat }
              : { productId: editingProduct.id, ...fields, ...(data?.permissions.settlementMode === "cost_price" ? {} : { supplyPrice: undefined }) },
          ),
        });
        setNotice(
          editingLive
            ? "✓ تعديلك اتبعت للإدارة. العملاء هيفضلوا شايفين المنتج القديم لحد ما الإدارة توافق."
            : editingProduct.approvalStatus === "rejected"
              ? "✓ المنتج اتعدّل ورجع للمراجعة تاني."
              : "✓ اتحفظ. المنتج لسه مستني موافقة الإدارة.",
        );
      } else {
        await api("/api/supplier/products", { method: "POST", body: JSON.stringify(fields) });
        setNotice("✓ المنتج اتبعت للمراجعة.");
      }
      setEditing(null);
      setForm(emptyForm);
      setImages([]);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (!data) return <div className="text-sm text-gray-400">{error ?? "جارٍ التحميل…"}</div>;
  const input = "w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-gray-500 focus:border-pink-400 focus:outline-none";
  return (
    <div className="space-y-4">
      {error ? <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}
      {notice ? <div className="rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{notice}</div> : null}
      {data.permissions.canAddProducts ? (
        adding ? (
          <div className="space-y-3 rounded-2xl border border-pink-400/30 bg-pink-500/5 p-4">
            <b className="text-white">{editingProduct ? `تعديل: ${editingProduct.name}` : isRestaurant ? "وجبة جديدة" : "منتج جديد"}</b>
            <p className="text-xs text-gray-400">
              {editingLive
                ? "المنتج ده معروض في المتجر. تعديلك هيروح للإدارة الأول، والعملاء هيفضلوا شايفين المنتج الحالي لحد ما يتوافق عليه. السعر والكمية بيتعدلوا من الأزرار اللي تحت المنتج."
                : editingProduct?.approvalStatus === "rejected"
                  ? "عدّل اللي الإدارة طلبته، والمنتج هيرجع للمراجعة تاني."
                  : "هيتراجع من إدارة FitZone قبل ما ينزل المتجر."}
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              <input className={input} placeholder={isRestaurant ? "اسم الوجبة" : "اسم المنتج"} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              {isRestaurant ? (
                <input className={input} placeholder="قسم في المنيو (مثلاً: سلطات، وجبات رئيسية، سناكس)" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
              ) : (
                <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option value="">التصنيف</option>
                  {data.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              )}
              {editingLive ? null : <input className={input} inputMode="decimal" placeholder="سعر البيع المقترح (ج.م)" value={form.suggestedPrice} onChange={(e) => setForm({ ...form, suggestedPrice: e.target.value })} />}
              {editingLive ? null : data.permissions.settlementMode === "cost_price" ? (
                <input className={input} inputMode="decimal" placeholder="سعر التوريد ليك (ج.م)" value={form.supplyPrice} onChange={(e) => setForm({ ...form, supplyPrice: e.target.value })} />
              ) : (
                <div className="self-center text-xs text-gray-400">حسابك بالعمولة: بتاخد سعر البيع ناقص عمولة FitZone.</div>
              )}
              <input className={input} placeholder={isRestaurant ? "كود الوجبة عندك (اختياري)" : "كود المنتج عندك (اختياري)"} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
              {isRestaurant ? (
                <div className="grid grid-cols-4 gap-2 md:col-span-2">
                  <input className={input} inputMode="numeric" placeholder="سعرات" value={form.calories} onChange={(e) => setForm({ ...form, calories: e.target.value })} />
                  <input className={input} inputMode="decimal" placeholder="بروتين (جم)" value={form.protein} onChange={(e) => setForm({ ...form, protein: e.target.value })} />
                  <input className={input} inputMode="decimal" placeholder="كارب (جم)" value={form.carbs} onChange={(e) => setForm({ ...form, carbs: e.target.value })} />
                  <input className={input} inputMode="decimal" placeholder="دهون (جم)" value={form.fat} onChange={(e) => setForm({ ...form, fat: e.target.value })} />
                </div>
              ) : (
                <>
                  <input className={input} placeholder="المقاسات: S, M, L (اختياري)" value={form.sizes} onChange={(e) => setForm({ ...form, sizes: e.target.value })} />
                  <input className={input} placeholder="الألوان: أسود، وردي (اختياري)" value={form.colors} onChange={(e) => setForm({ ...form, colors: e.target.value })} />
                </>
              )}
            </div>
            <textarea className={input} rows={3} placeholder={isRestaurant ? "مكونات الوجبة ووصفها" : "وصف المنتج"} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <div className="flex flex-wrap items-center gap-2">
              {images.map((url) => (
                <button key={url} type="button" onClick={() => setImages((list) => list.filter((x) => x !== url))} title="شيل الصورة" className="relative">
                  <img src={url} alt="" className="h-16 w-16 rounded-lg object-cover" />
                  <span className="absolute -top-1 -left-1 grid h-5 w-5 place-items-center rounded-full bg-red-600 text-xs text-white">×</span>
                </button>
              ))}
              <label className="grid h-16 w-16 cursor-pointer place-items-center rounded-lg border border-dashed border-white/20 text-xs text-gray-400">
                {uploading ? "…" : "+ صورة"}
                <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length) void upload(fs); e.target.value = ""; }} />
              </label>
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={saving} onClick={() => void submit()} className="rounded-xl bg-pink-600 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? "جارٍ الإرسال…" : editingLive ? "ابعت التعديل للإدارة" : editingProduct?.approvalStatus === "rejected" ? "احفظ وابعته للمراجعة تاني" : editingProduct ? "احفظ التعديل" : "ابعته للمراجعة"}</button>
              <button type="button" onClick={() => setEditing(null)} className="rounded-xl bg-white/5 px-4 py-2 text-sm text-gray-300">إلغاء</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={startNew} className="inline-flex items-center gap-2 rounded-xl bg-pink-600 px-4 py-2 text-sm font-bold text-white"><PackagePlus size={16} /> {isRestaurant ? "ضيف وجبة جديدة" : "ضيف منتج جديد"}</button>
        )
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {data.products.map((p) => (
          <div key={p.id} className="flex gap-3 rounded-2xl border border-white/10 bg-gray-950 p-3">
            {p.image ? <img src={p.image} alt="" className="h-20 w-20 rounded-xl object-cover" /> : <div className="grid h-20 w-20 place-items-center rounded-xl bg-white/5"><PackageCheck size={22} className="text-gray-500" /></div>}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="truncate font-bold text-white">{p.name}</div>
              <div className="text-xs text-gray-400">سعر البيع: {money(p.sellingPrice)}{p.supplyPrice !== null ? ` · توريدك: ${money(p.supplyPrice)}` : ""}</div>
              <div className="flex flex-wrap gap-1 text-[11px]">
                {p.approvalStatus === "pending" ? <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-200">مستني موافقة</span> : null}
                {p.approvalStatus === "rejected" ? <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-red-200">اترفض</span> : null}
                {p.approvalStatus === "approved" ? <span className={`rounded-full px-2 py-0.5 ${p.onSale ? "bg-emerald-500/15 text-emerald-200" : "bg-gray-700 text-gray-300"}`}>{p.onSale ? (isRestaurant ? "معروضة في المنيو" : "معروض في المتجر") : "مش معروض"}</span> : null}
                {p.stock !== null ? (
                  <span className="rounded-full bg-white/5 px-2 py-0.5 text-gray-300">
                    {p.stockLockedReason === "club_stock" ? "في مخزن النادي" : "المتاح للبيع"}: {p.stock}
                  </span>
                ) : null}
              </div>
              {p.approvalNote ? <div className="text-xs text-gray-400">ملاحظة الإدارة: {p.approvalNote}</div> : null}
              {p.editPending ? <div className="text-xs text-sky-200">✏️ في تعديل منك مستني موافقة الإدارة — المعروض دلوقتي هو القديم.</div> : null}
              {p.editNote ? <div className="text-xs text-red-200">الإدارة رفضت آخر تعديل: {p.editNote}</div> : null}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {data.permissions.canAddProducts ? (
                  <button type="button" onClick={() => startEdit(p)} className="rounded-lg bg-violet-600/20 px-3 py-1.5 text-xs font-bold text-violet-100 hover:bg-violet-600/30">
                    {p.approvalStatus === "rejected" ? "✏️ عدّل وابعته تاني" : "✏️ تعديل التفاصيل والصور"}
                  </button>
                ) : null}
                <button type="button" onClick={() => void patch(p.id, { available: !p.available })} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${p.available ? "bg-emerald-600/20 text-emerald-200" : "bg-red-500/15 text-red-200"}`}>
                  {p.available ? (isRestaurant ? "✓ متاحة النهارده" : "✓ متوفر عندي") : (isRestaurant ? "✕ خلصت النهارده" : "✕ خلصان عندي")}
                </button>
                {data.permissions.canEditSellingPrices ? (
                  <button
                    type="button"
                    onClick={() => {
                      const v = window.prompt(
                        `سعر البيع الجديد للعميلة (ج.م)${p.approvalStatus === "approved" ? " — هيتغير في المتجر على طول للطلبات الجديدة" : ""}`,
                        String(p.sellingPrice),
                      );
                      if (v !== null && v.trim()) void patch(p.id, { sellingPrice: Number(v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d.]/g, "")) });
                    }}
                    className="rounded-lg bg-pink-600/20 px-3 py-1.5 text-xs font-bold text-pink-100 hover:bg-pink-600/30"
                  >
                    تعديل سعر البيع
                  </button>
                ) : null}
                {data.permissions.canEditStock ? (
                  p.stockLockedReason ? (
                    <span className="rounded-lg bg-white/5 px-3 py-1.5 text-[11px] text-gray-400">
                      {p.stockLockedReason === "club_stock" ? "الكمية في مخزن النادي: بتتعدل من الإدارة" : "ليه مقاسات/ألوان: الكمية من الإدارة"}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const v = window.prompt(
                          "الكمية المتاحة للبيع دلوقتي (عدد القطع)",
                          p.stock !== null ? String(p.stock) : "",
                        );
                        if (v === null || !v.trim()) return;
                        const digits = v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d]/g, "");
                        if (digits) void patch(p.id, { availableQty: Number(digits) });
                      }}
                      className="rounded-lg bg-sky-600/20 px-3 py-1.5 text-xs font-bold text-sky-100 hover:bg-sky-600/30"
                    >
                      تعديل الكمية
                    </button>
                  )
                ) : null}
                {data.permissions.canEditPrices ? (
                  <button
                    type="button"
                    onClick={() => {
                      const v = window.prompt("سعر التوريد الجديد (ج.م)", String(p.supplyPrice ?? ""));
                      if (v !== null && v.trim()) void patch(p.id, { supplyPrice: Number(v) });
                    }}
                    className="rounded-lg bg-white/5 px-3 py-1.5 text-xs text-gray-200 hover:bg-white/10"
                  >
                    تعديل سعر التوريد
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ))}
        {data.products.length === 0 ? <div className="rounded-2xl border border-white/10 bg-white/5 p-6 text-sm text-gray-400">{isRestaurant ? "لسه مفيش وجبات. ضيف أول وجبة، وهتظهر في المنيو بعد موافقة الإدارة." : "مفيش منتجات مربوطة بمحلك لسه."}</div> : null}
      </div>
    </div>
  );
}

// ── Statements ───────────────────────────────────────────────────────────────────
function StatementsPanel({ due }: { due: number }) {
  const [rows, setRows] = useState<Statement[] | null>(null);
  useEffect(() => {
    void api<{ statements: Statement[] }>("/api/supplier/statements").then((d) => setRows(d.statements)).catch(() => setRows([]));
  }, []);
  const day = (at: string) => new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short", year: "numeric" }).format(new Date(at));
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/5 p-4">
        <div className="text-xs text-emerald-200">مستحقات لسه ماتسوّتش (طلبات وصلت)</div>
        <div className="text-2xl font-black text-white">{money(due)}</div>
      </div>
      {rows === null ? <div className="text-sm text-gray-400">جارٍ التحميل…</div> : null}
      {rows?.length === 0 ? <div className="text-sm text-gray-400">مفيش كشوف حساب لسه.</div> : null}
      {rows?.map((s) => (
        <div key={s.id} className="rounded-2xl border border-white/10 bg-gray-950 p-4 text-sm text-gray-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="font-mono text-white">{s.number}</b>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${s.status === "paid" ? "bg-emerald-500/15 text-emerald-200" : "bg-amber-500/15 text-amber-200"}`}>{s.status === "paid" ? "اتدفع" : "مستني الدفع"}</span>
          </div>
          <div className="mt-1 text-xs text-gray-400">من {day(s.periodFrom)} لـ {day(s.periodTo)}</div>
          <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
            <div>مستحق: <b>{money(s.supplierDue)}</b></div>
            <div>خصم مرتجعات: <b>{money(s.returnsDeduction)}</b></div>
            <div>تسويات: <b>{money(s.adjustments)}</b></div>
            <div>الصافي: <b className="text-emerald-300">{money(s.netPayable)}</b></div>
          </div>
          {s.status === "paid" ? <div className="mt-2 text-xs text-gray-400">اتدفع {money(s.paidAmount)} {s.paidAt ? `يوم ${day(s.paidAt)}` : ""} {s.paymentReference ? `· مرجع ${s.paymentReference}` : ""}</div> : null}
        </div>
      ))}
    </div>
  );
}

export default function SupplierPortal() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"orders" | "products" | "restaurant" | "plans" | "statements" | "referrals">("orders");
  const [refreshKey, setRefreshKey] = useState(0);

  const loadMe = useCallback(async () => {
    try {
      setMe(await api<Me>("/api/supplier/me"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void loadMe();
  }, [loadMe, refreshKey]);

  if (error && !me) return <div className="rounded-2xl bg-red-500/10 p-6 text-red-200">{error}</div>;
  if (!me) return <div className="text-gray-400">جارٍ التحميل…</div>;
  const bump = () => setRefreshKey((k) => k + 1);
  const isRestaurant = me.supplier.kind === "restaurant";

  return (
    <div className="space-y-5">
      <NewOrderRinger onOpen={() => { setTab("orders"); bump(); }} />
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-3xl border border-white/10 bg-gradient-to-l from-pink-700/30 to-violet-800/20 p-5">
        <div>
          <div className="flex items-center gap-2 text-xs text-pink-200"><Store size={14} /> {isRestaurant ? "بوابة المطعم" : "بوابة المحل"}</div>
          <h1 className="mt-1 text-2xl font-black text-white">{isRestaurant ? me.supplier.publicName || me.supplier.name : me.supplier.name}</h1>
          <p className="mt-1 text-xs text-gray-300">
            {isRestaurant
              ? me.supplier.fulfillmentMode === "ship_direct" ? "بتجهّز الطلب ومندوبك بيوصّله" : "بتجهّز الطلب ومندوب FitZone بيستلمه منك"
              : me.supplier.fulfillmentMode === "ship_direct" ? "بتجهّز الطلب وتسلّمه لشركة الشحن بنفسك" : me.supplier.fulfillmentMode === "courier_pickup" ? "بتجهّز الطلب ومندوب FitZone بيستلمه منك" : "بتجهّز الطلب والنادي بيستلمه منك"} ·{" "}
            {me.supplier.settlementMode === "commission" ? "حسابك بالعمولة" : "حسابك بسعر التوريد"}
          </p>
        </div>
        <SupportCallDeviceButton endpoint="/api/supplier/call-device" storageKey="fz-supplier-order-device" onLabel="رنة الطلبات شغالة" offLabel="فعّل رنة الطلبات على الجهاز ده" title="رنة لما يوصل أوردر جديد" doneHint="تمام — الجهاز ده هيرن أول ما يوصل أوردر جديد." />
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "طلبات جديدة", value: me.counts.waiting, icon: Bell },
          { label: "طلبات شغالة", value: me.counts.open, icon: ClipboardList },
          { label: isRestaurant ? "وجباتي" : "منتجاتي", value: me.counts.products, icon: PackageCheck },
          { label: "مستحقاتي", value: money(me.unsettledDue), icon: Receipt },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-white/10 bg-gray-950 p-4">
            <card.icon size={18} className="text-pink-300" />
            <div className="mt-2 text-xl font-black text-white">{card.value}</div>
            <div className="text-xs text-gray-400">{card.label}</div>
          </div>
        ))}
      </div>

      <nav className="flex flex-wrap gap-2">
        {([
          ["orders", "الطلبات", ClipboardList],
          ["products", isRestaurant ? "المنيو" : "المنتجات والتوفر", PackageCheck],
          ...(isRestaurant ? ([["restaurant", "صفحة المطعم والمواعيد", Store], ["plans", "باقات الاشتراك", CalendarDays]] as const) : []),
          ["statements", "كشوف الحساب", Receipt],
          ...(me.partner ? ([["referrals", "الإحالات والعمولات", Link2]] as const) : []),
        ] as const).map(([key, label, Icon]) => (
          <button key={key} type="button" onClick={() => setTab(key)} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold ${tab === key ? "bg-white text-gray-900" : "bg-white/5 text-gray-200 hover:bg-white/10"}`}>
            <Icon size={16} /> {label}
            {key === "orders" && me.counts.waiting > 0 ? <span className="rounded-full bg-pink-600 px-2 text-xs text-white">{me.counts.waiting}</span> : null}
          </button>
        ))}
      </nav>

      {tab === "orders" ? <OrdersPanel refreshKey={refreshKey} onChanged={() => void loadMe()} restaurant={isRestaurant} /> : null}
      {tab === "restaurant" && isRestaurant ? <RestaurantPagePanel /> : null}
      {tab === "plans" && isRestaurant ? <RestaurantPlansPanel /> : null}
      {tab === "products" ? <ProductsPanel onChanged={() => void loadMe()} /> : null}
      {tab === "statements" ? <StatementsPanel due={me.unsettledDue} /> : null}
      {tab === "referrals" && me.partner ? (
        me.partner.isActive ? (
          <Partners viewMode="partner" />
        ) : (
          <div className="rounded-2xl border border-white/10 bg-gray-950 p-6 text-sm text-gray-300">حساب الإحالة بتاعك موقوف حالياً. كلّم إدارة FitZone.</div>
        )
      ) : null}
    </div>
  );
}
