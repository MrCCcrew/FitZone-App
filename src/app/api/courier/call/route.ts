import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCourierFromSession } from "@/lib/courier-session";
import { CALLABLE_ORDER_STATUSES, CUSTOMER_RING_SECONDS, RING_SECONDS, cleanSdp, currentCallFor, expireCalls, iceServers } from "@/lib/courier-calls";
import { sendOnePush } from "@/lib/push";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Courier side of a voice call, both ways.
 * GET → his ringing/active call (with the office's connection data when the office is calling him)
 * GET ?ice=1 → servers to connect through · GET ?id= → one of his calls (state + the office's answer)
 * POST {action:"start", offerSdp} → he calls the office from the app (rings on the store dashboard)
 * POST {action:"start", offerSdp, orderId} → he calls the customer of one of his open orders (rings on the
 *   website for her, with a notification); she must have an account on the order
 * POST {id, action:"answer", answerSdp} | {id, action:"decline"} | {id, action:"end"}
 */
export async function GET(req: Request) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401, headers: NO_STORE });
  const url = new URL(req.url);
  if (url.searchParams.get("ice")) {
    const ice = await iceServers();
    return NextResponse.json({ iceServers: ice.servers }, { headers: NO_STORE });
  }
  const id = url.searchParams.get("id");
  if (id) {
    await expireCalls();
    const own = await db.courierCall.findFirst({
      where: { id, courierId: courier.id },
      select: { id: true, status: true, direction: true, answerSdp: true, endedBy: true, adminName: true },
    });
    if (!own) return NextResponse.json({ call: null }, { headers: NO_STORE });
    return NextResponse.json(
      {
        call: {
          id: own.id,
          status: own.status,
          direction: own.direction,
          by: own.adminName,
          endedBy: own.endedBy,
          // The other side's answer, only for a call he started.
          answerSdp: own.direction === "to_office" || own.direction === "to_customer" ? own.answerSdp : null,
        },
      },
      { headers: NO_STORE },
    );
  }
  const current = await currentCallFor(courier.id);
  if (!current) return NextResponse.json({ call: null }, { headers: NO_STORE });
  const incoming = current.direction === "to_courier";
  const full = incoming && current.status === "ringing" ? await db.courierCall.findUnique({ where: { id: current.id }, select: { offerSdp: true } }) : null;
  return NextResponse.json(
    { call: { id: current.id, status: current.status, direction: current.direction, from: current.adminName, offerSdp: full?.offerSdp ?? null } },
    { headers: NO_STORE },
  );
}

export async function POST(req: Request) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401, headers: NO_STORE });
  const body = (await req.json().catch(() => null)) as { id?: unknown; action?: unknown; answerSdp?: unknown; offerSdp?: unknown; orderId?: unknown } | null;
  const now = new Date();

  if (body?.action === "start") {
    const offerSdp = cleanSdp(body.offerSdp);
    if (!offerSdp) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
    await expireCalls();
    const busy = await db.courierCall.findFirst({ where: { courierId: courier.id, status: { in: ["ringing", "active"] } }, select: { id: true } });
    if (busy) return NextResponse.json({ error: "BUSY" }, { status: 409, headers: NO_STORE });
    const orderId = typeof body.orderId === "string" ? body.orderId.slice(0, 191) : "";
    if (orderId) {
      const me = await db.courier.findUnique({ where: { id: courier.id }, select: { name: true, deliveryCompanyId: true } });
      const order = me?.deliveryCompanyId
        ? await db.order.findFirst({
            where: { id: orderId, deliveryCompanyId: me.deliveryCompanyId, status: { in: CALLABLE_ORDER_STATUSES } },
            select: { id: true, userId: true },
          })
        : null;
      if (!order) return NextResponse.json({ error: "NOT_YOUR_ORDER" }, { status: 404, headers: NO_STORE });
      if (!order.userId) return NextResponse.json({ error: "NO_ACCOUNT" }, { status: 400, headers: NO_STORE });
      const herBusy = await db.courierCall.findFirst({ where: { customerUserId: order.userId, status: { in: ["ringing", "active"] } }, select: { id: true } });
      if (herBusy) return NextResponse.json({ error: "CUSTOMER_BUSY" }, { status: 409, headers: NO_STORE });
      const call = await db.courierCall.create({
        data: { courierId: courier.id, direction: "to_customer", offerSdp, orderId: order.id, customerUserId: order.userId },
        select: { id: true },
      });
      // Ring her phone too: she may not have the site open.
      void (async () => {
        const subs = await db.pushSubscription.findMany({ where: { userId: order.userId! }, select: { id: true, endpoint: true, p256dh: true, auth: true } });
        for (const s of subs) {
          const r = await sendOnePush(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            { title: "📞 مندوب التوصيل بيتصل بيكي", body: `${me?.name ?? "المندوب"} وصل بطلبك — افتحي الموقع وردي`, url: "/?courierCall=1", kind: "courier_call", sessionId: call.id },
            { ttlSeconds: CUSTOMER_RING_SECONDS, urgency: "high" },
          );
          if (r.expired) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => null);
        }
      })().catch(() => null);
      return NextResponse.json({ id: call.id, ringSeconds: CUSTOMER_RING_SECONDS }, { headers: NO_STORE });
    }
    const call = await db.courierCall.create({
      data: { courierId: courier.id, direction: "to_office", offerSdp },
      select: { id: true },
    });
    return NextResponse.json({ id: call.id, ringSeconds: RING_SECONDS }, { headers: NO_STORE });
  }

  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });

  if (body?.action === "answer") {
    const answerSdp = cleanSdp(body.answerSdp);
    if (!answerSdp) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
    const r = await db.courierCall.updateMany({
      where: { id, courierId: courier.id, status: "ringing", direction: "to_courier" },
      data: { status: "active", answerSdp, answeredAt: now },
    });
    if (r.count === 0) return NextResponse.json({ error: "المكالمة خلصت." }, { status: 409, headers: NO_STORE });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  if (body?.action === "decline" || body?.action === "end") {
    await db.courierCall.updateMany({
      where: { id, courierId: courier.id, status: { in: ["ringing", "active"] } },
      // Hanging up his own call before the office answered is "ended", not "declined".
      data: { status: body.action === "decline" ? "declined" : "ended", endedBy: "courier", endedAt: now },
    });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
}
