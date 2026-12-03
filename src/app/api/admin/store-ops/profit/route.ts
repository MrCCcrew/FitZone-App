import { NextResponse } from "next/server";
import { requireAdminFeature } from "@/lib/admin-guard";
import { buildProfitReport } from "@/lib/store-cycle/profit";
import { parseDateEnd, parseDateStart } from "@/lib/accounting-report-service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = await requireAdminFeature("store-ops-finance");
  if ("error" in guard) return guard.error;
  const params = new URL(req.url).searchParams;
  // Cairo calendar days, whatever the server's own time zone is.
  const todayYmd = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const toYmd = (params.get("to") ?? todayYmd).slice(0, 10);
  const fromYmd = (params.get("from") ?? new Date(Date.parse(`${toYmd}T00:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10)).slice(0, 10);
  const from = parseDateStart(fromYmd);
  const toNext = parseDateEnd(toYmd);
  if (!from || !toNext) return NextResponse.json({ error: "الفترة غير صالحة" }, { status: 400 });
  const to = new Date(toNext.getTime() - 1);
  return NextResponse.json(await buildProfitReport(from, to));
}
