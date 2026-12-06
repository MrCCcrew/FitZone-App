"use client";
import { UsersRound, WalletCards, ClipboardCheck, MessageSquareWarning } from "lucide-react";

import { useEffect, useMemo, useState } from "react";
import { AdminCard, AdminEmptyState, AdminSectionShell } from "./shared";

interface OverviewData {
  totalMembers: number;
  activeMembers: number;
  pendingOrders: number;
  totalClasses: number;
  totalProducts: number;
  openComplaints: number;
  monthlyRevenue: number;
  revenueBreakdown: {
    clubRevenue: number;
    membershipRevenue: number;
    bookingRevenue: number;
    storeRevenue: number;
    offerBoxRevenue?: number;
    offerBoxCollected?: number;
    friendOfferRevenue?: number;
  };
  collections?: {
    gym: { cash: number; online: number; total: number };
    store: { cash: number; online: number; total: number; uncollectedCash?: number; uncollectedOrders?: number };
  } | null;
  monthlyData: { month: string; revenue: number }[];
  planDistribution: { name: string; count: number }[];
  activity: { type: string; text: string; time: string }[];
}

const PLAN_BAR_COLORS = [
  "bg-[#ff4f93]",
  "bg-[#f8b94d]",
  "bg-[#8b5cf6]",
  "bg-[#3b82f6]",
  "bg-[#22c55e]",
];

const ACTIVITY_ICONS: Record<string, string> = {
  member: "✅",
  order: "📦",
  complaint: "📝",
};

export default function Overview() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [approvalsPending, setApprovalsPending] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadOverview() {
      try {
        const [overviewResult, approvalsResult] = await Promise.allSettled([
          fetch("/api/admin/overview", { cache: "no-store" }),
          fetch("/api/admin/action-center", { cache: "no-store" }),
        ]);
        if (overviewResult.status !== "fulfilled" || !overviewResult.value.ok) {
          throw new Error("overview_unavailable");
        }
        const payload = (await overviewResult.value.json()) as OverviewData;
        let pending: number | null = null;
        if (approvalsResult.status === "fulfilled" && approvalsResult.value.ok) {
          const approvals = (await approvalsResult.value.json().catch(() => null)) as
            | { pendingCount?: unknown }
            | null;
          if (typeof approvals?.pendingCount === "number" &&
              Number.isSafeInteger(approvals.pendingCount) && approvals.pendingCount >= 0) {
            pending = approvals.pendingCount;
          }
        }
        if (!cancelled) {
          setData(payload);
          setApprovalsPending(pending);
        }
      } catch {
        if (!cancelled) {
          setData(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadOverview();

    return () => {
      cancelled = true;
    };
  }, []);

  const stats = useMemo(() => {
    if (!data) return [];

    return [
      {
        label: "حسابات الأعضاء",
        value: data.totalMembers.toLocaleString("ar-EG"),
        sub: `${data.activeMembers.toLocaleString("ar-EG")} اشتراك نشط حاليًا`,
        accent: "text-[#ffd166]",
        icon: <UsersRound size={23} strokeWidth={2} className="text-pink-400" />,
      },
      {
        label: "الإيراد التشغيلي هذا الشهر",
        value: `${data.monthlyRevenue.toLocaleString("ar-EG")} ج.م`,
        sub: `النادي ${data.revenueBreakdown.clubRevenue.toLocaleString("ar-EG")} ج.م · المتجر ${data.revenueBreakdown.storeRevenue.toLocaleString("ar-EG")} ج.م · بوكس العروض: ${(data.revenueBreakdown.offerBoxCollected ?? 0).toLocaleString("ar-EG")} ج.م · عروض الصحاب: ${(data.revenueBreakdown.friendOfferRevenue ?? 0).toLocaleString("ar-EG")} ج.م`,
        accent: "text-[#4ade80]",
        icon: <WalletCards size={23} strokeWidth={2} className="text-emerald-400" />,
      },
      {
        label: "طلبات تحتاج متابعة",
        value: approvalsPending === null ? "—" : approvalsPending.toLocaleString("ar-EG"),
        sub: approvalsPending === null
          ? "عدد الموافقات غير متاح وفق الصلاحيات الحالية"
          : "طلبات بانتظار الموافقة وفق صلاحياتك",
        accent: "text-[#fb7185]",
        icon: <ClipboardCheck size={23} strokeWidth={2} className="text-amber-400" />,
      },
      {
        label: "شكاوى مفتوحة",
        value: data.openComplaints.toLocaleString("ar-EG"),
        sub: `${data.totalClasses.toLocaleString("ar-EG")} كلاس | ${data.totalProducts.toLocaleString("ar-EG")} منتج`,
        accent: "text-[#c084fc]",
        icon: <MessageSquareWarning size={23} strokeWidth={2} className="text-violet-400" />,
      },
    ];
  }, [data, approvalsPending]);

  if (loading) {
    return (
      <AdminSectionShell title="نظرة عامة" subtitle="ملخص سريع لأهم المؤشرات داخل النظام.">
        <AdminCard className="flex h-64 items-center justify-center">
          <div className="text-sm text-[#d7aabd]">جارٍ تحميل بيانات لوحة التحكم...</div>
        </AdminCard>
      </AdminSectionShell>
    );
  }

  if (!data) {
    return (
      <AdminSectionShell title="نظرة عامة" subtitle="ملخص سريع لأهم المؤشرات داخل النظام.">
        <AdminCard>
          <AdminEmptyState
            title="تعذر تحميل البيانات"
            description="حدثت مشكلة أثناء تحميل إحصاءات لوحة التحكم. حاول تحديث الصفحة أو المحاولة بعد قليل."
          />
        </AdminCard>
      </AdminSectionShell>
    );
  }

  const maxRevenue = Math.max(...data.monthlyData.map((item) => item.revenue), 1);
  const totalPlanMembers = data.planDistribution.reduce((sum, plan) => sum + plan.count, 0) || 1;

  return (
    <AdminSectionShell
      title="نظرة عامة"
      subtitle="تابع الأعضاء والإيرادات والنشاط الأخير من مكان واحد."
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <AdminCard key={stat.label}>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.07] shadow-sm">{stat.icon}</div>
            <div className={`mt-3 text-2xl font-black ${stat.accent}`}>{stat.value}</div>
            <div className="mt-1 text-sm font-bold text-[#fff4f8]">{stat.label}</div>
            <div className="mt-1 text-xs text-[#d7aabd]">{stat.sub}</div>
          </AdminCard>
        ))}
      </div>

      {data.collections && (
        <div className="grid gap-4 sm:grid-cols-2">
          {([
            { key: "gym", title: "الإيراد التشغيلي للجيم هذا الشهر", note: "الأونلاين = كل عمليات Paymob الناجحة للجيم", v: data.collections.gym },
            { key: "store", title: "مبيعات المتجر المحصّلة هذا الشهر", note: "بتتحسب يوم ما الفلوس تدخل: الأونلاين يوم الدفع، والدفع عند الاستلام يوم ما المندوب يحصّله", v: data.collections.store },
          ] as const).map((block) => (
            <AdminCard key={block.key}>
              <div className="text-sm font-bold text-[#fff4f8]">{block.title}</div>
              <div className="mt-2 text-2xl font-black text-[#4ade80]">{block.v.total.toLocaleString("ar-EG")} ج.م</div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                  <div className="text-xs text-[#d7aabd]">{block.key === "store" ? "مبيعات نقدية محصّلة" : "نقدي"}</div>
                  <div className="mt-1 text-lg font-black text-[#ffd166]">{block.v.cash.toLocaleString("ar-EG")} ج.م</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                  <div className="text-xs text-[#d7aabd]">أونلاين (Paymob)</div>
                  <div className="mt-1 text-lg font-black text-[#7dd3fc]">{block.v.online.toLocaleString("ar-EG")} ج.م</div>
                </div>
              </div>
              {block.key === "store" && data.collections?.store.uncollectedCash != null ? (
                <div className="mt-3 flex items-center justify-between rounded-2xl border border-dashed border-white/15 p-3">
                  <div>
                    <div className="text-xs text-[#d7aabd]">مبيعات نقدية غير محصّلة</div>
                    <div className="text-[11px] text-[#d7aabd]/80">{(data.collections.store.uncollectedOrders ?? 0).toLocaleString("ar-EG")} طلب اتأكد الشهر ده ولسه في الطريق — مش داخلة في الإيراد</div>
                  </div>
                  <div className="text-lg font-black text-[#fff4f8]">{data.collections.store.uncollectedCash.toLocaleString("ar-EG")} ج.م</div>
                </div>
              ) : null}
              {block.key === "store" ? (
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className="text-[#d7aabd]">صافي إيراد المتجر بعد الإلغاءات والمرتجعات</span>
                  <b className="text-[#4ade80]">{data.revenueBreakdown.storeRevenue.toLocaleString("ar-EG")} ج.م</b>
                </div>
              ) : null}
              <div className="mt-2 text-xs text-[#d7aabd]">{block.note}</div>
            </AdminCard>
          ))}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1.75fr,1fr]">
        <AdminCard>
          <div className="mb-5">
            <h3 className="text-lg font-black text-[#fff4f8]">الإيراد خلال آخر 6 أشهر</h3>
            <p className="mt-1 text-xs text-[#d7aabd]">إيرادات النادي + مبيعات المتجر المحصّلة فعلاً (أونلاين + الدفع عند الاستلام يوم تحصيله).</p>
          </div>

          <div className="flex h-44 items-end gap-2">
            {data.monthlyData.map((item, index) => {
              const isCurrent = index === data.monthlyData.length - 1;
              const height = `${Math.max((item.revenue / maxRevenue) * 100, item.revenue > 0 ? 8 : 0)}%`;

              return (
                <div key={`${item.month}-${index}`} className="flex h-full flex-1 flex-col items-center gap-1">
                  <span className="text-[10px] font-bold text-[#fff4f8]">
                    {item.revenue > 0 ? Math.round(item.revenue).toLocaleString("ar-EG") : ""}
                  </span>
                  {/* The bar needs a parent with a real height, otherwise a % height is 0 and nothing shows. */}
                  <div className="relative w-full flex-1">
                    <div
                      className={`absolute inset-x-0 bottom-0 rounded-t-2xl transition-all ${
                        isCurrent ? "bg-[#ff4f93]" : "bg-white/15 hover:bg-[#ff97bf]/60"
                      }`}
                      style={{ height }}
                      title={`${item.month}: ${item.revenue.toLocaleString("ar-EG")} ج.م`}
                    />
                  </div>
                  <span className="text-[10px] text-[#d7aabd]">{item.month.slice(0, 3)}</span>
                </div>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap gap-4 text-xs">
            <span className="flex items-center gap-2 text-[#fff4f8]">
              <span className="h-3 w-3 rounded-sm bg-[#ff4f93]" />
              الشهر الحالي
            </span>
            <span className="flex items-center gap-2 text-[#d7aabd]">
              <span className="h-3 w-3 rounded-sm bg-white/15" />
              الأشهر السابقة
            </span>
          </div>
        </AdminCard>

        <AdminCard>
          <div className="mb-5">
            <h3 className="text-lg font-black text-[#fff4f8]">توزيع الباقات</h3>
            <p className="mt-1 text-xs text-[#d7aabd]">نسبة كل باقة من إجمالي الاشتراكات النشطة.</p>
          </div>

          {data.planDistribution.length === 0 ? (
            <AdminEmptyState
              title="لا توجد اشتراكات بعد"
              description="عند بدء الاشتراكات سيظهر هنا توزيع الباقات وعدد المشتركات في كل باقة."
            />
          ) : (
            <div className="space-y-4">
              {data.planDistribution.map((plan, index) => {
                const percent = Math.round((plan.count / totalPlanMembers) * 100);

                return (
                  <div key={plan.name} className="space-y-2">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-bold text-[#fff4f8]">{plan.name}</span>
                      <span className="text-[#d7aabd]">
                        {plan.count.toLocaleString("ar-EG")} ({percent}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full rounded-full ${PLAN_BAR_COLORS[index % PLAN_BAR_COLORS.length]}`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              <div className="mt-5 rounded-2xl border border-[rgba(255,188,219,0.12)] bg-black/15 px-4 py-4 text-center">
                <div className="text-2xl font-black text-[#fff4f8]">
                  {data.activeMembers.toLocaleString("ar-EG")}
                </div>
                <div className="mt-1 text-xs text-[#d7aabd]">اشتراكات نشطة حاليًا</div>
              </div>
            </div>
          )}
        </AdminCard>
      </div>

      <AdminCard>
        <div className="mb-5">
          <h3 className="text-lg font-black text-[#fff4f8]">آخر الأنشطة</h3>
          <p className="mt-1 text-xs text-[#d7aabd]">أحدث العمليات التي تمت داخل المنصة.</p>
        </div>

        {data.activity.length === 0 ? (
          <AdminEmptyState
            title="لا يوجد نشاط حديث"
            description="عند حدوث عمليات جديدة مثل اشتراكات أو طلبات أو شكاوى ستظهر هنا مباشرة."
          />
        ) : (
          <div className="space-y-3">
            {data.activity.map((activity, index) => (
              <div
                key={`${activity.time}-${index}`}
                className="flex items-start gap-3 rounded-2xl border border-[rgba(255,188,219,0.12)] bg-black/10 px-4 py-3"
              >
                <div className="text-lg">{ACTIVITY_ICONS[activity.type] ?? "•"}</div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm leading-7 text-[#fff4f8]">{activity.text}</div>
                  <div className="mt-1 text-xs text-[#d7aabd]">
                    {new Date(activity.time).toLocaleDateString("ar-EG", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </AdminCard>
    </AdminSectionShell>
  );
}
