import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/app-session";
import { db } from "@/lib/db";
import { PROGRAM_PAID_STATUSES } from "@/lib/program-levels";

export const dynamic = "force-dynamic";

/** Highest paid level per program for the signed-in customer: { levels: { "<program>": 2 } }. */
export async function GET() {
  const noStore = { "Cache-Control": "no-store" };
  const user = await getCurrentAppUser();
  if (!user?.id) return NextResponse.json({ levels: {} }, { status: 401, headers: noStore });

  const rows = await db.userMembership.findMany({
    where: {
      userId: user.id,
      status: { in: [...PROGRAM_PAID_STATUSES] },
      membership: { programKey: { not: null } },
    },
    select: { membership: { select: { programKey: true, programLevelTo: true } } },
  });
  const levels: Record<string, number> = {};
  for (const row of rows) {
    const key = row.membership.programKey;
    if (!key) continue;
    levels[key] = Math.max(levels[key] ?? 0, row.membership.programLevelTo ?? 0);
  }
  return NextResponse.json({ levels }, { headers: noStore });
}
