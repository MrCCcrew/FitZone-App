import { NextResponse } from "next/server";
import { NOT_PLAN_BOX_OFFER } from "@/lib/offer-box/plan-box";
import { getAdminSession } from "@/lib/admin-session";
import { db } from "@/lib/db";
import {
  LaunchBannerError,
  readLaunchBanner,
  saveLaunchBanner,
  syncLaunchBanner,
  validateLaunchBannerInput,
} from "@/lib/launch-banner";

export const dynamic = "force-dynamic";

function respond(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function authorize() {
  const session = await getAdminSession();
  if (!session) return respond({ error: "Unauthorized" }, 401);
  if (session.role !== "admin") return respond({ error: "Forbidden" }, 403);
  return null;
}

const programTitle = (name: string) => name.split(" — ")[0]?.trim() || name;

async function choices() {
  const [offers, memberships, products] = await Promise.all([
    db.offer.findMany({ where: NOT_PLAN_BOX_OFFER, orderBy: { expiresAt: "desc" }, take: 300, select: { id: true, title: true, isActive: true, expiresAt: true } }),
    db.membership.findMany({ where: { kind: { not: "trial" } }, orderBy: [{ sortOrder: "asc" }, { price: "asc" }], select: { id: true, name: true, kind: true, isActive: true, programKey: true, programHidden: true } }),
    db.product.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 500, select: { id: true, name: true, isActive: true, price: true } }),
  ]);
  const programs = new Map<string, { id: string; name: string; isActive: boolean; hidden: boolean }>();
  for (const m of memberships) {
    if (!m.programKey) continue;
    const p = programs.get(m.programKey) ?? { id: m.programKey, name: programTitle(m.name), isActive: false, hidden: m.programHidden };
    p.isActive = p.isActive || m.isActive;
    programs.set(m.programKey, p);
  }
  return {
    offers: offers.map((o) => ({ id: o.id, name: o.title, isActive: o.isActive, expiresAt: o.expiresAt.toISOString() })),
    memberships: memberships.filter((m) => !m.programKey).map((m) => ({ id: m.id, name: m.name, kind: m.kind, isActive: m.isActive })),
    programs: Array.from(programs.values()),
    products: products.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive, price: p.price })),
  };
}

export async function GET() {
  const denied = await authorize();
  if (denied) return denied;
  try {
    await syncLaunchBanner();
    const [config, lists] = await Promise.all([readLaunchBanner(true), choices()]);
    return respond({ config, choices: lists });
  } catch (error) {
    console.error("[LAUNCH_BANNER_GET]", error);
    return respond({ error: "تعذر تحميل البانر" }, 500);
  }
}

export async function PUT(request: Request) {
  const denied = await authorize();
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return respond({ error: "Invalid JSON" }, 400);
  }
  try {
    const input = validateLaunchBannerInput(body);
    if (input.targetType === "offer" && input.targetId && input.enabled && input.launchAt) {
      const offer = await db.offer.findUnique({ where: { id: input.targetId }, select: { expiresAt: true } });
      if (offer && offer.expiresAt.getTime() <= Date.parse(input.launchAt)) {
        return respond({ error: "تاريخ انتهاء العرض قبل وقت الإطلاق — عدّل تاريخ انتهاء العرض الأول" }, 400);
      }
    }
    const config = await saveLaunchBanner(input);
    return respond({ config, choices: await choices() });
  } catch (error) {
    if (error instanceof LaunchBannerError) return respond({ error: error.message }, error.status);
    console.error("[LAUNCH_BANNER_PUT]", error);
    return respond({ error: "تعذر حفظ البانر" }, 500);
  }
}
