import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import { getClientIp } from "@/lib/rate-limit";
import { buildDeviceSignals, recordUserDevice } from "@/lib/device-guard";

/** The signed-in account is being used on this device: remember it (one device = one customer account). */
export async function POST(req: Request) {
  const session = await getCurrentAppUser({ allowUnverifiedPhone: true });
  if (!session) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const body = (await req.json().catch(() => ({}))) as { deviceId?: unknown; hardware?: unknown };
  const signals = buildDeviceSignals({ deviceId: body.deviceId, hardware: body.hardware, ip: getClientIp(req) });
  await recordUserDevice(session.id, signals);
  return NextResponse.json({ ok: true, userId: session.id }, { headers: { "Cache-Control": "no-store" } });
}
