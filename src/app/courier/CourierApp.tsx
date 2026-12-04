"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Courier app (web; the Android app wraps this same page).
 * Flow: sign in with a code on his phone → switch "available" on (sends his location) → an order is offered
 * with a countdown → accept → map to the shop → "picked up" (the customer gets a code by SMS) → map to the
 * customer → enter her code → "delivered". The wallet shows the cash he holds and his fees.
 * Text addresses the courier in the masculine.
 */

type Pickup = { name: string; phone: string | null; address: string | null; link: string | null };
type CourierOrder = {
  id: string;
  ref: string;
  status: string;
  pickedUp: boolean;
  cashToCollect: number;
  fee: number | null;
  pieces: number;
  items: string[];
  pickups: Pickup[];
  shopsReady: boolean;
  customer: { name: string; phone: string | null; address: string | null; link: string | null; pinned: boolean } | null;
  codeTriesLeft: number;
};
type State = {
  courier: { name: string; online: boolean; cashLimit: number; hasLocation: boolean };
  offer: { id: string; distanceKm: number | null; secondsLeft: number; order: CourierOrder } | null;
  orders: CourierOrder[];
  wallet: { cashInHand: number; feesOnCash: number; toHandOver: number; deliveredToday: number; earnedToday: number };
};

// Inside the Android app (Capacitor) the page gets native plugins: location with the screen off, and push.
type Listener = { remove: () => Promise<void> | void };
// The app's plugins are called through window.Capacitor.Plugins: there a method that keeps calling back
// (addWatcher, addListener) hands back its id or handle directly instead of a promise, and any call can throw.
// Every native call goes through this so a plugin surprise shows a message instead of breaking the page.
const settle = <T,>(fn: () => T | Promise<T>): Promise<T> => {
  try {
    return Promise.resolve(fn());
  } catch (e) {
    return Promise.reject(e);
  }
};
type NativeBridge = {
  isNativePlatform?: () => boolean;
  Plugins: {
    PushNotifications?: {
      createChannel: (c: Record<string, unknown>) => Promise<void>;
      requestPermissions: () => Promise<{ receive: string }>;
      register: () => Promise<void>;
      addListener: (event: string, cb: (data: { value?: string }) => void) => Promise<Listener> | Listener;
    };
    BackgroundGeolocation?: {
      addWatcher: (
        options: Record<string, unknown>,
        cb: (loc?: { latitude: number; longitude: number }, err?: { code?: string; message?: string }) => void,
      ) => Promise<string> | string;
      removeWatcher: (o: { id: string }) => Promise<void>;
      openSettings: () => Promise<void>;
    };
  };
};
const native = (): NativeBridge | null => {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as { Capacitor?: NativeBridge }).Capacitor;
  return cap?.isNativePlatform?.() ? cap : null;
};

const money = (n: number | null | undefined) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(Number(n ?? 0))} ج`;
const POLL_MS = 10_000;

async function call<T>(url: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const res = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json", "X-FZ-Courier-App": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}

function beep(ctx: AudioContext | null) {
  try {
    if (!ctx) return;
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.35;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      osc.start(t);
      osc.stop(t + 0.3);
    }
  } catch {
    /* sound is a bonus */
  }
}

function Login({ onDone }: { onDone: () => void }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setMsg(null);
    const r = await call("/api/courier/auth/send", { phone });
    setBusy(false);
    if (!r.ok) return setMsg(r.data.error ?? "حصل خطأ");
    setSent(true);
    setMsg("بعتنالك كود في رسالة.");
  };
  const verify = async () => {
    setBusy(true);
    setMsg(null);
    const r = await call("/api/courier/auth/verify", { phone, code });
    setBusy(false);
    if (!r.ok) return setMsg(r.data.error ?? "حصل خطأ");
    onDone();
  };
  return (
    <div className="mx-auto flex min-h-[80vh] max-w-sm flex-col justify-center gap-4 p-6">
      <img src="/brand/logo-white.webp" alt="FIT ZONE" className="mx-auto h-20 w-auto" />
      <h1 className="text-center text-2xl font-black text-white">تطبيق المندوب</h1>
      <input className="rounded-2xl border border-white/15 bg-white/5 px-4 py-4 text-center text-lg text-white" dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={sent} />
      {sent ? (
        <input className="rounded-2xl border border-white/15 bg-white/5 px-4 py-4 text-center text-2xl tracking-[0.4em] text-white" dir="ltr" inputMode="numeric" autoComplete="one-time-code" placeholder="الكود" value={code} onChange={(e) => setCode(e.target.value)} />
      ) : null}
      <button type="button" disabled={busy} onClick={() => void (sent ? verify() : send())} className="rounded-2xl bg-pink-600 py-4 text-lg font-black text-white disabled:opacity-50">
        {busy ? "..." : sent ? "دخول" : "ابعتلي الكود"}
      </button>
      {sent ? <button type="button" className="text-sm text-gray-400 underline" onClick={() => { setSent(false); setCode(""); }}>غيّر الرقم</button> : null}
      {msg ? <div className="rounded-xl bg-white/5 p-3 text-center text-sm text-gray-200">{msg}</div> : null}
    </div>
  );
}

function PickupList({ pickups }: { pickups: Pickup[] }) {
  return (
    <div className="space-y-2">
      {pickups.map((p, i) => (
        <div key={i} className="rounded-2xl bg-white/5 p-3">
          <div className="font-bold text-white">📦 {p.name}</div>
          {p.address ? <div className="text-sm text-gray-400">{p.address}</div> : null}
          <div className="mt-2 flex flex-wrap gap-2">
            {p.link ? <a href={p.link} target="_blank" rel="noreferrer" className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white">🧭 افتح الطريق</a> : null}
            {p.phone ? <a href={`tel:${p.phone}`} className="rounded-xl bg-white/10 px-4 py-2 text-sm font-bold text-white">📞 اتصل</a> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function OrderCard({ order, act }: { order: CourierOrder; act: (id: string, body: Record<string, unknown>) => Promise<string | null> }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    const error = await act(order.id, body);
    setBusy(false);
    if (error) setMsg(error);
  };
  return (
    <div className="space-y-3 rounded-3xl border border-white/10 bg-white/[.04] p-4">
      <div className="flex items-center justify-between">
        <b className="font-mono text-white">#{order.ref}</b>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${order.pickedUp ? "bg-emerald-500/20 text-emerald-200" : "bg-amber-500/20 text-amber-200"}`}>
          {order.pickedUp ? "في الطريق للعميلة" : "رايح تستلم"}
        </span>
      </div>
      <div className="text-sm text-gray-300">{order.items.join(" · ")}</div>
      <div className="flex flex-wrap gap-3 text-sm">
        <span className="rounded-xl bg-amber-500/15 px-3 py-1.5 font-bold text-amber-200">{order.cashToCollect > 0 ? `حصّل ${money(order.cashToCollect)}` : "مدفوع — ماتحصّلش"}</span>
        {order.fee != null ? <span className="rounded-xl bg-white/10 px-3 py-1.5 text-gray-200">أجرتك {money(order.fee)}</span> : null}
      </div>

      {!order.pickedUp ? (
        <>
          <PickupList pickups={order.pickups} />
          {!order.shopsReady ? <div className="text-xs text-amber-300">المحل لسه بيجهّز الطلب — اتصل بيه قبل ما تروح.</div> : null}
          <button type="button" disabled={busy} onClick={() => { if (confirm("استلمت الطلب كامل؟")) void run({ action: "picked_up" }); }} className="w-full rounded-2xl bg-pink-600 py-4 text-lg font-black text-white disabled:opacity-50">
            ✅ استلمت الطلب
          </button>
        </>
      ) : (
        <>
          {order.customer ? (
            <div className="rounded-2xl bg-white/5 p-3">
              <div className="font-bold text-white">👤 {order.customer.name}</div>
              {order.customer.address ? <div className="text-sm text-gray-400">{order.customer.address}</div> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                {order.customer.link ? <a href={order.customer.link} target="_blank" rel="noreferrer" className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white">🧭 {order.customer.pinned ? "افتح الطريق" : "دوّر على العنوان"}</a> : null}
                {order.customer.phone ? <a href={`tel:${order.customer.phone}`} className="rounded-xl bg-white/10 px-4 py-2 text-sm font-bold text-white">📞 اتصل بالعميلة</a> : null}
              </div>
            </div>
          ) : null}
          <div className="space-y-2 rounded-2xl bg-white/5 p-3">
            <div className="text-sm text-gray-300">اطلب من العميلة الكود اللي وصلها في رسالة (4 أرقام).</div>
            <input className="w-full rounded-2xl border border-white/15 bg-black/30 px-4 py-3 text-center text-2xl tracking-[0.5em] text-white" dir="ltr" inputMode="numeric" maxLength={4} placeholder="----" value={code} onChange={(e) => setCode(e.target.value)} />
            <button type="button" disabled={busy || code.trim().length < 4} onClick={() => void run({ action: "delivered", code })} className="w-full rounded-2xl bg-emerald-600 py-4 text-lg font-black text-white disabled:opacity-50">
              🎉 سلّمت الطلب{order.cashToCollect > 0 ? ` وحصّلت ${money(order.cashToCollect)}` : ""}
            </button>
          </div>
        </>
      )}
      <button type="button" disabled={busy} className="text-sm text-red-300 underline" onClick={() => { const r = prompt("إيه المشكلة؟ (مثلاً: العميلة مش بترد / رفضت الطلب)"); if (r) void run({ action: "problem", reason: r }).then(() => setMsg("وصلت للإدارة.")); }}>
        فيه مشكلة؟ بلّغ الإدارة
      </button>
      {msg ? <div className="rounded-xl bg-red-500/10 p-3 text-sm text-red-200">{msg}</div> : null}
    </div>
  );
}

export default function CourierApp() {
  const [state, setState] = useState<State | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [offerLeft, setOfferLeft] = useState(0);
  const coords = useRef<{ lat: number; lng: number } | null>(null);
  const watchId = useRef<number | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);
  const lastOfferId = useRef<string | null>(null);
  const bgWatcher = useRef<string | null>(null);
  const lastBgSync = useRef(0);
  const pushReady = useRef(false);
  const [pushWarning, setPushWarning] = useState<string | null>(null);
  const online = state?.courier.online ?? false;
  const signedIn = state !== null;

  const sync = useCallback(async (update?: { online?: boolean }) => {
    const body = { ...(update ?? {}), ...(coords.current ?? {}) };
    const r = await call<State>("/api/courier/state", body);
    if (r.status === 401) {
      setSignedOut(true);
      setState(null);
      return;
    }
    if (!r.ok) {
      setError(r.data.error ?? "مش قادر أوصل للسيرفر");
      return;
    }
    setError(null);
    setSignedOut(false);
    setState(r.data);
    setOfferLeft(r.data.offer?.secondsLeft ?? 0);
    const offerId = r.data.offer?.id ?? null;
    if (offerId && offerId !== lastOfferId.current) {
      beep(audio.current);
      try { navigator.vibrate?.([400, 200, 400, 200, 400]); } catch { /* optional */ }
    }
    lastOfferId.current = offerId;
  }, []);

  // First load + polling while the page is open.
  useEffect(() => {
    const first = setTimeout(() => void sync(), 0);
    const timer = setInterval(() => { if (document.visibilityState === "visible") void sync(); }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void sync(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [sync]);

  // Offer countdown.
  useEffect(() => {
    if (offerLeft <= 0) return;
    const t = setTimeout(() => setOfferLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [offerLeft]);

  // Android app: ask once for notifications and send the phone's token to the server.
  useEffect(() => {
    const cap = native();
    const push = cap?.Plugins.PushNotifications;
    if (!signedIn || !push || pushReady.current) return;
    pushReady.current = true;
    const listeners: Listener[] = [];
    void (async () => {
      try {
        await push.createChannel({ id: "orders", name: "طلبات جديدة", description: "تنبيه لما يجيلك طلب توصيل", importance: 5, visibility: 1, vibration: true, lights: true });
        const perm = await push.requestPermissions();
        if (perm.receive !== "granted") {
          setPushWarning("الإشعارات مقفولة — مش هتعرف بالطلبات والتطبيق مقفول. افتحها من إعدادات التطبيق.");
          return;
        }
        listeners.push(await settle(() => push.addListener("registration", (t) => { if (t.value) void call("/api/courier/push-token", { token: t.value }); })));
        listeners.push(await settle(() => push.addListener("pushNotificationReceived", () => void sync())));
        listeners.push(await settle(() => push.addListener("pushNotificationActionPerformed", () => void sync())));
        await push.register();
      } catch {
        setPushWarning("مقدرناش نفعّل الإشعارات على الموبايل ده.");
      }
    })();
    return () => { for (const l of listeners) void settle(() => l?.remove?.()).catch(() => null); };
  }, [signedIn, sync]);

  // Android app: location keeps coming with the screen off (a "available for delivery" notification shows).
  useEffect(() => {
    const geo = native()?.Plugins.BackgroundGeolocation;
    if (!geo) return;
    if (!online) {
      const id = bgWatcher.current;
      if (id) void settle(() => geo.removeWatcher({ id })).catch(() => null);
      bgWatcher.current = null;
      return;
    }
    let cancelled = false;
    void settle(() => geo.addWatcher(
        { backgroundTitle: "FitZone: متاح للتوصيل", backgroundMessage: "التطبيق بيبعت مكانك عشان الطلبات توصلك", requestPermissions: true, stale: false, distanceFilter: 0 },
        (loc, err) => {
          if (err) {
            if (err.code === "NOT_AUTHORIZED") setGeoError("الموقع مقفول للتطبيق. اسمح بيه من الإعدادات (دوس هنا).");
            return;
          }
          if (!loc) return;
          coords.current = { lat: loc.latitude, lng: loc.longitude };
          setGeoError(null);
          // Check in at most every 30 seconds: keeps him "available" and runs the dispatch.
          if (Date.now() - lastBgSync.current > 30_000) {
            lastBgSync.current = Date.now();
            void sync();
          }
        },
      ))
      .then((id) => {
        if (cancelled) void settle(() => geo.removeWatcher({ id })).catch(() => null);
        else bgWatcher.current = id;
      })
      .catch(() => setGeoError("مقدرناش نشغّل تتبع الموقع."));
    return () => {
      cancelled = true;
      const id = bgWatcher.current;
      if (id) void settle(() => geo.removeWatcher({ id })).catch(() => null);
      bgWatcher.current = null;
    };
  }, [online, sync]);

  // Location + keep the screen on while available (browser; the Android app uses the watcher above).
  useEffect(() => {
    if (native()?.Plugins.BackgroundGeolocation) return;
    if (!online) {
      if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current);
      watchId.current = null;
      void wakeLock.current?.release().catch(() => null);
      wakeLock.current = null;
      return;
    }
    if (!navigator.geolocation) {
      setGeoError("الموبايل ده مش بيدعم تحديد المكان.");
      return;
    }
    const onSpot = (p: GeolocationPosition) => {
      coords.current = { lat: p.coords.latitude, lng: p.coords.longitude };
      setGeoError(null);
    };
    const onFail = (e: GeolocationPositionError) => {
      if (e.code === e.PERMISSION_DENIED) {
        setGeoError("الموقع مقفول. دوس على القفل 🔒 جنب العنوان ← الأذونات ← الموقع: سماح، وبعدين اقفل «متاح» وافتحه تاني.");
        return;
      }
      // GPS is slow indoors: take the rough (network) location instead of waiting.
      navigator.geolocation.getCurrentPosition(onSpot, () => setGeoError("مش قادر أعرف مكانك. شغّل الـ GPS من الإعدادات السريعة."), { enableHighAccuracy: false, maximumAge: 60000, timeout: 20000 });
    };
    watchId.current = navigator.geolocation.watchPosition(onSpot, onFail, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => { wakeLock.current = l; }).catch(() => null);
    return () => {
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    };
  }, [online]);

  const toggleOnline = async () => {
    // A tap is needed before the phone lets the page play sounds.
    if (!audio.current) {
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audio.current = new Ctx();
      } catch { /* no sound */ }
    }
    void audio.current?.resume().catch(() => null);
    if (!online && navigator.geolocation) {
      await new Promise<void>((resolve) =>
        navigator.geolocation.getCurrentPosition(
          (p) => { coords.current = { lat: p.coords.latitude, lng: p.coords.longitude }; resolve(); },
          () => { setGeoError("لازم تسمح للتطبيق يعرف مكانك عشان الطلبات توصلك."); resolve(); },
          { enableHighAccuracy: true, timeout: 15000 },
        ),
      );
    }
    await sync({ online: !online });
  };

  const answerOffer = async (action: "accept" | "decline") => {
    if (!state?.offer) return;
    const r = await call(`/api/courier/offers/${state.offer.id}`, { action });
    if (!r.ok) setError(r.data.error ?? "حصل خطأ");
    await sync();
  };
  const act = async (id: string, body: Record<string, unknown>) => {
    const r = await call<{ codeSent?: boolean }>(`/api/courier/orders/${id}`, body);
    await sync();
    if (!r.ok) return r.data.error ?? "حصل خطأ";
    if (body.action === "picked_up" && r.data.codeSent === false) return "تنبيه: الرسالة بالكود ماوصلتش للعميلة. اطلب من الإدارة تبعتهولها.";
    return null;
  };
  const logout = async () => {
    if (!confirm("تسجيل خروج؟")) return;
    await call("/api/courier/auth/logout", {});
    setSignedOut(true);
    setState(null);
  };

  if (signedOut) return <main dir="rtl" className="min-h-screen bg-[#1a0812]"><Login onDone={() => void sync()} /></main>;
  if (!state) return <main dir="rtl" className="flex min-h-screen items-center justify-center bg-[#1a0812] text-gray-400">{error ?? "جاري التحميل..."}</main>;

  const { courier, offer, orders, wallet } = state;
  return (
    <main dir="rtl" className="min-h-screen bg-[#1a0812] pb-16 text-white">
      <div className="mx-auto max-w-md space-y-4 p-4">
        <header className="flex items-center justify-between">
          <div>
            <div className="text-xs text-gray-400">أهلاً</div>
            <div className="text-xl font-black">{courier.name}</div>
          </div>
          <button type="button" onClick={() => void logout()} className="rounded-xl bg-white/5 px-3 py-2 text-xs text-gray-400">خروج</button>
        </header>

        <button type="button" onClick={() => void toggleOnline()} className={`w-full rounded-3xl py-5 text-xl font-black shadow-lg ${online ? "bg-emerald-600 text-white" : "bg-white/10 text-gray-200"}`}>
          {online ? "🟢 متاح للتوصيل — دوس عشان تقفل" : "⚪ مش متاح — دوس عشان تبدأ"}
        </button>
        {online ? <div className="text-center text-xs text-gray-400">سيب الصفحة مفتوحة والشاشة منوّرة عشان الطلبات توصلك.</div> : null}
        {geoError ? (
          <button type="button" onClick={() => void settle(() => native()?.Plugins.BackgroundGeolocation?.openSettings()).catch(() => null)} className="w-full rounded-2xl bg-red-500/15 p-3 text-start text-sm text-red-200">{geoError}</button>
        ) : null}
        {pushWarning ? <div className="rounded-2xl bg-amber-500/15 p-3 text-sm text-amber-100">{pushWarning}</div> : null}
        {online && !geoError && !courier.hasLocation ? (
          <div className="rounded-2xl bg-amber-500/15 p-3 text-sm text-amber-100">لسه مكانك ماوصلش. اتأكد إن الـ GPS شغال وإنك سمحت للصفحة بالموقع — الطلبات بتروح للأقرب الأول.</div>
        ) : null}
        {error ? <div className="rounded-2xl bg-red-500/15 p-3 text-sm text-red-200">{error}</div> : null}

        {offer && offerLeft > 0 ? (
          <div className="space-y-3 rounded-3xl border-2 border-pink-500 bg-pink-600/15 p-4">
            <div className="flex items-center justify-between">
              <b className="text-lg">🔔 طلب جديد</b>
              <span className="rounded-full bg-pink-600 px-3 py-1 font-mono text-lg font-black">{offerLeft}</span>
            </div>
            <div className="text-sm text-gray-200">{offer.distanceKm != null ? `المسافة لمكان الاستلام تقريبًا ${offer.distanceKm} كم` : null}</div>
            <div className="space-y-1 text-sm">
              {offer.order.pickups.map((p, i) => <div key={i}>📦 {p.name}</div>)}
              <div>{offer.order.pieces} قطعة · {offer.order.cashToCollect > 0 ? `تحصيل ${money(offer.order.cashToCollect)}` : "مدفوع"}</div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" onClick={() => void answerOffer("accept")} className="col-span-2 rounded-2xl bg-emerald-600 py-4 text-lg font-black">قبول</button>
              <button type="button" onClick={() => void answerOffer("decline")} className="rounded-2xl bg-white/10 py-4 font-bold">رفض</button>
            </div>
          </div>
        ) : null}

        {orders.map((o) => <OrderCard key={`${o.id}-${o.pickedUp}`} order={o} act={act} />)}
        {orders.length === 0 && !(offer && offerLeft > 0) ? (
          <div className="rounded-3xl bg-white/[.03] p-6 text-center text-sm text-gray-400">{online ? "مستني طلبات... 🛵" : "مفيش طلبات معاك."}</div>
        ) : null}

        <section className="space-y-2 rounded-3xl border border-white/10 bg-white/[.04] p-4">
          <div className="font-black">💼 المحفظة</div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-2xl bg-white/5 p-3"><div className="text-xs text-gray-400">كاش معاك</div><div className="text-lg font-black text-amber-200">{money(wallet.cashInHand)}</div></div>
            <div className="rounded-2xl bg-white/5 p-3"><div className="text-xs text-gray-400">أجرتك منه</div><div className="text-lg font-black text-emerald-200">{money(wallet.feesOnCash)}</div></div>
            <div className="col-span-2 rounded-2xl bg-white/5 p-3"><div className="text-xs text-gray-400">المطلوب توريده للشركة</div><div className="text-2xl font-black">{money(wallet.toHandOver)}</div></div>
            <div className="rounded-2xl bg-white/5 p-3"><div className="text-xs text-gray-400">سلّمت النهارده</div><div className="text-lg font-black">{wallet.deliveredToday} طلب</div></div>
            <div className="rounded-2xl bg-white/5 p-3"><div className="text-xs text-gray-400">كسبت النهارده</div><div className="text-lg font-black">{money(wallet.earnedToday)}</div></div>
          </div>
          <div className="text-xs text-gray-500">أقصى كاش مسموح يبقى معاك: {money(courier.cashLimit)} — ورّد قبل ما توصله عشان الطلبات تفضل توصلك.</div>
        </section>
      </div>
    </main>
  );
}
