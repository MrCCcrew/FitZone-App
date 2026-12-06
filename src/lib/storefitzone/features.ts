import { canAccessAdminFeature, type AdminFeature } from "@/lib/admin-permissions";

/** Everything that belongs to running the store; a staff member sees the parts his permissions cover. */
export const STORE_FEATURES: AdminFeature[] = [
  "orders",
  "store-ops",
  "store-ops-shops",
  "store-ops-finance",
  "store-ops-returns",
  "products",
  "inventory",
  "suppliers",
  "delivery-companies",
  "store-campaigns",
  "store-free-gifts",
  "store-team",
];

/** The store permissions as the store dashboard shows them, grouped the same way as its sections. */
export const STORE_PERMISSION_GROUPS: Array<{ title: string; color: string; items: Array<{ key: AdminFeature; label: string; hint: string }> }> = [
  {
    title: "الطلبات والتوصيل",
    color: "#a78bfa",
    items: [
      { key: "orders", label: "الطلبات والتوزيع", hint: "تأكيد الطلبات، كل الطلبات، توزيعها على المناديب، خيارات التوصيل" },
      { key: "delivery-companies", label: "شركات الشحن", hint: "إضافة وتعديل شركات الشحن" },
    ],
  },
  {
    title: "المحلات والموردين",
    color: "#f59e0b",
    items: [
      { key: "store-ops", label: "طلبات المحلات", hint: "متابعة الطلبات اللي بتتجهز من المحلات" },
      { key: "store-ops-shops", label: "المحلات والمناديب", hint: "حسابات المحلات، موافقة منتجاتهم، حسابات المناديب" },
      { key: "suppliers", label: "الموردين", hint: "بيانات الموردين والأمانات" },
    ],
  },
  {
    title: "المنتجات والمخزون",
    color: "#14b8a6",
    items: [
      { key: "products", label: "المنتجات", hint: "إضافة وتعديل المنتجات والأسعار" },
      { key: "inventory", label: "المخزون والمشتريات", hint: "المخزون وفواتير الشراء والأمانات" },
      { key: "store-campaigns", label: "حملة هدايا المتجر", hint: "إعداد حملة الهدايا" },
      { key: "store-free-gifts", label: "لعبة الهدايا المجانية", hint: "إعداد اللعبة وجوائزها" },
    ],
  },
  {
    title: "الفلوس والمرتجعات",
    color: "#22c55e",
    items: [
      { key: "store-ops-returns", label: "المرتجعات", hint: "طلبات الإرجاع واسترداد الطلبات الملغية" },
      { key: "store-ops-finance", label: "الحسابات", hint: "تحصيل المناديب، تسويات المحلات، كشوف الشحن، الربحية، فلوس الشهر" },
    ],
  },
  {
    title: "الإدارة",
    color: "#ff2d87",
    items: [{ key: "store-team", label: "إدارة فريق المتجر", hint: "إضافة مستخدمين للوحة وتعديل صلاحياتهم" }],
  },
];

/** Who may open /storefitzone (same rule as the page and its API): any store permission, never a supplier. */
export function canOpenStoreDashboard(role: string | undefined, permissions: string[] | undefined) {
  if (!role || role === "supplier") return false;
  return STORE_FEATURES.some((f) => canAccessAdminFeature(role, permissions, f));
}

/** A signed-in person whose admin permissions are only store ones (plus the action center) works from /storefitzone. */
export function isStoreOnlyUser(role: string | undefined, permissions: string[] | undefined) {
  if (!role || role === "admin" || role === "supplier") return false;
  const own = (permissions ?? []).filter((p) => p !== "approvals");
  return own.length > 0 && own.every((p) => (STORE_FEATURES as string[]).includes(p));
}
