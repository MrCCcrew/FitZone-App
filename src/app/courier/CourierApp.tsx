"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { makeT, setLang, useLang, type Lang } from "./i18n";
import CallLayer from "./call";
import { Avatar, BottomNav, HomeTab, Login, OrdersTab, ProfileTab, WalletTab, call, type State, type Tab } from "./parts";

/**
 * Courier app (web; the Android app wraps this same page).
 * Flow: sign in with a code on his phone → switch "available" on (sends his location) → an order is offered
 * with a countdown → accept → map to the shop → "picked up" (the customer gets a code by SMS) → map to the
 * customer → enter her code → "delivered".
 * Tabs: home (switch, today's numbers, offer, open orders) · my orders (history by date) · wallet (cash now,
 * earnings and hand-overs by date) · account (photo, details, call the office, language, sign out).
 * Arabic addresses the courier in the masculine and the customer in the feminine; English is the alternative.
 */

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

const POLL_MS = 10_000;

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
  const lang = useLang();
  const t = makeT(lang);
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; });
  const [tab, setTab] = useState<Tab>("home");
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyToggle, setBusyToggle] = useState(false);

  const sync = useCallback(async (update?: { online?: boolean }) => {
    const body = { ...(update ?? {}), ...(coords.current ?? {}) };
    const r = await call<State>("/api/courier/state", body);
    if (r.status === 401) {
      setSignedOut(true);
      setState(null);
      return;
    }
    if (!r.ok) {
      setError(r.data.error ?? tRef.current("noServer"));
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
        await push.createChannel({ id: "orders", name: tRef.current("channelName"), description: tRef.current("channelDesc"), importance: 5, visibility: 1, vibration: true, lights: true });
        await settle(() => push.createChannel({ id: "calls", name: tRef.current("callsChannelName"), description: tRef.current("callsChannelDesc"), importance: 5, visibility: 1, vibration: true, lights: true })).catch(() => null);
        const perm = await push.requestPermissions();
        if (perm.receive !== "granted") {
          setPushWarning(tRef.current("pushOff"));
          return;
        }
        listeners.push(await settle(() => push.addListener("registration", (t) => { if (t.value) void call("/api/courier/push-token", { token: t.value }); })));
        listeners.push(await settle(() => push.addListener("pushNotificationReceived", () => void sync())));
        listeners.push(await settle(() => push.addListener("pushNotificationActionPerformed", () => void sync())));
        await push.register();
      } catch {
        setPushWarning(tRef.current("pushFailed"));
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
        { backgroundTitle: tRef.current("bgTitle"), backgroundMessage: tRef.current("bgMessage"), requestPermissions: true, stale: false, distanceFilter: 0 },
        (loc, err) => {
          if (err) {
            if (err.code === "NOT_AUTHORIZED") setGeoError(tRef.current("geoDeniedApp"));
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
      .catch(() => setGeoError(tRef.current("geoFailed")));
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
      setGeoError(tRef.current("geoUnsupported"));
      return;
    }
    const onSpot = (p: GeolocationPosition) => {
      coords.current = { lat: p.coords.latitude, lng: p.coords.longitude };
      setGeoError(null);
    };
    const onFail = (e: GeolocationPositionError) => {
      if (e.code === e.PERMISSION_DENIED) {
        setGeoError(tRef.current("geoDeniedWeb"));
        return;
      }
      // GPS is slow indoors: take the rough (network) location instead of waiting.
      navigator.geolocation.getCurrentPosition(onSpot, () => setGeoError(tRef.current("geoSlow")), { enableHighAccuracy: false, maximumAge: 60000, timeout: 20000 });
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
    if (busyToggle) return;
    setBusyToggle(true);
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
          () => { setGeoError(t("geoNeeded")); resolve(); },
          { enableHighAccuracy: true, timeout: 15000 },
        ),
      );
    }
    await sync({ online: !online });
    setBusyToggle(false);
  };

  const answerOffer = async (action: "accept" | "decline") => {
    if (!state?.offer) return;
    const r = await call(`/api/courier/offers/${state.offer.id}`, { action });
    if (!r.ok) setError(r.data.error ?? t("genericError"));
    await sync();
    setRefreshKey((k) => k + 1);
  };
  const act = async (id: string, body: Record<string, unknown>) => {
    // Returns he collects go to their own endpoint.
    const { returnId, ...rest } = body as { returnId?: string } & Record<string, unknown>;
    const r = returnId
      ? await call<{ codeSent?: boolean }>(`/api/courier/returns/${returnId}`, rest)
      : await call<{ codeSent?: boolean }>(`/api/courier/orders/${id}`, body);
    await sync();
    setRefreshKey((k) => k + 1);
    if (!r.ok) return r.data.error ?? t("genericError");
    if (body.action === "picked_up" && r.data.codeSent === false) return t("codeNotSent");
    return null;
  };
  const logout = async () => {
    if (!confirm(t("confirmLogout"))) return;
    await call("/api/courier/auth/logout", {});
    setSignedOut(true);
    setState(null);
  };

  const chooseLang = (l: Lang) => setLang(l);
  const dir = lang === "ar" ? "rtl" : "ltr";
  const shell = "min-h-screen bg-[radial-gradient(120%_60%_at_50%_0%,#3a0f2a_0%,#1a0812_55%,#12050d_100%)] text-white";

  if (signedOut) return <main dir={dir} lang={lang} className={shell}><Login lang={lang} onLang={chooseLang} onDone={() => void sync()} /></main>;
  if (!state) return <main dir={dir} lang={lang} className={`${shell} flex items-center justify-center text-white/50`}>{error ?? t("loading")}</main>;

  const { courier } = state;
  const isApp = Boolean(native());
  const badge = state.orders.length + (state.offer && offerLeft > 0 ? 1 : 0);
  return (
    <main dir={dir} lang={lang} className={`${shell} pb-28`}>
      <header className="sticky top-0 z-10 border-b border-white/5 bg-[#1a0812]/85 backdrop-blur" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-3">
          <button type="button" onClick={() => setTab("profile")} aria-label={t("tabProfile")}><Avatar url={courier.photoUrl} name={courier.name} size={42} /></button>
          <div className="min-w-0">
            <div className="text-xs text-white/50">{t("hello")}</div>
            <div className="truncate text-lg font-black">{courier.name}</div>
          </div>
          <span className={`ms-auto rounded-full px-3 py-1 text-xs font-bold ${courier.online ? "bg-emerald-500/20 text-emerald-200" : "bg-white/10 text-white/50"}`}>
            {courier.online ? "● " + t("onlineOn") : t("onlineOff")}
          </span>
        </div>
      </header>
      <div className="mx-auto max-w-md p-4">
        {tab === "home" ? (
          <HomeTab
            lang={lang}
            state={state}
            offerLeft={offerLeft}
            isApp={isApp}
            error={error}
            geoError={geoError}
            pushWarning={pushWarning}
            busyToggle={busyToggle}
            toggleOnline={() => void toggleOnline()}
            answerOffer={(a) => void answerOffer(a)}
            act={act}
            openGeoSettings={() => void settle(() => native()?.Plugins.BackgroundGeolocation?.openSettings()).catch(() => null)}
          />
        ) : null}
        {tab === "orders" ? <OrdersTab lang={lang} refreshKey={refreshKey} /> : null}
        {tab === "wallet" ? <WalletTab lang={lang} state={state} refreshKey={refreshKey} /> : null}
        {tab === "profile" ? <ProfileTab lang={lang} state={state} onLang={chooseLang} onLogout={() => void logout()} onChanged={() => void sync()} /> : null}
      </div>
      <BottomNav tab={tab} setTab={setTab} lang={lang} badge={badge} />
      <CallLayer lang={lang} call={state.call ?? null} officePhone={state.office?.phone ?? null} onChange={() => void sync()} />
    </main>
  );
}
