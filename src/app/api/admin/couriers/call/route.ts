import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { logAudit } from "@/lib/audit-context";
import { RING_SECONDS, cleanSdp, expireCalls, iceServers } from "@/lib/courier-calls";
import { notifyCourier } from "@/lib/store-cycle/courier-dispatch";

export const dynamic = "force-dynamic";

/** Whoever runs couriers (store-ops-shops) or dispatches orders (orders) can call a courier. */
async function callGuard() {
  const byShops = await requireAdminFeature("store-ops-shops");
  if (!("error" in byShops)) return byShops;
  return requireAdminFeature("orders");
}

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Office side of a voice call to a courier.
 * GET ?ice=1 → servers to connect through · GET ?id= → the call's state and the courier's answer
 * POST {courierId, offerSdp} → ring him (notification on his phone) · PATCH {id, action:"end"} → hang up
 */
export async function GET(req: Request) {
  const guard = await callGuard();
  if ("error" in guard) return guard.error;
  const url = new URL(req.url);
  if (url.searchParams.get("ice")) {
    const ice = await iceServers();
    return NextResponse.json({ iceServers: ice.servers, turn: ice.turn }, { headers: NO_STORE });
  }
  const id = url.searchParams.get("id") ?? "";
  await expireCalls();
  const call = await db.courierCall.findUnique({ where: { id }, select: { id: true, status: true, answerSdp: true, endedBy: true, answeredAt: true } });
  if (!call) return NextResponse.json({ error: "المكالمة مش موجودة." }, { status: 404, headers: NO_STORE });
  return NextResponse.json({ call: { ...call, answeredAt: call.answeredAt?.toISOString() ?? null } }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  const guard = await callGuard();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { courierId?: unknown; offerSdp?: unknown } | null;
  const courierId = typeof body?.courierId === "string" ? body.courierId : "";
  const offerSdp = cleanSdp(body?.offerSdp);
  if (!courierId || !offerSdp) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });

  const courier = await db.courier.findUnique({ where: { id: courierId }, select: { id: true, name: true, status: true } });
  if (!courier) return NextResponse.json({ error: "المندوب مش موجود." }, { status: 404, headers: NO_STORE });
  if (courier.status !== "active") return NextResponse.json({ error: "المندوب مش مفعّل." }, { status: 400, headers: NO_STORE });

  await expireCalls();
  const busy = await db.courierCall.findFirst({ where: { courierId, status: { in: ["ringing", "active"] } }, select: { id: true } });
  if (busy) return NextResponse.json({ error: "المندوب في مكالمة دلوقتي." }, { status: 409, headers: NO_STORE });

  const adminName = (guard.session.user.name || "الإدارة").slice(0, 120);
  const call = await db.courierCall.create({
    data: { courierId, adminUserId: guard.session.user.id, adminName, offerSdp },
    select: { id: true },
  });
  await notifyCourier(courierId, "📞 مكالمة من الإدارة", `${adminName} بيتصل بيك — افتح التطبيق ورد`, { type: "call", callId: call.id }, { channelId: "calls", ttlSeconds: RING_SECONDS });
  void logAudit({ action: "call_courier", targetType: "Courier", targetId: courierId, details: { callId: call.id } }).catch(() => null);
  return NextResponse.json({ id: call.id, ringSeconds: RING_SECONDS }, { headers: NO_STORE });
}

export async function PATCH(req: Request) {
  const guard = await callGuard();
  if ("error" in guard) return guard.error;
  const body = (await req.json().catch(() => null)) as { id?: unknown; action?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id || body?.action !== "end") return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
  await db.courierCall.updateMany({
    where: { id, status: { in: ["ringing", "active"] } },
    data: { status: "ended", endedBy: "admin", endedAt: new Date() },
  });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
