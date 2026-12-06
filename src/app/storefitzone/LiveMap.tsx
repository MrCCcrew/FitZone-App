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

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ago = (iso: string | null) => {
  if (!iso) return "—";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "دلوقتي";
  if (m < 60) return `من ${m} د`;
  const h = Math.round(m / 60);
  return h < 24 ? `من ${h} س` : `من ${Math.round(h / 24)} يوم`;
};

export default function LiveMap({ data, showCards, fitKey }: { data: Overview | null; showCards: boolean; fitKey: number }) {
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
          html: `<div class="sfz-pin${c.state !== "offline" ? " is-live" : ""}" style="--c:${st.color}">${face}</div>`,
          iconSize: [46, 46],
          iconAnchor: [23, 56],
        }),
        zIndexOffset: c.state === "offline" ? 0 : 500,
      });
      const card = `<div class="sfz-card" style="--c:${st.color}">
        <div class="sfz-card-head"><b>${esc(c.name)}</b><span>${esc(st.label)}</span></div>
        <div class="sfz-card-row"><i>الطلبات</i><span>${c.orders.length}</span></div>
        <div class="sfz-card-row"><i>GPS</i><span>${c.gps ? "نشط" : "غير متوفر"}</span></div>
        <div class="sfz-card-row"><i>التطبيق</i><span>${c.online ? "متصل" : "غير متصل"}</span></div>
        <div class="sfz-card-row"><i>آخر ظهور</i><span>${esc(ago(c.lastSeenAt))}</span></div>
      </div>`;
      // Cards stay open for couriers at work; an offline courier's card shows on hover (less clutter).
      marker.bindTooltip(card, { permanent: showCards && c.state !== "offline", direction: "left", offset: [-26, -30], className: "sfz-card-tip", opacity: 1 });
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
  useEffect(() => {
    if (!fitKey) return;
    fitted.current = false;
    const L = typeof window !== "undefined" ? window.L : undefined;
    if (!L || !map.current || !data) return;
    const pts: [number, number][] = [[data.gym.lat, data.gym.lng]];
    for (const c of data.couriers) if (c.lat != null && c.lng != null) pts.push([c.lat, c.lng]);
    for (const s of data.shops) pts.push([s.lat, s.lng]);
    const b = L.latLngBounds(pts);
    if (b.isValid()) map.current.fitBounds(b.pad(0.2), { maxZoom: 15 });
    fitted.current = true;
  }, [fitKey, data]);

  return (
    <div className="sfz-map relative h-full w-full overflow-hidden rounded-[22px]">
      <div ref={box} className="absolute inset-0" />
      {failed ? (
        <div className="absolute inset-0 grid place-items-center text-sm text-[var(--sfz-muted)]">الخريطة ماحمّلتش. اعمل تحديث للصفحة.</div>
      ) : null}
    </div>
  );
}
