"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/language";
import { StoreGiftGameHeader } from "./StoreGiftGameHeader";
import { StoreGiftStepProgress } from "./StoreGiftStepProgress";
import { StoreFloatingGiftsBackground } from "./StoreFloatingGiftsBackground";
import { StoreConfettiLayer } from "./StoreConfettiLayer";
import { PremiumSpinWheel } from "./PremiumSpinWheel";
import { StoreRewardResultModal } from "./StoreRewardResultModal";
import { StorePickGiftCards } from "./StorePickGiftCards";
import { StoreBonusChest } from "./StoreBonusChest";
import { StoreFreeProductPicker } from "./StoreFreeProductPicker";
import { StoreGiftSlotsBar } from "./StoreGiftSlotsBar";
import { StoreInviteFriendsPanel } from "./StoreInviteFriendsPanel";
import { StoreGiftRulesModal } from "./StoreGiftRulesModal";
import { FittyMascot, type MascotState } from "./FittyMascot";
import { G } from "./gameTheme";

// ── Types ──────────────────────────────────────────────────────────────────
type WheelSegment = { id: string; labelAr: string; labelEn?: string; type: string; icon?: string };
type CardState    = { index: number; revealed: boolean; labelAr?: string; labelEn?: string; type?: string; icon?: string };
type Product      = { id: string; name: string; price: number; images: string | null; category?: string | null };

type GameState = {
  gameEnabled?: boolean;
  requiresLogin?: boolean;
  cooldown?: boolean;
  cooldownUntil?: string;
  step: number;
  spinDone: boolean;
  spinResult: { type: string; value: number; labelAr: string; labelEn?: string } | null;
  cards: CardState[];
  maxCardPicks: number;
  cardsDone: number;
  selectedProductIds: string[];
  giftSlotsCount: number;
  eligibleProducts: Product[];
  wheelSegments: WheelSegment[];
  referralProgress: number;
  referralGoal: number;
  referralLink?: string | null;
  expiresAt: string | null;
};

// ── Main Component ──────────────────────────────────────────────────────────
export function StoreFreeGiftsGame() {
  const [game, setGame] = useState<GameState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [spinReward, setSpinReward] = useState<{ type: string; value: number; labelAr: string; labelEn?: string } | null>(null);
  const [showBonusChest, setShowBonusChest] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [mascotState, setMascotState] = useState<MascotState>("idle_chubby");
  const { lang } = useLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const confettiShownRef  = useRef(false);
  const pendingRewardRef  = useRef<{ type: string; value: number; labelAr: string; labelEn?: string } | null>(null);

  // ── Load game state ──
  const loadGame = useCallback(async () => {
    try {
      const res = await fetch("/api/store/free-gifts/game", { cache: "no-store" });
      if (!res.ok) throw new Error("failed");
      const data = await res.json() as GameState;
      if (data.requiresLogin) {
        setError("__login__");
        return;
      }
      if (data.gameEnabled === false) {
        setError(t("لعبة الهدايا غير مفعّلة حالياً.", "The gift game is not active right now."));
        return;
      }
      setGame(data);
      // Opening the page in the middle of the game: Fitty says what fits this step.
      if (data.step === 2) setMascotState((m) => (m === "idle_chubby" || m === "spinning_excited" ? "workout_transition" : m));
      if (data.step === 3) setMascotState((m) => (m === "fit_success" ? m : "pick_gifts"));
    } catch {
      setError(t("تعذّر تحميل بيانات اللعبة.", "Failed to load game data."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadGame(); }, [loadGame]);

  // ── Spin handler ──
  const handleSpin = async (): Promise<{ slotIndex: number }> => {
    setMascotState("spinning_excited");
    const res = await fetch("/api/store/free-gifts/spin", { method: "POST" });
    if (!res.ok) throw new Error("spin failed");
    const data = await res.json() as { reward: { type: string; value: number; labelAr: string }; slotIndex: number };
    pendingRewardRef.current = data.reward;
    return { slotIndex: data.slotIndex };
  };

  // Called by PremiumSpinWheel after animation + bounce complete
  const handleSpinAnimDone = useCallback(() => {
    setMascotState("reward_happy");
    if (pendingRewardRef.current) {
      setSpinReward(pendingRewardRef.current);
      pendingRewardRef.current = null;
    } else {
      // Spin completed but reward wasn't captured (edge case) — reload to advance step
      void loadGame();
    }
  }, [loadGame]);

  const handleSpinRewardNext = async () => {
    setSpinReward(null);
    setMascotState("workout_transition");
    if (spinReward?.type === "bonus_chest") {
      setShowBonusChest(true);
      return;
    }
    await loadGame();
  };

  const handleBonusChestDone = async () => {
    setShowBonusChest(false);
    // Tell the server to increment giftSlotsCount by spinRewardValue
    await fetch("/api/store/free-gifts/open-chest", { method: "POST" }).catch(() => {});
    await loadGame();
  };

  // ── Card pick handler — returns card data; loadGame() called after animation ──
  const handlePickCard = async (index: number): Promise<{ card: { type: string; icon?: string; labelAr: string; labelEn?: string }; advanceToStep3: boolean }> => {
    const res = await fetch("/api/store/free-gifts/pick-card", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index }),
    });
    if (!res.ok) throw new Error("pick failed");
    return res.json() as Promise<{ card: { type: string; icon?: string; labelAr: string; labelEn?: string }; advanceToStep3: boolean }>;
  };

  const handlePickComplete = async () => {
    setMascotState("pick_gifts");
    await loadGame();
  };

  // ── Product toggle handler ──
  const handleToggleProduct = async (productId: string) => {
    if (!game) return;
    const isSelected = game.selectedProductIds.includes(productId);
    const res = await fetch("/api/store/free-gifts/select-product", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId, action: isSelected ? "remove" : "add" }),
    });
    if (!res.ok) return;
    const data = await res.json() as { selectedProductIds: string[] };
    setGame(prev => prev ? { ...prev, selectedProductIds: data.selectedProductIds } : prev);
  };

  // ── Confirm handler ──
  const handleConfirm = async () => {
    if (!game || confirming) return;
    setConfirming(true);
    try {
      const res = await fetch("/api/store/free-gifts/confirm", { method: "POST" });
      if (!res.ok) throw new Error("confirm failed");
      const data = await res.json() as { ok: boolean; selectedProductIds: string[] };

      // Add won products to localStorage cart — always free (price = 0), type = "gift"
      const wonIds: string[] = data.selectedProductIds ?? game.selectedProductIds;
      const wonProducts = game.eligibleProducts.filter(p => wonIds.includes(p.id));
      if (wonProducts.length > 0 && typeof window !== "undefined") {
        const CART_KEY = "fitzone:cart";
        let cart: Array<{ productId: string; name: string; price: number; qty: number; size: string | null; type: string }> = [];
        try { cart = JSON.parse(localStorage.getItem(CART_KEY) ?? "[]") as typeof cart; } catch { cart = []; }

        for (const p of wonProducts) {
          const existing = cart.find(c => c.productId === p.id && c.type === "gift");
          if (existing) {
            existing.qty += 1;
          } else {
            cart.push({ productId: p.id, name: p.name, price: 0, qty: 1, size: null, type: "gift" });
          }
        }
        localStorage.setItem(CART_KEY, JSON.stringify(cart));
        try { window.dispatchEvent(new Event("fitzone-cart-updated")); } catch { /* noop */ }
      }

      if (!confettiShownRef.current) {
        confettiShownRef.current = true;
        setShowConfetti(true);
        setTimeout(() => setShowConfetti(false), 4000);
      }
      setConfirmed(true);
    } finally {
      setConfirming(false);
    }
  };

  // ── Loading / Error ──
  if (loading) return (
    <div style={{ minHeight: "100svh", background: G.pageBg, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ textAlign: "center", color: G.sub, fontFamily: G.font }}>
        <div style={{ width: 42, height: 42, margin: "0 auto 14px", borderRadius: "50%", border: `4px solid ${G.blush}`, borderTopColor: G.pink, animation: "fzgSpin 0.9s linear infinite" }} />
        <style>{`@keyframes fzgSpin{to{transform:rotate(360deg)}}`}</style>
        <p>{t("جارٍ تحميل الهدايا...", "Loading gifts...")}</p>
      </div>
    </div>
  );

  if (error === "__login__") return (
    <div style={{ minHeight: "100svh", background: G.pageBg, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px 16px" }}>
      <div style={{ textAlign: "center", fontFamily: G.font, maxWidth: 380, width: "100%", background: G.card, border: `1px solid ${G.border}`, borderRadius: 24, padding: "22px 20px 26px", boxShadow: G.shadow }}>
        <FittyMascot state="idle_chubby" size="sm" />
        <h2 style={{ color: G.text, fontWeight: 900, fontSize: 22, margin: "10px 0 8px" }}>
          {t("مرحباً بك في لعبة الهدايا!", "Welcome to the Gift Game!")}
        </h2>
        <p style={{ color: G.sub, fontSize: 14, marginBottom: 22, lineHeight: 1.7 }}>
          {t("يجب تسجيل الدخول أولاً للمشاركة في لعبة الهدايا المجانية والفوز بجوائز حصرية.", "You need to sign in first to play the free gift game and win exclusive prizes.")}
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <a href="/login?callbackUrl=%2Fstore%2Ffree-gifts" style={{ display: "inline-block", padding: "13px 30px", borderRadius: 999, background: G.primaryBtn, color: "#fff", fontWeight: 900, fontSize: 15, textDecoration: "none", boxShadow: "0 8px 22px rgba(224,21,111,.3)" }}>
            {t("🔑 تسجيل الدخول", "🔑 Sign In")}
          </a>
          <a href="/register?callbackUrl=%2Fstore%2Ffree-gifts" style={{ display: "inline-block", padding: "12px 28px", borderRadius: 999, border: `1.5px solid ${G.border}`, background: G.cardSoft, color: G.pinkText, fontWeight: 800, fontSize: 15, textDecoration: "none" }}>
            {t("إنشاء حساب جديد", "Create Account")}
          </a>
        </div>
      </div>
    </div>
  );

  if (error) return (
    <div style={{ minHeight: "100svh", background: G.pageBg, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ textAlign: "center", color: G.danger, fontFamily: G.font, fontWeight: 700 }}>
        <div style={{ fontSize: 36, marginBottom: 12 }}>⚠️</div>
        <p>{error}</p>
        <button onClick={() => { setError(null); setLoading(true); void loadGame(); }} style={{ marginTop: 16, padding: "10px 24px", borderRadius: 10, border: "none", background: G.primaryBtn, color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: G.font }}>
          {t("أعيدي المحاولة", "Try again")}
        </button>
      </div>
    </div>
  );

  if (!game) return null;

  // ── Cooldown screen ──
  if (game.cooldown) {
    const until = game.cooldownUntil ? new Date(game.cooldownUntil) : null;
    const untilStr = until
      ? until.toLocaleDateString(lang === "en" ? "en-GB" : "ar-EG", { day: "numeric", month: "long", year: "numeric" })
      : null;
    return (
      <div style={{ minHeight: "100svh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, background: G.pageBg }}>
        <div style={{ textAlign: "center", fontFamily: G.font, maxWidth: 380, width: "100%", background: G.card, border: `1px solid ${G.border}`, borderRadius: 24, padding: "26px 22px", boxShadow: G.shadow }}>
          <div style={{ fontSize: 56, marginBottom: 10 }}>⏳</div>
          <h2 style={{ fontSize: 20, fontWeight: 900, color: G.text, marginBottom: 12 }}>
            {t("لقد استخدمتِ اللعبة مسبقاً", "You've already played the game")}
          </h2>
          <p style={{ color: G.sub, fontSize: 14, lineHeight: 1.7, marginBottom: 8 }}>
            {t(
              "يمكنك المشاركة مرة واحدة كل 30 يوماً فقط. شكراً لتسوقك معنا!",
              "You can participate once every 30 days. Thank you for shopping with us!",
            )}
          </p>
          {untilStr && (
            <p style={{ color: G.pinkText, fontWeight: 800, fontSize: 13, marginBottom: 22 }}>
              {t(`يمكنك اللعب مجدداً في: ${untilStr}`, `You can play again on: ${untilStr}`)}
            </p>
          )}
          <a href="/?page=shop" style={{ display: "inline-block", padding: "13px 32px", borderRadius: 999, background: G.primaryBtn, color: "#fff", fontSize: 14, fontWeight: 900, textDecoration: "none" }}>
            {t("تصفحي المتجر 🛍️", "Browse the Store 🛍️")}
          </a>
        </div>
      </div>
    );
  }

  // ── Confirmed screen ──
  if (confirmed) return (
    <div style={{ minHeight: "100svh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, background: G.pageBg }}>
      <StoreConfettiLayer active={showConfetti} />
      <div style={{ textAlign: "center", fontFamily: G.font, maxWidth: 400, width: "100%", background: G.card, border: `1px solid ${G.border}`, borderRadius: 24, padding: "18px 22px 26px", boxShadow: G.shadow }}>
        <FittyMascot state="fit_success" size="sm" />
        <h2 style={{ fontSize: 22, fontWeight: 900, color: G.text, margin: "10px 0 8px" }}>{t("تم تأكيد هداياك!", "Your gifts are confirmed!")}</h2>
        <p style={{ color: G.sub, fontSize: 14, maxWidth: 300, margin: "0 auto 22px", lineHeight: 1.7 }}>
          {t("تمت إضافة هداياك لسلة التسوق — اضغطي لاستكمال طلبك", "Your gifts have been added to your cart — tap to complete your order")}
        </p>
        <a href="/?page=cart" style={{ display: "inline-block", padding: "14px 38px", borderRadius: 999, background: G.primaryBtn, color: "#fff", fontSize: 15, fontWeight: 900, textDecoration: "none", marginBottom: 12, boxShadow: "0 8px 22px rgba(224,21,111,.3)" }}>
          {t("عرض السلة 🛒", "View Cart 🛒")}
        </a>
        <br />
        <a href="/?page=shop" style={{ display: "inline-block", padding: "10px 28px", borderRadius: 999, background: G.cardSoft, border: `1px solid ${G.border}`, color: G.pinkText, fontSize: 13, fontWeight: 800, textDecoration: "none" }}>
          {t("متابعة التسوق", "Continue Shopping")}
        </a>
      </div>
    </div>
  );

  return (
    <div style={{ position: "relative", minHeight: "100svh", overflow: "hidden", background: G.pageBg, color: G.text }}>
      <StoreFloatingGiftsBackground />
      <StoreConfettiLayer active={showConfetti} />
      {showRules && <StoreGiftRulesModal onClose={() => setShowRules(false)} />}
      {spinReward && <StoreRewardResultModal reward={spinReward} onNext={() => void handleSpinRewardNext()} />}

      <div style={{ position: "relative", zIndex: 1, maxWidth: 540, margin: "0 auto" }}>
        {/* Header */}
        <StoreGiftGameHeader expiresAt={game.expiresAt} onRulesClick={() => setShowRules(true)} />

        {/* Step progress */}
        <StoreGiftStepProgress step={game.step} />

        {/* Content */}
        <div style={{ padding: "4px 16px 0" }}>

          {/* ─── STEP 1: Spin — Game Stage (wheel + mascot) ─── */}
          {game.step === 1 && (
            <>
              <style>{`
                /* Phone: Fitty is small beside her speech bubble, and the wheel is sized to the screen height
                   so the wheel and its button are visible without scrolling. */
                .fzgs-stage{display:flex;flex-direction:column;align-items:center;gap:6px;}
                .fzgs-wheel{width:100%;display:flex;justify-content:center;--psw-size:min(84vw,400px,calc(100svh - 360px));}
                .fzgs-mob{display:block;} .fzgs-desk{display:none;}
                @media (min-width: 760px) {
                  .fzgs-stage{flex-direction:row;justify-content:center;gap:28px;}
                  .fzgs-wheel{width:auto;--psw-size:min(440px,calc(100svh - 260px));}
                  .fzgs-mob{display:none;} .fzgs-desk{display:block;}
                }
              `}</style>
              <div className="fzgs-stage">
                <div className="fzgs-mob"><FittyMascot state={mascotState} size="xs" layout="row" /></div>
                <div className="fzgs-desk" style={{ order: 2 }}><FittyMascot state={mascotState} size="lg" /></div>
                <div className="fzgs-wheel">
                  <PremiumSpinWheel
                    segments={game.wheelSegments}
                    onSpin={handleSpin}
                    onSpinComplete={handleSpinAnimDone}
                    disabled={game.spinDone}
                  />
                </div>
              </div>
            </>
          )}

          {/* Mascot mini — steps 2 & 3 */}
          {game.step >= 2 && !showBonusChest && (
            <div style={{ display:"flex", justifyContent:"center", marginBottom: 4 }}>
              <FittyMascot state={mascotState} size="xs" layout="row" />
            </div>
          )}

          {/* ─── STEP 2: Cards ─── */}
          {game.step === 2 && !showBonusChest && (
            <StorePickGiftCards
              cards={game.cards}
              maxPicks={game.maxCardPicks}
              picksDone={game.cardsDone}
              onPick={handlePickCard}
              onPickComplete={handlePickComplete}
            />
          )}

          {/* Bonus chest overlay (step 2 transition) */}
          {showBonusChest && game.spinResult?.type === "bonus_chest" && (
            <StoreBonusChest
              labelAr={game.spinResult.labelAr}
              labelEn={game.spinResult.labelEn}
              onDone={() => void handleBonusChestDone()}
            />
          )}

          {/* ─── STEP 3: Products ─── */}
          {game.step === 3 && (
            <>
              {/* Spin reward summary */}
              {game.spinResult && (
                <div style={{
                  display: "flex", alignItems: "center", gap: 10,
                  background: G.card,
                  border: `1px solid ${G.border}`,
                  boxShadow: G.shadow,
                  borderRadius: 12, padding: "10px 14px", marginBottom: 16,
                }}>
                  <span style={{ fontSize: 20 }}>🏆</span>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 800, color: G.text, fontFamily: G.font }}>
                    {t("مكافأتك:", "Your reward:")} {lang === "en" && game.spinResult.labelEn ? game.spinResult.labelEn : game.spinResult.labelAr}
                  </p>
                </div>
              )}

              <StoreFreeProductPicker
                products={game.eligibleProducts}
                selected={game.selectedProductIds}
                slots={game.giftSlotsCount}
                onToggle={id => void handleToggleProduct(id)}
              />

              {/* Invite panel */}
              {game.referralGoal > 0 && (
                <StoreInviteFriendsPanel
                  referralProgress={game.referralProgress}
                  referralGoal={game.referralGoal}
                  referralLink={game.referralLink}
                />
              )}
            </>
          )}
        </div>

        {/* ─── Slots bar (step 3 only) ─── */}
        {game.step === 3 && (
          <StoreGiftSlotsBar
            slots={game.giftSlotsCount}
            selected={game.selectedProductIds}
            products={game.eligibleProducts}
            onConfirm={() => void handleConfirm()}
            confirming={confirming}
          />
        )}
      </div>
    </div>
  );
}
