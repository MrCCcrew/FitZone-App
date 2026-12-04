import { NextResponse } from "next/server";
import { getCourierFromSession } from "@/lib/courier-session";
import { CourierActionError, markDelivered, markPickedUp, reportProblem } from "@/lib/store-cycle/courier-dispatch";
import { applySensitiveRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401 });
  const { id } = await context.params;
  const body = (await req.json().catch(() => null)) as { action?: string; code?: string; reason?: string } | null;
  try {
    if (body?.action === "picked_up") {
      const result = await markPickedUp(id, courier);
      return NextResponse.json({ ok: true, ...result });
    }
    if (body?.action === "delivered") {
      const limit = await applySensitiveRateLimit(`courier-deliver:${courier.id}`, 20, 10 * 60 * 1000);
      if (!limit.ok) return NextResponse.json({ error: "محاولات كتير. استنى شوية." }, { status: 429 });
      await markDelivered(id, courier, String(body.code ?? ""));
      return NextResponse.json({ ok: true });
    }
    if (body?.action === "problem") {
      await reportProblem(id, courier, String(body.reason ?? ""));
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  } catch (error) {
    if (error instanceof CourierActionError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[COURIER_ORDER]", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "حصل خطأ، جرّب تاني." }, { status: 500 });
  }
}
