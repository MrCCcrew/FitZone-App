"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/language";
import { cairoCalendarDateKey, scheduleSlotInstant } from "@/lib/fitzone-time";
import { formatTime12Hour } from "@/lib/time-format";

function useT() {
  const { lang } = useLang();
  return useCallback((ar: string, en: string) => (lang === "ar" ? ar : en), [lang]);
}

type AccountOfferBoxEntitlement = {
  id: string;
  status: string;
  startDate: string;
  endDate: string;
  totalSessions: number | null;
  reservedUnits: number;
  attendedUnits: number;
  missedUnits: number;
  compensatedMissedUnits: number;
  allocatedUnits: number;
  unallocatedUnits: number | null;
  bookings: Array<{
    id: string;
    status: string;
    isMakeup: boolean;
    compensated: boolean;
    entitlementUnits: number;
    scheduleId: string;
    date: string;
    time: string;
    className: string;
  }>;
};

type AccountOfferBoxPurchase = {
  redemptionType?:
    | "independent"
    | "legacy_membership"
    | "review_required"
    | null;
  entitlement?: AccountOfferBoxEntitlement | null;
  purchaseId: string;
  commercialKind?: string;
  holdExpiresAt?: string | null;
  status: string;
  canRedeem: boolean;
  title: string;
  titleEn: string | null;
  sessionsCount: number | null;
  allowedClassIds: string[];
  durationDays: number | null;
  price: number;
  currency: string;
  paidAt: string | null;
  redeemedAt: string | null;
  createdAt: string;
};

type AccountOfferBoxSchedule = {
  id: string;
  classId: string;
  className: string;
  date: string;
  time: string;
  availableSpots: number;
};

function canBookMoreOfferClasses(
  purchase: AccountOfferBoxPurchase,
): boolean {
  const entitlement = purchase.entitlement;

  if (
    purchase.redemptionType !== "independent" ||
    !entitlement ||
    entitlement.status !== "active" ||
    purchase.allowedClassIds.length === 0 ||
    (
      entitlement.unallocatedUnits !== null &&
      entitlement.unallocatedUnits < 1
    )
  ) {
    return false;
  }

  const today = cairoCalendarDateKey(new Date());

  return (
    today >= cairoCalendarDateKey(new Date(entitlement.startDate)) &&
    today <= cairoCalendarDateKey(new Date(entitlement.endDate))
  );
}

function AccountOfferBoxRedeemPicker({
  purchase,
  onClose,
  onRedeemed,
}: {
  purchase: AccountOfferBoxPurchase;
  onClose: () => void;
  onRedeemed: () => void;
}) {
  const t = useT();
  const { lang } = useLang();

  const [slots, setSlots] = useState<AccountOfferBoxSchedule[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [weekOffset, setWeekOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const submittingRef = useRef(false);

  const additionalBooking =
    purchase.redemptionType === "independent" &&
    purchase.entitlement != null;

  // This is the number of weekly seed slots, not the purchased session balance.
  // The booking engine currently permits at most 12 weekly seeds.
  const maxSelections = additionalBooking
    ? 1
    : Math.min(
        12,
        purchase.sessionsCount != null && purchase.sessionsCount > 0
          ? purchase.sessionsCount
          : 12,
      );

  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      setLoading(true);
      setError("");
      setSlots([]);
      setSelectedIds([]);

      if (purchase.allowedClassIds.length === 0) {
        setError(
          t(
            "صلاحيات الحصص غير متاحة لهذا العرض.",
            "Class entitlements are unavailable for this purchase.",
          ),
        );
        setLoading(false);
        return;
      }

      try {
        const response = await fetch(
          `/api/public?lang=${lang}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );

        if (!response.ok) {
          throw new Error(
            t("تعذر تحميل المواعيد.", "Unable to load schedules."),
          );
        }

        const data = (await response.json()) as {
          classes?: Array<{
            id: string;
            name: string;
            schedules?: Array<{
              id: string;
              date: string;
              time: string;
              availableSpots: number;
            }>;
          }>;
        };

        if (!Array.isArray(data.classes)) {
          throw new Error(
            t("بيانات المواعيد غير صالحة.", "Invalid schedule data."),
          );
        }

        const allowed = new Set(purchase.allowedClassIds);
        const choices: AccountOfferBoxSchedule[] = [];
        const seen = new Set<string>();

        for (const gymClass of data.classes) {
          if (
            !allowed.has(gymClass.id) ||
            !Array.isArray(gymClass.schedules)
          ) {
            continue;
          }

          for (const slot of gymClass.schedules) {
            if (
              typeof slot.id !== "string" ||
              !slot.id ||
              typeof slot.time !== "string" ||
              typeof slot.date !== "string" ||
              seen.has(slot.id)
            ) {
              continue;
            }

            const date = new Date(slot.date);
            if (!Number.isFinite(date.getTime())) continue;

            // The canonical schedule helper interprets Cairo wall-clock time.
            let startsAt: Date;
            try {
              startsAt = scheduleSlotInstant(date, slot.time);
            } catch {
              // One bad slot must not hide valid sessions.
              continue;
            }
            if (!Number.isFinite(startsAt.getTime())) continue;
            if (startsAt.getTime() <= Date.now()) continue;

            if (additionalBooking && purchase.entitlement) {
              const day = cairoCalendarDateKey(startsAt);

              if (
                day < cairoCalendarDateKey(
                  new Date(purchase.entitlement.startDate),
                ) ||
                day > cairoCalendarDateKey(
                  new Date(purchase.entitlement.endDate),
                )
              ) {
                continue;
              }

              const alreadyBooked =
                purchase.entitlement.bookings.some(
                  (booking) =>
                    booking.scheduleId === slot.id &&
                    ["confirmed", "attended", "noshow"].includes(
                      booking.status,
                    ),
                );

              if (alreadyBooked) continue;
            }

            const availableSpots = Number(slot.availableSpots);
            if (!Number.isFinite(availableSpots) || availableSpots <= 0) {
              continue;
            }

            seen.add(slot.id);
            choices.push({
              id: slot.id,
              classId: gymClass.id,
              className: gymClass.name,
              date: slot.date,
              time: slot.time,
              availableSpots,
            });
          }
        }

        choices.sort(
          (a, b) =>
            scheduleSlotInstant(new Date(a.date), a.time).getTime() -
            scheduleSlotInstant(new Date(b.date), b.time).getTime(),
        );

        if (!controller.signal.aborted) {
          setSlots(choices);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("تعذر تحميل المواعيد.", "Unable to load schedules."),
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [
    purchase.purchaseId,
    purchase.allowedClassIds,
    purchase.entitlement,
    additionalBooking,
    lang,
    t,
  ]);

  const toggleSlot = (slot: AccountOfferBoxSchedule) => {
    if (submittingRef.current) return;

    setError("");

    setSelectedIds((previous) => {
      if (previous.includes(slot.id)) {
        return previous.filter((id) => id !== slot.id);
      }

      if (previous.length >= maxSelections) {
        setError(
          t(
            "وصلتِ للحد الأقصى من الحصص التي يمكن اختيارها.",
            "You have reached the selection limit.",
          ),
        );
        return previous;
      }

      // Activation selects one repeatable Cairo calendar week.
      // Never combine seed schedules from different weeks.
      const weekKey = (dateValue: string) => {
        const day = new Date(`${dateValue.slice(0, 10)}T00:00:00.000Z`);
        if (!Number.isFinite(day.getTime())) return null;
        day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 1) % 7));
        return day.toISOString().slice(0, 10);
      };

      if (!additionalBooking && previous.length > 0) {
        const firstSelected = slots.find((item) => item.id === previous[0]);

        if (
          !firstSelected ||
          weekKey(firstSelected.date) === null ||
          weekKey(firstSelected.date) !== weekKey(slot.date)
        ) {
          setError(
            t(
              "اختاري مواعيدك من أسبوع واحد حتى تتكرر أسبوعيًا.",
              "Choose your weekly times from the same week.",
            ),
          );
          return previous;
        }
      }

      const sameDayCount = previous.filter((id) => {
        const existing = slots.find((item) => item.id === id);
        return existing?.date.slice(0, 10) === slot.date.slice(0, 10);
      }).length;

      if (sameDayCount >= 2) {
        setError(
          t(
            "الحد الأقصى حصتان في اليوم الواحد.",
            "You can select at most two classes per day.",
          ),
        );
        return previous;
      }
      const collision = previous.some((id) => {
        const existing = slots.find((item) => item.id === id);
        return (
          existing?.date === slot.date &&
          existing?.time === slot.time
        );
      });

      if (collision) {
        setError(
          t(
            "لا يمكن اختيار حصتين في نفس الموعد.",
            "You cannot select two classes at the same time.",
          ),
        );
        return previous;
      }

      return [...previous, slot.id];
    });
  };

  // Consent is tied to the exact class selection, not merely the purchase.
  const [activationConsentSelection, setActivationConsentSelection] =
    useState<string | null>(null);
  const activationSelectionKey = JSON.stringify([...selectedIds].sort());
  const redeem = async () => {
    if (
      submittingRef.current ||
      selectedIds.length === 0 ||
      (
        additionalBooking
          ? !canBookMoreOfferClasses(purchase)
          : !purchase.canRedeem
      )
    ) {
      return;
    }

    // Choosing classes is not consent to start the paid offer.
    if (
      !additionalBooking &&
      activationConsentSelection !== activationSelectionKey
    ) {
      setError(
        t(
          "يجب الموافقة صراحة على بدء صلاحية العرض قبل التفعيل.",
          "You must explicitly agree to start the offer before activation.",
        ),
      );
      return;
    }
    if (
      !window.confirm(
        t(
          additionalBooking
            ? "هل تؤكدين حجز هذه الحصة من العرض؟"
            : "هل تؤكدين اختيار هذه الحصص وتفعيل العرض الآن؟",
          additionalBooking
            ? "Confirm this class using your offer?"
            : "Confirm these classes and activate your offer now?",
        ),
      )
    ) {
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError("");

    try {
      const response = await fetch(
        additionalBooking
          ? "/api/bookings"
          : "/api/offer-box/redeem",
        {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          additionalBooking
            ? {
                scheduleId: selectedIds[0],
                offerBoxEntitlementId: purchase.entitlement!.id,
              }
            : {
                purchaseId: purchase.purchaseId,
                scheduleIds: selectedIds,
                confirmed: true,
              },
        ),
        },
      );

      const result = (await response.json()) as {
        error?: string;
        success?: boolean;
      };

      if (!response.ok || result.success !== true) {
        throw new Error(
          result.error ||
            t("تعذر تفعيل العرض.", "Unable to redeem your offer."),
        );
      }

      onRedeemed();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("حدث خطأ أثناء الاسترداد.", "Redemption failed."),
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label={t("اختيار حصص العرض", "Choose offer classes")}
      style={{
        marginTop: 24,
        padding: 20,
        border: "2px solid #F9A8D4",
        borderRadius: 16,
        background: "#FFF7FB",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          alignItems: "center",
        }}
      >
        <h3 style={{ fontSize: 18, fontWeight: 800 }}>
          {t("اختيار حصص", "Choose classes")}:{" "}
          {lang === "en"
            ? purchase.titleEn || purchase.title
            : purchase.title}
        </h3>

        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
        >
          {t("إغلاق", "Close")}
        </button>
      </div>

      <p style={{ marginTop: 10, color: "#64748B" }}>
        {t("المواعيد الأسبوعية المختارة", "Selected weekly times")}:{" "}
        {selectedIds.length} / {maxSelections}
      </p>

      {error && (
        <p
          role="alert"
          style={{ marginTop: 12, color: "#991B1B" }}
        >
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" style={{ marginTop: 16 }}>
          {t("جاري تحميل المواعيد...", "Loading schedules...")}
        </p>
      ) : slots.length === 0 ? (
        <p style={{ marginTop: 16 }}>
          {t(
            "لا توجد حصص مستقبلية متاحة حاليًا لهذا العرض.",
            "No upcoming eligible classes are available.",
          )}
        </p>
      ) : (
        <div className="schedule-shell account-weekly-schedule mt-4 space-y-5">
          {(() => {
            const weekStartKey = (value: string) => {
              const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
              date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 1) % 7));
              return date.toISOString().slice(0, 10);
            };

            const weekKeys = [
              ...new Set(slots.map((slot) => weekStartKey(slot.date))),
            ].sort();

            const currentIndex = Math.max(
              0,
              Math.min(weekOffset, weekKeys.length - 1),
            );
            const currentWeek = weekKeys[currentIndex];

            const weekStart = new Date(`${currentWeek}T00:00:00.000Z`);
            const days = Array.from({ length: 7 }, (_, index) => {
              const date = new Date(weekStart);
              date.setUTCDate(date.getUTCDate() + index);
              return {
                key: date.toISOString().slice(0, 10),
                date,
              };
            });

            const weeklySlots = slots.filter(
              (slot) => weekStartKey(slot.date) === currentWeek,
            );

            const dayLabel = (date: Date) =>
              date.toLocaleDateString(
                lang === "ar" ? "ar-EG" : "en-GB",
                {
                  timeZone: "UTC",
                  weekday: "long",
                  day: "numeric",
                  month: "short",
                },
              );

            const sections = [
              { key: "morning", ar: "الجدول الصباحي", en: "Morning schedule" },
              { key: "evening", ar: "الجدول المسائي", en: "Evening schedule" },
            ] as const;

            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-black text-white">
                      {t("اختاري جدولك الأسبوعي", "Choose your weekly schedule")}
                    </h3>
                    <p className="mt-1 text-xs text-amber-200">
                      {dayLabel(days[0].date)} - {dayLabel(days[6].date)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={submitting || currentIndex === 0}
                      onClick={() => setWeekOffset(currentIndex - 1)}
                      className="rounded-xl bg-gray-800 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                    >
                      {t("الأسبوع السابق", "Previous week")}
                    </button>
                    <button
                      type="button"
                      disabled={submitting || currentIndex >= weekKeys.length - 1}
                      onClick={() => setWeekOffset(currentIndex + 1)}
                      className="rounded-xl bg-gray-800 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                    >
                      {t("الأسبوع التالي", "Next week")}
                    </button>
                  </div>
                </div>

                <p className="text-xs text-gray-300">
                  {t(
                    "اختاري مواعيدك من أسبوع واحد. تتكرر أسبوعيًا وفق قواعد العرض، بحد أقصى حصتين في اليوم.",
                    "Choose times from one week. They repeat weekly under the offer rules, with a maximum of two classes per day.",
                  )}
                </p>

                {sections.map((section) => {
                  const group = weeklySlots.filter((slot) => {
                    const hour = Number(slot.time.split(":")[0]);
                    return section.key === "morning" ? hour < 12 : hour >= 12;
                  });

                  const times = [
                    ...new Set(group.map((slot) => slot.time)),
                  ].sort((a, b) => a.localeCompare(b));

                  return (
                    <div key={section.key} className="schedule-block">
                      <div className="schedule-block-title">
                        {t(section.ar, section.en)}
                      </div>
                      <div className="schedule-outer">
                        <div
                          className="schedule-scroll"
                          dir={lang === "ar" ? "rtl" : "ltr"}
                        >
                          <table className="schedule-table">
                            <thead>
                              <tr>
                                <th className="schedule-cell day-head">
                                  {t("اليوم", "Day")}
                                </th>
                                {times.map((time) => (
                                  <th key={time} className="schedule-cell time">
                                    {formatTime12Hour(time, {
                                      locale: lang === "ar" ? "ar-EG" : "en-US",
                                    })}
                                  </th>
                                ))}
                                {times.length === 0 && (
                                  <th className="schedule-cell time">
                                    {t("المواعيد", "Times")}
                                  </th>
                                )}
                              </tr>
                            </thead>
                            <tbody>
                              {days.map((day) => (
                                <tr key={day.key}>
                                  <th scope="row" className="schedule-cell day">
                                    {dayLabel(day.date)}
                                  </th>
                                  {times.length === 0 ? (
                                    <td className="schedule-cell text-center text-gray-400">
                                      —
                                    </td>
                                  ) : (
                                    times.map((time) => {
                                      const matches = group.filter(
                                        (slot) =>
                                          slot.date.slice(0, 10) === day.key &&
                                          slot.time === time,
                                      );

                                      return (
                                        <td
                                          key={`${day.key}-${time}`}
                                          className="schedule-cell"
                                        >
                                          {matches.map((slot) => {
                                            const selected =
                                              selectedIds.includes(slot.id);

                                            return (
                                              <button
                                                key={slot.id}
                                                type="button"
                                                aria-pressed={selected}
                                                disabled={submitting}
                                                onClick={() => toggleSlot(slot)}
                                                className={
                                                  "schedule-slot-item mb-2 w-full rounded-xl border p-2 text-center transition-colors " +
                                                  (selected
                                                    ? "border-pink-400 bg-pink-500/25"
                                                    : "border-amber-400/20 bg-amber-400/10 hover:bg-amber-400/20")
                                                }
                                              >
                                                <div className="text-sm font-black text-white">
                                                  {slot.className}
                                                </div>
                                                <div className="mt-1 text-xs text-amber-200">
                                                  {formatTime12Hour(slot.time, {
                                                    locale:
                                                      lang === "ar"
                                                        ? "ar-EG"
                                                        : "en-US",
                                                  })}
                                                </div>
                                                <div className="mt-1 text-xs text-gray-300">
                                                  {t("المتاح", "Available")}:{" "}
                                                  {slot.availableSpots}
                                                </div>
                                                {selected && (
                                                  <div className="mt-1 text-xs font-bold text-pink-200">
                                                    {t("تم الاختيار", "Selected")}
                                                  </div>
                                                )}
                                              </button>
                                            );
                                          })}
                                        </td>
                                      );
                                    })
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </>
            );
          })()}
        </div>
      )}

      {!additionalBooking && (
        <label
          data-testid="offer-box-activation-consent"
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 10,
            marginTop: 20,
            lineHeight: 1.8,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={
              activationConsentSelection === activationSelectionKey &&
              selectedIds.length > 0
            }
            disabled={submitting || loading || selectedIds.length === 0}
            onChange={(event) =>
              setActivationConsentSelection(
                event.target.checked ? activationSelectionKey : null
              )
            }
            style={{ marginTop: 6, width: 18, height: 18 }}
          />
          <span>
            {t(
              "أوافق صراحة على تفعيل بوكس العروض الآن وبدء مدة صلاحيته من تاريخ التفعيل، وليس مجرد حفظ المواعيد المختارة.",
              "I explicitly agree to activate my Offer Box now and start its validity period. I understand this is not merely saving selected class times.",
            )}
          </span>
        </label>
      )}
      <button
        type="button"
        disabled={
          loading ||
          submitting ||
          selectedIds.length === 0 ||
          (!additionalBooking &&
            activationConsentSelection !== activationSelectionKey)
        }
        onClick={() => void redeem()}
        style={{
          marginTop: 20,
          padding: "12px 20px",
          borderRadius: 10,
          background: "#DB2777",
          color: "#FFFFFF",
          fontWeight: 800,
          opacity:
            loading || submitting || selectedIds.length === 0
              ? 0.5
              : 1,
        }}
      >
        {submitting
          ? t("جاري تأكيد الحصص...", "Confirming classes...")
          : additionalBooking
            ? t("تأكيد حجز الحصة", "Confirm class booking")
            : t("تأكيد الحصص وتفعيل العرض", "Confirm and activate offer")}
      </button>
    </section>
  );
}
export default function AccountOfferBoxPurchases() {
  const t = useT();
  const { lang } = useLang();
  const [items, setItems] = useState<AccountOfferBoxPurchase[]>([]);
  const [selectedPurchase, setSelectedPurchase] = useState<AccountOfferBoxPurchase | null>(null);
  const [requestedPage, setRequestedPage] = useState(0);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    setLoading(true);
    setError("");

    const load = async () => {
      try {
        const response = await fetch(
          `/api/offer-box/purchases?page=${requestedPage}`,
          {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const result = (await response.json()) as {
          items?: AccountOfferBoxPurchase[];
          nextPage?: number | null;
          error?: string;
        };

        if (!response.ok) {
          throw new Error(
            result.error ||
              t("تعذر تحميل العروض المشتراة.", "Unable to load purchased offers."),
          );
        }

        if (!Array.isArray(result.items)) {
          throw new Error(
            t("بيانات المشتريات غير صالحة.", "Invalid purchase data."),
          );
        }

        if (!active) return;

        setItems((previous) =>
          requestedPage === 0
            ? result.items!
            : [
                ...previous,
                ...result.items!.filter(
                  (item) =>
                    !previous.some(
                      (existing) => existing.purchaseId === item.purchaseId,
                    ),
                ),
              ],
        );

        setNextPage(
          typeof result.nextPage === "number" &&
            Number.isSafeInteger(result.nextPage) &&
            result.nextPage > requestedPage
            ? result.nextPage
            : null,
        );
      } catch (cause) {
        if (!active) return;

        setError(
          cause instanceof Error
            ? cause.message
            : t("تعذر تحميل المشتريات.", "Unable to load purchases."),
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();

    return () => {
      active = false;
      controller.abort();
    };
  }, [requestedPage, refresh, t]);

  return (
    <section
      aria-label={t("عروضي المشتراة", "My purchased offers")}
      style={{ padding: "24px 0" }}
    >
      <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>
        {t("عروضي المشتراة", "My purchased offers")}
      </h2>

      <p style={{ marginBottom: 20, color: "#64748B" }}>
        {t(
          "العروض المدفوعة محفوظة في حسابك، ويمكن استردادها عند اختيار الحصص.",
          "Your paid offers remain in your account until redeemed.",
        )}
      </p>

      {error && (
        <div role="alert" style={{ color: "#991B1B", marginBottom: 14 }}>
          {error}
          <button
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
            style={{ marginInlineStart: 12, textDecoration: "underline" }}
          >
            {t("إعادة المحاولة", "Retry")}
          </button>
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <p style={{ color: "#64748B" }}>
          {t(
            "لا توجد عروض مشتراة في حسابك حتى الآن.",
            "You have no purchased offers yet.",
          )}
        </p>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          gap: 16,
        }}
      >
        {items.map((item) => (
          <article
            key={item.purchaseId}
            style={{
              border: "1px solid #E2E8F0",
              borderRadius: 14,
              background: "#FFFFFF",
              padding: 18,
            }}
          >
            <h3 style={{ fontWeight: 800, fontSize: 17, marginBottom: 12 }}>
              {lang === "en"
                ? item.titleEn || item.title
                : item.title}
            </h3>

            <p style={{ marginBottom: 8 }}>
              <strong>
                {new Intl.NumberFormat(
                  lang === "ar" ? "ar-EG" : "en-US",
                ).format(item.price)}
              </strong>{" "}
              {item.currency}
            </p>

            {item.sessionsCount != null && (
              <p style={{ marginBottom: 8 }}>
                {t("عدد الحصص", "Sessions")}: {item.sessionsCount}
              </p>
            )}

            {item.durationDays != null && (
              <p style={{ marginBottom: 8 }}>
                {t("مدة العرض عند التفعيل", "Duration after activation")}:
                {" "}{item.durationDays} {t("يوم", "days")}
              </p>
            )}

            <p
              style={{
                fontWeight: 700,
                color: item.canRedeem ? "#047857" : "#64748B",
                marginTop: 12,
              }}
            >
              {item.status === "pending_payment"
                ? t("قيد الدفع", "Payment pending")
                : item.status === "paid_activation_pending"
                  ? t("مدفوع — جاري التفعيل", "Paid — activation pending")
                  : item.status === "paid_review"
                    ? t("مدفوع — يحتاج مراجعة", "Paid — review required")
                    : item.canRedeem
                      ? t("مدفوع — متاح لاختيار الحصص", "Paid — ready to redeem")
                      : t("تم التفعيل", "Activated")}
            </p>

            {(
              item.canRedeem ||
              (
                item.status === "redeemed" &&
                item.entitlement != null
              )
            ) &&
              item.redemptionType !== "review_required" && (
                <a
                  href={`/api/offer-box/purchases/${encodeURIComponent(item.purchaseId)}/receipt`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    marginTop: 8,
                    marginBottom: 8,
                    padding: "8px 14px",
                    borderRadius: 10,
                    border: "1px solid #d9a8c1",
                    color: "#9b245f",
                    fontWeight: 700,
                    fontSize: 13,
                    textDecoration: "none",
                  }}
                >
                  {t("إيصال الدفع", "Payment receipt")}
                </a>
              )}

            {item.redemptionType === "review_required" && (
              <p
                role="alert"
                style={{ color: "#991B1B", marginTop: 12 }}
              >
                {t(
                  "يحتاج هذا العرض إلى مراجعة بياناته. يرجى التواصل مع الإدارة.",
                  "This offer requires an entitlement review. Please contact support.",
                )}
              </p>
            )}

            {item.entitlement && (
              <div
                style={{
                  marginTop: 14,
                  padding: 12,
                  borderRadius: 10,
                  background: "#F8FAFC",
                }}
              >
                <strong>
                  {item.entitlement.status === "pending_payment"
                    ? t("حصص محجوزة مؤقتًا", "Temporarily reserved classes")
                    : t("الحق المستقل", "Independent entitlement")}
                </strong>

                <p style={{ marginTop: 8 }}>
                  {t("تاريخ التفعيل", "Activation date")}:{" "}
                  {new Date(item.entitlement.startDate)
                    .toLocaleDateString(
                      lang === "ar" ? "ar-EG" : "en-US",
                      { timeZone: "Africa/Cairo" },
                    )}
                </p>

                <p>
                  {t("ينتهي في", "Valid until")}:{" "}
                  {new Date(item.entitlement.endDate)
                    .toLocaleDateString(
                      lang === "ar" ? "ar-EG" : "en-US",
                      { timeZone: "Africa/Cairo" },
                    )}
                </p>

                <p>
                  {t("الحالة", "Status")}:{" "}
                  {item.entitlement.status === "active" &&
                  cairoCalendarDateKey(new Date()) >=
                    cairoCalendarDateKey(new Date(item.entitlement.startDate)) &&
                  cairoCalendarDateKey(new Date()) <=
                    cairoCalendarDateKey(new Date(item.entitlement.endDate))
                    ? t("ساري", "Active")
                    : t("غير ساري حاليًا", "Not currently active")}
                </p>

                <div style={{ marginTop: 10 }}>
                  <p>
                    {t("إجمالي الحصص", "Total sessions")}:{" "}
                    {item.entitlement.totalSessions ??
                      t("غير محدد", "Not limited")}
                  </p>

                  <p>
                    {t("الحصص المحجوزة", "Reserved sessions")}:{" "}
                    {item.entitlement.reservedUnits}
                  </p>

                  <p>
                    {t("الحصص التي تم حضورها", "Attended sessions")}:{" "}
                    {item.entitlement.attendedUnits}
                  </p>

                  <p>
                    {t("الحصص الفائتة", "Missed sessions")}:{" "}
                    {item.entitlement.missedUnits}
                  </p>
                  {item.entitlement.compensatedMissedUnits > 0 && (
                    <p>
                      {t("الحصص التي تم تعويضها", "Compensated sessions")}:{" "}
                      {item.entitlement.compensatedMissedUnits}
                    </p>
                  )}

                  {item.entitlement.unallocatedUnits !== null && (
                    <p>
                      {t(
                        "الحصص غير المخصصة لحجوزات",
                        "Unallocated sessions",
                      )}:{" "}
                      {item.entitlement.unallocatedUnits}
                    </p>
                  )}
                </div>

                {item.entitlement.bookings.length > 0 && (
                  <div style={{ marginTop: 14 }}>
                    <h4 style={{ fontWeight: 700 }}>
                      {t("مواعيد العرض", "Offer bookings")}
                    </h4>

                    {item.entitlement.bookings.map((booking) => (
                      <div
                        key={booking.id}
                        style={{
                          padding: "8px 0",
                          borderBottom: "1px solid #E2E8F0",
                        }}
                      >
                        <strong>{booking.className}</strong>

                        <div>
                          {new Date(booking.date)
                            .toLocaleDateString(
                              lang === "ar" ? "ar-EG" : "en-US",
                              { timeZone: "Africa/Cairo" },
                            )}{" "}
                          — {formatTime12Hour(booking.time, { meridiem: lang === "ar" ? "ar" : "en" })}
                        </div>

                        <small>
                          {booking.status === "pending_payment"
                            ? t("قيد الدفع", "Payment pending")
                            : booking.status === "confirmed"
                            ? t("مؤكد", "Confirmed")
                            : booking.status === "attended"
                              ? t("تم الحضور", "Attended")
                              : booking.status === "noshow"
                                ? t("لم يتم الحضور", "Missed")
                                : booking.status === "cancelled"
                                  ? t("ملغى", "Cancelled")
                                  : booking.status}

                          {booking.isMakeup
                            ? t(" — تعويضية", " — Makeup")
                            : ""}
                          {booking.compensated
                            ? t(" — تم التعويض", " — Compensated")
                            : ""}
                        </small>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {canBookMoreOfferClasses(item) && (
              <button
                type="button"
                onClick={() => setSelectedPurchase(item)}
                style={{
                  marginTop: 12,
                  padding: "10px 16px",
                  borderRadius: 10,
                  border: "none",
                  background: "#DB2777",
                  color: "#FFFFFF",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {t("حجز حصة من العرض", "Book a class from this offer")}
              </button>
            )}

            {item.canRedeem && (
              <>
                <button
                  type="button"
                  disabled={item.allowedClassIds.length === 0}
                  onClick={() => setSelectedPurchase(item)}
                  style={{
                    marginTop: 12,
                    padding: "10px 16px",
                    borderRadius: 10,
                    border: "none",
                    background:
                      item.allowedClassIds.length > 0 ? "#DB2777" : "#CBD5E1",
                    color: "#FFFFFF",
                    fontWeight: 700,
                    cursor:
                      item.allowedClassIds.length > 0
                        ? "pointer"
                        : "not-allowed",
                  }}
                >
                  {t("اختيار الحصص", "Choose classes")}
                </button>

                {item.allowedClassIds.length === 0 && (
                  <p
                    role="status"
                    style={{ color: "#991B1B", fontSize: 12, marginTop: 8 }}
                  >
                    {t(
                      "تعذر تحديد الحصص المسموحة لهذا العرض. يرجى التواصل مع الإدارة.",
                      "This offer needs entitlement review. Please contact support.",
                    )}
                  </p>
                )}
              </>
            )}
          </article>
        ))}
      </div>

      {selectedPurchase && (
        <AccountOfferBoxRedeemPicker
          key={selectedPurchase.purchaseId}
          purchase={selectedPurchase}
          onClose={() => setSelectedPurchase(null)}
          onRedeemed={() => {
            setSelectedPurchase(null);
            setRequestedPage(0);
            setRefresh((value) => value + 1);
          }}
        />
      )}
      {loading && (
        <p role="status" style={{ marginTop: 14 }}>
          {t("جاري تحميل العروض...", "Loading offers...")}
        </p>
      )}

      {!loading && !error && nextPage !== null && (
        <button
          type="button"
          onClick={() => setRequestedPage(nextPage)}
          style={{
            marginTop: 18,
            padding: "10px 18px",
            borderRadius: 10,
            border: "1px solid #CBD5E1",
          }}
        >
          {t("عرض المزيد", "Load more")}
        </button>
      )}
    </section>
  );
}
