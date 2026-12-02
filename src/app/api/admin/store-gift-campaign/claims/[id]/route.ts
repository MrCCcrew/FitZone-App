import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";

export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminFeature("store-campaigns");
  if ("error" in auth) return auth.error;

  const { id } = await params;
  const dbx = db as any;

  // Only cancelled records can be removed: a paid gift is a money / points record and stays.
  const claim = await dbx.storeGiftCampaignClaim.findUnique({ where: { id }, select: { status: true } });
  if (!claim) return NextResponse.json({ error: "السجل غير موجود" }, { status: 404 });
  if (claim.status !== "cancelled") {
    return NextResponse.json({ error: "تقدر تحذف السجل بعد إلغائه بس. الهدية اللي اتصرفت بتفضل في السجل." }, { status: 409 });
  }
  await dbx.storeGiftCampaignClaim.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

export async function PATCH(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminFeature("store-campaigns");
  if ("error" in auth) return auth.error;

  const { id } = await params;
  const dbx = db as any;

  // Only a gift that was not given yet can be cancelled. A paid wallet / points gift is not taken back here.
  const done = await dbx.storeGiftCampaignClaim.updateMany({
    where: { id, status: { in: ["pending", "earned"] } },
    data: { status: "cancelled" },
  });
  if (done.count === 0) {
    return NextResponse.json({ error: "الهدية دي اتصرفت خلاص أو اتلغت قبل كده، فمش هينفع تتلغي من هنا." }, { status: 409 });
  }

  return NextResponse.json({ ok: true });
}
