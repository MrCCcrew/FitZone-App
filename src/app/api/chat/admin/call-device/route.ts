import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";

/** Registers this staff device for call-style pushes when a customer asks for a staff member. */
export async function POST(req: Request) {
  const guard = await requireAdminFeature("chat");
  if ("error" in guard) return guard.error;
  const userId = (guard.session.user as { id?: string }).id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  } | null;
  if (!body?.endpoint || !body.keys?.p256dh || !body.keys?.auth || body.endpoint.length > 512) {
    return NextResponse.json({ error: "Invalid subscription data" }, { status: 400 });
  }

  await db.pushSubscription.upsert({
    where: { endpoint: body.endpoint },
    update: { p256dh: body.keys.p256dh, auth: body.keys.auth, userId },
    create: { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth, userId },
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const guard = await requireAdminFeature("chat");
  if ("error" in guard) return guard.error;
  const userId = (guard.session.user as { id?: string }).id;
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (!body?.endpoint) return NextResponse.json({ error: "Missing endpoint" }, { status: 400 });
  await db.pushSubscription.deleteMany({ where: { endpoint: body.endpoint, userId } }).catch(() => null);
  return NextResponse.json({ ok: true });
}
