"use client";

import { useEffect, useRef, useState } from "react";
import type { Overview } from "./types";

/**
 * Live store map: couriers (colored by state, with their info card), the routes of their orders
 * (courier → shop/gym → customer), the shops, the gym and the orders waiting for a courier.
 * Leaflet is served from this site (/vendor), the map tiles come from OpenStreetMap.
 */

type LeafletNS = {
  map: (el: HTMLElement, opts?: Record<string, unknown>) => LMap;
  tileLayer: (url: string, opts?: Record<string, unknown>) => { addTo: (m: LMap) => void };
  layerGroup: () => LGroup;
  marker: (ll: [number, number], opts?: Record<string, unknown>) => LLayer;
  polyline: (lls: [number, number][], opts?: Record<string, unknown>) => LLayer;
  divIcon: (opts: Record<string, unknown>) => unknown;
  latLngBounds: (lls: [number, number][]) => { isValid: () => boolean; pad: (n: number) => unknown };
};
type LMap = {
  setView: (ll: [number, number], z: number) => LMap;
  fitBounds: (b: unknown, opts?: Record<string, unknown>) => void;
  remove: () => void;
  invalidateSize: () => void;
};
type LGroup = { addTo: (m: LMap) => LGroup; clearLayers: () => void; addLayer: (l: LLayer) => void };
type LLayer = { bindTooltip: (html: string, opts?: Record<string, unknown>) => LLayer; on: (ev: string, fn: () => void) => LLayer };

declare global {
  interface Window {
    L?: LeafletNS;
  }
}

let loading: Promise<LeafletNS> | null = null;
function loadLeaflet(): Promise<LeafletNS> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.L) return Promise.resolve(window.L);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-sfz-leaflet]')) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "/vendor/leaflet-1.9.4/leaflet.css";
      css.dataset.sfzLeaflet = "1";
      document.head.appendChild(css);
    }
    const script = document.createElement("script");
    script.src = "/vendor/leaflet-1.9.4/leaflet.js";
    script.async = true;
    script.onload = () => (window.L ? resolve(window.L) : reject(new Error("leaflet missing")));
    script.onerror = () => {
      loading = null;
      reject(new Error("leaflet failed"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export const STATE = {
  available: { color: "#22c55e", label: "متاح لاستقبال الطلبات", hint: "أونلاين ومفيش معاه طلبات" },
  pickup: { color: "#3b82f6", label: "مكلف بالاستلام", hint: "في طريقه لمكان الاستلام" },
  multi: { color: "#f59e0b", label: "يحمل طلبات متعددة", hint: "معاه أكتر من طلب" },
  delivering: { color: "#ff2d87", label: "يوصل الآن", hint: "في طريقه للعميلة" },
  offline: { color: "#9ca3af", label: "متوقف / غير متصل", hint: "التطبيق مقفول أو مفيش GPS" },
} as const;

let scooterSeq = 0;
/** A delivery scooter with its rider, drawn in the courier's state color (3D look with gradients), standing on a glowing map pin. */
export function scooterSvg(color: string, opts: { pin?: boolean; flip?: boolean } = {}) {
  const id = `sfzs${++scooterSeq}`;
  const pin = opts.pin !== false;
  const h = pin ? 112 : 70;
  const flip = opts.flip ? ` transform="translate(96 0) scale(-1 1)"` : "";
  return `<svg viewBox="0 0 96 ${h}" width="96" height="${h}" xmlns="http://www.w3.org/2000/svg" style="--c:${color};overflow:visible">
  <defs>
    <linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="color-mix(in srgb, var(--c) 55%, white)"/><stop offset=".45" stop-color="var(--c)"/><stop offset="1" stop-color="color-mix(in srgb, var(--c) 55%, black)"/></linearGradient>
    <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="color-mix(in srgb, var(--c) 70%, black)"/><stop offset="1" stop-color="color-mix(in srgb, var(--c) 45%, black)"/></linearGradient>
    <radialGradient id="${id}h" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="color-mix(in srgb, var(--c) 40%, white)"/><stop offset=".55" stop-color="var(--c)"/><stop offset="1" stop-color="color-mix(in srgb, var(--c) 50%, black)"/></radialGradient>
    <radialGradient id="${id}w" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#4b4b55"/><stop offset="1" stop-color="#0d0d12"/></radialGradient>
    <radialGradient id="${id}g" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="var(--c)" stop-opacity=".75"/><stop offset="1" stop-color="var(--c)" stop-opacity="0"/></radialGradient>
  </defs>
  ${pin ? `<ellipse cx="48" cy="104" rx="34" ry="8" fill="url(#${id}g)"/>
  <ellipse class="sfz-ring" cx="48" cy="104" rx="20" ry="5" fill="none" stroke="var(--c)" stroke-width="2"/>
  <path d="M48 106c-7-9-12-14-12-21a12 12 0 0 1 24 0c0 7-5 12-12 21z" fill="url(#${id}b)" stroke="#fff" stroke-width="1.6"/>
  <circle cx="48" cy="84" r="4.5" fill="#fff"/>` : ""}
  <g${flip}>
    <ellipse cx="48" cy="66" rx="36" ry="5" fill="#000" opacity=".35"/>
    <!-- wheels -->
    <circle cx="22" cy="58" r="10" fill="url(#${id}w)"/><circle cx="22" cy="58" r="4.5" fill="#c9ccd6"/><circle cx="22" cy="58" r="2" fill="#555"/>
    <circle cx="74" cy="58" r="10" fill="url(#${id}w)"/><circle cx="74" cy="58" r="4.5" fill="#c9ccd6"/><circle cx="74" cy="58" r="2" fill="#555"/>
    <!-- scooter body -->
    <path d="M10 54c0-9 7-15 16-15h22l6 9h12l4-17h6l-3 19c4 2 7 5 7 9H62l-6-6H36c-3 4-8 6-14 6H10z" fill="url(#${id}b)" stroke="color-mix(in srgb, var(--c) 45%, black)" stroke-width="1"/>
    <path d="M14 46c3-4 7-6 12-6h20" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2" stroke-linecap="round"/>
    <path d="M72 31l8-3" stroke="#22232b" stroke-width="3" stroke-linecap="round"/>
    <circle cx="82" cy="40" r="3.2" fill="#ffe27a"/><circle cx="82" cy="40" r="7" fill="#ffe27a" opacity=".25"/>
    <!-- delivery box (front, top, side faces) -->
    <path d="M4 18l6-5h22l-6 5z" fill="color-mix(in srgb, var(--c) 45%, white)"/>
    <path d="M26 18l6-5v22l-6 5z" fill="url(#${id}s)"/>
    <rect x="4" y="18" width="22" height="22" rx="2" fill="url(#${id}b)" stroke="color-mix(in srgb, var(--c) 45%, black)" stroke-width=".8"/>
    <path d="M15 23l6 3v7l-6 3-6-3v-7z M9 26l6 3 6-3 M15 29v7" fill="none" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>
    <!-- rider -->
    <path d="M38 40l-2 12h8l3-10z" fill="#1d1e26"/>
    <path d="M44 48h12l2 6h-8z" fill="#1d1e26"/>
    <path d="M57 54h7v3h-8z" fill="#111"/>
    <path d="M36 22c0-4 4-7 9-7s9 4 9 9l-2 17H38z" fill="url(#${id}b)" stroke="color-mix(in srgb, var(--c) 45%, black)" stroke-width=".8"/>
    <path d="M50 24c6 2 12 4 20 6" stroke="url(#${id}b)" stroke-width="5" stroke-linecap="round"/>
    <circle cx="71" cy="30.5" r="2.6" fill="#c98b5f"/>
    <circle cx="48" cy="10" r="5.5" fill="#d79a6c"/>
    <path d="M39 8a10 10 0 0 1 20 0v3c0 2-1 3-3 3H43c-3 0-4-2-4-4z" fill="url(#${id}h)" stroke="color-mix(in srgb, var(--c) 45%, black)" stroke-width=".8"/>
    <path d="M50 5c4 0 7 2 8 5H50z" fill="#16161d" opacity=".9"/>
    <path d="M43 3c2-1.5 4-2 6-2" stroke="#fff" stroke-opacity=".7" stroke-width="1.5" stroke-linecap="round"/>
  </g>
</svg>`;
}

/** The scooter is drawn facing east; flip it when the courier's next stop (shop first, then the customer) is to the west. */
function flipFor(c: Overview["couriers"][number]) {
  if (c.lng == null) return false;
  const o = c.orders[0];
  if (!o) return false;
  const next = !o.pickedUp && o.pickups[0] ? o.pickups[0] : o.customer;
  return next?.lng != null && next.lng < c.lng;
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ago = (iso: string | null) => {
  if (!iso) return "—";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "دلوقتي";
  if (m < 60) return `من ${m} د`;
  const h = Math.round(m / 60);
  return h < 24 ? `من ${h} س` : `من ${Math.round(h / 24)} يوم`;
};

export default function LiveMap({ data, showCards, fitKey, onSelect, light }: { data: Overview | null; showCards: boolean; fitKey: number; onSelect?: (courierId: string) => void; light?: boolean }) {
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  const selectRef = useRef(onSelect);
  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const group = useRef<LGroup | null>(null);
  const fitted = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let off = false;
    loadLeaflet()
      .then((L) => {
        if (off || !box.current || map.current) return;
        const center: [number, number] = [data?.gym.lat ?? 29.0760696, data?.gym.lng ?? 31.0986147];
        const m = L.map(box.current, { zoomControl: true, attributionControl: true }).setView(center, 13);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
        }).addTo(m);
        map.current = m;
        group.current = L.layerGroup().addTo(m);
        // A click on a courier's scooter or on his card opens his panel (calls etc.).
        box.current.addEventListener("click", (e) => {
          const el = (e.target as HTMLElement | null)?.closest?.("[data-courier]") as HTMLElement | null;
          if (el?.dataset.courier) selectRef.current?.(el.dataset.courier);
        });
        setTimeout(() => m.invalidateSize(), 200);
      })
      .catch(() => !off && setFailed(true));
    return () => {
      off = true;
    };
    // the map is created once; data changes are drawn by the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  useEffect(() => {
    const L = typeof window !== "undefined" ? window.L : undefined;
    const m = map.current;
    const g = group.current;
    if (!L || !m || !g || !data) return;
    g.clearLayers();
    const points: [number, number][] = [];

    const place = (lat: number, lng: number, emoji: string, color: string, title: string) => {
      g.addLayer(
        L.marker([lat, lng], {
          icon: L.divIcon({ className: "", html: `<div class="sfz-place" style="--c:${color}">${emoji}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
        }).bindTooltip(`<b>${esc(title)}</b>`, { direction: "top", offset: [0, -16] }),
      );
      points.push([lat, lng]);
    };
    place(data.gym.lat, data.gym.lng, "🏋️", "#ff2d87", data.gym.name);
    for (const s of data.shops) place(s.lat, s.lng, "🏬", "#f59e0b", s.name);

    // Orders nobody took yet
    for (const o of data.unassigned) {
      if (o.customer.lat == null || o.customer.lng == null) continue;
      g.addLayer(
        L.marker([o.customer.lat, o.customer.lng], {
          icon: L.divIcon({ className: "", html: `<div class="sfz-dot" style="--c:#a78bfa"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }),
        }).bindTooltip(`<b>#${esc(o.ref)}</b><br/>${esc(o.customer.name)} — مستني مندوب`, { direction: "top" }),
      );
      points.push([o.customer.lat, o.customer.lng]);
    }

    for (const c of data.couriers) {
      const st = STATE[c.state];
      // routes of his orders: him → where he collects (if not yet) → the customer
      for (const o of c.orders) {
        const path: [number, number][] = [];
        if (c.lat != null && c.lng != null) path.push([c.lat, c.lng]);
        if (!o.pickedUp) for (const p of o.pickups) path.push([p.lat, p.lng]);
        if (o.customer.lat != null && o.customer.lng != null) {
          path.push([o.customer.lat, o.customer.lng]);
          g.addLayer(
            L.marker([o.customer.lat, o.customer.lng], {
              icon: L.divIcon({ className: "", html: `<div class="sfz-place" style="--c:${st.color}">📍</div>`, iconSize: [34, 34], iconAnchor: [17, 30] }),
            }).bindTooltip(`<b>موقع التسليم #${esc(o.ref)}</b><br/>${esc(o.customer.name)}${o.cash ? ` · يحصّل ${o.cash} ج` : ""}`, { direction: "top", offset: [0, -24] }),
          );
          points.push([o.customer.lat, o.customer.lng]);
        }
        if (path.length >= 2) {
          g.addLayer(L.polyline(path, { color: st.color, weight: 4, opacity: 0.9, dashArray: "10 8", className: "sfz-route" }));
          g.addLayer(L.polyline(path, { color: st.color, weight: 12, opacity: 0.15 }));
        }
      }
      if (c.lat == null || c.lng == null) continue;
      const face = c.photoUrl ? `<img src="${esc(c.photoUrl)}" alt=""/>` : esc(c.name.trim().charAt(0) || "؟");
      const marker = L.marker([c.lat, c.lng], {
        icon: L.divIcon({
          className: "",
          html: `<div data-courier="${esc(c.id)}" class="sfz-bike${c.state !== "offline" ? " is-live" : ""}${c.state === "delivering" ? " is-moving" : ""}" style="--c:${st.color}">${scooterSvg(st.color, { flip: flipFor(c) })}<span class="sfz-bike-face">${face}</span></div>`,
          iconSize: [96, 112],
          iconAnchor: [48, 106],
        }),
        zIndexOffset: c.state === "offline" ? 0 : 500,
      });
      const card = `<div class="sfz-card" data-courier="${esc(c.id)}" style="--c:${st.color}">
        <div class="sfz-card-head"><b>${esc(c.name)}</b><span>${esc(st.label)}</span></div>
        <div class="sfz-card-row"><i>الطلبات</i><span>${c.orders.length}</span></div>
        <div class="sfz-card-row"><i>GPS</i><span>${c.gps ? "نشط" : "غير متوفر"}</span></div>
        <div class="sfz-card-row"><i>التطبيق</i><span>${c.online ? "متصل" : "غير متصل"}</span></div>
        <div class="sfz-card-row"><i>آخر ظهور</i><span>${esc(ago(c.lastSeenAt))}</span></div>
      </div>`;
      // Cards stay open for couriers at work; an offline courier's card shows on hover (less clutter).
      marker.bindTooltip(card, { permanent: showCards && c.state !== "offline", direction: "left", offset: [-44, -62], className: "sfz-card-tip", opacity: 1, interactive: true });
      g.addLayer(marker);
      points.push([c.lat, c.lng]);
    }

    if (!fitted.current && points.length > 1) {
      const b = L.latLngBounds(points);
      if (b.isValid()) m.fitBounds(b.pad(0.15), { maxZoom: 15 });
      fitted.current = true;
    }
  }, [data, showCards]);

  // "show everything" button
  // Only when the button is pressed: the 10-second refresh must never move the map the person zoomed into.
  useEffect(() => {
    if (!fitKey) return;
    const data = dataRef.current;
    const L = typeof window !== "undefined" ? window.L : undefined;
    if (!L || !map.current || !data) return;
    const pts: [number, number][] = [[data.gym.lat, data.gym.lng]];
    for (const c of data.couriers) if (c.lat != null && c.lng != null) pts.push([c.lat, c.lng]);
    for (const s of data.shops) pts.push([s.lat, s.lng]);
    const b = L.latLngBounds(pts);
    if (b.isValid()) map.current.fitBounds(b.pad(0.2), { maxZoom: 15 });
    fitted.current = true;
  }, [fitKey]);

  return (
    <div className={`sfz-map relative h-full w-full overflow-hidden rounded-[22px]${light ? " sfz-map-light" : ""}`}>
      <div ref={box} className="absolute inset-0" />
      {failed ? (
        <div className="absolute inset-0 grid place-items-center text-sm text-[var(--sfz-muted)]">الخريطة ماحمّلتش. اعمل تحديث للصفحة.</div>
      ) : null}
    </div>
  );
}
