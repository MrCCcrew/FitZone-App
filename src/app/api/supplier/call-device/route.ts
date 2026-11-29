import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSupplierPortal } from "@/lib/store-cycle/supplier-session";

/** Registers this shop device for call-style pushes when a new order arrives. */
export async function POST(req: Request) {
  const guard = await requireSupplierPortal();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | null;
  if (!body?.endpoint || !body.keys?.p256dh || !body.keys?.auth || body.endpoint.length > 512) {
    return NextResponse.json({ error: "Invalid subscription data" }, { status: 400 });
  }
  const userId = guard.ctx.userId;
  await db.pushSubscription.upsert({
    where: { endpoint: body.endpoint },
    update: { p256dh: body.keys.p256dh, auth: body.keys.auth, userId },
    create: { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth, userId },
  });
  return NextResponse.json({ ok: true });
}
