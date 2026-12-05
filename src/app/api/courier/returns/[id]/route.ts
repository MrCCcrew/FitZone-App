import { NextResponse } from "next/server";
import { getCourierFromSession } from "@/lib/courier-session";
import { ReturnError, courierCollectedReturn, courierReturnProblem } from "@/lib/store-cycle/returns";
import { applySensitiveRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** The courier collected a return from the customer, or reports a problem collecting it. */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401 });
  const { id } = await context.params;
  const body = (await req.json().catch(() => null)) as { action?: string; reason?: string } | null;
  try {
    if (body?.action === "collected") {
      await courierCollectedReturn(id, courier);
      return NextResponse.json({ ok: true });
    }
    if (body?.action === "problem") {
      const limit = await applySensitiveRateLimit(`courier-return-problem:${courier.id}`, 20, 60 * 60 * 1000);
      if (!limit.ok) return NextResponse.json({ error: "بلاغات كتير. كلّم الإدارة." }, { status: 429 });
      await courierReturnProblem(id, courier, String(body.reason ?? ""));
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  } catch (error) {
    if (error instanceof ReturnError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[COURIER_RETURN]", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "حصل خطأ، جرّب تاني." }, { status: 500 });
  }
}
