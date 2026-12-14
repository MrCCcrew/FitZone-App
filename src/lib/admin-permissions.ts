import type { Section } from "@/app/admin/types";

export type AdminRole =
  | "admin"
  | "staff"
  | "trainer"
  | "accountant"
  | "partner"
  | "contracts_manager"
  | "agent"
  | "head_coach"
  | "nutritionist"
  | "supplier"
  | "supervisor";

export type AdminFeature =
  | "settings"
  | "overview"
  | "approvals"
  | "accounting"
  | "site-content"
  | "knowledge"
  | "memberships"
  | "offers"
  | "classes"
  | "trainers"
  | "employees"
  | "customers"
  | "products"
  | "inventory"
  | "reviews"
  | "bookings"
  | "orders"
  | "balance"
  | "chat"
  | "complaints"
  | "discounts"
  | "rewards"
  | "db-maintenance"
  | "push"
  | "partners"
  | "contracts"
  | "referrals"
  | "nutrition"
  | "suppliers"
  | "delivery-companies"
  | "store-campaigns"
  | "store-free-gifts"
  | "blog"
  | "analytics_view"
  | "store-ops"
  | "store-ops-shops"
  | "store-ops-finance"
  | "store-ops-returns"
  | "store-team"
  | "new-customers"
  | "supplier-portal";

export const BOOKING_PERMISSIONS = [
  "bookings_view",
  "bookings_create",
  "bookings_reschedule",
  "class_exchanges_review",
  "class_exchanges_execute",
  "bookings_cancel",
  "bookings_delete",
  "bookings_bulk_delete",
  "manual_attendance",
  "qr_attendance",
] as const;

export type BookingPermission = (typeof BOOKING_PERMISSIONS)[number];

export const ADMIN_FEATURES: AdminFeature[] = [
  "settings",
  "overview",
  "approvals",
  "accounting",
  "site-content",
  "knowledge",
  "memberships",
  "offers",
  "classes",
  "trainers",
  "employees",
  "customers",
  "products",
  "inventory",
  "reviews",
  "bookings",
  "orders",
  "balance",
  "chat",
  "complaints",
  "discounts",
  "rewards",
  "db-maintenance",
  "push",
  "partners",
  "contracts",
  "referrals",
  "nutrition",
  "suppliers",
  "delivery-companies",
  "store-campaigns",
  "store-free-gifts",
  "blog",
  "analytics_view",
  "store-ops",
  "store-ops-shops",
  "store-ops-finance",
  "store-ops-returns",
  "store-team",
  "new-customers",
];

/** Any of these opens the Store Operations section; each one unlocks its own tabs. */
export const STORE_OPS_FEATURES: AdminFeature[] = ["store-ops", "store-ops-shops", "store-ops-finance", "store-ops-returns"];

export const MARKETING_PERMISSIONS = [
  "marketing_conversions_manage",
  "customer_followup_assigned_only",
] as const;

export type MarketingPermission = (typeof MARKETING_PERMISSIONS)[number];

export const EMPLOYEE_PERMISSIONS = [
  "employees_view",
  "employees_manage",
  "departments_manage",
  "positions_manage",
  "employee_attendance_view",
  "employee_attendance_manage",
  "employee_attendance_lock",
  "employee_attendance_override",
  "coach_class_attendance_view",
  "coach_class_attendance_manage",
  "employee_compensation_view",
  "employee_compensation_manage",
  "payroll_eligibility_view",
  "payroll_eligibility_manage",
  "fixed_class_earning_view",
  "fixed_class_earning_calculate",
  "fixed_class_earning_finalize",
  "trainee_class_earning_view",
  "trainee_class_earning_calculate",
  "trainee_class_earning_finalize",
  "coach_membership_earning_view",
  "coach_membership_earning_finalize",
  "private_session_earning_view",
  "private_session_earning_calculate",
  "private_session_earning_finalize",
  "payroll_run_view",
  "payroll_run_calculate",
  "payroll_run_finalize",
] as const;

export type EmployeePermission = (typeof EMPLOYEE_PERMISSIONS)[number];

export const ADMIN_PERMISSION_KEYS = [
  ...ADMIN_FEATURES,
  ...BOOKING_PERMISSIONS,
  ...MARKETING_PERMISSIONS,
  ...EMPLOYEE_PERMISSIONS,
] as const;

const STAFF_FEATURES: AdminFeature[] = [
  "approvals",
  "site-content",
  "knowledge",
  "memberships",
  "offers",
  "classes",
  "trainers",
  "bookings",
  "customers",
  "reviews",
  "chat",
  "complaints",
  "referrals",
  "new-customers",
];

const TRAINER_FEATURES: AdminFeature[] = [
  "approvals",
  "classes",
  "trainers",
  "bookings",
  "customers",
];
const ACCOUNTANT_FEATURES: AdminFeature[] = [
  "approvals",
  "overview",
  "accounting",
  "orders",
  "balance",
  "customers",
  "suppliers",
  "delivery-companies",
  "store-ops",
  "store-ops-finance",
  "store-ops-returns",
  "new-customers",
];
const PARTNER_FEATURES: AdminFeature[] = ["approvals", "partners"];
const CONTRACTS_MANAGER_FEATURES: AdminFeature[] = ["approvals", "contracts"];
const AGENT_FEATURES: AdminFeature[] = ["approvals", "contracts"];
const HEAD_COACH_FEATURES: AdminFeature[] = [
  "approvals",
  "trainers",
  "classes",
  "bookings",
  "customers",
  "accounting",
  "discounts",
];
const NUTRITIONIST_FEATURES: AdminFeature[] = ["approvals", "nutrition"];
/**
 * Supervisor (سوبر فايزر): follows the staff (data and attendance, never pay), the contracts
 * managers and their agents, the staff referral links, the couriers and the shops with the
 * people who run them. Sees, edits and approves like the admin in those areas; paying out
 * commissions, commission rates, salaries, deleting and the system settings stay with the admin.
 */
export const SUPERVISOR_FEATURES: AdminFeature[] = [
  "approvals",
  "employees",
  "contracts",
  "referrals",
  "store-ops",
  "store-ops-shops",
  "store-team",
];
/** Staff follow-up without pay: employee data, departments, positions and attendance. */
export const SUPERVISOR_EMPLOYEE_PERMISSIONS: EmployeePermission[] = [
  "employees_view",
  "employees_manage",
  "departments_manage",
  "positions_manage",
  "employee_attendance_view",
  "employee_attendance_manage",
  "coach_class_attendance_view",
  "coach_class_attendance_manage",
];
// A shop's login sees its own portal only — never the Action Center or any admin data.
export const SUPPLIER_FEATURES: AdminFeature[] = ["supplier-portal"];

export const ROLE_FEATURE_TEMPLATES: Record<AdminRole, AdminFeature[]> = {
  admin: ADMIN_FEATURES,
  staff: STAFF_FEATURES,
  trainer: TRAINER_FEATURES,
  accountant: ACCOUNTANT_FEATURES,
  partner: PARTNER_FEATURES,
  contracts_manager: CONTRACTS_MANAGER_FEATURES,
  agent: AGENT_FEATURES,
  head_coach: HEAD_COACH_FEATURES,
  nutritionist: NUTRITIONIST_FEATURES,
  supplier: SUPPLIER_FEATURES,
  supervisor: SUPERVISOR_FEATURES,
};

/** What a new account of this role starts with in the settings screen (sections plus detailed permissions). */
export function rolePermissionTemplate(role: AdminRole): string[] {
  const base: string[] = [...ROLE_FEATURE_TEMPLATES[role]];
  if (role === "supervisor") base.push(...SUPERVISOR_EMPLOYEE_PERMISSIONS);
  return base;
}

/** The admin, or a supervisor in the areas he follows (contracts, staff referrals, couriers, shops). */
export function isAdminOrSupervisor(role: string | undefined | null) {
  return role === "admin" || role === "supervisor";
}

export const SECTION_FEATURE_MAP: Record<Section, AdminFeature> = {
  "pink-friday-popup": "offers",
  overview: "overview",
  approvals: "approvals",
  analytics: "analytics_view",
  accounting: "accounting",
  settings: "settings",
  pages: "site-content",
  "blog-pending": "site-content",
  knowledge: "knowledge",
  subscriptions: "memberships",
  "friend-matching": "memberships",
  packages: "memberships",
  goals: "memberships",
  delivery: "orders",
  health: "memberships",
  payments: "orders",
  classes: "classes",
  trainers: "trainers",
  employees: "employees",
  products: "products",
  inventory: "inventory",
  reviews: "reviews",
  balance: "balance",
  bookings: "bookings",
  customers: "customers",
  "new-customers": "new-customers",
  chat: "chat",
  complaints: "complaints",
  discounts: "discounts",
  rewards: "rewards",
  database: "db-maintenance",
  push: "push",
  partners: "partners",
  contracts: "contracts",
  referrals: "referrals",
  nutrition: "nutrition",
  suppliers: "suppliers",
  orders: "orders",
  "delivery-companies": "delivery-companies",
  "store-campaigns": "store-campaigns",
  "store-free-gifts": "store-free-gifts",
  "store-ops": "store-ops",
  "supplier-portal": "supplier-portal",
};

export function isAdminRole(role?: string): role is AdminRole {
  return (
    role === "admin" ||
    role === "staff" ||
    role === "trainer" ||
    role === "accountant" ||
    role === "partner" ||
    role === "contracts_manager" ||
    role === "agent" ||
    role === "head_coach" ||
    role === "nutritionist" ||
    role === "supplier" ||
    role === "supervisor"
  );
}

// Features that trainers can never hold, even if manually assigned
const TRAINER_BLOCKED_FEATURES: AdminFeature[] = [
  "discounts",
  "settings",
  "accounting",
];

export function normalizeAdminPermissions(
  role: string | undefined,
  permissions?: string[] | null,
) {
  if (role === "admin") return [...ADMIN_FEATURES];
  // Shops are locked to their portal whatever permissions are stored on the account.
  if (role === "supplier") return [...SUPPLIER_FEATURES];
  if (Array.isArray(permissions) && permissions.length > 0) {
    let allowed = permissions.filter((p): p is AdminFeature =>
      ADMIN_FEATURES.includes(p as AdminFeature),
    );

    // Every authenticated admin-side role can see the Action Center.
    // The API filters the actual requests according to that user's
    // existing section permissions.
    if (role && isAdminRole(role) && !allowed.includes("approvals")) {
      allowed.push("approvals");
    }

    if (role === "trainer") {
      allowed = allowed.filter((p) => !TRAINER_BLOCKED_FEATURES.includes(p));
    }
    return allowed;
  }
  if (role && isAdminRole(role)) {
    return [...ROLE_FEATURE_TEMPLATES[role]];
  }
  return [];
}

export function canAccessAdminFeature(
  role: string | undefined,
  permissions: string[] | undefined,
  feature: AdminFeature,
) {
  return normalizeAdminPermissions(role, permissions).includes(feature);
}

/**
 * Changing the global ClassType taxonomy is stronger than editing classes.
 * Keep this policy centralized so API/UI do not infer it from "classes".
 */
export function canManageClassTypes(role: string | undefined) {
  return role === "admin";
}

export function canAccessAdminSection(
  role: string | undefined,
  permissions: string[] | undefined,
  section: Section,
) {
  if (section === "pink-friday-popup") {
    return role === "admin";
  }
  if (section === "settings") {
    return (
      canAccessAdminFeature(role, permissions, "settings") ||
      ((role === "staff" || role === "supervisor") &&
        canAccessAdminFeature(role, permissions, "referrals"))
    );
  }
  if (section === "pages") {
    return (
      canAccessAdminFeature(role, permissions, "site-content") ||
      canAccessAdminFeature(role, permissions, "blog")
    );
  }
  if (section === "employees") {
    const hasExplicitEmployeePermission =
      Boolean(role && isAdminRole(role)) &&
      permissions?.some((permission) =>
        EMPLOYEE_PERMISSIONS.includes(permission as EmployeePermission),
      ) === true;

    return (
      canAccessAdminFeature(role, permissions, "employees") ||
      hasExplicitEmployeePermission
    );
  }

  if (section === "store-ops") {
    return STORE_OPS_FEATURES.some((feature) => canAccessAdminFeature(role, permissions, feature));
  }

  return canAccessAdminFeature(role, permissions, SECTION_FEATURE_MAP[section]);
}

export function getDefaultAdminSection(
  role: string | undefined,
  permissions?: string[] | undefined,
): Section {
  const allowed = Object.keys(SECTION_FEATURE_MAP).filter((section) =>
    canAccessAdminSection(role, permissions, section as Section),
  ) as Section[];
  if (role === "supplier") return "supplier-portal";
  if (allowed.includes("overview")) return "overview";
  // Role-specific defaults
  if (role === "contracts_manager" || role === "agent") return "contracts";
  if (role === "supervisor") return allowed.includes("employees") ? "employees" : allowed.includes("contracts") ? "contracts" : (allowed[0] ?? "approvals");
  if (
    role === "staff" &&
    (allowed.includes("settings") || allowed.includes("referrals"))
  )
    return "settings";
  if (role === "head_coach") return "trainers";
  return allowed[0] ?? "overview";
}
