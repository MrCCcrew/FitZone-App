import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCourierFromSession } from "@/lib/courier-session";
import { RING_SECONDS, cleanSdp, currentCallFor, expireCalls, iceServers } from "@/lib/courier-calls";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Courier side of a voice call, both ways.
 * GET → his ringing/active call (with the office's connection data when the office is calling him)
 * GET ?ice=1 → servers to connect through · GET ?id= → one of his calls (state + the office's answer)
 * POST {action:"start", offerSdp} → he calls the office from the app (rings on the store dashboard)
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
          // The office's answer, only for a call he started.
          answerSdp: own.direction === "to_office" ? own.answerSdp : null,
        },
      },
      { headers: NO_STORE },
    );
  }
  const current = await currentCallFor(courier.id);
  if (!current) return NextResponse.json({ call: null }, { headers: NO_STORE });
  const incoming = current.direction !== "to_office";
  const full = incoming && current.status === "ringing" ? await db.courierCall.findUnique({ where: { id: current.id }, select: { offerSdp: true } }) : null;
  return NextResponse.json(
    { call: { id: current.id, status: current.status, direction: current.direction, from: current.adminName, offerSdp: full?.offerSdp ?? null } },
    { headers: NO_STORE },
  );
}

export async function POST(req: Request) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401, headers: NO_STORE });
  const body = (await req.json().catch(() => null)) as { id?: unknown; action?: unknown; answerSdp?: unknown; offerSdp?: unknown } | null;
  const now = new Date();

  if (body?.action === "start") {
    const offerSdp = cleanSdp(body.offerSdp);
    if (!offerSdp) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
    await expireCalls();
    const busy = await db.courierCall.findFirst({ where: { courierId: courier.id, status: { in: ["ringing", "active"] } }, select: { id: true } });
    if (busy) return NextResponse.json({ error: "BUSY" }, { status: 409, headers: NO_STORE });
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
