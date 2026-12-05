import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { DEFAULT_PARTNER_CATEGORIES } from "@/lib/partner-categories";

/** Category names only (nothing private): used by the partners page and every admin screen that shows a partner. */
export async function GET() {
  try {
    const rows = await db.partnerCategory.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { key: true, nameAr: true, nameEn: true, isActive: true, sortOrder: true },
    });
    return NextResponse.json(rows.length ? rows : DEFAULT_PARTNER_CATEGORIES);
  } catch {
    return NextResponse.json(DEFAULT_PARTNER_CATEGORIES);
  }
}
