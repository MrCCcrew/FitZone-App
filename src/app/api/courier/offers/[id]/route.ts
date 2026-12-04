import { NextResponse } from "next/server";
import { getCourierFromSession } from "@/lib/courier-session";
import { CourierActionError, acceptOffer, declineOffer } from "@/lib/store-cycle/courier-dispatch";

export const dynamic = "force-dynamic";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const courier = await getCourierFromSession();
  if (!courier) return NextResponse.json({ error: "SIGNED_OUT" }, { status: 401 });
  const { id } = await context.params;
  const body = (await req.json().catch(() => null)) as { action?: string } | null;
  try {
    if (body?.action === "accept") await acceptOffer(id, courier);
    else if (body?.action === "decline") await declineOffer(id, courier.id);
    else return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof CourierActionError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[COURIER_OFFER]", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "حصل خطأ، جرّب تاني." }, { status: 500 });
  }
}
