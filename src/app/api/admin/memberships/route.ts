import { parseCustomTiers } from "@/lib/custom-plan-terms";
import { normalizeProgramKey, programRange } from "@/lib/program-levels";
import { HOME_FEATURED_FULL_MESSAGE, hasHomeFeaturedSlot } from "@/lib/home-featured";
import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit-context";
import { clearPublicApiCache } from "@/lib/public-cache";
import { deleteMembershipAndLinkedClientData } from "@/lib/admin-linked-cleanup";

async function checkAdmin() {
  const guard = await requireAdminFeature("memberships");
  return "error" in guard ? guard.error : null;
}

const cycleFromDays = (d: number) =>
  d <= 31
    ? "monthly"
    : d <= 100
      ? "quarterly"
      : d <= 200
        ? "semi_annual"
        : "annual";
const labelToDays = (l: string) =>
  l === "monthly"
    ? 30
    : l === "quarterly"
      ? 90
      : l === "semi_annual"
        ? 180
        : 365;

async function normalizeMembershipClassSessions(kind: unknown, value: unknown) {
  if (!Array.isArray(value)) return [];

  if (kind !== "package") {
    return value;
  }

  const normalized: Array<{
    classTypeId: string;
    classType: string;
    sessions: number;
  }> = [];

  for (const raw of value) {
    if (!raw || typeof raw !== "object") {
      throw new Error("INVALID_PACKAGE_CLASS_SESSION");
    }

    const entry = raw as Record<string, unknown>;
    const classTypeId =
      typeof entry.classTypeId === "string" ? entry.classTypeId.trim() : "";

    const classType =
      typeof entry.classType === "string" ? entry.classType.trim() : "";

    const sessions = Number(entry.sessions);

    if (!Number.isInteger(sessions) || sessions <= 0) {
      throw new Error("INVALID_PACKAGE_SESSIONS");
    }

    /*
     * Existing legacy package rows may come back from the admin unchanged
     * without classTypeId. Preserve them rather than silently rewriting them.
     * Any newly selected package type must use stable classTypeId.
     */
    if (!classTypeId) {
      const legacyClassId =
        typeof entry.classId === "string" ? entry.classId.trim() : "";

      if (!legacyClassId && !classType) {
        throw new Error("PACKAGE_CLASS_TYPE_REQUIRED");
      }

      normalized.push({
        classTypeId: "",
        classType: classType || legacyClassId,
        sessions,
      });

      continue;
    }

    const stableType = await db.classType.findUnique({
      where: { id: classTypeId },
      select: { id: true, nameAr: true },
    });

    if (!stableType) {
      throw new Error("PACKAGE_CLASS_TYPE_NOT_FOUND");
    }

    normalized.push({
      classTypeId: stableType.id,
      classType: classType || stableType.nameAr,
      sessions,
    });
  }

  return normalized;
}

export async function GET(req: Request) {
  const err = await checkAdmin();
  if (err) return err;

  const { searchParams } = new URL(req.url);
  const kind = searchParams.get("kind") || undefined;

  const rows = await db.membership.findMany({
    where: kind ? { kind } : undefined,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { goals: { select: { goalId: true } } },
  });

  const plans = await Promise.all(
    rows.map(async (m) => {
      const membersCount = await db.userMembership.count({
        where: { membershipId: m.id, status: "active" },
      });
      return {
        id: m.id,
        name: m.name,
        nameEn: m.nameEn ?? "",
        kind: m.kind,
        price: m.price,
        priceBefore: m.priceBefore ?? null,
        priceAfter: m.priceAfter ?? null,
        image: m.image ?? null,
        sortOrder: m.sortOrder ?? 0,
        duration: m.duration,
        cycle: m.cycle ?? cycleFromDays(m.duration),
        sessionsCount: m.sessionsCount ?? null,
        classSessions: (() => {
          try {
            return m.classSessions ? JSON.parse(m.classSessions) : [];
          } catch {
            return [];
          }
        })(),
        productRewards: (() => {
          try {
            return m.productRewards ? JSON.parse(m.productRewards) : [];
          } catch {
            return [];
          }
        })(),
        features: (() => {
          try {
            return JSON.parse(m.features);
          } catch {
            return [];
          }
        })(),
        featuresEn: (() => {
          try {
            return m.featuresEn ? JSON.parse(m.featuresEn) : [];
          } catch {
            return [];
          }
        })(),
        gift: m.gift ?? null,
        giftEn: m.giftEn ?? null,
        subtitle: m.subtitle ?? null,
        isFeatured: m.isFeatured ?? false,
        coachMembershipEnabled: m.coachMembershipEnabled === true,
        active: m.isActive,
        membersCount,
        goalIds: m.goals.map((goal) => goal.goalId),
        minMonths: (m as any).minMonths ?? null,
        maxMonths: (m as any).maxMonths ?? null,
        discountPct: (m as any).discountPct ?? null,
      customTiers: parseCustomTiers(m.customTiers ?? null),
      priceMode: m.priceMode === "birth_year" ? "birth_year" : "fixed",
      birthYearDivisor: m.birthYearDivisor ?? null,
      programKey: m.programKey ?? null,
      programLevelFrom: m.programLevelFrom ?? null,
      programLevelTo: m.programLevelTo ?? null,
      programHidden: m.programHidden === true,
      showOnHome: m.showOnHome === true,
      };
    }),
  );

  return NextResponse.json(plans);
}

export async function POST(req: Request) {
  const err = await checkAdmin();
  if (err) return err;
  try {
    const body = await req.json();
    const {
      name,
      nameEn,
      price,
      priceBefore,
      priceAfter,
      duration,
      durationDays,
      features,
      featuresEn,
      kind,
      cycle,
      sessionsCount,
      classSessions,
      productRewards,
      goalIds,
      image,
      sortOrder,
      gift,
      giftEn,
      subtitle,
      isFeatured,
      coachMembershipEnabled,
      minMonths,
      maxMonths,
      discountPct,
      customTiers,
      priceMode,
      birthYearDivisor,
      programKey,
      programLevelFrom,
      programLevelTo,
    } = body;
    if (!name || price == null)
      return NextResponse.json({ error: "بيانات ناقصة" }, { status: 400 });

    const days =
      typeof durationDays === "number"
        ? durationDays
        : typeof duration === "number"
          ? duration
          : typeof duration === "string"
            ? labelToDays(duration)
            : 30;

    const goals = Array.isArray(goalIds)
      ? goalIds.filter((id) => typeof id === "string" && id.trim())
      : [];

    const m = await db.membership.create({
      data: {
        name,
        nameEn: nameEn == null ? "" : String(nameEn),
        kind: typeof kind === "string" ? kind : "subscription",
        price: Number(price),
        priceBefore:
          priceBefore == null || priceBefore === ""
            ? null
            : Number(priceBefore),
        priceAfter:
          priceAfter == null || priceAfter === "" ? null : Number(priceAfter),
        image: image == null || image === "" ? null : String(image),
        sortOrder:
          typeof sortOrder === "number"
            ? sortOrder
            : Number(sortOrder ?? 0) || 0,
        duration: Math.max(1, Number(days)),
        cycle:
          typeof cycle === "string"
            ? cycle
            : typeof duration === "string"
              ? duration
              : null,
        sessionsCount: sessionsCount == null ? null : Number(sessionsCount),
        classSessions: JSON.stringify(
          await normalizeMembershipClassSessions(kind, classSessions),
        ),
        productRewards: JSON.stringify(productRewards ?? []),
        features: JSON.stringify(features ?? []),
        featuresEn: JSON.stringify(featuresEn ?? []),
        gift: gift == null || gift === "" ? null : String(gift),
        giftEn: giftEn == null || giftEn === "" ? null : String(giftEn),
        subtitle: subtitle == null || subtitle === "" ? null : String(subtitle),
        isFeatured: isFeatured === true,
        coachMembershipEnabled: coachMembershipEnabled === true,
        isActive: true,
        ...(minMonths != null ? { minMonths: Number(minMonths) } : {}),
        ...(maxMonths != null ? { maxMonths: Number(maxMonths) } : {}),
        ...(discountPct != null ? { discountPct: Number(discountPct) } : {}),
        ...customPlanExtrasData({ customTiers, priceMode, birthYearDivisor }),
        ...programLevelData({ programKey, programLevelFrom, programLevelTo }),
        goals: goals.length
          ? {
              createMany: {
                data: goals.map((goalId) => ({ goalId })),
              },
            }
          : undefined,
      },
    });

    void logAudit({
      action: "create",
      targetType: "membership",
      targetId: m.id,
      details: { name: m.name, price: m.price },
    });
    clearPublicApiCache();
    return NextResponse.json({
      id: m.id,
      name: m.name,
      nameEn: m.nameEn ?? "",
      kind: m.kind,
      price: m.price,
      priceBefore: m.priceBefore ?? null,
      priceAfter: m.priceAfter ?? null,
      image: m.image ?? null,
      sortOrder: m.sortOrder ?? 0,
      duration: m.duration,
      cycle: m.cycle ?? cycleFromDays(m.duration),
      sessionsCount: m.sessionsCount ?? null,
      classSessions: classSessions ?? [],
      productRewards: productRewards ?? [],
      features: features ?? [],
      featuresEn: featuresEn ?? [],
      gift: m.gift ?? null,
      giftEn: m.giftEn ?? null,
      isFeatured: m.isFeatured ?? false,
      active: true,
      membersCount: 0,
      goalIds: goals,
      minMonths: (m as any).minMonths ?? null,
      maxMonths: (m as any).maxMonths ?? null,
      discountPct: (m as any).discountPct ?? null,
      customTiers: parseCustomTiers(m.customTiers ?? null),
      priceMode: m.priceMode === "birth_year" ? "birth_year" : "fixed",
      birthYearDivisor: m.birthYearDivisor ?? null,
      programKey: m.programKey ?? null,
      programLevelFrom: m.programLevelFrom ?? null,
      programLevelTo: m.programLevelTo ?? null,
      programHidden: m.programHidden === true,
      showOnHome: m.showOnHome === true,
    });
  } catch (error) {
    console.error("[ADMIN_MEMBERSHIPS_POST]", error);
    return NextResponse.json({ error: "تعذر حفظ الاشتراك." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const err = await checkAdmin();
  if (err) return err;
  try {
    const body = await req.json();
    const {
      id,
      name,
      nameEn,
      price,
      priceBefore,
      priceAfter,
      duration,
      durationDays,
      features,
      featuresEn,
      active,
      kind,
      cycle,
      sessionsCount,
      classSessions,
      productRewards,
      goalIds,
      image,
      sortOrder,
      gift,
      giftEn,
      subtitle,
      isFeatured,
      coachMembershipEnabled,
      minMonths,
      maxMonths,
      discountPct,
      customTiers,
      priceMode,
      birthYearDivisor,
      programKey,
      programLevelFrom,
      programLevelTo,
    } = body;
    if (!id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });

    const data: Record<string, unknown> = {};
    if (name !== undefined) data.name = name;
    if (nameEn !== undefined)
      data.nameEn = nameEn == null ? "" : String(nameEn);
    if (kind !== undefined && typeof kind === "string") data.kind = kind;
    if (price !== undefined) data.price = Number(price);
    if (priceBefore !== undefined)
      data.priceBefore =
        priceBefore == null || priceBefore === "" ? null : Number(priceBefore);
    if (priceAfter !== undefined)
      data.priceAfter =
        priceAfter == null || priceAfter === "" ? null : Number(priceAfter);
    if (image !== undefined)
      data.image = image == null || image === "" ? null : String(image);
    if (sortOrder !== undefined) data.sortOrder = Number(sortOrder) || 0;
    if (durationDays !== undefined)
      data.duration = Math.max(1, Number(durationDays));
    if (duration !== undefined && durationDays === undefined) {
      data.duration =
        typeof duration === "number"
          ? Math.max(1, Number(duration))
          : labelToDays(String(duration));
    }
    if (cycle !== undefined) data.cycle = cycle ? String(cycle) : null;
    if (sessionsCount !== undefined)
      data.sessionsCount = sessionsCount == null ? null : Number(sessionsCount);
    if (classSessions !== undefined) {
      const effectiveKind =
        typeof kind === "string"
          ? kind
          : (
              await db.membership.findUnique({
                where: { id },
                select: { kind: true },
              })
            )?.kind;

      data.classSessions = JSON.stringify(
        await normalizeMembershipClassSessions(effectiveKind, classSessions),
      );
    }
    if (productRewards !== undefined)
      data.productRewards = JSON.stringify(productRewards ?? []);
    if (features !== undefined) data.features = JSON.stringify(features ?? []);
    if (featuresEn !== undefined)
      data.featuresEn = JSON.stringify(featuresEn ?? []);
    if (gift !== undefined)
      data.gift = gift == null || gift === "" ? null : String(gift);
    if (giftEn !== undefined)
      data.giftEn = giftEn == null || giftEn === "" ? null : String(giftEn);
    if (subtitle !== undefined)
      data.subtitle =
        subtitle == null || subtitle === "" ? null : String(subtitle);
    if (isFeatured !== undefined) data.isFeatured = isFeatured === true;
    if (coachMembershipEnabled !== undefined) {
      data.coachMembershipEnabled = coachMembershipEnabled === true;
    }
    if (active !== undefined) data.isActive = active;
    if (minMonths !== undefined)
      data.minMonths = minMonths == null ? null : Number(minMonths);
    if (maxMonths !== undefined)
      data.maxMonths = maxMonths == null ? null : Number(maxMonths);
    if (discountPct !== undefined)
      data.discountPct = discountPct == null ? null : Number(discountPct);
    Object.assign(data, customPlanExtrasData({ customTiers, priceMode, birthYearDivisor }));
    Object.assign(data, programLevelData({ programKey, programLevelFrom, programLevelTo }));
    // Home page: at most 3 featured items in total (a program counts once).
    if (body.showOnHome !== undefined) {
      const want = body.showOnHome === true;
      if (want) {
        const cur = await db.membership.findUnique({ where: { id }, select: { showOnHome: true, programKey: true } });
        if (!cur?.showOnHome && !(await hasHomeFeaturedSlot({ membershipIds: [id], programKey: cur?.programKey ?? null }))) {
          return NextResponse.json({ error: HOME_FEATURED_FULL_MESSAGE }, { status: 409 });
        }
      }
      data.showOnHome = want;
    }
    if (body.programHidden !== undefined) data.programHidden = body.programHidden === true;
    if (Array.isArray(goalIds)) {
      data.goals = {
        deleteMany: {},
        createMany: {
          data: goalIds
            .filter(
              (goalId: unknown) => typeof goalId === "string" && goalId.trim(),
            )
            .map((goalId: string) => ({ goalId })),
        },
      };
    }

    const m = await db.membership.update({
      where: { id },
      data,
      include: { goals: { select: { goalId: true } } },
    });
    void logAudit({
      action: "update",
      targetType: "membership",
      targetId: id,
      details: { name: m.name, changes: Object.keys(data) },
    });
    clearPublicApiCache();
    const membersCount = await db.userMembership.count({
      where: { membershipId: id, status: "active" },
    });
    return NextResponse.json({
      id: m.id,
      name: m.name,
      nameEn: m.nameEn ?? "",
      kind: m.kind,
      price: m.price,
      priceBefore: m.priceBefore ?? null,
      priceAfter: m.priceAfter ?? null,
      image: m.image ?? null,
      sortOrder: m.sortOrder ?? 0,
      duration: m.duration,
      cycle: m.cycle ?? cycleFromDays(m.duration),
      sessionsCount: m.sessionsCount ?? null,
      classSessions: (() => {
        try {
          return m.classSessions ? JSON.parse(m.classSessions) : [];
        } catch {
          return [];
        }
      })(),
      productRewards: (() => {
        try {
          return m.productRewards ? JSON.parse(m.productRewards) : [];
        } catch {
          return [];
        }
      })(),
      features: (() => {
        try {
          return JSON.parse(m.features);
        } catch {
          return [];
        }
      })(),
      featuresEn: (() => {
        try {
          return m.featuresEn ? JSON.parse(m.featuresEn) : [];
        } catch {
          return [];
        }
      })(),
      gift: m.gift ?? null,
      giftEn: m.giftEn ?? null,
      isFeatured: m.isFeatured ?? false,
      coachMembershipEnabled: m.coachMembershipEnabled === true,
      active: m.isActive,
      membersCount,
      goalIds: m.goals.map((goal) => goal.goalId),
      minMonths: (m as any).minMonths ?? null,
      maxMonths: (m as any).maxMonths ?? null,
      discountPct: (m as any).discountPct ?? null,
      customTiers: parseCustomTiers(m.customTiers ?? null),
      priceMode: m.priceMode === "birth_year" ? "birth_year" : "fixed",
      birthYearDivisor: m.birthYearDivisor ?? null,
      programKey: m.programKey ?? null,
      programLevelFrom: m.programLevelFrom ?? null,
      programLevelTo: m.programLevelTo ?? null,
      programHidden: m.programHidden === true,
      showOnHome: m.showOnHome === true,
    });
  } catch (error) {
    console.error("[ADMIN_MEMBERSHIPS_PATCH]", error);
    return NextResponse.json({ error: "تعذر حفظ الاشتراك." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const err = await checkAdmin();
  if (err) return err;
  try {
    const { id } = await req.json();
    if (!id) return NextResponse.json({ error: "id مطلوب" }, { status: 400 });
    const m = await db.membership.findUnique({
      where: { id },
      select: { name: true },
    });
    if (!m)
      return NextResponse.json(
        { error: "الاشتراك غير موجود." },
        { status: 404 },
      );
    const cleanup = await db.$transaction((tx) =>
      deleteMembershipAndLinkedClientData(tx, id),
    );
    void logAudit({
      action: "delete",
      targetType: "membership",
      targetId: id,
      details: {
        name: m.name,
        deletedOffers: cleanup.deletedOffers,
        deletedMemberships: cleanup.deletedMemberships,
        deletedBookings: cleanup.deletedBookings,
      },
    });
    clearPublicApiCache();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[ADMIN_MEMBERSHIPS_DELETE]", error);
    return NextResponse.json({ error: "تعذر حذف الاشتراك." }, { status: 500 });
  }
}

/** Fixed month choices and birth-year pricing for custom plans (only fields that were sent). */
function customPlanExtrasData(input: { customTiers?: unknown; priceMode?: unknown; birthYearDivisor?: unknown }) {
  const data: { customTiers?: string | null; priceMode?: string; birthYearDivisor?: number | null } = {};
  if (input.customTiers !== undefined) {
    const tiers = parseCustomTiers(Array.isArray(input.customTiers) ? input.customTiers : null);
    data.customTiers = tiers.length ? JSON.stringify(tiers) : null;
  }
  if (input.priceMode !== undefined) {
    data.priceMode = input.priceMode === "birth_year" ? "birth_year" : "fixed";
  }
  if (input.birthYearDivisor !== undefined) {
    const d = Math.floor(Number(input.birthYearDivisor));
    data.birthYearDivisor = input.birthYearDivisor == null || !Number.isFinite(d) || d < 1 || d > 1000 ? null : d;
  }
  return data;
}

/** Program with ordered levels (only when sent). An empty program name clears it. */
function programLevelData(input: { programKey?: unknown; programLevelFrom?: unknown; programLevelTo?: unknown }) {
  if (input.programKey === undefined && input.programLevelFrom === undefined && input.programLevelTo === undefined) return {};
  const key = normalizeProgramKey(input.programKey);
  const range = key ? programRange({ programKey: key, programLevelFrom: Number(input.programLevelFrom), programLevelTo: Number(input.programLevelTo ?? input.programLevelFrom) }) : null;
  if (!range) return { programKey: null, programLevelFrom: null, programLevelTo: null };
  return { programKey: range.key, programLevelFrom: range.from, programLevelTo: range.to };
}
