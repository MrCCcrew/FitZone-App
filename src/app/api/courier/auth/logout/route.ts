import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { COURIER_COOKIE, getCourierFromSession } from "@/lib/courier-session";

export const dynamic = "force-dynamic";

export async function POST() {
  const courier = await getCourierFromSession().catch(() => null);
  if (courier) await db.courier.update({ where: { id: courier.id }, data: { isOnline: false, pushToken: null, pushTokenAt: null } }).catch(() => null);
  const res = NextResponse.json({ ok: true });
  res.cookies.set({ name: COURIER_COOKIE, value: "", path: "/", maxAge: 0 });
  return res;
}
