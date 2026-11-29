import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { serializeMessages } from "@/lib/chatbot";

// The newest conversations are enough for the list; a conversation opened from a call
// (?include=<id>) is always added even when it is older.
const LIST_LIMIT = 150;

export async function GET(request: Request) {
  try {
    const guard = await requireAdminFeature("chat");
    if ("error" in guard) return guard.error;

    const includeId = new URL(request.url).searchParams.get("include")?.trim() || null;
    const select = {
      messages: { orderBy: { createdAt: "asc" as const } },
      assignedTo: { select: { id: true, name: true, email: true, role: true } },
      recommendedMembership: true,
      user: { select: { name: true, phone: true } },
    };

    const sessions = await db.chatSession.findMany({
      orderBy: { lastMessageAt: "desc" },
      take: LIST_LIMIT,
      include: select,
    });
    if (includeId && !sessions.some((session: { id: string }) => session.id === includeId)) {
      const extra = await db.chatSession.findUnique({ where: { id: includeId }, include: select });
      if (extra) sessions.unshift(extra);
    }

    return NextResponse.json(
      sessions.map(({ user, ...session }: (typeof sessions)[number]) => ({
        ...session,
        visitorName: session.visitorName || user?.name || null,
        visitorPhone: session.visitorPhone || user?.phone || null,
        messages: serializeMessages(session.messages),
      })),
    );
  } catch (error) {
    console.error("[CHAT_ADMIN_SESSIONS]", error);
    return NextResponse.json([]);
  }
}
