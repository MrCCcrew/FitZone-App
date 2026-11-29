import { db } from "@/lib/db";
import { documentNumber, round2, sameAmount, toNumber } from "@/lib/store-cycle/money";

/**
 * Courier remittances: a courier's statement of cash it collected for our orders, minus its fees,
 * matched line by line against the orders so short payments and unknown lines stand out.
 */

export type RemittanceLineInput = {
  reference: string; // our order number (ORD-XXXXXXXX), the order id, or the courier's tracking number
  collectedAmount: number;
  shippingFee?: number;
  codFee?: number;
  note?: string;
};

export type MatchedLine = {
  reference: string;
  orderId: string | null;
  orderNumber: string | null;
  collectedAmount: number;
  shippingFee: number;
  codFee: number;
  netAmount: number;
  expectedAmount: number | null;
  matchStatus: "matched" | "amount_mismatch" | "not_found" | "duplicate" | "not_cod";
  note: string | null;
};

export function orderNumberOf(orderId: string) {
  return `ORD-${orderId.slice(-8).toUpperCase()}`;
}

function normalizeRef(raw: string) {
  return String(raw ?? "").trim().replace(/^#/, "").replace(/^ord[-\s]?/i, "");
}

/** Matches statement lines to orders. Pure: reads only, changes nothing. */
export async function matchRemittanceLines(deliveryCompanyId: string, input: RemittanceLineInput[], excludeRemittanceId?: string): Promise<MatchedLine[]> {
  const lines = input
    .map((line) => ({
      reference: String(line.reference ?? "").trim().slice(0, 120),
      collectedAmount: round2(Number(line.collectedAmount) || 0),
      shippingFee: round2(Number(line.shippingFee) || 0),
      codFee: round2(Number(line.codFee) || 0),
      note: line.note ? String(line.note).slice(0, 500) : null,
    }))
    .filter((line) => line.reference || line.collectedAmount);

  const refs = [...new Set(lines.map((line) => normalizeRef(line.reference)).filter(Boolean))];
  const candidates = refs.length
    ? await db.order.findMany({
        where: {
          OR: [
            { trackingNumber: { in: lines.map((l) => l.reference).filter(Boolean) } },
            { id: { in: refs } },
            ...refs.filter((ref) => ref.length >= 6 && ref.length <= 12).map((ref) => ({ id: { endsWith: ref.toLowerCase() } })),
          ],
        },
        select: { id: true, total: true, paymentMethod: true, trackingNumber: true, deliveryCompanyId: true, isClubPickup: true },
      })
    : [];

  // Orders already paid out in another confirmed statement.
  const alreadyRemitted = new Set(
    (
      await db.courierRemittanceLine.findMany({
        where: {
          orderId: { in: candidates.map((c: { id: string }) => c.id) },
          remittance: { status: "confirmed", ...(excludeRemittanceId ? { id: { not: excludeRemittanceId } } : {}) },
          matchStatus: { in: ["matched", "amount_mismatch"] },
        },
        select: { orderId: true },
      })
    ).map((row: { orderId: string | null }) => row.orderId),
  );

  const seen = new Set<string>();
  return lines.map((line) => {
    const ref = normalizeRef(line.reference);
    const order =
      candidates.find((c: { trackingNumber: string | null }) => c.trackingNumber && c.trackingNumber === line.reference) ??
      candidates.find((c: { id: string }) => c.id === ref) ??
      candidates.find((c: { id: string }) => ref.length >= 6 && c.id.toLowerCase().endsWith(ref.toLowerCase()));
    const netAmount = round2(line.collectedAmount - line.shippingFee - line.codFee);
    const base = { ...line, netAmount };
    if (!order) return { ...base, orderId: null, orderNumber: null, expectedAmount: null, matchStatus: "not_found" as const };
    const orderNumber = orderNumberOf(order.id);
    if (seen.has(order.id) || alreadyRemitted.has(order.id)) {
      return { ...base, orderId: order.id, orderNumber, expectedAmount: null, matchStatus: "duplicate" as const };
    }
    seen.add(order.id);
    if (order.paymentMethod !== "cod") {
      return { ...base, orderId: order.id, orderNumber, expectedAmount: 0, matchStatus: line.collectedAmount > 0 ? ("not_cod" as const) : ("matched" as const) };
    }
    const expected = round2(Number(order.total));
    return {
      ...base,
      orderId: order.id,
      orderNumber,
      expectedAmount: expected,
      matchStatus: sameAmount(expected, line.collectedAmount) ? ("matched" as const) : ("amount_mismatch" as const),
    };
  });
}

export function remittanceTotals(lines: Array<{ collectedAmount: number; shippingFee: number; codFee: number }>) {
  const gross = round2(lines.reduce((s, l) => s + l.collectedAmount, 0));
  const fees = round2(lines.reduce((s, l) => s + l.shippingFee + l.codFee, 0));
  return { grossCollected: gross, totalFees: fees, expectedNet: round2(gross - fees) };
}

async function nextNumber(): Promise<string> {
  const count = await db.courierRemittance.count();
  return documentNumber("CR", count + 1);
}

/** Saves a statement as a draft (re-matching every line). */
export async function createRemittanceDraft(input: {
  deliveryCompanyId: string;
  reference?: string | null;
  statementDate: Date;
  transferredAt?: Date | null;
  netTransferred?: number | null;
  notes?: string | null;
  lines: RemittanceLineInput[];
  userId: string | null;
}) {
  const matched = await matchRemittanceLines(input.deliveryCompanyId, input.lines);
  if (matched.length === 0) throw new Error("ضيفي سطر واحد على الأقل من كشف شركة الشحن");
  const totals = remittanceTotals(matched);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await db.courierRemittance.create({
        data: {
          number: await nextNumber(),
          deliveryCompanyId: input.deliveryCompanyId,
          reference: input.reference?.trim().slice(0, 120) || null,
          statementDate: input.statementDate,
          transferredAt: input.transferredAt ?? null,
          grossCollected: totals.grossCollected,
          totalFees: totals.totalFees,
          netTransferred: round2(input.netTransferred ?? totals.expectedNet),
          notes: input.notes?.slice(0, 2000) || null,
          createdByUserId: input.userId,
          lines: {
            create: matched.map((line) => ({
              orderId: line.orderId,
              reference: line.reference || null,
              collectedAmount: line.collectedAmount,
              shippingFee: line.shippingFee,
              codFee: line.codFee,
              netAmount: line.netAmount,
              expectedAmount: line.expectedAmount,
              matchStatus: line.matchStatus,
              note: line.note,
            })),
          },
        },
        include: { lines: true, deliveryCompany: { select: { name: true } } },
      });
    } catch (error) {
      if ((error as { code?: string })?.code !== "P2002" || attempt === 2) throw error;
    }
  }
  throw new Error("تعذر حفظ الكشف");
}

/**
 * Confirms a statement: matched orders become "remitted" (short ones "short"), and the courier's real
 * fees are recorded on each order for the profit reports. A confirmed statement is locked.
 */
export async function confirmRemittance(remittanceId: string) {
  return db.$transaction(async (tx) => {
    const claimed = await tx.courierRemittance.updateMany({
      where: { id: remittanceId, status: "draft" },
      data: { status: "confirmed", confirmedAt: new Date() },
    });
    if (claimed.count !== 1) throw new Error("الكشف ده اتأكد قبل كده أو مش موجود");
    const lines = await tx.courierRemittanceLine.findMany({ where: { remittanceId } });
    for (const line of lines) {
      if (!line.orderId || line.matchStatus === "duplicate" || line.matchStatus === "not_found") continue;
      const data: Record<string, unknown> = {
        courierShippingCost: line.shippingFee,
        courierCodFee: line.codFee,
      };
      if (line.matchStatus === "matched" || line.matchStatus === "amount_mismatch") {
        const short = line.matchStatus === "amount_mismatch" && toNumber(line.collectedAmount) < toNumber(line.expectedAmount);
        data.codStatus = short ? "short" : "remitted";
        data.codCollectedAmount = line.collectedAmount;
        data.codCollectedAt = new Date();
      }
      await tx.order.update({ where: { id: line.orderId }, data });
    }
    return tx.courierRemittance.findUnique({ where: { id: remittanceId }, include: { lines: true, deliveryCompany: { select: { name: true } } } });
  });
}
