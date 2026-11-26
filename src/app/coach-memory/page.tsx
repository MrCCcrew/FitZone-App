"use client";

import { useEffect, useState } from "react";
import { resolveCoachMemoryView } from "@/lib/ai-coach/coach-memory-view";

// R19 D139 memory catalog display.
type Interest = {
  domain: string;
  entityId: string;
  observedAt: string;
  displayName?: string | null;
  currentlyAvailable?: boolean | null;
};

type MemoryResponse = {
  consentEnabled?: boolean;
  interests?: Interest[];
  error?: string;
};

const labels: Record<string, string> = {
  offers: "عرض",
  classes: "كلاس",
  memberships: "اشتراك",
  packages: "باقة",
  products: "منتج",
};

export default function CoachMemoryPage() {
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [authenticated, setAuthenticated] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [interests, setInterests] = useState<Interest[]>([]);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setLoadFailed(false);
    setError("");

    try {
      const response = await fetch("/api/chat/memory", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      if (response.status === 401) {
        setAuthenticated(false);
        setEnabled(false);
        setInterests([]);
        return;
      }

      if (!response.ok) throw new Error("read_failed");

      const data = (await response.json()) as MemoryResponse;
      setAuthenticated(true);
      setEnabled(data.consentEnabled === true);
      setInterests(
        data.consentEnabled === true &&
        Array.isArray(data.interests)
          ? data.interests
          : [],
      );
    } catch {
      setLoadFailed(true);
      setEnabled(false);
      setInterests([]);
      setError("تعذر تحميل إعدادات الذاكرة حاليًا.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function changeConsent(next: boolean) {
    if (saving) return;

    setSaving(true);
    setError("");

    try {
      const response = await fetch("/api/chat/memory", {
        method: next ? "POST" : "DELETE",
        credentials: "same-origin",
        headers: next ? { "Content-Type": "application/json" } : {},
        body: next ? JSON.stringify({ enabled: true }) : undefined,
      });

      if (!response.ok) throw new Error("write_failed");

      await load();
    } catch {
      setError("لم يتم تأكيد التغيير. يرجى المحاولة مرة أخرى.");
    } finally {
      setSaving(false);
    }
  }

  const view = resolveCoachMemoryView({ loading, loadFailed, authenticated });

  return (
    <main
      dir="rtl"
      style={{
        maxWidth: 720,
        margin: "48px auto",
        padding: 24,
        fontFamily: "inherit",
        lineHeight: 1.8,
      }}
    >
      <a href="/account" style={{
        display: "inline-flex", minHeight: 44,
        alignItems: "center", padding: "8px 16px",
        marginBottom: 16, borderRadius: 10,
        border: "1px solid #E91E63",
        color: "inherit", textDecoration: "none",
      }}>
        العودة إلى حسابي
      </a>
      <h1>ذاكرة المساعد الذكي</h1>

      <p>
        يمكنكِ السماح للمساعد بتذكر اهتماماتك بعروض
        وكلاسات ومنتجات FitZone عند العودة لحسابك.
        الذاكرة اختيارية ولا تحفظ نص المحادثات كاملة.
      </p>

      {view === "loading" ? (
        <p>جارٍ تحميل الإعدادات...</p>
      ) : view === "unavailable" ? (
        <p role="status">???? ?????? ?? ???? ???????. ??????? ????? ???????? ???????.</p>
      ) : view === "login" ? (
        <p>
          يجب تسجيل الدخول للتحكم في ذاكرة المساعد.
          {" "}
          <a href="/login">تسجيل الدخول</a>
        </p>
      ) : (
        <>
          <p>
            الحالة الحالية:
            {" "}
            <strong>{enabled ? "مفعّلة" : "غير مفعّلة"}</strong>
          </p>

          {enabled ? (
            <button
              type="button"
              disabled={saving}
              style={{ minHeight: 44, padding: "8px 16px", borderRadius: 10, background: "#be185d", color: "#fff", border: "1px solid #f472b6" }}
              onClick={() => void changeConsent(false)}
            >
              إلغاء الموافقة وحذف كل الاهتمامات
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              style={{ minHeight: 44, padding: "8px 16px", borderRadius: 10, background: "#be185d", color: "#fff", border: "1px solid #f472b6" }}
              onClick={() => void changeConsent(true)}
            >
              أوافق على حفظ اهتماماتي
            </button>
          )}

          <h2>الاهتمامات المحفوظة</h2>

          {!enabled || interests.length === 0 ? (
            <p>لا توجد اهتمامات محفوظة حاليًا.</p>
          ) : (
            <ul>
              {interests.map((item) => (
                <li key={`${item.domain}:${item.entityId}`}>
                  {labels[item.domain] ?? "عنصر"}:
                  {" "}
                  <span>
                    {item.displayName ??
                      (item.domain === "offers"
                        ? "عرض لم يعد متاحًا"
                        : "الاسم غير متاح حاليًا")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {error && (
        <div role="alert">
          <p>{error}</p>
          <button type="button" disabled={loading || saving}
            onClick={() => void load()}>
            إعادة المحاولة
          </button>
        </div>
      )}

      <p>
        الأسعار وتوفر العروض والمواعيد لا تُحفظ في الذاكرة؛
        يجب التأكد منها من بيانات FitZone الحالية.
      </p>
    </main>
  );
}