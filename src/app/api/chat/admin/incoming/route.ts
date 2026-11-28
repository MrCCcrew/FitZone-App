import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminFeature } from "@/lib/admin-guard";
import { SUPPORT_CALL_RING_MS } from "@/lib/support-call";

export const dynamic = "force-dynamic";

function metaKind(metadata: string | null) {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as { kind?: unknown };
    return typeof parsed.kind === "string" ? parsed.kind : null;
  } catch {
    return null;
  }
}

/**
 * Customer requests for a staff member that nobody has answered yet.
 * A request stops ringing once any staff member joins or replies, or after SUPPORT_CALL_RING_MS.
 * Kept light: it only reads the few messages created inside the ringing window.
 */
export async function GET() {
  const guard = await requireAdminFeature("chat");
  if ("error" in guard) return guard.error;

  const since = new Date(Date.now() - SUPPORT_CALL_RING_MS);
  const recent = await db.chatMessage.findMany({
    where: { createdAt: { gte: since }, senderType: { in: ["system", "admin", "staff"] } },
    orderBy: { createdAt: "asc" },
    select: { sessionId: true, senderType: true, metadata: true, content: true, createdAt: true },
    take: 300,
  });

  const ringing = new Map<string, Date>();
  for (const message of recent) {
    const kind = message.senderType === "system" ? metaKind(message.metadata) : null;
    if (kind === "support_call") {
      ringing.set(message.sessionId, message.createdAt);
      continue;
    }
    const answered =
      message.senderType !== "system" ||
      kind === "support_join" ||
      message.content.includes("انضم للمحادثة");
    if (answered && ringing.has(message.sessionId)) ringing.delete(message.sessionId);
  }

  if (ringing.size === 0) return NextResponse.json({ calls: [] }, { headers: { "Cache-Control": "no-store" } });

  const sessions = await db.chatSession.findMany({
    where: { id: { in: [...ringing.keys()] }, mode: "live", status: { not: "resolved" } },
    select: {
      id: true,
      visitorName: true,
      visitorPhone: true,
      user: { select: { name: true, phone: true } },
      messages: {
        where: { senderType: "user" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { content: true },
      },
    },
  });

  type IncomingRow = {
    id: string;
    visitorName: string | null;
    visitorPhone: string | null;
    user: { name: string | null; phone: string | null } | null;
    messages: { content: string }[];
  };
  const calls = (sessions as IncomingRow[]).map((session) => ({
    sessionId: session.id,
    customerName: session.user?.name || session.visitorName || null,
    phone: session.user?.phone || session.visitorPhone || null,
    lastMessage: session.messages[0]?.content?.slice(0, 140) ?? null,
    requestedAt: ringing.get(session.id)?.toISOString() ?? null,
  }));

  return NextResponse.json({ calls }, { headers: { "Cache-Control": "no-store" } });
}
