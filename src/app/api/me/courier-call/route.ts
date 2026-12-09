import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import { db } from "@/lib/db";
import { CALLABLE_ORDER_STATUSES, cleanSdp, customerCallFor, expireCalls, iceServers } from "@/lib/courier-calls";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Customer side of a call from her order's courier (he calls from his app, she answers on the website).
 * GET → { call, watch } — the ringing/active call, and whether she has an order on its way (the page then
 *   checks often; otherwise rarely) · GET ?ice=1 → servers to connect through (only while a call is open)
 * GET ?id= → one of her calls (state) · POST {id, action:"answer", answerSdp} | {id, action:"decline"|"end"}
 */
export async function GET(req: Request) {
  const user = await getCurrentAppUser();
  if (!user?.id) return NextResponse.json({ call: null, watch: false }, { status: 401, headers: NO_STORE });
  const url = new URL(req.url);

  if (url.searchParams.get("ice")) {
    const open = await customerCallFor(user.id);
    if (!open) return NextResponse.json({ iceServers: [] }, { status: 404, headers: NO_STORE });
    const ice = await iceServers();
    return NextResponse.json({ iceServers: ice.servers }, { headers: NO_STORE });
  }

  const id = url.searchParams.get("id");
  if (id) {
    await expireCalls();
    const own = await db.courierCall.findFirst({
      where: { id, customerUserId: user.id, direction: "to_customer" },
      select: { id: true, status: true, endedBy: true },
    });
    return NextResponse.json({ call: own }, { headers: NO_STORE });
  }

  const [current, onTheWay] = await Promise.all([
    customerCallFor(user.id),
    db.order.findFirst({
      where: { userId: user.id, status: { in: CALLABLE_ORDER_STATUSES }, courierAssignedAt: { not: null } },
      select: { id: true },
    }),
  ]);
  return NextResponse.json(
    {
      watch: Boolean(onTheWay) || Boolean(current),
      call: current
        ? {
            id: current.id,
            status: current.status,
            courierName: current.courier.name,
            photoUrl: current.courier.photoUrl,
            orderRef: current.orderId ? current.orderId.slice(-8).toUpperCase() : null,
            // Her phone needs his connection description only while it rings.
            offerSdp: current.status === "ringing" ? current.offerSdp : null,
          }
        : null,
    },
    { headers: NO_STORE },
  );
}

export async function POST(req: Request) {
  const user = await getCurrentAppUser();
  if (!user?.id) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401, headers: NO_STORE });
  const body = (await req.json().catch(() => null)) as { id?: unknown; action?: unknown; answerSdp?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
  const now = new Date();

  if (body?.action === "answer") {
    const answerSdp = cleanSdp(body.answerSdp);
    if (!answerSdp) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
    await expireCalls();
    const r = await db.courierCall.updateMany({
      where: { id, customerUserId: user.id, direction: "to_customer", status: "ringing" },
      data: { status: "active", answerSdp, answeredAt: now },
    });
    if (r.count === 0) return NextResponse.json({ error: "المكالمة خلصت." }, { status: 409, headers: NO_STORE });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  if (body?.action === "decline" || body?.action === "end") {
    await db.courierCall.updateMany({
      where: { id, customerUserId: user.id, direction: "to_customer", status: { in: ["ringing", "active"] } },
      data: { status: body.action === "decline" ? "declined" : "ended", endedBy: "customer", endedAt: now },
    });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
}
