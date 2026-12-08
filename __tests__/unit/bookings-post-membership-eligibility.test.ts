import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentAppUser: vi.fn(),
  findSchedule: vi.fn(),
  findExistingBooking: vi.fn(),
  findMembershipBookings: vi.fn(),
  findMemberships: vi.fn(),
  countBookings: vi.fn(),
  createBooking: vi.fn(),
  updateSchedule: vi.fn(),
  createNotification: vi.fn(),
  resolveEligibility: vi.fn(),
  findHealthResponses: vi.fn(),
  transaction: vi.fn(),
  queryRaw: vi.fn(),
}));

vi.mock("@/lib/app-session", () => ({ getCurrentAppUser: mocks.getCurrentAppUser }));
vi.mock("@/lib/db", () => ({
  asDbTransactionClient: (tx: unknown) => tx,
  db: {
    $transaction: mocks.transaction,
    schedule: { findUnique: mocks.findSchedule, update: mocks.updateSchedule },
    booking: {
      findFirst: mocks.findExistingBooking,
      findMany: mocks.findMembershipBookings,
      count: mocks.countBookings,
      create: mocks.createBooking,
    },
    userMembership: { findMany: mocks.findMemberships },
    notification: { create: mocks.createNotification },
    healthResponse: { findMany: mocks.findHealthResponses },
  },
}));
vi.mock("@/lib/membership-class-eligibility", () => ({
  resolveMembershipClassEligibility: mocks.resolveEligibility,
}));

import { POST } from "@/app/api/bookings/route";

const classId = "class-yoga";
const classRecord = { id: classId, name: "Yoga", type: "yoga", price: 120 };
const schedule = {
  id: "schedule-1",
  isActive: true,
  availableSpots: 4,
  class: classRecord,
  time: "10:00",
  date: new Date("2030-01-01T00:00:00.000Z"),
};

function membership(id: string, status = "active", classSessions: string | null = JSON.stringify([{ classId }])) {
  return {
    id,
    status,
    startDate: new Date("2020-01-01T00:00:00.000Z"),
    endDate: new Date("2031-01-01T00:00:00.000Z"),
    totalSessions: null,
    allowedClassTypesSnapshot: null,
    membership: { classSessions },
  };
}

function request() {
  return new Request("http://localhost/api/bookings", {
    method: "POST",
    body: JSON.stringify({ scheduleId: schedule.id }),
  });
}

function eligible(overrides: Partial<{ unrestricted: boolean; allowedClassIds: string[]; eligibleMembershipIds: string[]; membershipIdsByClass: Record<string, string[]> }> = {}) {
  return {
    hasEligibleMembership: true,
    unrestricted: false,
    allowedClassIds: [classId],
    eligibleMembershipIds: ["membership-1"],
    membershipIdsByClass: { [classId]: ["membership-1"] },
    ...overrides,
  };
}

describe("POST /api/bookings membership eligibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.queryRaw.mockImplementation(
      async (strings: TemplateStringsArray, id: string) => {
        const sql = strings.join(" ");

        if (sql.includes("FROM `User`")) {
          return [{ id }];
        }

        if (sql.includes("FROM `UserMembership`")) {
          return [
            {
              id,
              status: "active",
              totalSessions: null,
              startDate: new Date("2020-01-01T00:00:00.000Z"),
              endDate: new Date("2031-01-01T00:00:00.000Z"),
            },
          ];
        }

        if (sql.includes("FROM `Schedule`")) {
          return [
            {
              id,
              availableSpots: schedule.availableSpots,
              isActive: schedule.isActive,
            },
          ];
        }

        throw new Error(`Unexpected queryRaw in test: ${sql}`);
      },
    );

    mocks.transaction.mockImplementation(
      async (callback: (tx: any) => unknown) =>
        callback({
          $queryRaw: mocks.queryRaw,
          schedule: {
            findUnique: mocks.findSchedule,
            update: mocks.updateSchedule,
          },
          booking: {
            findFirst: mocks.findExistingBooking,
            findMany: mocks.findMembershipBookings,
            count: mocks.countBookings,
            create: mocks.createBooking,
          },
          userMembership: {
            findMany: mocks.findMemberships,
          },
          notification: {
            create: mocks.createNotification,
          },
          healthResponse: {
            findMany: mocks.findHealthResponses,
          },
        }),
    );

    mocks.getCurrentAppUser.mockResolvedValue({ id: "user-1" });
    mocks.findSchedule.mockResolvedValue(schedule);
    mocks.findExistingBooking.mockResolvedValue(null);
    mocks.findMembershipBookings.mockResolvedValue([]);
    mocks.findMemberships.mockResolvedValue([membership("membership-1")]);
    mocks.countBookings.mockResolvedValue(0);
    mocks.createBooking.mockResolvedValue({ id: "booking-1" });
    mocks.updateSchedule.mockResolvedValue({});
    mocks.createNotification.mockResolvedValue({});
    mocks.resolveEligibility.mockResolvedValue(eligible());
    mocks.findHealthResponses.mockResolvedValue([]);
  });

  it("allows a class included by a restricted membership", async () => {
    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.resolveEligibility).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-1",
      classes: [classRecord],
      memberships: [expect.objectContaining({ id: "membership-1" })],
    }));
    expect(mocks.createBooking).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userMembershipId: "membership-1" }),
    }));
  });

  it("rejects a class outside restricted membership classes", async () => {
    mocks.resolveEligibility.mockResolvedValue(eligible({ allowedClassIds: ["class-boxing"] }));

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("CLASS_NOT_INCLUDED_IN_MEMBERSHIP");
    expect(mocks.createBooking).not.toHaveBeenCalled();
  });

  it("uses the second active membership when it is the one that includes the class", async () => {
    const first = membership("membership-first", "active", JSON.stringify([{ classId: "class-boxing" }]));
    const second = membership("membership-second");
    mocks.findMemberships.mockResolvedValue([first, second]);
    mocks.resolveEligibility.mockResolvedValue(eligible({
      eligibleMembershipIds: [second.id],
      membershipIdsByClass: { [classId]: [second.id] },
    }));

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.createBooking).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userMembershipId: second.id }),
    }));
  });

  it("uses an unrestricted membership rather than an earlier restricted non-matching membership", async () => {
    const restricted = membership("membership-restricted", "active", JSON.stringify([{ classId: "class-boxing" }]));
    const unrestricted = membership("membership-unrestricted", "active", null);
    mocks.findMemberships.mockResolvedValue([restricted, unrestricted]);
    mocks.resolveEligibility.mockResolvedValue(eligible({
      unrestricted: true,
      allowedClassIds: [],
      eligibleMembershipIds: [unrestricted.id],
      membershipIdsByClass: { [classId]: [unrestricted.id] },
    }));

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.createBooking).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userMembershipId: unrestricted.id }),
    }));
  });

  it("uses the membership that covers the class day when the first one ends before it (program levels)", async () => {
    const level1 = { ...membership("membership-level-1"), endDate: new Date("2029-12-20T00:00:00.000Z") };
    const level2 = membership("membership-level-2");
    mocks.findMemberships.mockResolvedValue([level1, level2]);
    mocks.resolveEligibility.mockResolvedValue(eligible({
      eligibleMembershipIds: [level1.id, level2.id],
      membershipIdsByClass: { [classId]: [level1.id, level2.id] },
    }));

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.createBooking).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userMembershipId: level2.id }),
    }));
  });

  it("still uses the earliest-ending membership when both cover the class day", async () => {
    const level1 = { ...membership("membership-level-1"), endDate: new Date("2030-02-01T00:00:00.000Z") };
    const level2 = membership("membership-level-2");
    mocks.findMemberships.mockResolvedValue([level1, level2]);
    mocks.resolveEligibility.mockResolvedValue(eligible({
      eligibleMembershipIds: [level1.id, level2.id],
      membershipIdsByClass: { [classId]: [level1.id, level2.id] },
    }));

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.createBooking).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userMembershipId: level1.id }),
    }));
  });

  it("keeps the outside-period answer when no membership covers the class day", async () => {
    const ended = { ...membership("membership-level-1"), endDate: new Date("2029-12-20T00:00:00.000Z") };
    mocks.findMemberships.mockResolvedValue([ended]);
    mocks.resolveEligibility.mockResolvedValue(eligible({
      eligibleMembershipIds: [ended.id],
      membershipIdsByClass: { [classId]: [ended.id] },
    }));

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("SCHEDULE_OUTSIDE_MEMBERSHIP_PERIOD");
    expect(mocks.createBooking).not.toHaveBeenCalled();
  });

  it("refuses a class whose sessions are used up, and uses another membership that still has them", async () => {
    const limits = JSON.stringify([{ classId, sessions: 2 }, { classId: "class-boxing", sessions: 2 }]);
    const used = { ...membership("membership-used"), classSessionLimits: limits };
    const twoYoga = [
      { status: "confirmed", entitlementUnits: 1, schedule: { class: { id: classId, classTypeId: null, type: "yoga" } } },
      { status: "attended", entitlementUnits: 1, schedule: { class: { id: classId, classTypeId: null, type: "yoga" } } },
    ];
    mocks.findMemberships.mockResolvedValue([used]);
    mocks.resolveEligibility.mockResolvedValue(eligible({
      eligibleMembershipIds: [used.id],
      membershipIdsByClass: { [classId]: [used.id] },
    }));
    mocks.findMembershipBookings.mockResolvedValue(twoYoga);

    let response = await POST(request());
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("CLASS_SESSIONS_EXHAUSTED");
    expect(mocks.createBooking).not.toHaveBeenCalled();

    const other = membership("membership-other");
    mocks.findMemberships.mockResolvedValue([used, other]);
    mocks.resolveEligibility.mockResolvedValue(eligible({
      eligibleMembershipIds: [used.id, other.id],
      membershipIdsByClass: { [classId]: [used.id, other.id] },
    }));
    mocks.findMembershipBookings.mockImplementation(async (args: { where?: { userMembershipId?: string } }) =>
      args?.where?.userMembershipId === used.id ? twoYoga : [],
    );

    response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.createBooking).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userMembershipId: other.id }),
    }));
  });

  it.each(["pending_payment", "expired", "cancelled"])("does not allow a %s membership to grant a booking", async () => {
    mocks.findMemberships.mockResolvedValue([]);
    mocks.resolveEligibility.mockResolvedValue({
      hasEligibleMembership: false,
      unrestricted: false,
      allowedClassIds: [],
      eligibleMembershipIds: [],
      membershipIdsByClass: {},
    });

    const response = await POST(request());

    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("NO_ELIGIBLE_MEMBERSHIP");
    expect(mocks.createBooking).not.toHaveBeenCalled();
  });
});
