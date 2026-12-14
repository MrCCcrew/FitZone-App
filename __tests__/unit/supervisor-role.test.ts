import { describe, expect, it } from "vitest";
import {
  canAccessAdminSection,
  getDefaultAdminSection,
  isAdminOrSupervisor,
  isAdminRole,
  normalizeAdminPermissions,
  rolePermissionTemplate,
} from "@/lib/admin-permissions";
import { hasAdminPermission } from "@/lib/admin-authorization";

describe("supervisor role", () => {
  const perms = rolePermissionTemplate("supervisor");
  it("is an admin-side role with the follow-up areas only", () => {
    expect(isAdminRole("supervisor")).toBe(true);
    expect(normalizeAdminPermissions("supervisor", perms).sort()).toEqual(
      ["approvals", "contracts", "employees", "referrals", "store-ops", "store-ops-shops", "store-team"].sort(),
    );
    expect(isAdminOrSupervisor("supervisor")).toBe(true);
    expect(isAdminOrSupervisor("staff")).toBe(false);
  });
  it("opens employees, contracts, referrals (settings tab) and the store, never settings/accounting", () => {
    for (const s of ["employees", "contracts", "store-ops", "settings"] as const) expect(canAccessAdminSection("supervisor", perms, s)).toBe(true);
    for (const s of ["accounting", "database", "payments", "overview"] as const) expect(canAccessAdminSection("supervisor", perms, s)).toBe(false);
    expect(getDefaultAdminSection("supervisor", perms)).toBe("employees");
  });
  it("follows staff data and attendance but never pay", () => {
    const user = { role: "supervisor", permissions: perms };
    expect(hasAdminPermission(user, "employees_view")).toBe(true);
    expect(hasAdminPermission(user, "employee_attendance_manage")).toBe(true);
    expect(hasAdminPermission(user, "employee_compensation_view")).toBe(false);
    expect(hasAdminPermission(user, "payroll_run_view")).toBe(false);
  });
});
