/**
 * Which drawer the money of a sale went into, so the owner sees cash vs Paymob apart.
 *  - online: paid through the payment gateway (Paymob cards and mobile wallets)
 *  - cash:   taken by hand at the gym / by the courier, or a manual transfer
 *  - none:   no new money (free, points, the customer's site wallet, gifts)
 */
export type CollectionChannel = "online" | "cash" | "none";

const ONLINE = new Set(["paymob", "card", "online", "paytabs"]);
const NONE = new Set(["free", "points", "wallet", "gift", "offer_box", "membership", "friend_offer", "offer"]);

export function collectionChannel(
  paymentMethod: string | null | undefined,
  provider?: string | null,
): CollectionChannel {
  const p = String(provider ?? "").trim().toLowerCase();
  if (p === "paymob" || p === "paytabs") return "online";
  const m = String(paymentMethod ?? "").trim().toLowerCase();
  if (ONLINE.has(m)) return "online";
  if (NONE.has(m)) return "none";
  // cash, cod, instapay, vodafone_cash, manual, admin_manual, empty (old manual rows)
  return "cash";
}

export function splitByChannel<T>(
  rows: T[],
  amountOf: (row: T) => number,
  channelOf: (row: T) => CollectionChannel,
) {
  let cash = 0;
  let online = 0;
  for (const row of rows) {
    const amount = Number(amountOf(row) ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const channel = channelOf(row);
    if (channel === "cash") cash += amount;
    else if (channel === "online") online += amount;
  }
  const r = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  return { cash: r(cash), online: r(online), total: r(cash + online) };
}
