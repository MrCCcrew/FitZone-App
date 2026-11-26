/* R15Z-Y FIX2: isolated R13 test database guard. */
if (process.env.FITZONE_R19_GATE_INTEGRATION === "1") {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("R19_GATE_DATABASE_URL_REQUIRED");
  const u = new URL(raw);

  if (
    process.env.APP_ENV !== "test" ||
    process.env.NODE_ENV !== "test" ||
    process.env.TEST_DATABASE_URL !== raw ||
    u.protocol !== "mysql:" ||
    u.hostname !== "127.0.0.1" ||
    u.port !== "13306" ||
    decodeURIComponent(u.username) !== "fitzone_r19_gate_user" ||
    u.pathname !== "/fitzone_r19_gate_test" ||
    process.env.FITZONE_R13_ISOLATED_INTEGRATION === "1"
  ) {
    throw new Error("R19_GATE_DATABASE_IDENTITY_REJECTED");
  }
}
if (process.env.FITZONE_R13_ISOLATED_INTEGRATION === "1") {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("R15ZY_DATABASE_URL_REQUIRED");
  const u = new URL(raw);
  if (
    process.env.APP_ENV !== "test" ||
    process.env.NODE_ENV !== "test" ||
    u.protocol !== "mysql:" ||
    u.hostname !== "127.0.0.1" ||
    u.port !== "3306" ||
    decodeURIComponent(u.username) !== "fitzone_r13_user" ||
    u.pathname !== "/fitzone_final_release_r13_test" ||
    (process.env.TEST_DATABASE_URL !== undefined &&
      process.env.TEST_DATABASE_URL !== raw)
  ) throw new Error("R15ZY_R13_DATABASE_IDENTITY_REJECTED");
}

import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

import type {
  PrismaClient,
  User,
} from "@prisma/client";

let db: PrismaClient;
let actor: User;

const stamp =
  `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const monthKey = "2097-06";

let employeeId = "";
let positionId = "";
let positionTermId = "";
let policyId = "";

function date(day: number) {
  return new Date(
    Date.UTC(2097, 5, day),
  );
}

function actorInput() {
  return {
    userId: actor.id,
    name: actor.name,
    email: actor.email,
    role: actor.role,
  };
}

async function attendance(
  day: number,
  minutes: number,
  status:
    | "present"
    | "substitute"
    | "absent",
  sequence: string,
) {
  return db.coachClassAttendance.create({
    data: {
      scheduleId: null,
      classId: null,

      sourceClassIdSnapshot:
        `C07-PAYROLL-${stamp}`,

      occurrenceKey:
        `C07-PAYROLL-${stamp}-${sequence}`,

      scheduleDate:
        date(day),

      scheduleTime:
        "10:00",

      classNameSnapshot:
        "C07 Payroll Test",

      classTypeKeySnapshot:
        "test",

      classTypeNameSnapshot:
        "Test",

      durationMinutesSnapshot:
        minutes,

      scheduledTrainerId:
        null,

      scheduledTrainerNameSnapshot:
        "Head Coach",

      scheduledEmployeeId:
        employeeId,

      scheduledEmployeeCodeSnapshot:
        `HEAD-${stamp}`,

      scheduledEmployeeNameSnapshot:
        "Head Coach Payroll Test",

      actualTrainerId:
        null,

      actualTrainerNameSnapshot:
        status === "absent"
          ? null
          : "Head Coach",

      /*
       * Deliberately keep actualEmployeeId even on absent
       * to prove status filtering remains defensive.
       */
      actualEmployeeId:
        employeeId,

      actualEmployeeCodeSnapshot:
        status === "absent"
          ? null
          : `HEAD-${stamp}`,

      actualEmployeeNameSnapshot:
        status === "absent"
          ? null
          : "Head Coach Payroll Test",

      status,
    },
  });
}

beforeAll(async () => {
  const mod =
    await import("@/lib/db");

  db =
    mod.db as PrismaClient;

  const current =
    await db.$queryRawUnsafe<
      Array<{ db: string }>
    >("SELECT DATABASE() AS db");

  if (
    current[0]?.db !== (process.env.FITZONE_R19_GATE_INTEGRATION === "1" ? "fitzone_r19_gate_test" : process.env.FITZONE_R13_ISOLATED_INTEGRATION === "1" ? "fitzone_final_release_r13_test" : "fitzone_test")
  ) {
    throw new Error(
      "REFUSING_NON_TEST_DB",
    );
  }

  const existingHead = await db.position.findUnique({
    where: { code: "HEAD_COACH_OWNER" },
    select: { id: true },
  });
  if (existingHead) {
    throw new Error("R15ZAK_EXISTING_HEAD_POSITION_COLLISION");
  }

  const existingPayroll = await db.payrollRun.count({
    where: { monthKey },
  });
  if (existingPayroll !== 0) {
    throw new Error("R15ZAK_EXISTING_PAYROLL_RUN_COLLISION");
  }

  actor = await db.user.create({
      data: {
        email:
          `c07-payroll-${stamp}@example.test`,

        name:
          "C07 Payroll Actor",

        role:
          "super_admin",
      },
    });

  const position = await db.position.create({
    data: {
      code: "HEAD_COACH_OWNER",
      name: `Head Coach Payroll Test ${stamp}`,
      nameEn: "Head Coach / Owner",
      isActive: true,
    },
  });

  positionId =
    position.id;

  const employee =
    await db.employeeProfile.create({
      data: {
        employeeCode:
          `HEAD-PAYROLL-${stamp}`,

        name:
          "Head Coach Payroll Test",

        positionId,

        hireDate:
          new Date(
            "2097-06-01T00:00:00.000Z",
          ),

        employmentEndDate:
          new Date(
            "2097-06-30T00:00:00.000Z",
          ),

        employmentStatus:
          "active",

        payrollEnabled:
          true,
      },
    });

  employeeId =
    employee.id;

  await db.employeePayrollEligibilityTerm.create({
    data: {
      employeeId,

      effectiveFrom:
        new Date(
          "2097-06-01T00:00:00.000Z",
        ),

      effectiveTo:
        new Date(
          "2097-06-30T00:00:00.000Z",
        ),

      enabled:
        true,

      createdById:
        actor.id,
    },
  });

  const positionTerm =
    await db.employeePositionTerm.create({
      data: {
        employeeId,
        positionId,

        effectiveFrom:
          new Date(
            "2097-06-01T00:00:00.000Z",
          ),

        effectiveTo:
          new Date(
            "2097-06-30T00:00:00.000Z",
          ),

        createdById:
          actor.id,
      },
    });

  positionTermId =
    positionTerm.id;

  const policy =
    await db.positionPayrollPolicy.create({
      data: {
        positionId,

        effectiveFrom:
          new Date(
            "2097-06-01T00:00:00.000Z",
          ),

        effectiveTo:
          new Date(
            "2097-06-30T00:00:00.000Z",
          ),

        fixedSalaryMinor:
          250000,

        traineeClassCommissionBps:
          2500,

        privateSessionCommissionBps:
          6000,

        coachMembershipCommissionBps:
          4000,

        headCoachMonthlyBaseMinutes:
          1920,

        headCoachWeeklyMinMinutes:
          300,

        headCoachWeeklyCapMinutes:
          480,

        currency:
          "EGP",

        isActive:
          true,

        createdById:
          actor.id,

        notes:
          `C07-PAYROLL-${stamp}`,
      },
    });

  policyId =
    policy.id;

  /*
   * P1 = 4h => missing 1h
   * P2 = 5h => missing 0
   * P3 = 9h => credited 8h, missing 0
   * P4 = 4h => missing 1h
   */
  await attendance(
    2,
    240,
    "present",
    "p1",
  );

  await attendance(
    9,
    300,
    "present",
    "p2",
  );

  await attendance(
    16,
    540,
    "substitute",
    "p3",
  );

  await attendance(
    23,
    240,
    "present",
    "p4",
  );

  await attendance(
    24,
    300,
    "absent",
    "absent",
  );
});

afterAll(async () => {
  if (!db) return;

  const run =
    await db.payrollRun.findUnique({
      where: {
        monthKey,
      },
      select: {
        id: true,
      },
    });

  if (run) {
    const employees =
      await db.payrollRunEmployee.findMany({
        where: {
          payrollRunId:
            run.id,
        },
        select: {
          id: true,
        },
      });

    await db.payrollRunItem.deleteMany({
      where: {
        payrollRunEmployeeId: {
          in: employees.map(
            (x) => x.id,
          ),
        },
      },
    });

    await db.payrollRunEmployee.deleteMany({
      where: {
        payrollRunId:
          run.id,
      },
    });

    await db.auditLog.deleteMany({
      where: {
        targetType: "PayrollRun",
        targetId: run.id,
        actorName: "C07 Payroll Actor",
        action: "payroll_run_calculate",
      },
    });

    await db.payrollRun.delete({
      where: {
        id:
          run.id,
      },
    });
  }

  await db.coachClassAttendance.deleteMany({
    where: {
      occurrenceKey: {
        startsWith:
          `C07-PAYROLL-${stamp}-`,
      },
      scheduledEmployeeId: employeeId || "__R15ZAA_NO_EMPLOYEE__",
    },
  });

  if (employeeId) {
    await db.employeePositionTerm.deleteMany({
      where: {
        employeeId,
      },
    });

    await db.employeePayrollEligibilityTerm.deleteMany({
      where: {
        employeeId,
      },
    });

    await db.employeeProfile.deleteMany({
      where: {
        id:
          employeeId,
      },
    });
  }

  if (policyId) {
    await db.positionPayrollPolicy.deleteMany({
      where: {
        id:
          policyId,
      },
    });
  }

  if (actor?.id) {
    await db.auditLog.deleteMany({
      where: { actorUserId: actor.id },
    });
  }

  await db.user.deleteMany({
    where: {
      id:
        actor?.id,
    },
  });

  if (positionId) {
    await db.position.deleteMany({
      where: {
        id: positionId,
        code: "HEAD_COACH_OWNER",
      },
    });
  }
});

describe(
  "C07 Head Coach deduction in Payroll",
  () => {
    it(
      "uses the same C10 policy and salary and persists the deduction snapshot",
      async () => {
        const {
          calculatePayrollRun,
        } =
          await import(
            "@/lib/employees/payroll-run-service"
          );

        const run =
          await calculatePayrollRun(
            monthKey,
            actorInput(),
          );

        const row =
          run.employees.find(
            (x) =>
              x.employeeId ===
              employeeId,
          );

        expect(row?.status).toBe(
          "calculated",
        );

        expect(
          row?.salarySourceSnapshot,
        ).toBe(
          "position_payroll_policy",
        );

        expect(
          row?.positionTermIdSnapshot,
        ).toBe(
          positionTermId,
        );

        expect(
          row?.positionPayrollPolicyIdSnapshot,
        ).toBe(
          policyId,
        );

        expect(
          row?.fixedSalaryMinor,
        ).toBe(
          250000,
        );

        /*
         * Missing:
         * 60 + 0 + 0 + 60 = 120 min.
         *
         * 250000 * 120 / 1920
         * = 15625 minor.
         */
        expect(
          row?.headCoachHoursDeductionMinor,
        ).toBe(
          15625,
        );

        expect(
          row?.totalDeductionsMinor,
        ).toBe(
          15625,
        );

        expect(
          row?.netPayMinor,
        ).toBe(
          234375,
        );

        const item =
          row?.items.find(
            (x) =>
              x.sourceType ===
              "head_coach_hours_deduction",
          );

        expect(item).toBeDefined();

        expect(
          item?.sourceId,
        ).toBe(
          policyId,
        );

        expect(
          item?.direction,
        ).toBe(
          "deduction",
        );

        expect(
          item?.amountMinor,
        ).toBe(
          15625,
        );

        const metadata =
          JSON.parse(
            item?.metadataSnapshot ??
              "{}",
          );

        expect(
          metadata.positionPayrollPolicyId,
        ).toBe(
          policyId,
        );

        expect(
          metadata.fixedSalaryMinor,
        ).toBe(
          250000,
        );

        expect(
          metadata.monthlyBaseMinutes,
        ).toBe(
          1920,
        );

        expect(
          metadata.weeklyMinimumMinutes,
        ).toBe(
          300,
        );

        expect(
          metadata.weeklyCapMinutes,
        ).toBe(
          480,
        );

        expect(
          metadata.totalMissingMinutes,
        ).toBe(
          120,
        );

        expect(
          metadata.periods,
        ).toHaveLength(
          4,
        );

        expect(
          metadata.periods[2]
            .actualMinutes,
        ).toBe(
          540,
        );

        expect(
          metadata.periods[2]
            .creditedMinutes,
        ).toBe(
          480,
        );

        expect(
          metadata.periods[2]
            .missingMinutes,
        ).toBe(
          0,
        );

        expect(
          metadata.periods[3]
            .actualMinutes,
        ).toBe(
          240,
        );
      },
    );
  },
);
