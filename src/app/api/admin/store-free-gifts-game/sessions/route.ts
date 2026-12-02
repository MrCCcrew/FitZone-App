import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAdminFeature("store-free-gifts");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get("status") ?? "all";
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1"));
  const limit = 25;

  const dbx = db as any;
  // "confirmed_no_order" / "confirmed_with_order" are filtered here so paging stays right.
  const where =
    statusFilter === "confirmed_no_order" ? { status: "confirmed", storeOrderId: null }
    : statusFilter === "confirmed_with_order" ? { status: "confirmed", storeOrderId: { not: null } }
    : statusFilter !== "all" ? { status: statusFilter } : {};

  const [sessions, total] = await Promise.all([
    dbx.storeFreeGiftsSession.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        user: { select: { id: true, name: true, email: true } },
        storeOrder: { select: { id: true, status: true, total: true, createdAt: true } },
      },
    }),
    dbx.storeFreeGiftsSession.count({ where }),
  ]);

  return NextResponse.json({ sessions, total, page, limit });
}
