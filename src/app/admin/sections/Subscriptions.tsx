"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { GymClass, Goal, Offer, Plan } from "../types";
import { AdminCard, AdminEmptyState, AdminSectionShell } from "./shared";
import { TranslateButton } from "./TranslateButton";
import { getClassTypeArabicLabel } from "../class-type-labels";
import { formatTime12Hour } from "@/lib/time-format";
import { calculateOfferBoxFinalPrice } from "@/lib/payments/offer-box-pricing";
import { ShareLinkButtons } from "../ShareLinkButtons";
import PlanOfferBoxControl from "./PlanOfferBoxControl";

const INPUT =
  "w-full rounded-xl border border-gray-700 bg-gray-800 px-4 py-2.5 text-sm text-white outline-none transition-colors focus:border-[#ff4f93]";

type PlanDraft = Plan & {
  discountType?: "percentage" | "fixed";
  discountValue?: number | null;
};

const EMPTY_PLAN: Omit<PlanDraft, "id" | "membersCount"> = {
  name: "",
  nameEn: "",
  price: 0,
  duration: 30,
  cycle: "monthly",
  sessionsCount: 8,
  features: [],
  featuresEn: [],
  active: true,
  kind: "subscription",
  goalIds: [],
  productRewards: [],
  priceBefore: null,
  priceAfter: null,
  image: "",
  sortOrder: 0,
  subtitle: null,
  coachMembershipEnabled: false,
  discountType: "percentage",
  discountValue: null,
  minMonths: null,
  maxMonths: null,
  discountPct: null,
};

const EMPTY_OFFER: Omit<Offer, "id" | "usedCount" | "currentSubscribers"> = {
  title: "",
  titleEn: "",
  discount: 0,
  type: "special",
  appliesTo: "",
  appliesToEn: "",
  membershipId: null,
  validUntil: "",
  active: true,
  description: "",
  descriptionEn: "",
  specialPrice: 0,
  maxSubscribers: 50,
  image: "",
  // Max 3 featured on the home page: a new offer is not featured unless chosen.
  showOnHome: false,
  showMaxSubscribers: true,
  showCurrentSubscribers: true,
  sessionsCount: null,
  durationDays: null,
  priceBefore: null,
  features: [],
  featuresEn: [],
  allowedClassTypes: [],
  allowedClassIds: [],
  friendOfferEnabled: false,
  friendRequiredMembers: 2,
  friendInviteExpiryHours: 24,
  offerBoxEnabled: false,
  offerBoxApplyDiscount: false,
  requiresBirthDate: false,
  requiresEgyptianNationalId: false,
  minAgeYears: null,
  maxAgeYears: null,
};

const CYCLE_LABELS: Record<NonNullable<Plan["cycle"]>, string> = {
  monthly: "شهري",
  quarterly: "ربع سنوي",
  semi_annual: "نصف سنوي",
  annual: "سنوي",
  custom: "مخصص",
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
      <div className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-[26px] border border-[rgba(255,188,219,0.16)] bg-[rgba(56,18,34,0.94)] p-6 shadow-[0_24px_70px_rgba(17,5,10,0.38)]">
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-lg font-black text-[#fff4f8]">{title}</h3>
          <button
            onClick={onClose}
            className="text-2xl leading-none text-[#d7aabd] transition-colors hover:text-white"
          >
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
        {hint ? (
          <div className="mt-1 text-xs leading-6 text-[#d7aabd]">{hint}</div>
        ) : null}
      </div>
      {children}
    </label>
  );
}

export default function Subscriptions() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [allPlans, setAllPlans] = useState<Plan[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [showLinkedInactivePlans, setShowLinkedInactivePlans] =
    useState(false);

  const linkedInactivePlanIds = useMemo(() => {
    const linkedIds = new Set(
      offers
        .map((offer) => offer.membershipId)
        .filter((id): id is string => Boolean(id)),
    );

    return new Set(
      plans
        .filter((plan) => !plan.active && linkedIds.has(plan.id))
        .map((plan) => plan.id),
    );
  }, [plans, offers]);

  const displayedPlans = useMemo(
    () =>
      showLinkedInactivePlans
        ? plans
        : plans.filter((plan) => !linkedInactivePlanIds.has(plan.id)),
    [plans, linkedInactivePlanIds, showLinkedInactivePlans],
  );
  const [goals, setGoals] = useState<Goal[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>(
    [],
  );
  const [gymClasses, setGymClasses] = useState<GymClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [featureInput, setFeatureInput] = useState("");
  const [featureInputEn, setFeatureInputEn] = useState("");
  const [offerFeatureInput, setOfferFeatureInput] = useState("");
  const [offerFeatureInputEn, setOfferFeatureInputEn] = useState("");
  const [productRewardDraft, setProductRewardDraft] = useState<{
    productId: string;
    quantity: number;
  }>({
    productId: "",
    quantity: 1,
  });
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingPlanImage, setUploadingPlanImage] = useState(false);
  const [planModal, setPlanModal] = useState<
    PlanDraft | typeof EMPTY_PLAN | null
  >(null);
  const [offerModal, setOfferModal] = useState<
    Offer | typeof EMPTY_OFFER | null
  >(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [
        plansResponse,
        allPlansResponse,
        offersResponse,
        goalsResponse,
        productsResponse,
        classesResponse,
      ] = await Promise.all([
        fetch("/api/admin/memberships", { cache: "no-store" }),
        fetch("/api/admin/memberships", { cache: "no-store" }),
        fetch("/api/admin/offers", { cache: "no-store" }),
        fetch("/api/admin/goals", { cache: "no-store" }),
        fetch("/api/admin/products", { cache: "no-store" }),
        fetch("/api/admin/classes", { cache: "no-store" }),
      ]);

      const plansPayload = await plansResponse.json();
      const allPlansPayload = await allPlansResponse.json();
      const offersPayload = await offersResponse.json();
      const goalsPayload = await goalsResponse.json();
      const productsPayload = await productsResponse.json().catch(() => []);
      const classesPayload = await classesResponse
        .json()
        .catch(() => ({ classes: [] }));
      setPlans(
        Array.isArray(plansPayload)
          ? plansPayload.filter((p: Plan) => p.kind === "subscription")
          : [],
      );
      setAllPlans(Array.isArray(allPlansPayload) ? allPlansPayload : []);
      setOffers(Array.isArray(offersPayload) ? offersPayload : []);
      setGoals(
        Array.isArray(goalsPayload)
          ? goalsPayload.filter((goal) => goal.active)
          : [],
      );
      setProducts(
        Array.isArray(productsPayload)
          ? productsPayload
              .filter(
                (item: { id?: string; name?: string; active?: boolean }) =>
                  item?.id && item?.name && item?.active !== false,
              )
              .map((item: { id: string; name: string }) => ({
                id: item.id,
                name: item.name,
              }))
          : [],
      );
      setGymClasses(
        Array.isArray(classesPayload?.classes)
          ? classesPayload.classes.filter((c: GymClass) => c.active)
          : [],
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const planOptions = useMemo(
    () =>
      allPlans.map((plan) => ({
        id: plan.id,
        label: `${plan.name} - ${(plan.priceAfter ?? plan.price).toLocaleString("ar-EG")} ج.م`,
      })),
    [allPlans],
  );

  const goalLookup = useMemo(
    () => new Map(goals.map((goal) => [goal.id, goal.name])),
    [goals],
  );

  const uniqueClassTypes = useMemo(() => {
    const typeMap = new Map<
      string,
      { classTypeId: string | null; type: string; classes: GymClass[] }
    >();

    gymClasses.forEach((cls) => {
      if (!cls.type) return;

      const key = cls.classTypeId
        ? `id:${cls.classTypeId}`
        : `legacy:${cls.type}`;

      if (!typeMap.has(key)) {
        typeMap.set(key, {
          classTypeId: cls.classTypeId ?? null,
          type: cls.type,
          classes: [],
        });
      }

      typeMap.get(key)!.classes.push(cls);
    });

    return Array.from(typeMap.values());
  }, [gymClasses]);

  const classSelectionGroups = useMemo(() => {
    const groupMap = new Map<
      string,
      { key: string; name: string; type: string; classes: GymClass[] }
    >();

    gymClasses
      .filter((cls) => cls.active)
      .forEach((cls) => {
        const key = `${cls.classTypeId ?? `legacy:${cls.type}`}::${cls.name}`;

        if (!groupMap.has(key)) {
          groupMap.set(key, {
            key,
            name: cls.name,
            type: cls.type,
            classes: [],
          });
        }

        groupMap.get(key)!.classes.push(cls);
      });

    return Array.from(groupMap.values());
  }, [gymClasses]);

  const addFeature = () => {
    if (!planModal || !featureInput.trim()) return;
    setPlanModal({
      ...planModal,
      features: [...(planModal.features ?? []), featureInput.trim()],
    });
    setFeatureInput("");
  };

  const addFeatureEn = () => {
    if (!planModal || !featureInputEn.trim()) return;
    setPlanModal({
      ...planModal,
      featuresEn: [...(planModal.featuresEn ?? []), featureInputEn.trim()],
    });
    setFeatureInputEn("");
  };

  const addOfferFeature = () => {
    if (!offerModal || !offerFeatureInput.trim()) return;
    setOfferModal({
      ...offerModal,
      features: [...(offerModal.features ?? []), offerFeatureInput.trim()],
    });
    setOfferFeatureInput("");
  };

  const addOfferFeatureEn = () => {
    if (!offerModal || !offerFeatureInputEn.trim()) return;
    setOfferModal({
      ...offerModal,
      featuresEn: [
        ...(offerModal.featuresEn ?? []),
        offerFeatureInputEn.trim(),
      ],
    });
    setOfferFeatureInputEn("");
  };

  const addProductReward = () => {
    if (
      !planModal ||
      !productRewardDraft.productId ||
      productRewardDraft.quantity <= 0
    )
      return;
    const existing = planModal.productRewards ?? [];
    const next = existing.filter(
      (item) => item.productId !== productRewardDraft.productId,
    );
    next.push({
      productId: productRewardDraft.productId,
      quantity: productRewardDraft.quantity,
    });
    setPlanModal({ ...planModal, productRewards: next });
    setProductRewardDraft({ productId: "", quantity: 1 });
  };

  const removeProductReward = (productId: string) => {
    if (!planModal) return;
    setPlanModal({
      ...planModal,
      productRewards: (planModal.productRewards ?? []).filter(
        (item) => item.productId !== productId,
      ),
    });
  };

  const toggleGoalForPlan = (goalId: string) => {
    if (!planModal) return;
    const current = planModal.goalIds ?? [];
    setPlanModal({
      ...planModal,
      goalIds: current.includes(goalId)
        ? current.filter((id) => id !== goalId)
        : [...current, goalId],
    });
  };

  const computeDiscountedPrice = (
    price: number,
    type?: "percentage" | "fixed",
    value?: number | null,
  ) => {
    if (!value || value <= 0) return { priceBefore: null, priceAfter: null };
    const base = Number(price || 0);
    if (base <= 0) return { priceBefore: null, priceAfter: null };
    const discounted =
      type === "fixed"
        ? base - value
        : base * (1 - Math.min(Math.max(value, 0), 100) / 100);
    const safe = Math.max(0, Number(discounted.toFixed(2)));
    return { priceBefore: base, priceAfter: safe };
  };

  const deriveDiscount = (
    plan: Plan,
  ): { discountType: "percentage" | "fixed"; discountValue: number | null } => {
    if (!plan.priceBefore || !plan.priceAfter) {
      return { discountType: "percentage", discountValue: null };
    }
    if (plan.priceBefore <= plan.priceAfter) {
      return { discountType: "percentage", discountValue: null };
    }
    const percent = Math.round((1 - plan.priceAfter / plan.priceBefore) * 100);
    return {
      discountType: "percentage",
      discountValue: Number.isFinite(percent) ? percent : null,
    };
  };

  const withDiscountDraft = (plan: Plan): PlanDraft => {
    const derived = deriveDiscount(plan);
    return {
      ...plan,
      discountType: derived.discountType,
      discountValue: derived.discountValue,
    };
  };

  const savePlan = async () => {
    if (!planModal) return;
    setSaving(true);
    try {
      const isEdit = "id" in planModal && Boolean(planModal.id);
      const discount = computeDiscountedPrice(
        planModal.price,
        planModal.discountType,
        planModal.discountValue,
      );
      const payload = {
        ...planModal,
        kind: "subscription",
        priceBefore: discount.priceBefore,
        priceAfter: discount.priceAfter,
      };
      const response = await fetch("/api/admin/memberships", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          kind: planModal.kind ?? "subscription",
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        window.alert(data.error ?? "تعذر حفظ الاشتراك.");
        return;
      }

      await loadData();
      setPlanModal(null);
      setFeatureInput("");
    } catch {
      window.alert(
        "تعذر حفظ الاشتراك. تحقق من الاتصال بالإنترنت وحاول مجدداً.",
      );
    } finally {
      setSaving(false);
    }
  };

  const deletePlan = async (id: string) => {
    if (!window.confirm("هل تريد حذف هذا الاشتراك؟")) return;

    const response = await fetch("/api/admin/memberships", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      window.alert(payload.error ?? "تعذر حذف الاشتراك.");
      return;
    }

    await loadData();
  };

  // Home page: at most 3 featured items (offers, packages, programs, customization plans).
  const toggleHomeFeatured = async (id: string, featured: boolean) => {
    const response = await fetch("/api/admin/memberships", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, showOnHome: !featured }),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      window.alert(payload.error ?? "تعذر الحفظ.");
      return;
    }
    await loadData();
  };

  const togglePlan = async (id: string, active: boolean) => {
    const response = await fetch("/api/admin/memberships", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, active: !active }),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      window.alert(payload.error ?? "تعذر تحديث حالة الاشتراك.");
      return;
    }

    await loadData();
  };

  const saveOffer = async () => {
    if (!offerModal) return;
    setSaving(true);
    try {
      const isEdit = "id" in offerModal && Boolean(offerModal.id);
      const response = await fetch("/api/admin/offers", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(offerModal),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        window.alert(payload?.error ?? "تعذر حفظ العرض حالياً.");
        return;
      }

      await loadData();
      setOfferModal(null);
    } finally {
      setSaving(false);
    }
  };

  const toggleOffer = async (id: string, active: boolean) => {
    const response = await fetch("/api/admin/offers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, active: !active }),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      window.alert(payload.error ?? "تعذر تحديث حالة العرض.");
      return;
    }

    await loadData();
  };

  const deleteOffer = async (id: string) => {
    if (!window.confirm("هل تريد حذف هذا العرض؟")) return;

    const response = await fetch("/api/admin/offers", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      window.alert(payload.error ?? "تعذر حذف العرض.");
      return;
    }

    await loadData();
  };

  const uploadPlanImage = async (file: File) => {
    setUploadingPlanImage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "memberships");

      const response = await fetch("/api/admin/uploads", {
        method: "POST",
        body: formData,
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.url) {
        window.alert(payload?.error ?? "تعذر رفع صورة الاشتراك.");
        return;
      }

      setPlanModal((current) =>
        current ? { ...current, image: payload.url } : current,
      );
    } finally {
      setUploadingPlanImage(false);
    }
  };

  const uploadOfferImage = async (file: File) => {
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/admin/uploads", {
        method: "POST",
        body: formData,
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.url) {
        window.alert(payload?.error ?? "تعذر رفع صورة العرض.");
        return;
      }

      setOfferModal((current) =>
        current ? { ...current, image: payload.url } : current,
      );
    } finally {
      setUploadingImage(false);
    }
  };

  if (loading) {
    return (
      <AdminSectionShell
        title="الاشتراكات والعروض"
        subtitle="إدارة الاشتراكات والعروض الخاصة والخصومات."
      >
        <AdminCard className="flex h-64 items-center justify-center">
          <div className="text-sm text-[#d7aabd]">
            جاري تحميل الاشتراكات والعروض...
          </div>
        </AdminCard>
      </AdminSectionShell>
    );
  }

  return (
    <AdminSectionShell
      title="الاشتراكات والعروض"
      subtitle="أنشئ اشتراكات العضوية والعروض الخاصة وخصص ظهورها في الصفحة الرئيسية."
    >
      <AdminCard>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-black text-[#fff4f8]">
              اشتراكات النادي
            </h3>
            <p className="mt-1 text-sm text-[#d7aabd]">
              {displayedPlans.length.toLocaleString("ar-EG")} اشتراك معروض من أصل{" "}
              {plans.length.toLocaleString("ar-EG")} -{" "}
              {plans
                .filter((plan) => plan.active)
                .length.toLocaleString("ar-EG")}{" "}
              اشتراك نشط
            </p>
          </div>
          <button
            onClick={() => setPlanModal({ ...EMPTY_PLAN })}
            className="rounded-xl bg-[#ff4f93] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-[#ff2f7d]"
          >
            + إضافة اشتراك
          </button>
        </div>

        {linkedInactivePlanIds.size > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgba(255,188,219,0.14)] bg-black/10 px-4 py-3">
            <p className="text-xs text-[#d7aabd]">
              {linkedInactivePlanIds.size.toLocaleString("ar-EG")} سجلات اشتراك غير نشطة مرتبطة بعروض.
              محفوظة لحقوق العملاء، ويمكن إظهارها للمراجعة والإدارة.
            </p>
            <button
              type="button"
              aria-pressed={showLinkedInactivePlans}
              onClick={() =>
                setShowLinkedInactivePlans((current) => !current)
              }
              className="rounded-lg border border-[rgba(255,188,219,0.2)] px-3 py-2 text-xs font-bold text-[#fff4f8]"
            >
              {showLinkedInactivePlans
                ? "إخفاء سجلات العروض القديمة"
                : "عرض سجلات العروض القديمة"}
            </button>
          </div>
        )}

        {displayedPlans.length === 0 ? (
          <AdminEmptyState
            title="لا توجد اشتراكات بعد"
            description="ابدئي بإضافة أول اشتراك ليظهر في صفحة الاشتراكات ولوحة الإدارة."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {displayedPlans.map((plan) => (
              <div
                key={plan.id}
                className={`rounded-[24px] border p-5 ${
                  plan.active
                    ? "border-[rgba(255,188,219,0.16)] bg-black/15"
                    : "border-[rgba(255,188,219,0.08)] bg-black/10 opacity-65"
                }`}
              >
                {plan.image ? (
                  <img
                    src={plan.image}
                    alt={plan.name}
                    className="mb-4 h-32 w-full rounded-2xl border border-[rgba(255,188,219,0.14)] object-cover"
                  />
                ) : (
                  <div className="mb-4 flex h-32 items-center justify-center rounded-2xl border border-dashed border-[rgba(255,188,219,0.18)] text-xs text-[#d7aabd]">
                    بدون صورة
                  </div>
                )}
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-black text-[#fff4f8]">{plan.name}</div>
                    <div className="mt-1 text-xs text-[#d7aabd]">
                      {CYCLE_LABELS[plan.cycle ?? "monthly"]}
                    </div>
                    <div className="mt-1 text-xs text-[#d7aabd]">
                      ترتيب: {plan.sortOrder ?? 0}
                    </div>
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

                <div className="text-2xl font-black text-[#ffd166]">
                  {(plan.priceAfter ?? plan.price).toLocaleString("ar-EG")}
                </div>
                <div className="text-xs text-[#d7aabd]">ج.م</div>
                {plan.priceBefore &&
                plan.priceBefore > (plan.priceAfter ?? plan.price) ? (
                  <div className="mt-1 text-xs text-[#d7aabd] line-through">
                    {plan.priceBefore.toLocaleString("ar-EG")} ج.م
                  </div>
                ) : null}
                <div className="mt-2 text-xs text-[#d7aabd]">
                  {plan.sessionsCount
                    ? `عدد الحصص: ${plan.sessionsCount}`
                    : "عدد الحصص غير محدد"}
                </div>
                <div className="mt-1 text-xs text-[#d7aabd]">
                  مدة التدريب: {plan.duration} يوم
                </div>
                <div className="mt-1 text-xs text-[#d7aabd]">
                  {plan.membersCount.toLocaleString("ar-EG")} مشتركة نشطة
                </div>
                {plan.goalIds?.length ? (
                  <div className="mt-2 text-xs text-[#d7aabd]">
                    الأهداف:{" "}
                    {plan.goalIds
                      .map((goalId) => goalLookup.get(goalId) ?? "هدف")
                      .join("، ")}
                  </div>
                ) : null}

                <ul className="mt-4 space-y-2">
                  {plan.features.map((feature, index) => (
                    <li
                      key={`${plan.id}-${index}`}
                      className="flex items-start gap-2 text-xs text-[#fff4f8]"
                    >
                      <span className="mt-0.5 text-[#ff97bf]">✓</span>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <ShareLinkButtons kind="membership" id={plan.id} title={plan.name} />
                <div className="mt-5 flex gap-2">
                  <button
                    onClick={() => setPlanModal(withDiscountDraft(plan))}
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

      <AdminCard>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-black text-[#fff4f8]">
              العروض والخصومات
            </h3>
            <p className="mt-1 text-sm text-[#d7aabd]">
              {offers
                .filter((offer) => offer.active)
                .length.toLocaleString("ar-EG")}{" "}
              عروض نشطة -{" "}
              {offers
                .filter((offer) => offer.type === "special")
                .length.toLocaleString("ar-EG")}{" "}
              عروض خاصة
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() =>
                setPlanModal({
                  ...EMPTY_PLAN,
                  kind: "custom",
                  minMonths: 3,
                  maxMonths: 6,
                  discountPct: 50,
                })
              }
              className="rounded-xl bg-[#ff4f93] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-[#ff2f7d]"
            >
              + إضافة عرض تخصيص
            </button>
            <button
              onClick={() =>
                setOfferModal({
                  ...EMPTY_OFFER,
                  type: "percentage",
                  title: "",
                  discount: 10,
                  validUntil: "",
                })
              }
              className="rounded-xl bg-[#ffd166] px-4 py-2 text-sm font-bold text-black transition-colors hover:bg-[#ffcc55]"
            >
              + إضافة عرض عادي
            </button>
            <button
              onClick={() =>
                setOfferModal({
                  ...EMPTY_OFFER,
                  type: "special",
                  title: "عرض خاص",
                  validUntil: "",
                })
              }
              className="rounded-xl bg-[#c026d3] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-[#d946ef]"
            >
              + إضافة عرض خاص
            </button>
          </div>
        </div>

        {/* Custom plans (عروض التخصيص) */}
        {allPlans.filter((p) => p.kind === "custom").length > 0 && (
          <div className="mb-6">
            <h4 className="mb-3 text-sm font-black text-[#ff97bf]">
              عروض التخصيص (اختيار الشهور)
            </h4>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {allPlans
                .filter((p) => p.kind === "custom")
                .map((plan) => (
                  <div
                    key={plan.id}
                    className={`rounded-[20px] border p-4 ${
                      plan.active
                        ? "border-[rgba(255,79,147,0.25)] bg-[rgba(255,79,147,0.06)]"
                        : "border-[rgba(255,188,219,0.08)] bg-black/10 opacity-65"
                    }`}
                  >
                    {plan.image ? (
                      <img
                        src={plan.image}
                        alt={plan.name}
                        className="mb-3 h-28 w-full rounded-xl border border-[rgba(255,188,219,0.14)] object-cover"
                      />
                    ) : (
                      <div className="mb-3 flex h-28 items-center justify-center rounded-xl border border-dashed border-[rgba(255,188,219,0.18)] text-xs text-[#d7aabd]">
                        بدون صورة
                      </div>
                    )}
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div>
                        <div className="font-black text-[#fff4f8]">
                          {plan.name}
                        </div>
                        {plan.nameEn ? (
                          <div className="mt-0.5 text-xs text-[#d7aabd]">
                            {plan.nameEn}
                          </div>
                        ) : null}
                        <div className="mt-1 text-xs text-[#d7aabd]">
                          {plan.customTiers?.length
                            ? `${plan.customTiers.map((t) => t.months).join(" / ")} شهور`
                            : `${plan.minMonths ?? 3} – ${plan.maxMonths ?? 6} شهور`}
                        </div>
                        <button
                          onClick={() => void toggleHomeFeatured(plan.id, plan.showOnHome === true)}
                          className={`mt-1 rounded-full px-2 py-0.5 text-xs font-bold ${plan.showOnHome ? "bg-amber-400/20 text-amber-200" : "bg-white/5 text-[#d7aabd]"}`}
                        >
                          {plan.showOnHome ? "★ مميز في الرئيسية" : "☆ ميّزه في الرئيسية"}
                        </button>
                      </div>
                      <button
                        onClick={() => void togglePlan(plan.id, plan.active)}
                        className={`relative h-5 w-10 shrink-0 rounded-full transition-colors ${plan.active ? "bg-[#ff4f93]" : "bg-white/15"}`}
                      >
                        <span
                          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
                            plan.active ? "right-0.5" : "left-0.5"
                          }`}
                        />
                      </button>
                    </div>
                    <div className="text-xl font-black text-[#ffd166]">
                      {plan.priceMode === "birth_year"
                        ? `سنة الميلاد ÷ ${plan.birthYearDivisor ?? 12}`
                        : plan.price.toLocaleString("ar-EG")}
                    </div>
                    <div className="text-xs text-[#d7aabd]">ج.م / شهر</div>
                    {plan.discountPct ? (
                      <div className="mt-1 text-xs text-[#4ade80]">
                        خصم {plan.discountPct}%
                      </div>
                    ) : null}
                    <div className="mt-1 text-xs text-[#d7aabd]">
                      {plan.membersCount.toLocaleString("ar-EG")} مشتركة نشطة
                    </div>
                    <ShareLinkButtons kind="membership" id={plan.id} title={plan.name} />
                    <PlanOfferBoxControl planId={plan.id} birthYear={plan.priceMode === "birth_year"} />
                    <div className="mt-4 flex gap-2">
                      <button
                        onClick={() => setPlanModal(withDiscountDraft(plan))}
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
            <hr className="mt-6 border-[rgba(255,188,219,0.12)]" />
          </div>
        )}

        {offers.length === 0 ? (
          <AdminEmptyState
            title="لا توجد عروض بعد"
            description="أضف عرضًا عاديًا أو عرضًا خاصًا مع صورة ومدة وعدد مشتركين ليظهر للعميل بشكل مميز."
          />
        ) : (
          <div className="space-y-4">
            {offers.map((offer) => {
              const currentSubscribers = offer.currentSubscribers ?? 0;
              const remaining =
                offer.showMaxSubscribers && offer.maxSubscribers != null
                  ? Math.max(offer.maxSubscribers - currentSubscribers, 0)
                  : null;

              return (
                <div
                  key={offer.id}
                  className="rounded-[24px] border border-[rgba(255,188,219,0.14)] bg-black/15 p-5"
                >
                  <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                    <div className="flex flex-1 gap-4">
                      {offer.image ? (
                        <img
                          src={offer.image}
                          alt={offer.title}
                          className="h-24 w-24 rounded-2xl border border-[rgba(255,188,219,0.14)] object-cover"
                        />
                      ) : (
                        <div className="flex h-24 w-24 items-center justify-center rounded-2xl border border-dashed border-[rgba(255,188,219,0.18)] bg-white/5 text-xs text-[#d7aabd]">
                          بدون صورة
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <h4 className="text-base font-black text-[#fff4f8]">
                            {offer.title}
                          </h4>
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-bold ${
                              offer.type === "special"
                                ? "bg-fuchsia-500/15 text-fuchsia-300"
                                : offer.type === "fixed"
                                  ? "bg-[#ffd166]/15 text-[#ffd166]"
                                  : "bg-[#8bc5ff]/15 text-[#8bc5ff]"
                            }`}
                          >
                            {offer.type === "special"
                              ? "عرض خاص"
                              : offer.type === "fixed"
                                ? "خصم بمبلغ ثابت"
                                : "خصم بنسبة"}
                          </span>
                          {offer.showOnHome ? (
                            <span className="rounded-full bg-[#ff4f93]/15 px-3 py-1 text-xs font-bold text-[#ff97bf]">
                              يظهر في الصفحة الرئيسية
                            </span>
                          ) : null}
                        </div>

                        <p className="text-sm leading-7 text-[#d7aabd]">
                          {offer.description ||
                            offer.appliesTo ||
                            "بدون وصف إضافي"}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-4 text-xs text-[#d7aabd]">
                          <span>
                            ينتهي:{" "}
                            {new Date(offer.validUntil).toLocaleString("ar-EG")}
                          </span>
                          {offer.type === "special" ? (
                            <>
                              <span>
                                السعر الخاص:{" "}
                                {Number(offer.specialPrice || 0).toLocaleString(
                                  "ar-EG",
                                )}{" "}
                                ج.م
                              </span>
                              <span>
                                المشتركات الحالية:{" "}
                                {currentSubscribers.toLocaleString("ar-EG")}
                              </span>
                              {remaining != null ? (
                                <span>
                                  المتبقي: {remaining.toLocaleString("ar-EG")}
                                </span>
                              ) : null}
                              <span>
                                الباقة أو الاشتراك:{" "}
                                {offer.membershipId
                                  ? (planOptions.find(
                                      (plan) => plan.id === offer.membershipId,
                                    )?.label ?? "مرتبط باشتراك")
                                  : "غير مرتبط"}
                              </span>
                            </>
                          ) : (
                            <span>
                              قيمة الخصم:{" "}
                              {offer.type === "percentage"
                                ? `${offer.discount}%`
                                : `${offer.discount} ج.م`}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <ShareLinkButtons kind="offer" id={offer.id} title={offer.title} compact />
                      <button
                        onClick={() => void toggleOffer(offer.id, offer.active)}
                        className={`relative h-5 w-10 rounded-full transition-colors ${offer.active ? "bg-emerald-500" : "bg-white/15"}`}
                      >
                        <span
                          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
                            offer.active ? "right-0.5" : "left-0.5"
                          }`}
                        />
                      </button>
                      <button
                        onClick={() => setOfferModal(offer)}
                        className="rounded-lg bg-white/5 px-3 py-2 text-xs font-bold text-[#fff4f8] transition-colors hover:bg-white/10"
                      >
                        تعديل
                      </button>
                      <button
                        onClick={() => void deleteOffer(offer.id)}
                        className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-300 transition-colors hover:bg-rose-500/20"
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </AdminCard>

      {planModal ? (
        <Modal
          title={
            "id" in planModal && planModal.id
              ? planModal.kind === "custom"
                ? "تعديل عرض التخصيص"
                : "تعديل الاشتراك"
              : planModal.kind === "custom"
                ? "إضافة عرض تخصيص"
                : "إضافة اشتراك"
          }
          onClose={() => {
            setPlanModal(null);
            setFeatureInput("");
            setFeatureInputEn("");
          }}
        >
          <div className="space-y-4">
            <Field label="اسم الاشتراك">
              <input
                value={planModal.name}
                onChange={(event) =>
                  setPlanModal({ ...planModal, name: event.target.value })
                }
                className={INPUT}
              />
            </Field>

            <Field
              label="اسم الاشتراك بالإنجليزية"
              hint="اختياري، يظهر عند اختيار اللغة الإنجليزية."
            >
              <div className="flex gap-2">
                <input
                  value={planModal.nameEn ?? ""}
                  onChange={(event) =>
                    setPlanModal({ ...planModal, nameEn: event.target.value })
                  }
                  className={`${INPUT} flex-1`}
                  dir="ltr"
                  placeholder="Example: Monthly Membership"
                />
                <TranslateButton
                  from={planModal.name}
                  onTranslated={(t) =>
                    setPlanModal({ ...planModal, nameEn: t })
                  }
                />
              </div>
            </Field>

            <Field label="نوع الاشتراك">
              <select
                value={planModal.kind ?? "subscription"}
                onChange={(e) =>
                  setPlanModal({
                    ...planModal,
                    kind: e.target.value as Plan["kind"],
                  })
                }
                className={INPUT}
              >
                <option value="subscription">اشتراك عادي</option>
                <option value="custom">عرض تخصيص (اختيار الشهور)</option>
              </select>
            </Field>

            {planModal.kind === "custom" ? (
              <CustomPlanTermsFields planModal={planModal} setPlanModal={setPlanModal} />
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="السعر">
                    <input
                      type="number"
                      value={planModal.price}
                      onChange={(event) =>
                        setPlanModal({
                          ...planModal,
                          price: Number(event.target.value),
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                    />
                  </Field>

                  <Field label="الدورة">
                    <select
                      value={planModal.cycle ?? "monthly"}
                      onChange={(event) =>
                        setPlanModal({
                          ...planModal,
                          cycle: event.target.value as Plan["cycle"],
                        })
                      }
                      className={INPUT}
                    >
                      <option value="monthly">شهري</option>
                      <option value="quarterly">ربع سنوي</option>
                      <option value="semi_annual">نصف سنوي</option>
                      <option value="annual">سنوي</option>
                      <option value="custom">مخصص</option>
                    </select>
                  </Field>

                  <Field label="ترتيب الظهور" hint="أرقام أصغر تظهر أولًا.">
                    <input
                      type="number"
                      value={planModal.sortOrder ?? 0}
                      onChange={(event) =>
                        setPlanModal({
                          ...planModal,
                          sortOrder: Number(event.target.value),
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                    />
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="نوع الخصم"
                    hint="اختار نسبة مئوية أو مبلغ ثابت."
                  >
                    <select
                      value={planModal.discountType ?? "percentage"}
                      onChange={(event) =>
                        setPlanModal({
                          ...planModal,
                          discountType: event.target.value as
                            "percentage" | "fixed",
                        })
                      }
                      className={INPUT}
                    >
                      <option value="percentage">نسبة مئوية</option>
                      <option value="fixed">مبلغ ثابت</option>
                    </select>
                  </Field>
                  <Field
                    label="قيمة الخصم"
                    hint="اتركيها فارغة إذا لا يوجد خصم."
                  >
                    <input
                      type="number"
                      value={planModal.discountValue ?? ""}
                      onChange={(event) =>
                        setPlanModal({
                          ...planModal,
                          discountValue:
                            event.target.value === ""
                              ? null
                              : Number(event.target.value),
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                    />
                  </Field>
                </div>
              </>
            )}

            <Field
              label="صورة الاشتراك"
              hint="المقاس المثالي: 1020 × 720 بكسل بنسبة 1.4:1، وهو نفس مقاس صور العروض حتى تظهر الباقات بنفس التصميم والتناسق."
            >
              <div className="flex flex-wrap gap-2">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadPlanImage(file);
                  }}
                  className="block w-full text-sm text-[#d7aabd] file:mr-3 file:rounded-lg file:border-0 file:bg-[#ff4f93] file:px-4 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-[#ff2f7d]"
                />
                <input
                  value={planModal.image ?? ""}
                  onChange={(event) =>
                    setPlanModal({ ...planModal, image: event.target.value })
                  }
                  className={INPUT}
                  placeholder="أو ضع رابط الصورة المباشر"
                />
              </div>
              {uploadingPlanImage ? (
                <div className="text-xs text-[#d7aabd]">
                  جاري رفع صورة الاشتراك...
                </div>
              ) : null}
              {planModal.image ? (
                <div className="mt-2 overflow-hidden rounded-2xl border border-[rgba(255,188,219,0.14)]">
                  <div
                    className="relative w-full"
                    style={{ aspectRatio: "1.4 / 1" }}
                  >
                    <img
                      src={planModal.image}
                      alt="صورة الاشتراك"
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  </div>
                </div>
              ) : null}
            </Field>

            {planModal.discountValue && planModal.discountValue > 0 ? (
              <div className="rounded-xl border border-[rgba(255,188,219,0.18)] bg-black/20 p-4 text-sm text-[#fff4f8]">
                السعر بعد الخصم:{" "}
                {computeDiscountedPrice(
                  planModal.price,
                  planModal.discountType,
                  planModal.discountValue,
                ).priceAfter?.toLocaleString("ar-EG") ??
                  planModal.price.toLocaleString("ar-EG")}{" "}
                ج.م
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="عدد الحصص">
                <input
                  type="number"
                  value={planModal.sessionsCount ?? ""}
                  onChange={(event) =>
                    setPlanModal({
                      ...planModal,
                      sessionsCount: event.target.value
                        ? Number(event.target.value)
                        : null,
                    })
                  }
                  className={INPUT}
                  dir="ltr"
                />
              </Field>
              <Field label="مدة التدريب (بالأيام)">
                <input
                  type="number"
                  value={planModal.duration}
                  onChange={(event) =>
                    setPlanModal({
                      ...planModal,
                      duration: Number(event.target.value),
                    })
                  }
                  className={INPUT}
                  dir="ltr"
                />
              </Field>
            </div>

            <Field
              label="الكلاسات المسموحة"
              hint="اختار الكلاسات المحددة التي يشملها الاشتراك أو الباقة. نوع الكلاس للتصنيف فقط ولا يفتح كلاسات أخرى من نفس النوع."
            >
              {gymClasses.length === 0 ? (
                <div className="text-xs text-[#d7aabd]">
                  لا توجد كلاسات مضافة في النظام حتى الآن.
                </div>
              ) : (
                <>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {planModal.kind === "package"
                      ? gymClasses
                          .filter((cls) => cls.active)
                          .map((cls) => {
                            const current = planModal.classSessions ?? [];
                            const selected = current.some(
                              (item) => item.classId === cls.id,
                            );
                            return (
                              <button
                                key={cls.id}
                                type="button"
                                onClick={() =>
                                  setPlanModal({
                                    ...planModal,
                                    classSessions: selected
                                      ? current.filter(
                                          (item) => item.classId !== cls.id,
                                        )
                                      : [
                                          ...current,
                                          {
                                            classId: cls.id,
                                            className: cls.name,
                                            classType: cls.type,
                                            sessions: 1,
                                          },
                                        ],
                                  })
                                }
                                className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-bold transition-colors ${
                                  selected
                                    ? "border-[#ff4f93] bg-[#ff4f93]/10 text-[#fff4f8]"
                                    : "border-[rgba(255,188,219,0.12)] bg-black/15 text-[#d7aabd]"
                                }`}
                              >
                                <span>
                                  {cls.name}
                                  <span className="mr-1 font-normal opacity-60">
                                    ({getClassTypeArabicLabel(cls.type)} -{" "}
                                    {cls.day}{" "}
                                    {formatTime12Hour(cls.time, {
                                      meridiem: "ar",
                                    })}
                                    )
                                  </span>
                                </span>
                                {selected ? (
                                  <span className="text-[#ff4f93]">✓</span>
                                ) : null}
                              </button>
                            );
                          })
                      : classSelectionGroups.map((group) => {
                          const current = planModal.classSessions ?? [];
                          const groupIds = new Set(
                            group.classes.map((cls) => cls.id),
                          );
                          const selectedCount = current.filter(
                            (item) =>
                              item.classId && groupIds.has(item.classId),
                          ).length;
                          const fullySelected =
                            group.classes.length > 0 &&
                            selectedCount === group.classes.length;
                          const partiallySelected =
                            selectedCount > 0 && !fullySelected;
                          const visuallySelected =
                            fullySelected || partiallySelected;

                          return (
                            <button
                              key={group.key}
                              type="button"
                              onClick={() => {
                                const outsideGroup = current.filter(
                                  (item) =>
                                    !item.classId ||
                                    !groupIds.has(item.classId),
                                );

                                setPlanModal({
                                  ...planModal,
                                  classSessions: fullySelected
                                    ? outsideGroup
                                    : [
                                        ...outsideGroup,
                                        ...group.classes.map((cls) => ({
                                          classId: cls.id,
                                          className: cls.name,
                                          classType: cls.type,
                                          sessions: 1,
                                        })),
                                      ],
                                });
                              }}
                              className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-bold transition-colors ${
                                visuallySelected
                                  ? "border-[#ff4f93] bg-[#ff4f93]/10 text-[#fff4f8]"
                                  : "border-[rgba(255,188,219,0.12)] bg-black/15 text-[#d7aabd]"
                              }`}
                            >
                              <span>
                                {group.name}
                                <span className="mr-1 font-normal opacity-60">
                                  ({getClassTypeArabicLabel(group.type)})
                                </span>
                              </span>

                              {fullySelected ? (
                                <span className="text-[#ff4f93]">✓</span>
                              ) : partiallySelected ? (
                                <span
                                  className="text-[#ff4f93]"
                                  title="بعض المواعيد فقط محددة في البيانات الحالية"
                                >
                                  ◐
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                  </div>
                  {!planModal.classSessions?.length && (
                    <div className="mt-2 rounded-xl border border-[rgba(255,188,219,0.1)] bg-black/20 px-4 py-2 text-xs text-[#d7aabd]">
                      ⚠️ لم يتم تحديد أي كلاس - لن يتمكن العميل من حجز أي كلاس
                    </div>
                  )}
                </>
              )}
            </Field>

            <Field
              label="الأهداف المرتبطة"
              hint="اختار الأهداف التي يظهر معها هذا الاشتراك في رحلة الاختيار."
            >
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
              label="مميزات الاشتراك"
              hint="أضف كل ميزة ثم اضغط زر الإضافة لتظهر ضمن قائمة الاشتراك."
            >
              <div className="mb-3 flex gap-2">
                <input
                  value={featureInput}
                  onChange={(event) => setFeatureInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addFeature();
                    }
                  }}
                  placeholder="مثال: متابعة شهرية مع المدربة"
                  className={INPUT}
                />
                <button
                  type="button"
                  onClick={addFeature}
                  className="rounded-lg bg-[#ff4f93] px-4 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d]"
                >
                  +
                </button>
              </div>

              <div className="space-y-2">
                {(planModal.features ?? []).map((feature, index) => (
                  <div
                    key={`${feature}-${index}`}
                    className="flex items-center gap-2 rounded-xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3"
                  >
                    <span className="text-[#ff97bf]">✓</span>
                    <span className="flex-1 text-sm text-[#fff4f8]">
                      {feature}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPlanModal({
                          ...planModal,
                          features: planModal.features.filter(
                            (_, currentIndex) => currentIndex !== index,
                          ),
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

            <Field
              label="مميزات الاشتراك بالإنجليزية"
              hint="اختياري، تُعرض للعميل عند اختيار اللغة الإنجليزية."
            >
              <div className="mb-2 flex gap-2">
                <TranslateButton
                  from={(planModal.features ?? []).join("\n")}
                  onTranslated={(t) =>
                    setPlanModal({
                      ...planModal,
                      featuresEn: t
                        .split("\n")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </div>
              <div className="mb-3 flex gap-2">
                <input
                  value={featureInputEn}
                  onChange={(event) => setFeatureInputEn(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addFeatureEn();
                    }
                  }}
                  placeholder="Example: Monthly follow-up with trainer"
                  className={INPUT}
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={addFeatureEn}
                  className="rounded-lg bg-[#ff4f93] px-4 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d]"
                >
                  +
                </button>
              </div>
              <div className="space-y-2">
                {(planModal.featuresEn ?? []).map((feature, index) => (
                  <div
                    key={`en-${index}`}
                    className="flex items-center gap-2 rounded-xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3"
                  >
                    <span className="text-[#ff97bf]">✓</span>
                    <span className="flex-1 text-sm text-[#fff4f8]" dir="ltr">
                      {feature}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPlanModal({
                          ...planModal,
                          featuresEn: (planModal.featuresEn ?? []).filter(
                            (_, i) => i !== index,
                          ),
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

            <Field
              label="منتجات مميزة داخل الاشتراك"
              hint="اختار منتج من المتجر وحدد الكمية التي تخصم من المخزون بعد شراء الاشتراك."
            >
              <div className="flex flex-wrap gap-2">
                <select
                  value={productRewardDraft.productId}
                  onChange={(event) =>
                    setProductRewardDraft({
                      ...productRewardDraft,
                      productId: event.target.value,
                    })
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
                    setProductRewardDraft({
                      ...productRewardDraft,
                      quantity: Number(event.target.value),
                    })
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
                      {products.find((item) => item.id === entry.productId)
                        ?.name ?? "منتج"}
                      <span className="mr-2 text-xs text-[#d7aabd]">
                        ({entry.quantity} قطعة)
                      </span>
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

            <label className="flex items-center gap-3 rounded-2xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3 text-sm text-[#fff4f8] cursor-pointer">
              <input
                type="checkbox"
                checked={planModal.isFeatured === true}
                onChange={(e) =>
                  setPlanModal({ ...planModal, isFeatured: e.target.checked })
                }
                className="accent-amber-400 h-4 w-4"
              />
              <div>
                <div className="font-bold">⭐ اشتراك مميز (Open Time)</div>
                <div className="text-xs text-[#d7aabd] mt-0.5">
                  يظهر بشكل بارز في الصفحة الرئيسية مع اختيار تاريخ البداية
                </div>
              </div>
            </label>

            {planModal.kind === "subscription" && (
              <label className="flex items-start gap-3 rounded-xl border border-gray-700 bg-gray-800/60 p-4">
                <input
                  type="checkbox"
                  checked={planModal.coachMembershipEnabled === true}
                  onChange={(e) =>
                    setPlanModal({
                      ...planModal,
                      coachMembershipEnabled: e.target.checked,
                    })
                  }
                  className="mt-1 h-4 w-4"
                />

                <span>
                  <span className="block text-sm font-semibold text-white">
                    اشتراك مدرب — Coach Membership
                  </span>

                  <span className="mt-1 block text-xs leading-5 text-gray-400">
                    يتطلب من العميل اختيار مدرب عند الاشتراك، ويتم تجميد هوية
                    المدرب والموظف ونسبة Coach Membership وقت الشراء. هذا النظام
                    مستقل عن روابط الإحالة وأكواد الخصم.
                  </span>
                </span>
              </label>
            )}

            {planModal.isFeatured && (
              <Field label="نص وصف الاشتراك المميز (الجملة الظاهرة تحت الاسم)">
                <textarea
                  className={INPUT}
                  rows={2}
                  placeholder={`مثال: احضري كلاسات بلا حدود خلال ${planModal.duration ?? 24} يومًا كاملة`}
                  value={planModal.subtitle ?? ""}
                  onChange={(e) =>
                    setPlanModal({ ...planModal, subtitle: e.target.value })
                  }
                />
              </Field>
            )}

            <button
              onClick={() => void savePlan()}
              disabled={saving}
              className="w-full rounded-xl bg-[#ff4f93] py-3 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d] disabled:opacity-50"
            >
              {saving ? "جاري حفظ الاشتراك..." : "حفظ الاشتراك"}
            </button>
          </div>
        </Modal>
      ) : null}

      {offerModal ? (
        <Modal
          title={
            "id" in offerModal && offerModal.id
              ? "تعديل العرض"
              : offerModal.type === "special"
                ? "إضافة عرض خاص"
                : "إضافة عرض عادي"
          }
          onClose={() => {
            setOfferModal(null);
            setOfferFeatureInput("");
            setOfferFeatureInputEn("");
          }}
        >
          <div className="space-y-4">
            <Field label="نوع العرض">
              <select
                value={offerModal.type}
                onChange={(event) => {
                  const nextType = event.target.value as Offer["type"];

                  setOfferModal({
                    ...offerModal,
                    type: nextType,
                    offerBoxApplyDiscount: nextType === "special"
                      ? false
                      : offerModal.offerBoxApplyDiscount ?? false,
                    specialPrice: nextType === "special" ? offerModal.specialPrice : null,
                    friendOfferEnabled:
                      nextType === "special"
                        ? offerModal.friendOfferEnabled
                        : false,
                  });
                }}
                className={INPUT}
              >
                <option value="special">عرض خاص</option>
                <option value="percentage">خصم بنسبة</option>
                <option value="fixed">خصم بمبلغ ثابت</option>
              </select>
            </Field>

            <Field label="عنوان العرض (عربي)">
              <input
                value={offerModal.title}
                onChange={(event) =>
                  setOfferModal({ ...offerModal, title: event.target.value })
                }
                className={INPUT}
                placeholder="مثال: عرض الصيف"
              />
            </Field>

            <Field label="عنوان العرض (إنجليزي — Title EN)">
              <div className="flex gap-2">
                <input
                  value={offerModal.titleEn ?? ""}
                  onChange={(event) =>
                    setOfferModal({
                      ...offerModal,
                      titleEn: event.target.value,
                    })
                  }
                  className={`${INPUT} flex-1`}
                  placeholder="e.g. Summer Offer"
                  dir="ltr"
                />
                <TranslateButton
                  from={offerModal.title}
                  onTranslated={(t) =>
                    setOfferModal((prev) =>
                      prev ? { ...prev, titleEn: t } : prev,
                    )
                  }
                />
              </div>
            </Field>

            <Field
              label="وصف مختصر (عربي)"
              hint="يظهر هذا النص للعميل داخل الصفحة الرئيسية وصفحة الاشتراكات إن فُعّل العرض هناك."
            >
              <textarea
                value={offerModal.description ?? ""}
                onChange={(event) =>
                  setOfferModal({
                    ...offerModal,
                    description: event.target.value,
                  })
                }
                className={`${INPUT} min-h-24 resize-y`}
                placeholder="صف العرض بشكل مختصر ومقنع."
              />
            </Field>

            <Field label="وصف مختصر (إنجليزي — Description EN)">
              <div className="space-y-1">
                <textarea
                  value={offerModal.descriptionEn ?? ""}
                  onChange={(event) =>
                    setOfferModal({
                      ...offerModal,
                      descriptionEn: event.target.value,
                    })
                  }
                  className={`${INPUT} min-h-20 resize-y`}
                  placeholder="e.g. Describe the offer briefly."
                  dir="ltr"
                />
                <TranslateButton
                  from={offerModal.description ?? ""}
                  onTranslated={(t) =>
                    setOfferModal((prev) =>
                      prev ? { ...prev, descriptionEn: t } : prev,
                    )
                  }
                />
              </div>
            </Field>

            <div className="rounded-2xl border border-[rgba(255,188,219,0.16)] bg-black/20 p-4">
              <label className="flex cursor-pointer items-start gap-3 text-sm text-[#fff4f8]">
                <input
                  type="checkbox"
                  checked={offerModal.offerBoxEnabled === true}
                  onChange={(event) =>
                    setOfferModal({
                      ...offerModal,
                      offerBoxEnabled: event.target.checked,
                      offerBoxApplyDiscount: event.target.checked
                        ? offerModal.offerBoxApplyDiscount ?? false
                        : false,
                    })
                  }
                  className="mt-1 h-4 w-4 accent-[#ff4f93]"
                />

                <div>
                  <div className="font-bold">
                    {"\u0625\u062a\u0627\u062d\u0629 \u0627\u0644\u0634\u0631\u0627\u0621 \u0641\u064a Offer Box"}
                  </div>

                  <div className="mt-1 text-xs leading-6 text-[#d7aabd]">
                    {"العميل يشتري العرض الآن، ويختار الجداول لاحقًا بعد الدفع عند الاسترداد. لا يتم تفعيل الاشتراك أو حجز الحصص وقت الشراء."}
                  </div>
                </div>
              </label>
            </div>
            {offerModal.offerBoxEnabled && offerModal.type !== "special" && (
              <div className="rounded-2xl border border-[rgba(255,188,219,0.16)] bg-black/20 p-4">
                <label className="flex cursor-pointer items-start gap-3 text-sm text-[#fff4f8]">
                  <input
                    type="checkbox"
                    checked={offerModal.offerBoxApplyDiscount === true}
                    onChange={(event) =>
                      setOfferModal({
                        ...offerModal,
                        offerBoxApplyDiscount: event.target.checked,
                      })
                    }
                    className="mt-1 h-4 w-4 accent-[#ff4f93]"
                  />
                  <span>
                    <strong className="block">تطبيق خصم إضافي على سعر الاشتراك الحالي داخل Offer Box</strong>
                    <span className="mt-1 block text-xs leading-6 text-[#d7aabd]">
                      مغلق افتراضيًا: تدفع العميلة سعر الاشتراك الحالي بعد خصمه (مثلاً 90 جنيه).
                      عند تشغيله، تُطبَّق نسبة أو قيمة الخصم المحددة للعرض مرة واحدة على هذا السعر
                      (مثلاً خصم 20% من 90 = 72 جنيه).
                    </span>
                  </span>
                </label>
                {(() => {
                  const plan = allPlans.find((item) => item.id === offerModal.membershipId);
                  if (!plan) return <p className="mt-2 text-xs text-amber-300">اربطي العرض باشتراك لتظهر معاينة السعر النهائي.</p>;
                  if (plan.kind === "custom") {
                    const d = Number(offerModal.discount);
                    return <p className="mt-2 text-xs leading-6 text-[#4ade80]">
                      الاشتراك ده {plan.priceMode === "birth_year" ? "سعره من سنة الميلاد" : "عرض تخصيص"}: العميلة تختار عدد الشهور
                      {plan.priceMode === "birth_year" ? " وتكتب رقمها القومي" : ""}، والسعر بيتحسب لها قبل الدفع
                      {offerModal.offerBoxApplyDiscount === true && Number.isFinite(d) && d > 0
                        ? `، وبعدين يتخصم ${offerModal.type === "percentage" ? `${d}%` : `${d} جنيه`} من سعرها.`
                        : " (من غير خصم إضافي)."}
                    </p>;
                  }
                  try {
                    const basePrice = plan.priceAfter != null && plan.priceAfter > 0
                      ? plan.priceAfter
                      : plan.price;
                    const finalPrice = calculateOfferBoxFinalPrice({
                      offerType: offerModal.type,
                      discount: Number(offerModal.discount),
                      specialPrice: null,
                      membershipPriceAfter: plan.priceAfter ?? null,
                      basePrice: plan.price,
                      applyOfferDiscount: offerModal.offerBoxApplyDiscount === true,
                    });
                    return <p className="mt-2 text-sm font-bold text-[#4ade80]">
                      السعر الحالي: {basePrice.toLocaleString("ar-EG")} ج.م
                      {" — "}سعر Offer Box: {finalPrice.toLocaleString("ar-EG")} ج.م
                    </p>;
                  } catch {
                    return <p className="mt-2 text-xs text-rose-300">قيمة الخصم غير صالحة؛ يرجى مراجعتها قبل الحفظ.</p>;
                  }
                })()}
              </div>
            )}
            <div className="rounded-2xl border border-[rgba(255,188,219,0.16)] bg-black/20 p-4">
              <label className="flex cursor-pointer items-start gap-3 text-sm text-[#fff4f8]">
                <input
                  type="checkbox"
                  checked={offerModal.requiresBirthDate === true}
                  onChange={(event) => {
                    const enabled = event.target.checked;

                    setOfferModal({
                      ...offerModal,
                      requiresBirthDate: enabled,
                      requiresEgyptianNationalId: enabled ? offerModal.requiresEgyptianNationalId ?? false : false,
                      minAgeYears: enabled
                        ? (offerModal.minAgeYears ?? 13)
                        : null,
                      maxAgeYears: enabled
                        ? (offerModal.maxAgeYears ?? 25)
                        : null,
                    });
                  }}
                  className="mt-1 h-4 w-4 accent-[#ff4f93]"
                />

                <div>
                  <div className="font-bold">
                    تقييد العرض حسب العمر
                  </div>
                  <div className="mt-1 text-xs leading-6 text-[#d7aabd]">
                    عند تفعيل الخيار يتحقق السيرفر من العمر. لعرض الطلبة يمكنك اختيار الرقم القومي بدل تاريخ الميلاد المسجل بالحساب.
                  </div>
                </div>
              </label>

              {offerModal.requiresBirthDate ? (
                <>
                  <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm text-[#fff4f8]">
                    <input
                      type="checkbox"
                      checked={offerModal.requiresEgyptianNationalId === true}
                      onChange={(event) => setOfferModal({
                        ...offerModal,
                        requiresEgyptianNationalId: event.target.checked,
                      })}
                      className="mt-1 h-4 w-4 accent-[#ff4f93]"
                    />
                    <span>
                      <strong className="block">التحقق بالرقم القومي المصري (عرض الطلبة)</strong>
                      <span className="mt-1 block text-xs text-[#d7aabd]">
                        يُطلب الرقم القومي المكوّن من 14 رقمًا عند الشراء، ويُحسب العمر من تاريخ الميلاد المرمز داخله دون حفظ الرقم كاملًا في الطلب.
                      </span>
                    </span>
                  </label>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label="الحد الأدنى للعمر">
                    <input
                      type="number"
                      min={0}
                      max={120}
                      step={1}
                      value={offerModal.minAgeYears ?? ""}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          minAgeYears:
                            event.target.value === ""
                              ? null
                              : Number(event.target.value),
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                      placeholder="13"
                    />
                  </Field>

                  <Field label="الحد الأقصى للعمر">
                    <input
                      type="number"
                      min={0}
                      max={120}
                      step={1}
                      value={offerModal.maxAgeYears ?? ""}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          maxAgeYears:
                            event.target.value === ""
                              ? null
                              : Number(event.target.value),
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                      placeholder="25"
                    />
                  </Field>
                  </div>
                </>
              ) : null}
            </div>
            {offerModal.type === "special" ? (
              <>
                <Field
                  label="الاشتراك المرتبط"
                  hint="اختياري. يمكنك تركه فارغًا لو كان العرض الخاص غير مرتبط باشتراك محدد."
                >
                  <select
                    value={offerModal.membershipId ?? ""}
                    onChange={(event) => {
                      const selected = plans.find(
                        (plan) => plan.id === event.target.value,
                      );
                      setOfferModal({
                        ...offerModal,
                        membershipId: event.target.value || null,
                        appliesTo: selected?.name ?? "",
                      });
                    }}
                    className={INPUT}
                  >
                    <option value="">غير مرتبط باشتراك</option>
                    {planOptions.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.label}
                      </option>
                    ))}
                  </select>
                </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="السعر الأصلي (قبل الخصم)"
                    hint="اختياري — يظهر مشطوبًا بجانب سعر العرض"
                  >
                    <input
                      type="number"
                      value={offerModal.priceBefore ?? ""}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          priceBefore: event.target.value
                            ? Number(event.target.value)
                            : null,
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                      placeholder="مثال: 500"
                    />
                  </Field>
                  <Field label="سعر العرض الخاص (بعد الخصم)">
                    <input
                      type="number"
                      value={offerModal.specialPrice ?? 0}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          specialPrice: Number(event.target.value),
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                    />
                  </Field>
                </div>
                <div className="rounded-2xl border border-[rgba(255,188,219,0.16)] bg-black/20 p-4">
                  <label className="flex cursor-pointer items-start gap-3 text-sm text-[#fff4f8]">
                    <input
                      type="checkbox"
                      checked={offerModal.friendOfferEnabled === true}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          friendOfferEnabled: event.target.checked,
                        })
                      }
                      className="mt-1 h-4 w-4 accent-[#ff4f93]"
                    />

                    <div>
                      <div className="font-black">تفعيل عرض الصحاب</div>
                      <div className="mt-1 text-xs leading-6 text-[#d7aabd]">
                        يتم تقسيم إجمالي سعر العرض على المشتركات، ولا يتم تفعيل
                        الاشتراك إلا بعد اكتمال المجموعة والدفع.
                      </div>
                    </div>
                  </label>

                  {offerModal.friendOfferEnabled ? (
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <Field label="عدد المشتركات المطلوبة">
                        <input
                          type="number"
                          min={2}
                          value={offerModal.friendRequiredMembers ?? 2}
                          onChange={(event) =>
                            setOfferModal({
                              ...offerModal,
                              friendRequiredMembers: Math.max(
                                2,
                                Number(event.target.value) || 2,
                              ),
                            })
                          }
                          className={INPUT}
                          dir="ltr"
                        />
                      </Field>

                      <Field label="صلاحية رابط الدعوة بالساعات">
                        <input
                          type="number"
                          min={1}
                          value={offerModal.friendInviteExpiryHours ?? 24}
                          onChange={(event) =>
                            setOfferModal({
                              ...offerModal,
                              friendInviteExpiryHours: Math.max(
                                1,
                                Number(event.target.value) || 24,
                              ),
                            })
                          }
                          className={INPUT}
                          dir="ltr"
                        />
                      </Field>
                    </div>
                  ) : null}
                </div>

                <Field label="الحد الأقصى للمشتركات">
                  <input
                    type="number"
                    value={offerModal.maxSubscribers ?? 0}
                    onChange={(event) =>
                      setOfferModal({
                        ...offerModal,
                        maxSubscribers: Number(event.target.value),
                      })
                    }
                    className={INPUT}
                    dir="ltr"
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="عدد الحصص"
                    hint="اتركيه فارغًا إذا كان العرض بدون حصص محددة"
                  >
                    <input
                      type="number"
                      value={offerModal.sessionsCount ?? ""}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          sessionsCount: event.target.value
                            ? Number(event.target.value)
                            : null,
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                      placeholder="مثال: 12"
                    />
                  </Field>
                  <Field
                    label="مدة العرض (بالأيام)"
                    hint="اتركيه فارغًا لاستخدام القيمة الافتراضية (30 يوم)"
                  >
                    <input
                      type="number"
                      value={offerModal.durationDays ?? ""}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          durationDays: event.target.value
                            ? Number(event.target.value)
                            : null,
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                      placeholder="مثال: 30"
                    />
                  </Field>
                </div>
                <Field
                  label="الكلاسات المتاحة"
                  hint="اختار الكلاسات المحددة التي يتمكن العميل من حجزها ضمن هذا العرض. النوع للتصنيف فقط ولا يمنح صلاحية لكلاسات أخرى."
                >
                  {gymClasses.length === 0 ? (
                    <div className="text-xs text-[#d7aabd]">
                      لا توجد كلاسات مضافة في النظام حتى الآن.
                    </div>
                  ) : (
                    <>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {classSelectionGroups.map((group) => {
                          const current = offerModal.allowedClassIds ?? [];
                          const groupIds = new Set(
                            group.classes.map((cls) => cls.id),
                          );
                          const selectedCount = current.filter((id) =>
                            groupIds.has(id),
                          ).length;
                          const fullySelected =
                            group.classes.length > 0 &&
                            selectedCount === group.classes.length;
                          const partiallySelected =
                            selectedCount > 0 && !fullySelected;
                          const visuallySelected =
                            fullySelected || partiallySelected;

                          return (
                            <button
                              key={group.key}
                              type="button"
                              onClick={() => {
                                const outsideGroup = current.filter(
                                  (id) => !groupIds.has(id),
                                );

                                setOfferModal({
                                  ...offerModal,
                                  allowedClassIds: fullySelected
                                    ? outsideGroup
                                    : [
                                        ...outsideGroup,
                                        ...group.classes.map((cls) => cls.id),
                                      ],
                                });
                              }}
                              className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-bold transition-colors ${
                                visuallySelected
                                  ? "border-[#ff4f93] bg-[#ff4f93]/10 text-[#fff4f8]"
                                  : "border-[rgba(255,188,219,0.12)] bg-black/15 text-[#d7aabd]"
                              }`}
                            >
                              <span>
                                {group.name}
                                <span className="mr-1 font-normal opacity-60">
                                  ({getClassTypeArabicLabel(group.type)})
                                </span>
                              </span>

                              {fullySelected ? (
                                <span className="text-[#ff4f93]">✓</span>
                              ) : partiallySelected ? (
                                <span
                                  className="text-[#ff4f93]"
                                  title="بعض المواعيد فقط محددة في البيانات الحالية"
                                >
                                  ◐
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                      {(offerModal.allowedClassIds?.length ?? 0) === 0 ? (
                        <div className="mt-2 rounded-xl border border-[rgba(255,188,219,0.1)] bg-black/20 px-4 py-2 text-xs text-[#d7aabd]">
                          ⚠️ لم يتم تحديد أي كلاس - لن يتمكن العميل من حجز أي
                          كلاس
                        </div>
                      ) : null}
                    </>
                  )}
                </Field>

                <label className="flex items-center gap-3 rounded-2xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3 text-sm text-[#fff4f8]">
                  <input
                    type="checkbox"
                    checked={offerModal.showMaxSubscribers !== false}
                    onChange={(event) =>
                      setOfferModal({
                        ...offerModal,
                        showMaxSubscribers: event.target.checked,
                      })
                    }
                  />
                  إظهار عدد المقاعد المتبقية داخل الموقع
                </label>
                <label className="flex items-center gap-3 rounded-2xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3 text-sm text-[#fff4f8]">
                  <input
                    type="checkbox"
                    checked={offerModal.showCurrentSubscribers !== false}
                    onChange={(event) =>
                      setOfferModal({
                        ...offerModal,
                        showCurrentSubscribers: event.target.checked,
                      })
                    }
                  />
                  إظهار عدد المشتركات الحاليات داخل الموقع
                </label>

                <Field
                  label="مميزات العرض"
                  hint="أضف كل ميزة ثم اضغط زر الإضافة لتظهر ضمن قائمة العرض الخاص."
                >
                  <div className="mb-3 flex gap-2">
                    <input
                      value={offerFeatureInput}
                      onChange={(event) =>
                        setOfferFeatureInput(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addOfferFeature();
                        }
                      }}
                      placeholder="مثال: دخول غير محدود لجميع الكلاسات"
                      className={INPUT}
                    />
                    <button
                      type="button"
                      onClick={addOfferFeature}
                      className="rounded-lg bg-[#ff4f93] px-4 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d]"
                    >
                      +
                    </button>
                  </div>
                  <div className="space-y-2">
                    {(offerModal.features ?? []).map((feature, index) => (
                      <div
                        key={`${feature}-${index}`}
                        className="flex items-center gap-2 rounded-xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3"
                      >
                        <span className="text-[#ff97bf]">✓</span>
                        <span className="flex-1 text-sm text-[#fff4f8]">
                          {feature}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setOfferModal({
                              ...offerModal,
                              features: (offerModal.features ?? []).filter(
                                (_, i) => i !== index,
                              ),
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

                <Field
                  label="مميزات العرض بالإنجليزية"
                  hint="اختياري، تُعرض للعميل عند اختيار اللغة الإنجليزية."
                >
                  <div className="mb-2 flex gap-2">
                    <TranslateButton
                      from={(offerModal.features ?? []).join("\n")}
                      onTranslated={(t) =>
                        setOfferModal({
                          ...offerModal,
                          featuresEn: t
                            .split("\n")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </div>
                  <div className="mb-3 flex gap-2">
                    <input
                      value={offerFeatureInputEn}
                      onChange={(event) =>
                        setOfferFeatureInputEn(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addOfferFeatureEn();
                        }
                      }}
                      placeholder="Example: Unlimited access to all classes"
                      className={INPUT}
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={addOfferFeatureEn}
                      className="rounded-lg bg-[#ff4f93] px-4 text-sm font-black text-white transition-colors hover:bg-[#ff2f7d]"
                    >
                      +
                    </button>
                  </div>
                  <div className="space-y-2">
                    {(offerModal.featuresEn ?? []).map((feature, index) => (
                      <div
                        key={`en-${index}`}
                        className="flex items-center gap-2 rounded-xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3"
                      >
                        <span className="text-[#ff97bf]">✓</span>
                        <span
                          className="flex-1 text-sm text-[#fff4f8]"
                          dir="ltr"
                        >
                          {feature}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setOfferModal({
                              ...offerModal,
                              featuresEn: (offerModal.featuresEn ?? []).filter(
                                (_, i) => i !== index,
                              ),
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
              </>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="قيمة الخصم">
                    <input
                      type="number"
                      value={offerModal.discount}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          discount: Number(event.target.value),
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                    />
                  </Field>
                  <Field label="ينطبق على (عربي)">
                    <input
                      value={offerModal.appliesTo}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          appliesTo: event.target.value,
                        })
                      }
                      className={INPUT}
                      placeholder="مثال: جميع الاشتراكات أو فئة محددة"
                    />
                  </Field>
                  <Field label="ينطبق على (إنجليزي — Applies To EN)">
                    <div className="flex gap-2">
                      <input
                        value={offerModal.appliesToEn ?? ""}
                        onChange={(event) =>
                          setOfferModal({
                            ...offerModal,
                            appliesToEn: event.target.value,
                          })
                        }
                        className={`${INPUT} flex-1`}
                        placeholder="e.g. All memberships"
                        dir="ltr"
                      />
                      <TranslateButton
                        from={offerModal.appliesTo}
                        onTranslated={(t) =>
                          setOfferModal((prev) =>
                            prev ? { ...prev, appliesToEn: t } : prev,
                          )
                        }
                      />
                    </div>
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="عدد الحصص"
                    hint="اتركيه فارغًا إذا كان العرض بدون حصص محددة"
                  >
                    <input
                      type="number"
                      value={offerModal.sessionsCount ?? ""}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          sessionsCount: event.target.value
                            ? Number(event.target.value)
                            : null,
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                      placeholder="مثال: 12"
                    />
                  </Field>
                  <Field
                    label="مدة العرض (بالأيام)"
                    hint="اتركيه فارغًا لاستخدام القيمة الافتراضية"
                  >
                    <input
                      type="number"
                      value={offerModal.durationDays ?? ""}
                      onChange={(event) =>
                        setOfferModal({
                          ...offerModal,
                          durationDays: event.target.value
                            ? Number(event.target.value)
                            : null,
                        })
                      }
                      className={INPUT}
                      dir="ltr"
                      placeholder="مثال: 30"
                    />
                  </Field>
                </div>
              </>
            )}

            <Field label="ينتهي العرض في">
              <input
                type="datetime-local"
                value={offerModal.validUntil}
                onChange={(event) =>
                  setOfferModal({
                    ...offerModal,
                    validUntil: event.target.value,
                  })
                }
                className={INPUT}
                dir="ltr"
              />
            </Field>

            <Field
              label="صورة العرض"
              hint="المقاس المثالي: 1020 × 720 بكسل (نسبة 1.4:1) — تملأ مساحة العرض كاملاً بدون قص ولا مسافات."
            >
              <div className="space-y-3">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) {
                      void uploadOfferImage(file);
                    }
                  }}
                  className={INPUT}
                />
                <input
                  value={offerModal.image ?? ""}
                  onChange={(event) =>
                    setOfferModal({ ...offerModal, image: event.target.value })
                  }
                  className={INPUT}
                  placeholder="أو ضع رابط الصورة المباشر"
                />
                {uploadingImage ? (
                  <div className="text-xs text-[#d7aabd]">
                    جاري رفع صورة العرض...
                  </div>
                ) : null}
                {offerModal.image ? (
                  <img
                    src={offerModal.image}
                    alt="صورة العرض"
                    className="h-44 w-full rounded-2xl border border-[rgba(255,188,219,0.14)] object-cover"
                  />
                ) : null}
              </div>
            </Field>

            <label className="flex items-center gap-3 rounded-2xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-3 text-sm text-[#fff4f8]">
              <input
                type="checkbox"
                checked={offerModal.showOnHome}
                onChange={(event) =>
                  setOfferModal({
                    ...offerModal,
                    showOnHome: event.target.checked,
                  })
                }
              />
              إظهار هذا العرض بشكل مميز في الصفحة الرئيسية (بحد أقصى 3 مميزين: عروض وباقات وبرامج)
            </label>

            <button
              onClick={() => void saveOffer()}
              disabled={saving || uploadingImage}
              className={`w-full rounded-xl py-3 text-sm font-black transition-colors disabled:opacity-50 ${
                offerModal.type === "special"
                  ? "bg-[#c026d3] text-white hover:bg-[#d946ef]"
                  : "bg-[#ffd166] text-black hover:bg-[#ffcc55]"
              }`}
            >
              {saving
                ? "جاري حفظ العرض..."
                : offerModal.type === "special"
                  ? "حفظ العرض الخاص"
                  : "حفظ العرض"}
            </button>
          </div>
        </Modal>
      ) : null}
    </AdminSectionShell>
  );
}

type CustomTierDraft = { months: number; sessionsPerMonth: number };

/** Custom plan terms: price per month (fixed or from the birth year) and the months the customer can pick. */
function CustomPlanTermsFields<T extends Partial<Plan> & { price: number }>({
  planModal,
  setPlanModal,
}: {
  planModal: T;
  setPlanModal: (next: T) => void;
}) {
  const birthYear = planModal.priceMode === "birth_year";
  const divisor = planModal.birthYearDivisor ?? 12;
  const tiers: CustomTierDraft[] = planModal.customTiers ?? [];
  const fixedChoices = tiers.length > 0;
  const set = (patch: Partial<Plan>) => setPlanModal({ ...planModal, ...patch });
  const setTier = (index: number, patch: Partial<CustomTierDraft>) =>
    set({ customTiers: tiers.map((t, i) => (i === index ? { ...t, ...patch } : t)) });
  const examples = [1985, 1995, 2005].map((y) => `مواليد ${y} → ${Math.round(y / Math.max(1, divisor))} ج.م/شهر`);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="طريقة السعر">
          <select
            value={birthYear ? "birth_year" : "fixed"}
            onChange={(e) =>
              set({
                priceMode: e.target.value === "birth_year" ? "birth_year" : "fixed",
                birthYearDivisor: e.target.value === "birth_year" ? planModal.birthYearDivisor ?? 12 : planModal.birthYearDivisor,
              })
            }
            className={INPUT}
          >
            <option value="fixed">سعر ثابت للشهر</option>
            <option value="birth_year">سنة الميلاد ÷ رقم (من الرقم القومي)</option>
          </select>
        </Field>
        {birthYear ? (
          <Field label="سنة الميلاد ÷" hint={examples.join(" — ")}>
            <input
              type="number"
              min={1}
              value={divisor}
              onChange={(e) => set({ birthYearDivisor: Number(e.target.value) })}
              className={INPUT}
              dir="ltr"
            />
          </Field>
        ) : (
          <Field label="سعر الشهر الواحد (ج.م)">
            <input
              type="number"
              value={planModal.price}
              onChange={(e) => set({ price: Number(e.target.value) })}
              className={INPUT}
              dir="ltr"
            />
          </Field>
        )}
        <Field label="نسبة الخصم %" hint="مثال: 50 تعني خصم 50%">
          <input
            type="number"
            min={0}
            max={100}
            value={planModal.discountPct ?? 0}
            onChange={(e) => set({ discountPct: Number(e.target.value) })}
            className={INPUT}
            dir="ltr"
          />
        </Field>
      </div>
      {birthYear ? (
        <div className="rounded-xl border border-[rgba(255,188,219,0.14)] bg-white/5 px-3 py-2 text-xs leading-6 text-[#d7aabd]">
          العميلة بتكتب رقمها القومي قبل الدفع، والسعر بيتحسب من سنة ميلادها ويتقرّب لأقرب جنيه، وبعدها يتضرب في عدد الشهور. الرقم القومي مش بيتحفظ.
        </div>
      ) : null}

      <Field label="المدد المتاحة">
        <select
          value={fixedChoices ? "tiers" : "range"}
          onChange={(e) =>
            set({
              customTiers:
                e.target.value === "tiers"
                  ? [
                      { months: 3, sessionsPerMonth: 9 },
                      { months: 6, sessionsPerMonth: 10 },
                      { months: 9, sessionsPerMonth: 11 },
                    ]
                  : [],
            })
          }
          className={INPUT}
        >
          <option value="range">أي عدد شهور بين حد أدنى وحد أقصى</option>
          <option value="tiers">اختيارات ثابتة (لكل مدة عدد حصص في الشهر)</option>
        </select>
      </Field>

      {fixedChoices ? (
        <div className="space-y-2">
          {tiers.map((tier, index) => (
            <div key={index} className="flex flex-wrap items-end gap-3 rounded-xl border border-[rgba(255,188,219,0.14)] bg-white/5 p-3">
              <Field label="عدد الشهور">
                <input
                  type="number"
                  min={1}
                  value={tier.months}
                  onChange={(e) => setTier(index, { months: Number(e.target.value) })}
                  className={INPUT}
                  dir="ltr"
                />
              </Field>
              <Field label="حصص في الشهر">
                <input
                  type="number"
                  min={0}
                  value={tier.sessionsPerMonth}
                  onChange={(e) => setTier(index, { sessionsPerMonth: Number(e.target.value) })}
                  className={INPUT}
                  dir="ltr"
                />
              </Field>
              <div className="pb-2 text-xs text-[#d7aabd]">
                الإجمالي: {(tier.months || 0) * (tier.sessionsPerMonth || 0)} حصة
              </div>
              <button
                type="button"
                onClick={() => set({ customTiers: tiers.filter((_, i) => i !== index) })}
                className="mb-1 rounded-lg bg-white/5 px-3 py-2 text-xs font-bold text-[#ff8fb8] hover:bg-white/10"
              >
                حذف
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              const last = tiers[tiers.length - 1];
              set({ customTiers: [...tiers, { months: (last?.months ?? 0) + 3, sessionsPerMonth: last?.sessionsPerMonth ?? 8 }] });
            }}
            className="rounded-lg bg-white/5 px-3 py-2 text-xs font-bold text-[#fff4f8] hover:bg-white/10"
          >
            + إضافة مدة
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="الحد الأدنى للشهور">
            <input
              type="number"
              min={1}
              value={planModal.minMonths ?? 3}
              onChange={(e) => set({ minMonths: Number(e.target.value) })}
              className={INPUT}
              dir="ltr"
            />
          </Field>
          <Field label="الحد الأقصى للشهور">
            <input
              type="number"
              min={1}
              value={planModal.maxMonths ?? 6}
              onChange={(e) => set({ maxMonths: Number(e.target.value) })}
              className={INPUT}
              dir="ltr"
            />
          </Field>
        </div>
      )}
    </div>
  );
}
