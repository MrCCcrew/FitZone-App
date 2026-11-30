import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { buildProfitReport } from "@/lib/store-cycle/profit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = await requireAdminFeature("store-ops-finance");
  if ("error" in guard) return guard.error;
  const params = new URL(req.url).searchParams;
  const to = params.get("to") ? new Date(String(params.get("to"))) : new Date();
  const from = params.get("from") ? new Date(String(params.get("from"))) : new Date(to.getTime() - 30 * 86400000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return NextResponse.json({ error: "الفترة غير صالحة" }, { status: 400 });
  from.setHours(0, 0, 0, 0);
  to.setHours(23, 59, 59, 999);
  return NextResponse.json(await buildProfitReport(from, to));
}
