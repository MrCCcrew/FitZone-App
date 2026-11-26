import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { activePublicOfferWhere } from "@/lib/offers";
import { z } from "zod";
import { getCurrentAppUser } from "@/lib/app-session";
import {
  getMyCoachMemoryConsent,
  readMyCoachMemory,
  setMyCoachMemoryConsent,
} from "@/lib/ai-coach/customer-memory-store";
import {
  createCoachMemoryController,
  type MemoryApiResult,
} from "@/lib/ai-coach/customer-memory-controller";

export const dynamic = "force-dynamic";

const consentSchema = z.object({
  enabled: z.boolean(),
}).strict();

const controller = createCoachMemoryController({
  async getAuthenticatedUserId() {
    const user = await getCurrentAppUser();
    return user?.id ?? null;
  },
  getConsent: getMyCoachMemoryConsent,
  readInterests: readMyCoachMemory,
  setConsent: setMyCoachMemoryConsent,
});

function respond(result: MemoryApiResult) {
  return NextResponse.json(result.body, {
    status: result.status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;

  try {
    return new URL(origin).origin === new URL(req.url).origin;
  } catch {
    return false;
  }
}

export async function GET() {
  try {
    // R19 D139 memory catalog display.
    // Controller authorizes the current account before returning interests.
    // Display labels are resolved only from currently public offers.
    const result = await controller.get();

    if (
      result.status !== 200 ||
      result.body.consentEnabled !== true ||
      !result.body.interests?.length
    ) {
      return respond(result);
    }

    const ids = [...new Set(
      result.body.interests
        .filter((interest) => interest.domain === "offers")
        .map((interest) => interest.entityId)
    )];

    const offers = ids.length
      ? await db.offer.findMany({
          where: {
            ...activePublicOfferWhere(),
            id: { in: ids },
          },
          select: {
            id: true,
            title: true,
          },
        })
      : [];

    const titles = new Map(
      offers.map((offer) => [offer.id, offer.title])
    );

    const interests = result.body.interests.map((interest) => ({
      ...interest,
      displayName: interest.domain === "offers"
        ? titles.get(interest.entityId) ?? null
        : null,
      currentlyAvailable: interest.domain === "offers"
        ? titles.has(interest.entityId)
        : null,
    }));

    return NextResponse.json(
      { consentEnabled: true, interests },
      {
        status: 200,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch {
    return NextResponse.json(
      { error: "memory_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) {
    return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
  }

  try {
    const raw = await req.json().catch(() => null);
    const parsed = consentSchema.safeParse(raw);

    if (!parsed.success) {
      return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    }

    return respond(await controller.changeConsent(parsed.data.enabled));
  } catch {
    return NextResponse.json({ error: "memory_unavailable" }, { status: 503 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req)) {
    return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
  }

  try {
    return respond(await controller.changeConsent(false));
  } catch {
    return NextResponse.json({ error: "memory_unavailable" }, { status: 503 });
  }
}