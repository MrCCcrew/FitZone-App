import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  role: "admin",
  failAudit: false,
  data: {} as any,
  queue: Promise.resolve() as Promise<unknown>,
}));

function fixture() {
  return {
    user: {
      id: "agent-user-1",
      pendingApproval: true,
      isActive: false,
      adminAccess: false,
    },
    agent: {
      id: "agent-1",
      userId: "agent-user-1",
      name: "Pending Agent",
      managerId: "manager-1",
      isActive: false,
      commissionType: "percentage",
      commissionRate: 0,
      clientDiscountType: "percentage",
      clientDiscountValue: 0,
      maxClientDiscount: null as number | null,
    },
    audits: [] as any[],
  };
}

vi.mock("@/lib/admin-guard", () => ({
  requireAdminFeature: vi.fn(async () => ({
    role: state.role,
    session: { user: { id: "admin-reviewer-1" } },
    permissions: ["contracts"],
  })),
}));

vi.mock("@/lib/audit-context", () => ({
  logAudit: vi.fn(async () => undefined),
}));

vi.mock("@/lib/commissions/commission-settlement-service", () => ({
  settleCommissionsTx: vi.fn(),
}));

vi.mock("@/lib/db", () => {
  const db = {
    salesAgent: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id !== state.data.agent.id) return null;
        return {
          ...structuredClone(state.data.agent),
          user: structuredClone(state.data.user),
          manager: {
            id: "manager-1",
            name: "Contracts Manager",
            userId: "manager-user-1",
          },
        };
      }),
    },
    user: {
      findUnique: vi.fn(async ({ where }: any) => {
        return where.id === state.data.user.id
          ? structuredClone(state.data.user)
          : null;
      }),
    },
    $transaction: vi.fn(async (callback: any) => {
      const execute = async () => {
        // Simulate atomic commit/rollback and serialize claims.
        const draft = structuredClone(state.data);

        const tx = {
          user: {
            updateMany: vi.fn(async ({ where, data }: any) => {
              if (
                where.id !== draft.user.id ||
                where.pendingApproval !== draft.user.pendingApproval ||
                where.isActive !== draft.user.isActive
              ) return { count: 0 };

              Object.assign(draft.user, data);
              return { count: 1 };
            }),
          },
          salesAgent: {
            updateMany: vi.fn(async ({ where, data }: any) => {
              if (
                where.id !== draft.agent.id ||
                where.isActive !== draft.agent.isActive ||
                where.managerId !== draft.agent.managerId
              ) return { count: 0 };

              Object.assign(draft.agent, data);
              return { count: 1 };
            }),
          },
          auditLog: {
            create: vi.fn(async ({ data }: any) => {
              if (state.failAudit) {
                throw new Error("SIMULATED_AUDIT_INSERT_FAILURE");
              }
              draft.audits.push(structuredClone(data));
              return { id: "audit-" + draft.audits.length };
            }),
          },
        };

        const result = await callback(tx);
        state.data = draft;
        return result;
      };

      const operation = state.queue.then(execute, execute);
      state.queue = operation.then(
        () => undefined,
        () => undefined,
      );
      return operation;
    }),
  };

  return {
    db,
    asDbTransactionClient: vi.fn((tx) => tx),
  };
});

import { PATCH } from "@/app/api/admin/contracts/route";

function request(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/admin/contracts", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function decide(body: Record<string, unknown>) {
  return PATCH(request({ agentId: "agent-1", ...body }));
}

describe("R19 manager-created sales agent approval API", () => {
  beforeEach(() => {
    state.role = "admin";
    state.failAudit = false;
    state.data = fixture();
    state.queue = Promise.resolve();
    vi.clearAllMocks();
  });

  it("approves agent and account with final terms and one audit", async () => {
    const res = await decide({
      action: "approve_agent",
      commissionRate: 12.5,
      commissionType: "percentage",
      clientDiscountType: "fixed",
      clientDiscountValue: 75,
      maxClientDiscount: 100,
    });

    expect(res.status).toBe(200);
    expect(state.data.user).toMatchObject({
      pendingApproval: false,
      isActive: true,
      adminAccess: true,
    });
    expect(state.data.agent).toMatchObject({
      isActive: true,
      commissionRate: 12.5,
      commissionType: "percentage",
      clientDiscountType: "fixed",
      clientDiscountValue: 75,
      maxClientDiscount: 100,
    });
    expect(state.data.audits).toHaveLength(1);
    expect(state.data.audits[0].action).toBe("approve_sales_agent");
    expect(state.data.audits[0].actorUserId).toBe("admin-reviewer-1");

    const details = JSON.parse(state.data.audits[0].details);
    expect(details.requestingManagerUserId).toBe("manager-user-1");
    expect(details.approved.commissionRate).toBe(12.5);
    expect(details.approved.clientDiscountValue).toBe(75);
  });

  it("rejects without activating or changing financial terms", async () => {
    const res = await decide({ action: "reject_agent" });

    expect(res.status).toBe(200);
    expect(state.data.user).toMatchObject({
      pendingApproval: false,
      isActive: false,
      adminAccess: false,
    });
    expect(state.data.agent.isActive).toBe(false);
    expect(state.data.agent.commissionRate).toBe(0);
    expect(state.data.agent.clientDiscountValue).toBe(0);
    expect(state.data.audits).toHaveLength(1);
    expect(state.data.audits[0].action).toBe("reject_sales_agent");
  });

  it("prevents contracts manager from approving", async () => {
    state.role = "contracts_manager";

    const res = await decide({ action: "approve_agent" });

    expect(res.status).toBe(403);
    expect(state.data.user.pendingApproval).toBe(true);
    expect(state.data.audits).toHaveLength(0);
  });

  it("prevents duplicate approval", async () => {
    const first = await decide({ action: "approve_agent" });
    const second = await decide({ action: "approve_agent" });

    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(state.data.audits).toHaveLength(1);
  });

  it("allows exactly one of two simultaneous decisions", async () => {
    const results = await Promise.all([
      decide({ action: "approve_agent" }),
      decide({ action: "reject_agent" }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(state.data.audits).toHaveLength(1);
    expect(state.data.user.pendingApproval).toBe(false);
  });

  it("rolls back both records if mandatory audit insert fails", async () => {
    state.failAudit = true;

    await expect(
      decide({ action: "approve_agent" }),
    ).rejects.toThrow("SIMULATED_AUDIT_INSERT_FAILURE");

    expect(state.data.user).toMatchObject({
      pendingApproval: true,
      isActive: false,
      adminAccess: false,
    });
    expect(state.data.agent.isActive).toBe(false);
    expect(state.data.audits).toHaveLength(0);
  });

  it("blocks ordinary edit or activation while pending", async () => {
    const res = await decide({
      commissionRate: 40,
      isActive: true,
    });

    expect(res.status).toBe(409);
    expect(state.data.user.pendingApproval).toBe(true);
    expect(state.data.agent.isActive).toBe(false);
    expect(state.data.audits).toHaveLength(0);
  });

  it("does not treat a previously suspended agent as pending", async () => {
    state.data.user.pendingApproval = false;
    state.data.user.isActive = false;
    state.data.agent.isActive = false;

    const res = await decide({ action: "approve_agent" });

    expect(res.status).toBe(409);
    expect(state.data.audits).toHaveLength(0);
  });

  it("rejects invalid percentages without changing the account", async () => {
    const res = await decide({
      action: "approve_agent",
      commissionType: "percentage",
      commissionRate: 101,
      clientDiscountType: "percentage",
      clientDiscountValue: 101,
    });

    expect(res.status).toBe(400);
    expect(state.data.user.pendingApproval).toBe(true);
    expect(state.data.agent.isActive).toBe(false);
    expect(state.data.audits).toHaveLength(0);
  });
});