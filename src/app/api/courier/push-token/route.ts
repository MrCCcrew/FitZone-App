import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCourierFromSession } from "@/lib/courier-session";

export const dynamic = "force-dynamic";

/** The Android app reports its Firebase token so new orders can ring the phone. */
export async function POST(req: Request) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!/^[A-Za-z0-9_:\-.]{20,4096}$/.test(token)) return NextResponse.json({ error: "bad token" }, { status: 400 });
  // One phone per token: a token moved to another courier's sign-in leaves the old one.
  await db.courier.updateMany({ where: { pushToken: token, id: { not: courier.id } }, data: { pushToken: null, pushTokenAt: null } });
  await db.courier.update({ where: { id: courier.id }, data: { pushToken: token, pushTokenAt: new Date() } });
  return NextResponse.json({ ok: true });
}
