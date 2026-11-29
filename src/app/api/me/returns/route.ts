import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import { applySensitiveRateLimit } from "@/lib/rate-limit";
import { RETURN_REASONS, ReturnError, createReturnRequest } from "@/lib/store-cycle/returns";

export const dynamic = "force-dynamic";

/** A customer asks to return pieces of a delivered order. */
export async function POST(req: Request) {
  const user = await getCurrentAppUser();
  if (!user) return NextResponse.json({ error: "سجّلي دخولك الأول" }, { status: 401 });
  const limit = await applySensitiveRateLimit(`return-request:${user.id}`, 6, 60 * 60 * 1000);
  if (!limit.ok) return NextResponse.json({ error: "طلبات كتير، جرّبي بعد شوية" }, { status: 429 });

  const body = (await req.json().catch(() => null)) as { orderId?: string; reason?: string; note?: string; items?: Array<{ orderItemId: string; quantity: number }> } | null;
  const reason = String(body?.reason ?? "");
  if (!(RETURN_REASONS as readonly string[]).includes(reason)) return NextResponse.json({ error: "اختاري سبب الإرجاع" }, { status: 400 });
  try {
    const row = await createReturnRequest({
      orderId: String(body?.orderId ?? ""),
      userId: user.id,
      items: Array.isArray(body?.items) ? body!.items : [],
      reason,
      note: body?.note,
    });
    return NextResponse.json({ ok: true, id: row.id, number: row.number, status: row.status });
  } catch (error) {
    if (error instanceof ReturnError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[ME_RETURNS]", error);
    return NextResponse.json({ error: "تعذر إرسال طلب الإرجاع" }, { status: 500 });
  }
}
