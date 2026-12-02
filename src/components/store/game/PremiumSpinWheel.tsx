"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLang } from "@/lib/language";
import { G } from "./gameTheme";

type WheelSegment = { id: string; labelAr: string; labelEn?: string; type: string; icon?: string };

type Props = {
  segments: WheelSegment[];
  onSpin: () => Promise<{ slotIndex: number }>;
  onSpinComplete?: () => void;
  disabled?: boolean;
};

/** Segment fills: brand pink, white, berry, blush — repeat. [fill, text] */
const SEG_STYLES: [string, string][] = [
  ["#E0156F", "#FFFFFF"],
  ["#FFFFFF", "#7A1048"],
  ["#7A1048", "#FFFFFF"],
  ["#FFE1EE", "#7A1048"],
  ["#FF4D97", "#FFFFFF"],
  ["#FFF6FA", "#B0105A"],
];

const TYPE_ICON: Record<string, string> = {
  free_product: "🎁",
  bonus_chest: "💎",
  free_shipping: "🚚",
  points: "⭐",
  discount: "🏷️",
  wallet: "💳",
  default: "🏆",
};

function easeOutQuart(t: number) {
  return 1 - Math.pow(1 - t, 4);
}

/** Split a label into at most two short lines. */
function splitLabel(text: string, maxChars: number): string[] {
  const s = text.trim();
  if (s.length <= maxChars) return [s];
  const words = s.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars || !cur) cur = next;
    else { lines.push(cur); cur = w; }
    if (lines.length === 2) break;
  }
  if (lines.length < 2 && cur) lines.push(cur);
  return lines.slice(0, 2).map((l) => (l.length > maxChars + 3 ? `${l.slice(0, maxChars + 2)}…` : l));
}

/**
 * 2027 wheel: clean flat segments in the FitZone palette, a soft white ring,
 * a pin pointer at the top, and the spin button in the middle of the wheel
 * so it is always on screen. A second button sits right under the wheel.
 */
export function PremiumSpinWheel({ segments, onSpin, onSpinComplete, disabled }: Props) {
  const { lang } = useLang();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const rotRef = useRef(0);
  const rmRef = useRef(false);
  const [spinning, setSpinning] = useState(false);
  const [done, setDone] = useState(false);

  const N = Math.max(4, Math.min(8, segments.length || 6));
  const segs: WheelSegment[] = Array.from({ length: N }, (_, i) =>
    segments[i % Math.max(1, segments.length)] ??
    { id: `x${i}`, labelAr: "هدية", labelEn: "Gift", type: "free_product" }
  );

  useEffect(() => {
    rmRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const draw = useCallback((angleDeg: number, moving = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const cx = W / 2;
    const cy = W / 2;
    const R = W / 2 * 0.96;          // outer ring
    const ringW = R * 0.085;
    const innerR = R - ringW;         // segments

    ctx.clearRect(0, 0, W, W);

    // Outer ring: white with a soft pink edge
    ctx.save();
    ctx.shadowColor = "rgba(176,16,90,0.22)";
    ctx.shadowBlur = R * 0.08;
    ctx.shadowOffsetY = R * 0.03;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, R - 1, 0, Math.PI * 2);
    ctx.strokeStyle = "#F5D0E0";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Segments (rotating)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((angleDeg * Math.PI) / 180);
    const rad = (2 * Math.PI) / N;

    for (let i = 0; i < N; i++) {
      const sa = i * rad - Math.PI / 2;
      const ea = sa + rad;
      const ma = sa + rad / 2;
      const [fill, textColor] = SEG_STYLES[i % SEG_STYLES.length];

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, innerR, sa, ea);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      // thin divider
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(sa) * innerR, Math.sin(sa) * innerR);
      ctx.strokeStyle = "rgba(122,16,72,0.10)";
      ctx.lineWidth = Math.max(1, innerR * 0.006);
      ctx.stroke();

      // icon (outer) + label (inner), written across the segment.
      // Segments in the lower half are turned so the text is never upside down.
      const screenA = ma + (angleDeg * Math.PI) / 180;
      const turn = Math.sin(screenA) > 0.05 ? -Math.PI / 2 : Math.PI / 2;
      ctx.save();
      ctx.rotate(ma);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const iconSz = Math.max(16, innerR * 0.15);
      ctx.save();
      ctx.translate(innerR * 0.76, 0);
      ctx.rotate(turn);
      ctx.font = `${iconSz}px "Apple Color Emoji","Segoe UI Emoji",sans-serif`;
      ctx.fillText(segs[i].icon || TYPE_ICON[segs[i].type] || TYPE_ICON.default, 0, 0);
      ctx.restore();

      const raw = lang === "en" && segs[i].labelEn ? segs[i].labelEn! : segs[i].labelAr;
      const labelSz = Math.max(10, innerR * (N > 6 ? 0.07 : 0.082));
      ctx.translate(innerR * 0.5, 0);
      ctx.rotate(turn);
      ctx.direction = lang === "ar" ? "rtl" : "ltr";
      ctx.font = `800 ${labelSz}px Cairo,Tajawal,system-ui,sans-serif`;
      ctx.fillStyle = textColor;
      const lines = splitLabel(raw, N > 6 ? 8 : 10);
      const lh = labelSz * 1.18;
      lines.forEach((l, k) => ctx.fillText(l, 0, (k - (lines.length - 1) / 2) * lh));
      ctx.restore();
    }
    ctx.restore();

    // Ring dots (fixed). They twinkle only while spinning.
    const dots = N * 2;
    for (let i = 0; i < dots; i++) {
      const a = (i / dots) * Math.PI * 2 - Math.PI / 2;
      const r = R - ringW / 2;
      const on = moving ? (i + Math.floor(angleDeg / 20)) % 2 === 0 : i % 2 === 0;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, ringW * 0.17, 0, Math.PI * 2);
      ctx.fillStyle = on ? "#E0156F" : "#FFC2DC";
      ctx.fill();
    }

    // inner edge line
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(122,16,72,0.12)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }, [segs, N, lang]);

  const setSize = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const s = c.clientWidth;
    if (s === 0) return;
    c.width = Math.round(s * dpr);
    c.height = Math.round(s * dpr);
    draw(rotRef.current);
  }, [draw]);

  useLayoutEffect(() => { setSize(); }, [setSize]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const obs = new ResizeObserver(setSize);
    obs.observe(c);
    // Redraw once fonts are ready so Arabic labels use Cairo.
    void document.fonts?.ready.then(() => draw(rotRef.current));
    return () => obs.disconnect();
  }, [setSize, draw]);

  const handleSpin = async () => {
    if (spinning || disabled || done) return;
    setSpinning(true);
    try { navigator.vibrate?.(15); } catch { /* not supported */ }

    let winIdx = 0;
    try {
      const res = await onSpin();
      winIdx = ((res.slotIndex ?? 0) % N + N) % N;
    } catch {
      setSpinning(false);
      return;
    }

    const degPerSeg = 360 / N;
    const start = rotRef.current;
    // Pointer is at the top; land it inside the winning segment (not on an edge).
    const jitter = (Math.random() - 0.5) * degPerSeg * 0.5;
    const desired = (((N - winIdx) * degPerSeg - degPerSeg / 2 + jitter) % 360 + 360) % 360;
    const curMod = ((start % 360) + 360) % 360;
    const diff = ((desired - curMod) + 360) % 360;
    const spins = rmRef.current ? 1 : 6;
    const target = start + spins * 360 + diff;
    const duration = rmRef.current ? 700 : 5000;
    const t0 = performance.now();

    const animate = (now: number) => {
      const prog = Math.min((now - t0) / duration, 1);
      const angle = start + (target - start) * easeOutQuart(prog);
      rotRef.current = angle;
      draw(angle, prog < 1);
      if (prog < 1) {
        rafRef.current = requestAnimationFrame(animate);
        return;
      }
      rotRef.current = target;
      draw(target);
      try { navigator.vibrate?.([20, 40, 20]); } catch { /* not supported */ }
      setSpinning(false);
      setDone(true);
      onSpinComplete?.();
    };
    rafRef.current = requestAnimationFrame(animate);
  };

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const finished = done || !!disabled;
  const idle = !spinning && !finished;
  const label = spinning
    ? (lang === "ar" ? "بتلف…" : "Spinning…")
    : finished
    ? "✓"
    : (lang === "ar" ? "لفّي" : "SPIN");

  return (
    <>
      <style>{`
        .psw{display:flex;flex-direction:column;align-items:center;gap:14px;}
        .psw-wrap{position:relative;width:var(--psw-size,min(84vw,400px));aspect-ratio:1;animation:pswIn .5s cubic-bezier(.3,1.4,.5,1) both;}
        .psw-canvas{width:100%;height:100%;display:block;border-radius:50%;}
        .psw-pin{position:absolute;top:-4%;left:50%;transform:translateX(-50%);z-index:3;width:13%;filter:drop-shadow(0 4px 6px rgba(122,16,72,.35));}
        .psw-pin.tick{animation:pswTick .12s ease-in-out infinite alternate;transform-origin:50% 20%;}
        .psw-hub{position:absolute;top:50%;left:50%;width:27%;aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;
          border:4px solid #fff;background:linear-gradient(145deg,#FF4D97,#E0156F 55%,#B0105A);color:#fff;
          font:900 clamp(15px,4.6vw,22px)/1 var(--fz-font,Cairo,sans-serif);cursor:pointer;z-index:2;
          box-shadow:0 8px 22px rgba(224,21,111,.45),inset 0 2px 0 rgba(255,255,255,.35);display:flex;align-items:center;justify-content:center;
          -webkit-tap-highlight-color:transparent;transition:transform .15s;}
        .psw-hub:active{transform:translate(-50%,-50%) scale(.94);}
        .psw-hub.idle{animation:pswPulse 1.8s ease-in-out infinite;}
        .psw-hub:disabled{cursor:default;background:linear-gradient(145deg,#F5D0E0,#EBC3D5);color:#7A1048;font-size:clamp(11px,3.2vw,15px);}
        .psw-btn{width:max(260px,var(--psw-size,min(84vw,400px)));padding:15px 0;border-radius:999px;border:none;font:900 18px var(--fz-font,Cairo,sans-serif);cursor:pointer;
          background:linear-gradient(135deg,#FF4D97,#E0156F 60%,#B0105A);color:#fff;box-shadow:0 10px 26px rgba(224,21,111,.35);transition:transform .15s,opacity .2s;}
        .psw-btn:active{transform:scale(.97);}
        .psw-btn:disabled{background:#F5D0E0;color:#7A1048;box-shadow:none;cursor:default;opacity:.85;}
        @keyframes pswIn{from{transform:scale(.85);opacity:0}to{transform:none;opacity:1}}
        @keyframes pswPulse{0%,100%{box-shadow:0 8px 22px rgba(224,21,111,.45),0 0 0 0 rgba(224,21,111,.35)}50%{box-shadow:0 8px 22px rgba(224,21,111,.45),0 0 0 12px rgba(224,21,111,0)}}
        @keyframes pswTick{from{transform:translateX(-50%) rotate(-7deg)}to{transform:translateX(-50%) rotate(7deg)}}
        @media (prefers-reduced-motion: reduce){.psw-wrap,.psw-hub.idle,.psw-pin.tick{animation:none !important;}}
      `}</style>
      <div className="psw">
        <div className="psw-wrap">
          <svg className={`psw-pin${spinning ? " tick" : ""}`} viewBox="0 0 40 52" aria-hidden="true">
            <path d="M20 51 C20 51 3 30 3 19 A17 17 0 0 1 37 19 C37 30 20 51 20 51Z" fill="#E0156F" stroke="#fff" strokeWidth="3" />
            <circle cx="20" cy="19" r="6.5" fill="#fff" />
          </svg>
          <canvas ref={canvasRef} className="psw-canvas" />
          <button
            type="button"
            className={`psw-hub${idle ? " idle" : ""}`}
            onClick={() => { void handleSpin(); }}
            disabled={!idle}
            aria-label={lang === "ar" ? "لفّي العجلة" : "Spin the wheel"}
          >
            {label}
          </button>
        </div>
        <button type="button" className="psw-btn" onClick={() => { void handleSpin(); }} disabled={!idle}>
          {spinning
            ? (lang === "ar" ? "العجلة بتلف…" : "Spinning…")
            : finished
            ? (lang === "ar" ? "✓ خلصتي لفّتك" : "✓ You've spun")
            : (lang === "ar" ? "🎡 لفّي العجلة" : "🎡 Spin the wheel")}
        </button>
        <span style={{ fontSize: 12, color: G.sub, fontFamily: G.font }}>
          {finished
            ? (lang === "ar" ? "اللعبة مرة واحدة كل 30 يوم" : "One game every 30 days")
            : (lang === "ar" ? "لفة واحدة مجانية — بالتوفيق 💖" : "One free spin — good luck 💖")}
        </span>
      </div>
    </>
  );
}
