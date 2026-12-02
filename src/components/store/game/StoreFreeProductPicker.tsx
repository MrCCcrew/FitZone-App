"use client";
import { useLang } from "@/lib/language";
import { G } from "./gameTheme";

const CSS = `
@keyframes sfpp-card-in {
  from{opacity:0;transform:translateY(16px) scale(.96)}
  to{opacity:1;transform:translateY(0) scale(1)}
}
@keyframes sfpp-selected-pulse {
  0%,100%{box-shadow:0 0 0 2px rgba(224,21,111,.55)}
  50%{box-shadow:0 0 0 6px rgba(224,21,111,.15)}
}
@media(prefers-reduced-motion:reduce){
  .sfpp-card{animation:none!important}
  .sfpp-selected{animation:none!important}
}
`;

type Product = {
  id: string;
  name: string;
  price: number;
  images: string | null;
  category?: string | null;
};

type Props = {
  products: Product[];
  selected: string[];
  slots: number;
  onToggle: (id: string) => void;
};

export function StoreFreeProductPicker({ products, selected, slots, onToggle }: Props) {
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const remaining = slots - selected.length;

  const getImg = (p: Product) => {
    if (!p.images) return null;
    try {
      const imgs = JSON.parse(p.images);
      return Array.isArray(imgs) ? imgs[0] : null;
    } catch { return null; }
  };

  const statusText = remaining > 0
    ? lang === "ar"
      ? `تبقى لك ${remaining} ${remaining === 1 ? "هدية" : "هدايا"} — اختاري من المنتجات أدناه`
      : `${remaining} ${remaining === 1 ? "gift" : "gifts"} left — pick from the products below`
    : t("اختياراتك مكتملة — اضغطي تأكيد", "Selections complete — press confirm");

  return (
    <>
      <style>{CSS}</style>
      <div>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <h2 style={{ fontSize: 20, fontWeight: 900, color: G.text, marginBottom: 6, fontFamily: G.font }}>
            🎁 {t("اختاري هداياك المجانية", "Choose Your Free Gifts")}
          </h2>
          <p style={{ fontSize: 14, color: G.sub, fontFamily: G.font }}>
            {statusText}
          </p>
        </div>

        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))",
          gap: 12,
          paddingBottom: 16,
        }}>
          {products.map((p, i) => {
            const img = getImg(p);
            const isSelected = selected.includes(p.id);
            const canSelect = isSelected || selected.length < slots;
            return (
              <div
                key={p.id}
                className={`sfpp-card${isSelected ? " sfpp-selected" : ""}`}
                onClick={() => canSelect && onToggle(p.id)}
                style={{
                  borderRadius: 14,
                  overflow: "hidden",
                  border: isSelected
                    ? `2px solid ${G.pink}`
                    : `1px solid ${G.border}`,
                  background: isSelected
                    ? G.blush
                    : G.card,
                  boxShadow: isSelected ? undefined : "0 4px 14px rgba(176,16,90,.07)",
                  cursor: canSelect ? "pointer" : "not-allowed",
                  opacity: !canSelect ? 0.45 : 1,
                  transition: "all .2s",
                  animation: `sfpp-card-in .35s ease-out ${i * 0.04}s both${isSelected ? ",sfpp-selected-pulse 2s ease-in-out infinite" : ""}`,
                  position: "relative",
                }}
              >
                <div style={{ width: "100%", aspectRatio: "1/1", background: G.cardSoft, overflow: "hidden" }}>
                  {img
                    ? <img src={img} alt={p.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    : <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32 }}>🎁</div>
                  }
                </div>
                <div style={{ padding: "8px 10px 10px" }}>
                  <p style={{
                    fontSize: 12, fontWeight: 700, color: G.text,
                    margin: 0, lineHeight: 1.4, fontFamily: "var(--fz-font, Cairo, sans-serif)",
                    display: "-webkit-box", WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical", overflow: "hidden",
                  }}>
                    {p.name}
                  </p>
                  <p style={{ fontSize: 11, color: G.pinkText, margin: "4px 0 0", fontWeight: 800, fontFamily: "var(--fz-font, Cairo, sans-serif)" }}>
                    {t("مجاناً 🎁", "Free 🎁")}
                  </p>
                </div>
                {isSelected && (
                  <div style={{
                    position: "absolute", top: 8, right: 8,
                    width: 24, height: 24, borderRadius: "50%",
                    background: G.pink,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 13, fontWeight: 900, color: "#fff",
                    boxShadow: "0 2px 8px rgba(224,21,111,.45)",
                  }}>✓</div>
                )}
              </div>
            );
          })}
        </div>

        {products.length === 0 && (
          <div style={{ textAlign: "center", padding: "40px 20px", color: G.muted, fontFamily: G.font }}>
            {t("لا توجد منتجات متاحة حالياً", "No products available right now")}
          </div>
        )}
      </div>
    </>
  );
}
