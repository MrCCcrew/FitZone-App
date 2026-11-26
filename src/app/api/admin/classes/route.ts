import { selectObsoleteUnbookedScheduleIds } from "@/lib/class-weekly-schedule-cleanup";
import { resolveClassWeeklySchedule } from "@/lib/class-weekly-schedule";
import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { canManageClassTypes } from "@/lib/admin-permissions";
import { db } from "@/lib/db";
import { cairoCalendarDateKey } from "@/lib/fitzone-time";
import { updateClassWithCapacityAdjustment, ClassCapacityError } from "@/lib/class-capacity-adjustment";
import { clearPublicApiCache } from "@/lib/public-cache";
import { resolveOrCreateClassType } from "@/lib/class-type-catalog";
import {
  DAYS_AR,
  ensureRecurringScheduleForClass,
  reconcileFrozenMembershipsForClass,
  reconcileFrozenOfferBoxEntitlementsForClass,
} from "@/lib/schedule-maintenance";

async function checkAdmin() {
  const guard = await requireAdminFeature("classes");
  return "error" in guard ? guard.error : null;
}

async function checkCanAddClasses(userId: string): Promise<boolean> {
  const profile = await db.trainer.findFirst({
    where: { userId },
    select: { canAddClasses: true },
  });
  return profile?.canAddClasses === true;
}

async function getTrainerProfileId(userId: string): Promise<string | null> {
  const t = await db.trainer.findFirst({ where: { userId }, select: { id: true } });
  return t?.id ?? null;
}


async function validateClassTypeSelection(input: {
  classTypeId?: string | null;
  allowCreate: boolean;
  currentClassTypeId?: string | null;
}): Promise<NextResponse | null> {
  const classTypeId = String(input.classTypeId ?? "").trim();

  if (!classTypeId) {
    if (!input.allowCreate) {
      return NextResponse.json(
        {
          error:
            "يجب اختيار نوع كلاس موجود. إنشاء أنواع جديدة متاح للمدير فقط.",
        },
        { status: 403 },
      );
    }

    return null;
  }

  const selected = await db.classType.findUnique({
    where: { id: classTypeId },
    select: {
      id: true,
      isActive: true,
    },
  });

  if (!selected) {
    return NextResponse.json(
      { error: "نوع الكلاس المحدد غير موجود." },
      { status: 404 },
    );
  }

  const keepingCurrent =
    Boolean(input.currentClassTypeId) &&
    input.currentClassTypeId === selected.id;

  if (!selected.isActive && !keepingCurrent) {
    return NextResponse.json(
      {
        error:
          "نوع الكلاس المحدد غير نشط ولا يمكن استخدامه في تعيين جديد.",
      },
      { status: 409 },
    );
  }

  return null;
}

async function upsertTrialConfig(classId: string, trialEnabled: boolean, trialPrice: number) {
  const existing = await db.siteContent.findUnique({ where: { section: "trial_classes_config" } });
  let cfg: Record<string, { trialEnabled: boolean; trialPrice: number }> = {};
  if (existing) {
    try { cfg = JSON.parse(existing.content) as typeof cfg; } catch { /* ignore */ }
  }
  cfg[classId] = { trialEnabled, trialPrice };
  await db.siteContent.upsert({
    where: { section: "trial_classes_config" },
    update: { content: JSON.stringify(cfg) },
    create: { section: "trial_classes_config", content: JSON.stringify(cfg) },
  });
}

function parseTrialConfig(records: Array<{ section: string; content: string }>): Record<string, { trialEnabled: boolean; trialPrice: number }> {
  const record = records.find((r) => r.section === "trial_classes_config");
  if (!record) return {};
  try { return JSON.parse(record.content) as Record<string, { trialEnabled: boolean; trialPrice: number }>; } catch { return {}; }
}

export async function GET() {
  const dateAnchor = new Date(
    `${cairoCalendarDateKey(new Date())}T00:00:00.000Z`,
  );
  const guard = await requireAdminFeature("classes");
  if ("error" in guard) return guard.error;

  let trainerIdFilter: string | undefined;
  let canAddClasses = true;
  if (guard.role === "trainer") {
    const profile = await db.trainer.findFirst({
      where: { userId: guard.session.user.id },
      select: { id: true, canAddClasses: true },
    });
    if (!profile) return NextResponse.json({ classes: [], trainers: [], userRole: "trainer", canAddClasses: false });
    trainerIdFilter = profile.id;
    canAddClasses = profile.canAddClasses;
  }

  const [classes, trainers, trialConfigRecords] = await Promise.all([
    db.class.findMany({
      where: trainerIdFilter ? { trainerId: trainerIdFilter } : undefined,
      include: {
        trainer: true,
        classType: true,
        schedules: {
          where: {
            isActive: true,
            date: { gte: dateAnchor },
          },
          take: 10,
          orderBy: { date: "asc" },
        },
      },
      orderBy: { name: "asc" },
    }),
    db.trainer.findMany({ orderBy: { name: "asc" } }),
    db.siteContent.findMany({ where: { section: "trial_classes_config" } }),
  ]);

  const trialConfig = parseTrialConfig(trialConfigRecords);

  const payload = classes.map((item) => {
    const firstSchedule = item.schedules[0];
    const { day, time } = resolveClassWeeklySchedule(item, firstSchedule);
    const enrolled =
      item.schedules.length > 0
        ? item.maxSpots - Math.min(...item.schedules.map((schedule) => schedule.availableSpots))
        : 0;
    const cfg = trialConfig[item.id];

    return {
      id: item.id,
      name: item.name,
      nameEn: item.nameEn,
      description: item.description ?? "",
      descriptionEn: item.descriptionEn ?? "",
      trainer: item.trainer.name,
      trainerId: item.trainerId,
      day,
      time,
      duration: item.duration,
      capacity: item.maxSpots,
      enrolled: Math.max(0, enrolled),
      category: item.category ?? "",
      categoryEn: item.categoryEn ?? "",
      type: item.type,
      typeEn: item.typeEn ?? "",
      classTypeId: item.classTypeId,
      classTypeKey: item.classType?.key ?? null,
      subType: item.subType ?? "",
      subTypeEn: item.subTypeEn ?? "",
      intensity: item.intensity,
      price: item.price,
      showTrainerName: item.showTrainerName ?? true,
      active: item.isActive,
      trialEnabled: cfg?.trialEnabled ?? false,
      trialPrice: cfg?.trialPrice ?? 50,
    };
  });

  return NextResponse.json({
    classes: payload,
    trainers: trainers.map((trainer) => ({
      id: trainer.id,
      name: trainer.name,
      nameEn: trainer.nameEn,
      specialty: trainer.specialty,
      specialtyEn: trainer.specialtyEn,
    })),
    userRole: guard.role,
    canAddClasses,
    canManageClassTypes: canManageClassTypes(guard.role),
  });
}

export async function POST(request: Request) {
  const guard = await requireAdminFeature("classes");
  if ("error" in guard) return guard.error;

  if (guard.role === "trainer") {
    const allowed = await checkCanAddClasses(guard.session.user.id);
    if (!allowed) return NextResponse.json({ error: "ليس لديك صلاحية إضافة كلاسات جديدة." }, { status: 403 });
  }

  try {
    const body = (await request.json()) as {
      name?: string;
      nameEn?: string;
      description?: string;
      descriptionEn?: string;
      trainerId?: string;
      category?: string;
      categoryEn?: string;
      type?: string;
      typeEn?: string;
      classTypeId?: string;
      subType?: string;
      subTypeEn?: string;
      duration?: number;
      intensity?: string;
      maxSpots?: number;
      price?: number;
      active?: boolean;
      day?: string;
      time?: string;
      showTrainerName?: boolean;
      trialEnabled?: boolean;
      trialPrice?: number;
    };

    const name = body.name?.trim();
    const trainerId = body.trainerId?.trim();
    const type = body.type?.trim();
    const category = body.category?.trim();
    const subType = body.subType?.trim();

    if (!name || !trainerId) {
      return NextResponse.json({ error: "اسم الكلاس والمدربة مطلوبان." }, { status: 400 });
    }

    const maxSpots = Number(body.maxSpots ?? 15);

    const classTypeSelectionError =
      await validateClassTypeSelection({
        classTypeId: body.classTypeId,
        allowCreate: canManageClassTypes(guard.role),
      });

    if (classTypeSelectionError) {
      return classTypeSelectionError;
    }

    const resolvedClassType = await resolveOrCreateClassType({
      classTypeId: body.classTypeId,
      label: type || "strength",
      labelEn: body.typeEn,
    });

    const created = await db.class.create({
      data: {
        name,
        nameEn: body.nameEn?.trim() || null,
        description: body.description?.trim() || null,
        descriptionEn: body.descriptionEn?.trim() || null,
        trainerId,
        category: category || null,
        categoryEn: body.categoryEn?.trim() || null,
        type: resolvedClassType.nameAr,
        typeEn: resolvedClassType.nameEn ?? (body.typeEn?.trim() || null),
        classTypeId: resolvedClassType.id,
        subType: subType || null,
        subTypeEn: body.subTypeEn?.trim() || null,
        duration: Number(body.duration ?? 60),
        intensity: body.intensity ?? "medium",
        maxSpots,
        price: Number(body.price ?? 0),
        showTrainerName: body.showTrainerName ?? true,
        isActive: body.active ?? true,
        weeklyDay: body.day && body.time ? body.day : null,
        weeklyTime: body.day && body.time ? body.time : null,
      },
      include: { trainer: true },
    });

    if (body.day && body.time) {
      await ensureRecurringScheduleForClass({
        classId: created.id,
        dayName: body.day,
        time: body.time,
        maxSpots,
      });

      await reconcileFrozenMembershipsForClass(
        created.id,
      );
    }

    // Persist trial settings in siteContent
    await upsertTrialConfig(created.id, body.trialEnabled === true, Number(body.trialPrice ?? 0));

    clearPublicApiCache();
    return NextResponse.json({
      id: created.id,
      name: created.name,
      nameEn: created.nameEn,
      description: created.description ?? "",
      descriptionEn: created.descriptionEn ?? "",
      trainer: created.trainer.name,
      trainerId: created.trainerId,
      day: body.day ?? "الأحد",
      time: body.time ?? "06:00",
      duration: created.duration,
      capacity: created.maxSpots,
      enrolled: 0,
      category: created.category ?? "",
      categoryEn: created.categoryEn ?? "",
      type: created.type,
      typeEn: created.typeEn ?? "",
      classTypeId: created.classTypeId,
      subType: created.subType ?? "",
      subTypeEn: created.subTypeEn ?? "",
      intensity: created.intensity,
      price: created.price,
      showTrainerName: created.showTrainerName ?? true,
      active: created.isActive,
      trialEnabled: body.trialEnabled === true,
      trialPrice: Number(body.trialPrice ?? 0),
    });
  } catch {
    return NextResponse.json({ error: "تعذر حفظ الكلاس الآن." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const guard = await requireAdminFeature("classes");
  if ("error" in guard) return guard.error;

  let ownTrainerId: string | null = null;
  if (guard.role === "trainer") {
    const profile = await db.trainer.findFirst({
      where: { userId: guard.session.user.id },
      select: { id: true, canAddClasses: true },
    });
    if (!profile?.canAddClasses) {
      return NextResponse.json({ error: "ليس لديك صلاحية تعديل الكلاسات." }, { status: 403 });
    }
    ownTrainerId = profile.id;
  }

  try {
    const body = (await request.json()) as {
      id?: string;
      active?: boolean;
      name?: string;
      nameEn?: string;
      description?: string;
      descriptionEn?: string;
      trainerId?: string;
      category?: string;
      categoryEn?: string;
      type?: string;
      typeEn?: string;
      classTypeId?: string;
      subType?: string;
      subTypeEn?: string;
      intensity?: string;
      maxSpots?: number;
      duration?: number;
      price?: number;
      day?: string;
      time?: string;
      showTrainerName?: boolean;
      trialEnabled?: boolean;
      trialPrice?: number;
    };

    if (!body.id) {
      return NextResponse.json({ error: "معرّف الكلاس مطلوب." }, { status: 400 });
    }

    const currentClass = await db.class.findUnique({
      where: { id: body.id },
      select: {
        trainerId: true,
        classTypeId: true,
      },
    });

    if (!currentClass) {
      return NextResponse.json(
        { error: "الكلاس غير موجود." },
        { status: 404 },
      );
    }

    // Trainers can only edit their own classes.
    if (
      ownTrainerId &&
      currentClass.trainerId !== ownTrainerId
    ) {
      return NextResponse.json(
        { error: "لا يمكنك تعديل كلاس لا يخصك." },
        { status: 403 },
      );
    }

    if (
      body.maxSpots !== undefined &&
      (!Number.isSafeInteger(Number(body.maxSpots)) ||
        Number(body.maxSpots) < 1 ||
        Number(body.maxSpots) > 1000)
    ) {
      return NextResponse.json(
        { error: "سعة الكلاس يجب أن تكون عددًا صحيحًا من 1 إلى 1000." },
        { status: 400 },
      );
    }

    const data: Record<string, unknown> = {};
    if (body.active !== undefined) data.isActive = Boolean(body.active);
    if (body.name !== undefined) data.name = body.name.trim();
    if (body.nameEn !== undefined) data.nameEn = body.nameEn.trim() || null;
    if (body.description !== undefined) data.description = body.description?.trim() || null;
    if (body.descriptionEn !== undefined) data.descriptionEn = body.descriptionEn?.trim() || null;
    if (body.trainerId !== undefined && !ownTrainerId) data.trainerId = body.trainerId;
    if (body.category !== undefined) data.category = body.category?.trim() || null;
    if (body.categoryEn !== undefined) data.categoryEn = body.categoryEn?.trim() || null;
    if (body.type !== undefined || body.classTypeId !== undefined) {
      const classTypeSelectionError =
        await validateClassTypeSelection({
          classTypeId: body.classTypeId,
          allowCreate: canManageClassTypes(guard.role),
          currentClassTypeId: currentClass.classTypeId,
        });

      if (classTypeSelectionError) {
        return classTypeSelectionError;
      }

      const resolvedClassType = await resolveOrCreateClassType({
        classTypeId: body.classTypeId,
        label: body.type?.trim() || "strength",
        labelEn: body.typeEn,
      });

      data.classTypeId = resolvedClassType.id;
      data.type = resolvedClassType.nameAr;
      data.typeEn = resolvedClassType.nameEn ?? (body.typeEn?.trim() || null);
    } else if (body.typeEn !== undefined) {
      data.typeEn = body.typeEn?.trim() || null;
    }
    if (body.subType !== undefined) data.subType = body.subType?.trim() || null;
    if (body.subTypeEn !== undefined) data.subTypeEn = body.subTypeEn?.trim() || null;
    if (body.intensity !== undefined) data.intensity = body.intensity;
    if (body.maxSpots !== undefined) data.maxSpots = Number(body.maxSpots);
    if (body.duration !== undefined) data.duration = Number(body.duration);
    if (body.price !== undefined) data.price = Number(body.price);
    if (body.showTrainerName !== undefined) data.showTrainerName = Boolean(body.showTrainerName);

    if (Object.keys(data).length > 0) {
      if (body.maxSpots !== undefined) {
        await updateClassWithCapacityAdjustment({
          classId: body.id,
          maxSpots: Number(body.maxSpots),
          data,
        });
      } else {
        await db.class.update({ where: { id: body.id }, data });
      }
    }

    // Persist trial settings when provided
    if (body.trialEnabled !== undefined || body.trialPrice !== undefined) {
      const existing = await db.siteContent.findUnique({ where: { section: "trial_classes_config" } });
      let cfg: Record<string, { trialEnabled: boolean; trialPrice: number }> = {};
      if (existing) { try { cfg = JSON.parse(existing.content) as typeof cfg; } catch { /* ignore */ } }
      const prev = cfg[body.id] ?? { trialEnabled: false, trialPrice: 0 };
      cfg[body.id] = {
        trialEnabled: body.trialEnabled ?? prev.trialEnabled,
        trialPrice: body.trialPrice !== undefined ? Number(body.trialPrice) : prev.trialPrice,
      };
      await db.siteContent.upsert({
        where: { section: "trial_classes_config" },
        update: { content: JSON.stringify(cfg) },
        create: { section: "trial_classes_config", content: JSON.stringify(cfg) },
      });
    }

    if (body.day && body.time) {
      const current = await db.class.findUnique({
        where: { id: body.id },
        select: {
          id: true,
          maxSpots: true,
        },
      });

      if (current) {
        /*
         * Schedule.date is a Cairo calendar-date anchor stored at UTC midnight.
         * Delete only future/current unbooked generated inventory.
         *
         * Booked rows are preserved as immutable operational history.
         */
        const cairoParts = new Intl.DateTimeFormat(
          "en-CA",
          {
            timeZone: "Africa/Cairo",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          },
        )
          .formatToParts(new Date())
          .reduce<Record<string, string>>(
            (acc, part) => {
              if (
                part.type === "year" ||
                part.type === "month" ||
                part.type === "day"
              ) {
                acc[part.type] = part.value;
              }
              return acc;
            },
            {},
          );

        const cairoTodayAnchor = new Date(
          `${cairoParts.year}-${cairoParts.month}-${cairoParts.day}T00:00:00.000Z`,
        );

        // Snapshot only unbooked rows that are obsolete under the new
        // weekly definition. Never mark new-pattern or booked rows for deletion.
        const priorUnbooked = await db.schedule.findMany({
          where: {
            classId: body.id,
            date: { gte: cairoTodayAnchor },
            bookings: { none: {} },
          },
          select: {
            id: true,
            date: true,
            time: true,
          },
        });

        const obsoleteScheduleIds =
          selectObsoleteUnbookedScheduleIds(
            priorUnbooked,
            body.day,
            body.time,
          );

        /*
         * Idempotent recurring generation.
         *
         * The shared service:
         * - locks per class
         * - re-reads inventory under the lock
         * - never recreates an existing logical
         *   classId + date + time occurrence
         * - preserves booked historical/future rows
         */
        await ensureRecurringScheduleForClass({
          classId: body.id,
          dayName: body.day,
          time: body.time,
          maxSpots: current.maxSpots,
        });

        // Generation has succeeded. Remove only previously captured obsolete
        // IDs, rechecking that they remain unbooked at deletion time.
        if (obsoleteScheduleIds.length > 0) {
          await db.schedule.deleteMany({
            where: {
              id: { in: obsoleteScheduleIds },
              classId: body.id,
              bookings: { none: {} },
            },
          });
        }

        await db.class.update({
          where: { id: body.id },
          data: {
            weeklyDay: body.day,
            weeklyTime: body.time,
          },
        });

        /*
         * Reconcile even when zero schedules were created.
         * This also heals memberships left temporarily under-entitled.
         */
        const reconciliation = await reconcileFrozenMembershipsForClass(
          body.id,
        );

        if (reconciliation.failures > 0) {
          throw new Error(
            "CLASS_SCHEDULE_RECONCILIATION_INCOMPLETE",
          );
        }

        const offerBoxReconciliation =
          await reconcileFrozenOfferBoxEntitlementsForClass(body.id);

        if (offerBoxReconciliation.failures > 0) {
          throw new Error(
            "CLASS_SCHEDULE_OFFER_BOX_RECONCILIATION_INCOMPLETE",
          );
        }
      }
    }

    clearPublicApiCache();
    return NextResponse.json({ success: true });
  } catch (error) {
    // Earlier PATCH operations may already have committed independently.
    // Never leave a stale public cache after a partial failure.
    clearPublicApiCache();

    if (error instanceof ClassCapacityError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json({ error: "تعذر تحديث الكلاس الآن." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const error = await checkAdmin();
  if (error) return error;

  try {
    const body = (await request.json()) as { id?: string };
    if (!body.id) {
      return NextResponse.json({ error: "معرّف الكلاس مطلوب." }, { status: 400 });
    }

    await db.class.delete({ where: { id: body.id } });
    clearPublicApiCache();
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "تعذر حذف الكلاس الآن." }, { status: 500 });
  }
}

// Bulk transfer all classes from one trainer to another
export async function PUT(request: Request) {
  const error = await checkAdmin();
  if (error) return error;

  try {
    const body = (await request.json()) as {
      fromTrainerId?: string;
      toTrainerId?: string;
      toTrainerIds?: string[];
      classIds?: string[];
      mode?: "all" | "selected";
    };
    const toTrainerIds = body.toTrainerIds ?? (body.toTrainerId ? [body.toTrainerId] : []);

    if (!body.fromTrainerId || toTrainerIds.length === 0) {
      return NextResponse.json({ error: "fromTrainerId و toTrainerIds مطلوبان." }, { status: 400 });
    }
    if (toTrainerIds.includes(body.fromTrainerId)) {
      return NextResponse.json({ error: "المدربة المصدر والهدف نفسها." }, { status: 400 });
    }

    // Verify all trainers exist
    const allTrainerIds = [body.fromTrainerId, ...toTrainerIds];
    const trainers = await db.trainer.findMany({
      where: { id: { in: allTrainerIds } },
      select: { id: true },
    });

    if (trainers.length !== allTrainerIds.length) {
      return NextResponse.json({ error: "مدربة أو أكثر غير موجودة." }, { status: 404 });
    }

    // Get classes to transfer
    const whereCondition: { trainerId: string; id?: { in: string[] } } = {
      trainerId: body.fromTrainerId,
    };

    if (body.mode === "selected" && body.classIds && Array.isArray(body.classIds)) {
      whereCondition.id = { in: body.classIds };
    }

    const classesToTransfer = await db.class.findMany({
      where: whereCondition,
      select: { id: true },
    });

    if (classesToTransfer.length === 0) {
      return NextResponse.json({ error: "لا توجد كلاسات للنقل." }, { status: 404 });
    }

    // Transfer classes
    let totalTransferred = 0;
    const distribution: Record<string, number> = {};

    if (toTrainerIds.length === 1) {
      // Simple transfer to one trainer
      const result = await db.class.updateMany({
        where: whereCondition,
        data: { trainerId: toTrainerIds[0] },
      });
      totalTransferred = result.count;
      distribution[toTrainerIds[0]] = result.count;
    } else {
      // Distribute classes evenly across multiple trainers
      const classIds = classesToTransfer.map((c) => c.id);
      const classesPerTrainer = Math.ceil(classIds.length / toTrainerIds.length);

      for (let i = 0; i < toTrainerIds.length; i++) {
        const start = i * classesPerTrainer;
        const end = Math.min(start + classesPerTrainer, classIds.length);
        const batch = classIds.slice(start, end);

        if (batch.length > 0) {
          const result = await db.class.updateMany({
            where: { id: { in: batch } },
            data: { trainerId: toTrainerIds[i] },
          });
          totalTransferred += result.count;
          distribution[toTrainerIds[i]] = result.count;
        }
      }
    }

    clearPublicApiCache();
    return NextResponse.json({
      success: true,
      transferred: totalTransferred,
      distribution,
    });
  } catch (err) {
    console.error("[TRANSFER_CLASSES]", err);
    return NextResponse.json({ error: "تعذر نقل الكلاسات الآن." }, { status: 500 });
  }
}
