import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCourierFromSession } from "@/lib/courier-session";
import { cleanSdp, currentCallFor, iceServers } from "@/lib/courier-calls";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Courier side of a call from the office.
 * GET → his ringing/active call with the office's connection data (and ?ice=1 → servers to connect through)
 * POST {id, action:"answer", answerSdp} | {id, action:"decline"} | {id, action:"end"}
 */
export async function GET(req: Request) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401, headers: NO_STORE });
  if (new URL(req.url).searchParams.get("ice")) {
    const ice = await iceServers();
    return NextResponse.json({ iceServers: ice.servers }, { headers: NO_STORE });
  }
  const current = await currentCallFor(courier.id);
  if (!current) return NextResponse.json({ call: null }, { headers: NO_STORE });
  const full = await db.courierCall.findUnique({ where: { id: current.id }, select: { offerSdp: true } });
  return NextResponse.json(
    { call: { id: current.id, status: current.status, from: current.adminName, offerSdp: current.status === "ringing" ? full?.offerSdp ?? null : null } },
    { headers: NO_STORE },
  );
}

export async function POST(req: Request) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401, headers: NO_STORE });
  const body = (await req.json().catch(() => null)) as { id?: unknown; action?: unknown; answerSdp?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  const now = new Date();
  if (!id) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });

  if (body?.action === "answer") {
    const answerSdp = cleanSdp(body.answerSdp);
    if (!answerSdp) return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
    const r = await db.courierCall.updateMany({
      where: { id, courierId: courier.id, status: "ringing" },
      data: { status: "active", answerSdp, answeredAt: now },
    });
    if (r.count === 0) return NextResponse.json({ error: "المكالمة خلصت." }, { status: 409, headers: NO_STORE });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  if (body?.action === "decline" || body?.action === "end") {
    await db.courierCall.updateMany({
      where: { id, courierId: courier.id, status: { in: ["ringing", "active"] } },
      data: { status: body.action === "decline" ? "declined" : "ended", endedBy: "courier", endedAt: now },
    });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  return NextResponse.json({ error: "طلب غير صالح" }, { status: 400, headers: NO_STORE });
}
