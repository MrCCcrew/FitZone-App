"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Goal, Plan } from "../types";
import { AdminCard, AdminEmptyState, AdminSectionShell } from "./shared";
import { TranslateButton } from "./TranslateButton";
import { getClassTypeArabicLabel } from "../class-type-labels";
import { ShareLinkButtons } from "../ShareLinkButtons";
import { ProgramEditor, type ProgramGroup } from "./ProgramEditor";

const INPUT =
  "w-full rounded-xl border border-gray-700 bg-gray-800 px-4 py-2.5 text-sm text-white outline-none transition-colors focus:border-[#ff4f93]";

const normalizeClassType = (value: string) => value.trim().toLowerCase();

const EMPTY_PLAN: Omit<Plan, "id" | "membersCount"> = {
  name: "",
  nameEn: "",
  price: 0,
  priceBefore: null,
  priceAfter: null,
  duration: 30,
  cycle: "custom",
  sessionsCount: null,
  features: [],
  featuresEn: [],
  active: true,
  kind: "package",
  goalIds: [],
  classSessions: [],
  productRewards: [],
  image: null,
};

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-[26px] border border-[rgba(255,188,219,0.16)] bg-[rgba(56,18,34,0.94)] p-6 shadow-[0_24px_70px_rgba(17,5,10,0.38)]"
      >
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-lg font-black text-[#fff4f8]">{title}</h3>
          <button onClick={onClose} className="text-2xl leading-none text-[#d7aabd] transition-colors hover:text-white">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-2">
      <div>
        <div className="text-sm font-bold text-[#fff4f8]">{label}</div>
        {hint ? <div className="mt-1 text-xs leading-6 text-[#d7aabd]">{hint}</div> : null}
      </div>
      {children}
    </label>
  );
}

export default function Packages() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [classes, setClasses] = useState<
    Array<{ classTypeId: string; type: string; label: string }>
  >([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [featureInput, setFeatureInput] = useState("");
  const [featureInputEn, setFeatureInputEn] = useState("");
  const [classSessionDraft, setClassSessionDraft] = useState<{
    classTypeId: string;
    classType: string;
    sessions: number;
  }>({
    classTypeId: "",
    classType: "",
    sessions: 1,
  });
  const [productRewardDraft, setProductRewardDraft] = useState<{ productId: string; quantity: number }>({
    productId: "",
    quantity: 1,
  });
  const [planModal, setPlanModal] = useState<Plan | typeof EMPTY_PLAN | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [plansResponse, goalsResponse, classesResponse, productsResponse] = await Promise.all([
        fetch("/api/admin/memberships?kind=package", { cache: "no-store" }),
        fetch("/api/admin/goals", { cache: "no-store" }),
        fetch("/api/admin/classes", { cache: "no-store" }),
        fetch("/api/admin/products", { cache: "no-store" }),
      ]);
      const payload = await plansResponse.json();
      const goalsPayload = await goalsResponse.json();
        const classesPayload = await classesResponse.json().catch(() => []);
      const productsPayload = await productsResponse.json().catch(() => []);
      setPlans(Array.isArray(payload) ? payload : []);
      setGoals(Array.isArray(goalsPayload) ? goalsPayload.filter((goal) => goal.active) : []);
        const classesList = Array.isArray(classesPayload)
          ? classesPayload
          : Array.isArray((classesPayload as { classes?: unknown[] })?.classes)
            ? (classesPayload as { classes: unknown[] }).classes
            : [];
        const unique = new Map<
          string,
          { classTypeId: string; type: string; label: string }
        >();

        classesList.forEach(
          (item: {
            type?: string;
            classTypeId?: string | null;
            active?: boolean;
          }) => {
            if (item?.active === false) return;

            const rawType = (item.type ?? "").trim();
            const classTypeId = (item.classTypeId ?? "").trim();

            // New package configuration requires the stable ClassType identity.
            if (!rawType || !classTypeId) return;

            if (!unique.has(classTypeId)) {
              unique.set(classTypeId, {
                classTypeId,
                type: normalizeClassType(rawType),
                label: getClassTypeArabicLabel(rawType),
              });
            }
          },
        );

        setClasses(Array.from(unique.values()));
      setProducts(
        Array.isArray(productsPayload)
          ? productsPayload
              .filter((item: { id?: string; name?: string; active?: boolean }) => item?.id && item?.name && item?.active !== false)
              .map((item: { id: string; name: string }) => ({ id: item.id, name: item.name }))
          : [],
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const goalLookup = useMemo(() => new Map(goals.map((goal) => [goal.id, goal.name])), [goals]);
  // Programs with ordered levels are edited as one thing; their packages don't show one by one.
  const [programEditor, setProgramEditor] = useState<ProgramGroup | "new" | null>(null);
  const programGroups = useMemo<ProgramGroup[]>(() => {
    const map = new Map<string, Plan[]>();
    for (const plan of plans) {
      if (!plan.programKey) continue;
      map.set(plan.programKey, [...(map.get(plan.programKey) ?? []), plan]);
    }
    return [...map.entries()].map(([key, list]) => ({
      key,
      plans: list.sort(
        (a, b) =>
          (a.programLevelFrom ?? 0) - (b.programLevelFrom ?? 0) ||
          (a.programLevelTo ?? 0) - (b.programLevelTo ?? 0),
      ),
    }));
  }, [plans]);
  const ordinaryPlans = useMemo(() => plans.filter((plan) => !plan.programKey), [plans]);

  // Same change on every package of a program (show/hide, featured on home).
  const patchPlans = async (ids: string[], patch: Record<string, unknown>) => {
    for (const id of ids) {
      const response = await fetch("/api/admin/memberships", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        window.alert(payload.error ?? "تعذر الحفظ.");
        break;
      }
    }
    await loadData();
  };

  const addFeature = () => {
    if (!planModal || !featureInput.trim()) return;
    setPlanModal({ ...planModal, features: [...(planModal.features ?? []), featureInput.trim()] });
    setFeatureInput("");
  };

  const addFeatureEn = () => {
    if (!planModal || !featureInputEn.trim()) return;
    setPlanModal({ ...planModal, featuresEn: [...(planModal.featuresEn ?? []), featureInputEn.trim()] });
    setFeatureInputEn("");
  };

  const addClassSession = () => {
    if (
      !planModal ||
      !classSessionDraft.classTypeId ||
      !classSessionDraft.classType ||
      classSessionDraft.sessions <= 0
    ) {
      return;
    }

    const existing = planModal.classSessions ?? [];

    const next = existing.filter(
      (item) =>
        item.classTypeId !== classSessionDraft.classTypeId &&
        !(
          !item.classTypeId &&
          normalizeClassType(item.classType ?? item.classId ?? "") ===
            normalizeClassType(classSessionDraft.classType)
        ),
    );

    next.push({
      classTypeId: classSessionDraft.classTypeId,
      classType: classSessionDraft.classType,
      sessions: classSessionDraft.sessions,
    });

    setPlanModal({ ...planModal, classSessions: next });
    setClassSessionDraft({
      classTypeId: "",
      classType: "",
      sessions: 1,
    });
  };

  const removeClassSession = (entry: {
    classId?: string;
    classTypeId?: string;
    classType?: string;
  }) => {
    if (!planModal) return;

    setPlanModal({
      ...planModal,
      classSessions: (planModal.classSessions ?? []).filter((item) => {
        if (entry.classTypeId) {
          return item.classTypeId !== entry.classTypeId;
        }

        return !(
          item.classId === entry.classId &&
          item.classType === entry.classType
        );
      }),
    });
  };

  const addProductReward = () => {
    if (!planModal || !productRewardDraft.productId || productRewardDraft.quantity <= 0) return;
    const existing = planModal.productRewards ?? [];
    const next = existing.filter((item) => item.productId !== productRewardDraft.productId);
    next.push({ productId: productRewardDraft.productId, quantity: productRewardDraft.quantity });
    setPlanModal({ ...planModal, productRewards: next });
    setProductRewardDraft({ productId: "", quantity: 1 });
  };

  const removeProductReward = (productId: string) => {
    if (!planModal) return;
    setPlanModal({
      ...planModal,
      productRewards: (planModal.productRewards ?? []).filter((item) => item.productId !== productId),
    });
  };

  const toggleGoalForPlan = (goalId: string) => {
    if (!planModal) return;
    const current = planModal.goalIds ?? [];
    setPlanModal({
      ...planModal,
      goalIds: current.includes(goalId) ? current.filter((id) => id !== goalId) : [...current, goalId],
    });
  };

  const savePlan = async () => {
    if (!planModal) return;
    setSaving(true);
    try {
      const isEdit = "id" in planModal && Boolean(planModal.id);
      const response = await fetch("/api/admin/memberships", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...planModal, kind: "package" }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        window.alert(payload.error ?? "تعذر حفظ الباقة.");
        return;
      }

      await loadData();
      setPlanModal(null);
      setFeatureInput("");
    } finally {
      setSaving(false);
    }
  };

  const deletePlan = async (id: string) => {
    if (!window.confirm("هل تريد حذف هذه الباقة؟")) return;

    const response = await fetch("/api/admin/memberships", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      window.alert(payload.error ?? "تعذر حذف الباقة.");
      return;
    }

    await loadData();
  };

  const uploadImage = async (file: File) => {
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "packages");
      const response = await fetch("/api/admin/uploads", { method: "POST", body: formData });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.url) { window.alert(payload?.error ?? "تعذر رفع الصورة."); return; }
      setPlanModal((current) => (current ? { ...current, image: payload.url } : current));
    } finally {
      setUploadingImage(false);
    }
  };

  const togglePlan = async (id: string, active: boolean) => {
    const response = await fetch("/api/admin/memberships", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, active: !active }),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      window.alert(payload.error ?? "تعذر تحديث حالة الباقة.");
      return;
    }

    await loadData();
  };

  if (loading) {
    return (
      <AdminSectionShell title="الباقات" subtitle="إدارة باقات النادي بشكل منفصل عن الاشتراكات.">
        <AdminCard className="flex h-64 items-center justify-center">
          <div className="text-sm text-[#d7aabd]">جاري تحميل الباقات...</div>
        </AdminCard>
      </AdminSectionShell>
    );
  }

  return (
    <AdminSectionShell title="الباقات" subtitle="أنشئ باقات النادي واعرضها للعميل بشكل منفصل عن الاشتراكات.">
      <AdminCard>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-black text-[#fff4f8]">باقات النادي</h3>
            <p className="mt-1 text-sm text-[#d7aabd]">
              {plans.length.toLocaleString("ar-EG")} باقة - {plans.filter((plan) => plan.active).length.toLocaleString("ar-EG")} باقة نشطة
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setProgramEditor("new")}
              className="rounded-xl border border-[#ff4f93] px-4 py-2 text-sm font-bold text-[#ffd1e3] transition-colors hover:bg-[#ff4f93]/10"
            >
              + إضافة برنامج
            </button>
            <button
              onClick={() => setPlanModal({ ...EMPTY_PLAN })}
              className="rounded-xl bg-[#ff4f93] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-[#ff2f7d]"
            >
              + إضافة باقة
            </button>
          </div>
        </div>

        {programGroups.length > 0 ? (
          <div className="mb-6">
            <div className="mb-3 text-sm font-black text-[#fff4f8]">البرامج</div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {programGroups.map((group) => {
                const levelCount = Math.max(...group.plans.map((p) => p.programLevelTo ?? p.programLevelFrom ?? 1));
                const visible = group.plans.filter((p) => p.active);
                const first = group.plans[0];
                return (
                  <div
                    key={group.key}
                    className={`rounded-[24px] border border-violet-400/25 bg-violet-950/20 p-5 ${first?.programHidden ? "opacity-60" : ""}`}
                  >
                    {first?.image ? (
                      <div className="mb-3 overflow-hidden rounded-xl">
                        <img src={first.image} alt={group.key} className="h-28 w-full object-cover" />
                      </div>
                    ) : (
                      <div className="mb-3 flex h-28 items-center justify-center rounded-xl border border-dashed border-[rgba(255,188,219,0.18)] text-xs text-[#d7aabd]">
                        بدون صورة
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-3">
                      <div className="font-black text-[#fff4f8]">{group.key}</div>
                      <button
                        title={first?.programHidden ? "البرنامج مخفي — اضغط لإظهاره" : "البرنامج ظاهر — اضغط لإخفائه"}
                        onClick={() => void patchPlans(group.plans.map((p) => p.id), { programHidden: !first?.programHidden })}
                        className={`relative h-5 w-10 shrink-0 rounded-full transition-colors ${first?.programHidden ? "bg-white/15" : "bg-[#ff4f93]"}`}
                      >
                        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${first?.programHidden ? "left-0.5" : "right-0.5"}`} />
                      </button>
                    </div>
                    <div className="mt-1 text-xs text-[#d7aabd]">{first?.programHidden ? "مخفي عن العميلات" : "ظاهر للعميلات"}</div>
                    <button
                      onClick={() => {
                        const featured = group.plans.some((p) => p.showOnHome);
                        void patchPlans(group.plans.map((p) => p.id), { showOnHome: !featured });
                      }}
                      className={`mt-2 rounded-full px-3 py-1 text-xs font-bold ${group.plans.some((p) => p.showOnHome) ? "bg-amber-400/20 text-amber-200" : "bg-white/5 text-[#d7aabd]"}`}
                    >
                      {group.plans.some((p) => p.showOnHome) ? "★ مميز في الرئيسية" : "☆ ميّزه في الرئيسية"}
                    </button>
                    <div className="mt-1 text-xs text-[#d7aabd]">
                      {levelCount} مستويات — {visible.length} اختيار ظاهر للعميلات
                    </div>
                    <ul className="mt-3 space-y-1 text-xs text-[#ffe3ee]">
                      {group.plans.map((p) => (
                        <li key={p.id} className={p.active ? "" : "line-through opacity-50"}>
                          {p.programLevelFrom === (p.programLevelTo ?? p.programLevelFrom)
                            ? `المستوى ${p.programLevelFrom}`
                            : `المستويات ${p.programLevelFrom}–${p.programLevelTo}`}
                          : {p.price.toLocaleString("ar-EG")} ج.م — {p.membersCount.toLocaleString("ar-EG")} مشتركة نشطة
                        </li>
                      ))}
                    </ul>
                    {(() => {
                      // One link for the whole program: it opens the program's level chooser on the site.
                      const level1 = group.plans.find((p) => (p.programLevelFrom ?? 1) === 1) ?? first;
                      return level1 ? <ShareLinkButtons kind="membership" id={level1.id} title={group.key} /> : null;
                    })()}
                    <button
                      onClick={() => setProgramEditor(group)}
                      className="mt-4 w-full rounded-lg bg-white/5 px-3 py-2 text-xs font-bold text-[#fff4f8] transition-colors hover:bg-white/10"
                    >
                      تعديل البرنامج
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {ordinaryPlans.length === 0 && programGroups.length > 0 ? null : ordinaryPlans.length === 0 ? (
          <AdminEmptyState title="لا توجد باقات بعد" description="ابدئي بإضافة أول باقة لتظهر في صفحة الباقات." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {ordinaryPlans.map((plan) => (
              <div
                key={plan.id}
                className={`rounded-[24px] border p-5 ${
                  plan.active
                    ? "border-[rgba(255,188,219,0.16)] bg-black/15"
                    : "border-[rgba(255,188,219,0.08)] bg-black/10 opacity-65"
                }`}
              >
                {plan.image ? (
                  <div className="mb-4 overflow-hidden rounded-xl">
                    <img src={plan.image} alt={plan.name} className="h-28 w-full object-cover" />
                  </div>
                ) : null}
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-black text-[#fff4f8]">{plan.name}</div>
                    <button
                      onClick={() => void patchPlans([plan.id], { showOnHome: !plan.showOnHome })}
                      className={`mt-1 rounded-full px-2 py-0.5 text-xs font-bold ${plan.showOnHome ? "bg-amber-400/20 text-amber-200" : "bg-white/5 text-[#d7aabd]"}`}
                    >
                      {plan.showOnHome ? "★ مميزة في الرئيسية" : "☆ ميّزها في الرئيسية"}
                    </button>
                    {plan.programKey ? (
                      <div className="mt-1 inline-block rounded-full bg-violet-900/40 px-2 py-0.5 text-xs font-bold text-violet-200">
                        {plan.programKey} — {plan.programLevelFrom === (plan.programLevelTo ?? plan.programLevelFrom) ? `المستوى ${plan.programLevelFrom}` : `المستويات ${plan.programLevelFrom}–${plan.programLevelTo}`}
                      </div>
                    ) : null}
                    <div className="mt-1 text-xs text-[#d7aabd]">مدة التدريب: {plan.duration} يوم</div>
                    {plan.sessionsCount ? <div className="mt-0.5 text-xs text-[#d7aabd]">عدد الحصص: {plan.sessionsCount}</div> : null}
                  </div>
                  <button
                    onClick={() => void togglePlan(plan.id, plan.active)}
                    className={`relative h-5 w-10 rounded-full transition-colors ${plan.active ? "bg-[#ff4f93]" : "bg-white/15"}`}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
                        plan.active ? "right-0.5" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>

                  {plan.priceBefore ? (
                    <div className="text-xs text-[#d7aabd] line-through">
                      {plan.priceBefore.toLocaleString("ar-EG")} ج.م
                    </div>
                  ) : null}
                  <div className="text-2xl font-black text-[#ffd166]">
                    {(plan.priceAfter ?? plan.price).toLocaleString("ar-EG")}
                  </div>
                  <div className="text-xs text-[#d7aabd]">ج.م</div>
                <div className="mt-3 text-xs text-[#d7aabd]">{plan.membersCount.toLocaleString("ar-EG")} مشتركة نشطة</div>
                {plan.goalIds?.length ? (
                  <div className="mt-2 text-xs text-[#d7aabd]">
                    الأهداف: {plan.goalIds.map((goalId) => goalLookup.get(goalId) ?? "هدف").join("، ")}
                  </div>
                ) : null}

                <ul className="mt-4 space-y-2">
                  {plan.features.map((feature, index) => (
                    <li key={`${plan.id}-${index}`} className="flex items-start gap-2 text-xs text-[#fff4f8]">
                      <span className="mt-0.5 text-[#ff97bf]">✓</span>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <ShareLinkButtons kind="membership" id={plan.id} title={plan.name} />
                <div className="mt-5 flex gap-2">
                  <button
                    onClick={() => setPlanModal(plan)}
                    className="flex-1 rounded-lg bg-white/5 px-3 py-2 text-xs font-bold text-[#fff4f8] transition-colors hover:bg-white/10"
                  >
                    تعديل
                  </button>
                  <button
                    onClick={() => void deletePlan(plan.id)}
                    className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-300 transition-colors hover:bg-rose-500/20"
                  >
                    حذف
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </AdminCard>

      {planModal ? (
        <Modal title={"id" in planModal && planModal.id ? "تعديل الباقة" : "إضافة باقة"} onClose={() => { setPlanModal(null); setFeatureInput(""); setFeatureInputEn(""); }}>
          <div className="space-y-4">
            <Field label="اسم الباقة">
              <input value={planModal.name} onChange={(event) => setPlanModal({ ...planModal, name: event.target.value })} className={INPUT} />
            </Field>

            <Field label="اسم الباقة بالإنجليزية" hint="اختياري، يظهر عند اختيار اللغة الإنجليزية.">
              <div className="flex gap-2">
                <input
                  value={planModal.nameEn ?? ""}
                  onChange={(event) => setPlanModal({ ...planModal, nameEn: event.target.value })}
                  className={`${INPUT} flex-1`}
                  dir="ltr"
                  placeholder="Example: Fitness Package"
                />
                <TranslateButton from={planModal.name} onTranslated={(t) => setPlanModal({ ...planModal, nameEn: t })} />
              </div>
            </Field>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="السعر بعد الخصم">
                  <input
                    type="number"
                    value={planModal.price}
                    onChange={(event) => setPlanModal({ ...planModal, price: Number(event.target.value) })}
                    className={INPUT}
                    dir="ltr"
                  />
                </Field>

                <Field label="مدة التدريب (بالأيام)">
                  <input
                    type="number"
                    value={planModal.duration}
                    onChange={(event) => setPlanModal({ ...planModal, duration: Number(event.target.value) })}
                    className={INPUT}
                    dir="ltr"
                  />
                </Field>

                <Field label="عدد الحصص الإجمالي" hint="اتركه فارغًا إذا كانت الباقة بدون حد للحصص">
                  <input
                    type="number"
                    value={planModal.sessionsCount ?? ""}
                    onChange={(event) => setPlanModal({ ...planModal, sessionsCount: event.target.value ? Number(event.target.value) : null })}
                    className={INPUT}
                    dir="ltr"
                    placeholder="مثال: 12"
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="السعر قبل الخصم">
                  <input
                    type="number"
                    value={planModal.priceBefore ?? ""}
                    onChange={(event) =>
                      setPlanModal({
                        ...planModal,
                        priceBefore: event.target.value === "" ? null : Number(event.target.value),
                      })
                    }
                    className={INPUT}
                    dir="ltr"
                  />
                </Field>

                <Field label="السعر النهائي (اختياري)">
                  <input
                    type="number"
                    value={planModal.priceAfter ?? ""}
                    onChange={(event) =>
                      setPlanModal({
                        ...planModal,
                        priceAfter: event.target.value === "" ? null : Number(event.target.value),
                      })
                    }
                    className={INPUT}
                    dir="ltr"
                  />
                </Field>
              </div>

              <Field
                label="برنامج بمستويات (اختياري)"
                hint="لو الباقة دي جزء من برنامج بمستويات بالترتيب: اكتب اسم البرنامج نفسه في كل باقاته، وحدد المستويات اللي الباقة دي فيها. العميلة متقدرش تشتري مستوى قبل ما تدفع اللي قبله."
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  <input
                    value={planModal.programKey ?? ""}
                    onChange={(event) => setPlanModal({ ...planModal, programKey: event.target.value || null })}
                    placeholder="اسم البرنامج، مثلاً: الطاووس"
                    className={INPUT}
                  />
                  <label className="flex items-center gap-2 text-xs text-[#d7aabd]">
                    من مستوى
                    <input
                      type="number"
                      min={1}
                      value={planModal.programLevelFrom ?? ""}
                      onChange={(event) => setPlanModal({ ...planModal, programLevelFrom: event.target.value ? Number(event.target.value) : null })}
                      className={INPUT}
                      dir="ltr"
                      disabled={!planModal.programKey}
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-[#d7aabd]">
                    لحد مستوى
                    <input
                      type="number"
                      min={1}
                      value={planModal.programLevelTo ?? ""}
                      onChange={(event) => setPlanModal({ ...planModal, programLevelTo: event.target.value ? Number(event.target.value) : null })}
                      className={INPUT}
                      dir="ltr"
                      disabled={!planModal.programKey}
                    />
                  </label>
                </div>
                {planModal.programKey && (!planModal.programLevelFrom || (planModal.programLevelTo ?? planModal.programLevelFrom) < planModal.programLevelFrom) ? (
                  <div className="mt-2 text-xs text-rose-300">حدد المستويات صح (مثلاً من 1 لحد 1، أو من 1 لحد 3).</div>
                ) : null}
              </Field>

              <Field label="الأهداف المرتبطة" hint="اختار الأهداف التي يظهر معها هذه الباقة في رحلة الاختيار.">
                <div className="grid gap-2 sm:grid-cols-2">
                {goals.map((goal) => {
                  const active = planModal.goalIds?.includes(goal.id);
                  return (
                    <button
                      key={goal.id}
                      type="button"
                      onClick={() => toggleGoalForPlan(goal.id)}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-bold transition-colors ${
                        active
                          ? "border-[#ff4f93] bg-[#ff4f93]/10 text-[#fff4f8]"
                          : "border-[rgba(255,188,219,0.12)] bg-black/15 text-[#d7aabd]"
                      }`}
                    >
                      <span>{goal.name}</span>
                      <span>{active ? "✓" : ""}</span>
                    </button>
                  );
                })}
                </div>
              </Field>

              <Field
                label="تخصيص حصص لكلاسات محددة"
                hint="اختار الكلاس وحدد عدد الحصص المسموح بها ضمن هذه الباقة."
              >
                <div className="flex flex-wrap gap-2">
                  <select
                    value={classSessionDraft.classTypeId}
                    onChange={(event) => {
                      const selected = classes.find(
                        (item) => item.classTypeId === event.target.value,
                      );

                      setClassSessionDraft({
                        ...classSessionDraft,
                        classTypeId: selected?.classTypeId ?? "",
                        classType: selected?.type ?? "",
                      });
                    }}
                    className={INPUT}
                  >
                    <option value="">اختار نوع الكلاس</option>
                    {classes.map((item) => (
                      <option
                        key={item.classTypeId}
                        value={item.classTypeId}
                      >
                        {item.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={classSessionDraft.sessions}
                    onChange={(event) =>
                      setClassSessionDraft({ ...classSessionDraft, sessions: Number(event.target.value) })
                    }
                    className={`${INPUT} w-32`}
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={addClassSession}
                    className="rounded-lg bg-[#ff4f93] px-4 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d]"
                  >
                    إضافة
                  </button>
                </div>
                <div className="mt-3 space-y-2">
                  {(planModal.classSessions ?? []).map((entry) => (
                    <div
                      key={entry.classTypeId ?? entry.classId ?? entry.classType}
                      className="flex items-center justify-between rounded-xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3 text-sm text-[#fff4f8]"
                    >
                      <div>
                        {classes.find(
                          (item) =>
                            item.classTypeId === entry.classTypeId ||
                            normalizeClassType(item.type) ===
                              normalizeClassType(
                                entry.classType ?? entry.classId ?? "",
                              ),
                        )?.label ??
                          getClassTypeArabicLabel(
                            entry.classType ?? entry.classId ?? "",
                          ) ??
                          entry.classType ??
                          entry.classId ??
                          "كلاس"}
                        <span className="mr-2 text-xs text-[#d7aabd]">
                          ({entry.sessions} حصة)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeClassSession(entry)}
                        className="text-[#d7aabd] transition-colors hover:text-rose-300"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </Field>

              <Field
                label="منتجات مميزة داخل الباقة"
                hint="اختار منتج من المتجر وحدد الكمية التي تُخصم من المخزون بعد شراء الباقة."
              >
                <div className="flex flex-wrap gap-2">
                  <select
                    value={productRewardDraft.productId}
                    onChange={(event) =>
                      setProductRewardDraft({ ...productRewardDraft, productId: event.target.value })
                    }
                    className={INPUT}
                  >
                    <option value="">اختار المنتج</option>
                    {products.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={productRewardDraft.quantity}
                    onChange={(event) =>
                      setProductRewardDraft({ ...productRewardDraft, quantity: Number(event.target.value) })
                    }
                    className={`${INPUT} w-32`}
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={addProductReward}
                    className="rounded-lg bg-[#ff4f93] px-4 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d]"
                  >
                    إضافة
                  </button>
                </div>
                <div className="mt-3 space-y-2">
                  {(planModal.productRewards ?? []).map((entry) => (
                    <div
                      key={entry.productId}
                      className="flex items-center justify-between rounded-xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3 text-sm text-[#fff4f8]"
                    >
                      <div>
                        {products.find((item) => item.id === entry.productId)?.name ?? "منتج"}
                        <span className="mr-2 text-xs text-[#d7aabd]">({entry.quantity} قطعة)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeProductReward(entry.productId)}
                        className="text-[#d7aabd] transition-colors hover:text-rose-300"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </Field>

            <Field label="صورة الباقة" hint="المقاس المثالي: 1000 × 360 بكسل (نسبة 2.8:1) — تملأ عرض الكارت بالكامل بدون قص ولا مسافات.">
              <div className="space-y-3">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImage(f); }}
                  className="block w-full text-sm text-[#d7aabd] file:mr-3 file:rounded-lg file:border-0 file:bg-[#ff4f93] file:px-4 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-[#ff2f7d]"
                />
                <input
                  value={planModal.image ?? ""}
                  onChange={(e) => setPlanModal({ ...planModal, image: e.target.value })}
                  className={INPUT}
                  placeholder="أو ضع رابط الصورة المباشر"
                />
              </div>
              {uploadingImage ? <div className="mt-2 text-xs text-[#d7aabd]">جاري رفع الصورة...</div> : null}
              {planModal.image ? (
                <img src={planModal.image} alt="معاينة" className="mt-3 h-32 w-full rounded-xl border border-[rgba(255,188,219,0.14)] object-cover" />
              ) : null}
            </Field>

            <Field label="مميزات الباقة" hint="أضف كل ميزة ثم اضغط زر الإضافة لتظهر ضمن قائمة الباقة.">
              <div className="mb-3 flex gap-2">
                <input value={featureInput} onChange={(event) => setFeatureInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addFeature(); } }} placeholder="مثال: قياس إنبودي أو متابعة غذائية" className={INPUT} />
                <button type="button" onClick={addFeature} className="rounded-lg bg-[#ff4f93] px-4 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d]">
                  +
                </button>
              </div>

              <div className="space-y-2">
                {(planModal.features ?? []).map((feature, index) => (
                  <div key={`${feature}-${index}`} className="flex items-center gap-2 rounded-xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3">
                    <span className="text-[#ff97bf]">✓</span>
                    <span className="flex-1 text-sm text-[#fff4f8]">{feature}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPlanModal({
                          ...planModal,
                          features: planModal.features.filter((_, currentIndex) => currentIndex !== index),
                        })
                      }
                      className="text-[#d7aabd] transition-colors hover:text-rose-300"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </Field>

            <Field label="مميزات الباقة بالإنجليزية" hint="اختياري، تُعرض للعميل عند اختيار اللغة الإنجليزية.">
              <div className="mb-2 flex gap-2">
                <TranslateButton
                  from={(planModal.features ?? []).join("\n")}
                  onTranslated={(t) => setPlanModal({ ...planModal, featuresEn: t.split("\n").map((s) => s.trim()).filter(Boolean) })}
                />
              </div>
              <div className="mb-3 flex gap-2">
                <input
                  value={featureInputEn}
                  onChange={(event) => setFeatureInputEn(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addFeatureEn(); } }}
                  placeholder="Example: InBody measurement or nutritional follow-up"
                  className={INPUT}
                  dir="ltr"
                />
                <button type="button" onClick={addFeatureEn} className="rounded-lg bg-[#ff4f93] px-4 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d]">+</button>
              </div>
              <div className="space-y-2">
                {(planModal.featuresEn ?? []).map((feature, index) => (
                  <div key={`en-${index}`} className="flex items-center gap-2 rounded-xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3">
                    <span className="text-[#ff97bf]">✓</span>
                    <span className="flex-1 text-sm text-[#fff4f8]" dir="ltr">{feature}</span>
                    <button type="button" onClick={() => setPlanModal({ ...planModal, featuresEn: (planModal.featuresEn ?? []).filter((_, i) => i !== index) })} className="text-[#d7aabd] transition-colors hover:text-rose-300">×</button>
                  </div>
                ))}
              </div>
            </Field>

            <button onClick={() => void savePlan()} disabled={saving} className="w-full rounded-xl bg-[#ff4f93] py-3 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d] disabled:opacity-50">
              {saving ? "جاري حفظ الباقة..." : "حفظ الباقة"}
            </button>
          </div>
        </Modal>
      ) : null}
    {programEditor ? (
        <ProgramEditor
          key={programEditor === "new" ? "new" : programEditor.key}
          group={programEditor === "new" ? null : programEditor}
          classes={classes}
          onClose={() => setProgramEditor(null)}
          onSaved={loadData}
        />
      ) : null}
    </AdminSectionShell>
  );
}
