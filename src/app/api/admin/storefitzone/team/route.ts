import { NextResponse } from "next/server";
import bcryptjs from "bcryptjs";
import { db } from "@/lib/db";
import { normalizeAdminPermissions, type AdminFeature } from "@/lib/admin-permissions";
import { storeViewer } from "@/lib/storefitzone/access";
import { STORE_FEATURES } from "@/lib/storefitzone/features";

/**
 * Store team: the people who work from /storefitzone and their store permissions.
 *
 * Rules
 * - Only someone with "store-team" (the admin always has it) can use this.
 * - A store manager can only give the store permissions he has himself, and only the site admin
 *   (or whoever manages staff in the admin settings) can give "store-team" itself.
 * - Accounts made here are staff accounts whose admin permissions are store ones only.
 * - Editing someone only touches his store permissions; anything else he has stays as it is.
 * - A store manager can only touch store-only accounts (not the admin, a shop login, another store manager,
 *   or anyone who also works in the admin); the site admin can edit anyone here except himself.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STORE = STORE_FEATURES as string[];

const parse = (value: string | null) => {
  try {
    const v = value ? JSON.parse(value) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

type Viewer = NonNullable<Awaited<ReturnType<typeof storeViewer>>>;

/** Which store permissions this viewer is allowed to hand out. */
function grantable(v: Viewer): string[] {
  return STORE.filter((f) => (f === "store-team" ? v.isSuper : v.allowed.includes(f as AdminFeature)));
}

const SELECT = { id: true, name: true, email: true, phone: true, role: true, jobTitle: true, isActive: true, adminAccess: true, adminPermissions: true, createdAt: true } as const;
type Row = { id: string; name: string | null; email: string | null; phone: string | null; role: string; jobTitle: string | null; isActive: boolean; adminAccess: boolean; adminPermissions: string | null; createdAt: Date };

function effective(u: Row) {
  return normalizeAdminPermissions(u.role, parse(u.adminPermissions)) as string[];
}

/** Can this viewer edit this person? */
function editable(v: Viewer, u: Row) {
  if (u.role === "admin" || u.role === "supplier") return false;
  if (u.id === v.id) return false; // nobody edits his own access
  if (v.isSuper) return true;
  // A store manager only manages store-only accounts: someone who also works in the admin (gym, accounts…)
  // is managed from the admin settings, so a store manager can never take over a wider account.
  const perms = effective(u);
  return !perms.includes("store-team") && perms.every((p) => STORE.includes(p) || p === "approvals");
}

function serialize(v: Viewer, u: Row) {
  const perms = effective(u);
  return {
    id: u.id,
    name: u.name ?? "",
    email: u.email ?? "",
    phone: u.phone,
    role: u.role,
    jobTitle: u.jobTitle,
    isActive: u.isActive,
    storePermissions: u.role === "admin" ? STORE : perms.filter((p) => STORE.includes(p)),
    otherAccess: u.role === "admin" ? false : perms.some((p) => !STORE.includes(p) && p !== "approvals"),
    isAdmin: u.role === "admin",
    isMe: u.id === v.id,
    canEdit: editable(v, u),
    createdAt: u.createdAt.toISOString(),
  };
}

async function guard() {
  const v = await storeViewer();
  if (!v) return { error: NextResponse.json({ error: "غير مسموح" }, { status: 403 }) };
  if (!v.can("store-team")) return { error: NextResponse.json({ error: "محتاج صلاحية إدارة فريق المتجر" }, { status: 403 }) };
  return { v };
}

export async function GET() {
  const g = await guard();
  if ("error" in g) return g.error;
  const { v } = g;

  const users = (await db.user.findMany({
    where: { role: { notIn: ["member", "supplier"] }, OR: [{ adminAccess: true }, { role: { in: ["admin", "staff"] } }] },
    select: SELECT,
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
  })) as Row[];

  // Only people who can open the store dashboard.
  const team = users.filter((u) => u.role === "admin" || effective(u).some((p) => STORE.includes(p)));
  return NextResponse.json({ team: team.map((u) => serialize(v, u)), grantable: grantable(v), isSuper: v.isSuper });
}

function cleanPerms(v: Viewer, value: unknown) {
  const allowed = grantable(v);
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.filter((x): x is string => typeof x === "string" && allowed.includes(x))));
}

export async function POST(req: Request) {
  const g = await guard();
  if ("error" in g) return g.error;
  const { v } = g;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const name = String(body.name ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const phone = String(body.phone ?? "").trim();
  const jobTitle = String(body.jobTitle ?? "").trim();
  const perms = cleanPerms(v, body.permissions);

  if (!name || !email || !password) return NextResponse.json({ error: "الاسم والإيميل وكلمة المرور مطلوبين" }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "الإيميل مش صحيح" }, { status: 400 });
  if (password.length < 8) return NextResponse.json({ error: "كلمة المرور لازم تبقى 8 حروف على الأقل" }, { status: 400 });
  if (perms.length === 0) return NextResponse.json({ error: "اختار صلاحية واحدة على الأقل" }, { status: 400 });

  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) return NextResponse.json({ error: "الإيميل ده مستخدم قبل كده" }, { status: 409 });

  const created = (await db.user.create({
    data: {
      name,
      email,
      password: await bcryptjs.hash(password, 10),
      role: "staff",
      jobTitle: jobTitle || "فريق المتجر",
      phone: phone || null,
      adminAccess: true,
      isActive: true,
      adminPermissions: JSON.stringify(perms),
      emailVerified: new Date(),
    },
    select: SELECT,
  })) as Row;

  return NextResponse.json({ ok: true, member: serialize(v, created) });
}

export async function PATCH(req: Request) {
  const g = await guard();
  if ("error" in g) return g.error;
  const { v } = g;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = String(body.id ?? "").trim();
  if (!id) return NextResponse.json({ error: "المستخدم مش محدد" }, { status: 400 });

  const user = (await db.user.findUnique({ where: { id }, select: SELECT })) as Row | null;
  if (!user) return NextResponse.json({ error: "المستخدم مش موجود" }, { status: 404 });
  if (!editable(v, user)) return NextResponse.json({ error: "مش مسموح لك تعدّل المستخدم ده" }, { status: 403 });

  const data: Record<string, unknown> = {};
  if (body.name != null) {
    const name = String(body.name).trim();
    if (!name) return NextResponse.json({ error: "الاسم مطلوب" }, { status: 400 });
    data.name = name;
  }
  if (body.phone !== undefined) data.phone = String(body.phone ?? "").trim() || null;
  if (body.jobTitle !== undefined) data.jobTitle = String(body.jobTitle ?? "").trim() || null;
  if (body.isActive != null) data.isActive = Boolean(body.isActive);
  if (body.password) {
    const password = String(body.password);
    if (password.length < 8) return NextResponse.json({ error: "كلمة المرور لازم تبقى 8 حروف على الأقل" }, { status: 400 });
    data.password = await bcryptjs.hash(password, 10);
  }

  if (body.permissions !== undefined) {
    const allowed = grantable(v);
    const wanted = cleanPerms(v, body.permissions);
    // Keep everything outside the store, and any store permission this viewer can't hand out.
    const current = effective(user);
    const kept = current.filter((p) => !allowed.includes(p));
    const next = Array.from(new Set([...kept, ...wanted]));
    if (!next.some((p) => STORE.includes(p))) {
      return NextResponse.json({ error: "اختار صلاحية واحدة على الأقل، أو وقّف الحساب بدل كده" }, { status: 400 });
    }
    data.adminPermissions = JSON.stringify(next);
    data.adminAccess = true;
  }

  const updated = (await db.user.update({ where: { id }, data, select: SELECT })) as Row;
  return NextResponse.json({ ok: true, member: serialize(v, updated) });
}
