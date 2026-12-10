import { db } from "@/lib/db";
import { getRewardSettings } from "@/lib/reward-settings";

/**
 * "What's left of each sale": every subscription and every store order of a period, from its full
 * price down to what FitZone keeps after everything that was really taken off it.
 *
 * Rules (so nothing is counted twice):
 * - A promotional credit (referral reward, FitZones, wallet bonus) is a COST where it is GIVEN
 *   (the subscription that earned it), and when it is later USED to pay it is only a non-cash
 *   payment: it lowers "money that came in" of that sale, but is not a second cost.
 * - Money the customer topped up herself (general wallet) is real money: paying with it counts as cash.
 * - Every amount comes from the site's own records: journals, commission rows, wallet and FitZones
 *   history, order lines. Where a record is missing, the line says so (estimated / not recorded).
 */

export type UELine = {
  key: string;
  label: string;
  amount: number; // + adds to what we keep, - takes from it; 0 = information only
  group: "price" | "discount" | "paid" | "cost" | "info";
  note?: string;
  estimated?: boolean;
};

export type UESubscription = {
  id: string;
  customer: string;
  plan: string;
  at: string | null;
  status: string;
  original: number;
  discounts: number;
  due: number; // what she had to pay after discounts
  cashIn: number; // money that really came in (Paymob/cash + her own wallet money)
  nonCash: number; // paid with promotional credit (referral balance, FitZones)
  costs: number; // commissions, fees, rewards this sale caused
  net: number; // cashIn - costs
  lines: UELine[];
  flags: string[];
};

export type UEOrder = {
  id: string;
  number: string;
  customer: string;
  at: string | null;
  status: string;
  original: number;
  discounts: number;
  due: number;
  cashIn: number;
  nonCash: number;
  costs: number;
  net: number;
  lines: UELine[];
  flags: string[];
};

/** The fee rules from the accounting screen (e.g. Paymob's percentage + fixed fee). */
export type UEFeeRule = { label: string; businessUnit: string; appliesToPurpose: string; provider: string | null; paymentMethod: string | null; rateType: string; rateValue: number };

export async function getUEFeeRules(): Promise<UEFeeRule[]> {
  return db.accountingFeeRule.findMany({
    where: { isActive: true },
    select: { label: true, businessUnit: true, appliesToPurpose: true, provider: true, paymentMethod: true, rateType: true, rateValue: true },
  });
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v: unknown) => Number(v ?? 0) || 0;
const DEAD = new Set(["cancelled", "ineligible", "reversed", "void"]);
const NEAR_MS = 3 * 60 * 1000;

/** Same matching as the accounting screen's fee rules. */
function fees(rules: UEFeeRule[], entry: { unit: "club" | "store"; purpose: string; provider: string | null; paymentMethod: string | null; amount: number }) {
  if (!(entry.amount > 0)) return [] as Array<{ label: string; amount: number }>;
  return rules
    .filter(
      (r) =>
        (r.businessUnit === "both" || r.businessUnit === entry.unit) &&
        (r.appliesToPurpose === "all" || r.appliesToPurpose === entry.purpose) &&
        (!r.provider || r.provider === entry.provider) &&
        (!r.paymentMethod || r.paymentMethod === entry.paymentMethod),
    )
    .map((r) => ({ label: r.label, amount: r.rateType === "fixed" ? r2(r.rateValue) : r2((entry.amount * r.rateValue) / 100) }));
}

type Tx = { id: string; walletId: string; amount: number; type: string; source: string; description: string | null; createdAt: Date };

function near(t: Date, anchors: Date[]) {
  return anchors.some((a) => Math.abs(a.getTime() - t.getTime()) <= NEAR_MS);
}

// ───────────────────────────── Subscriptions ─────────────────────────────

export async function subscriptionsUnitEconomics(period: { from: Date | null; to: Date | null }, rules: UEFeeRule[]) {
  const reward = await getRewardSettings();
  const pointValue = Number(reward.pointValueEGP ?? 0);
  const when = period.from || period.to ? { ...(period.from ? { gte: period.from } : {}), ...(period.to ? { lt: period.to } : {}) } : undefined;

  const memberships = await db.userMembership.findMany({
    where: { activatedAt: when ?? { not: null } },
    orderBy: { activatedAt: "desc" },
    take: 3000,
    select: {
      id: true,
      userId: true,
      status: true,
      activatedAt: true,
      paymentAmount: true,
      paymentMethod: true,
      offerTitle: true,
      snapshotOriginalPrice: true,
      user: { select: { name: true, phone: true } },
      membership: { select: { name: true, price: true } },
      partnerCommission: { select: { amount: true, status: true, partner: { select: { name: true } } } },
      agentCommission: { select: { amount: true, status: true } },
      salesAgentCommission: { select: { amount: true, status: true } },
      staffCommission: { select: { amount: true, status: true } },
      trainerCommission: { select: { amount: true, status: true } },
      nutritionCommission: { select: { amount: true, status: true } },
      marketingCommission: { select: { amount: true, status: true } },
    },
  });
  const ids = memberships.map((m) => m.id);
  const userIds = [...new Set(memberships.map((m) => m.userId))];
  if (!ids.length) return { rows: [] as UESubscription[] };

  const times = memberships.map((m) => m.activatedAt!.getTime());
  const windowFrom = new Date(Math.min(...times) - 3 * 86400000);
  const windowTo = new Date(Math.max(...times) + 3600000);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dbx = db as any;
  const [journals, payments, codeUses, managerRows, managerPartnerRows, coachRows, friendRows, wallets, pointRows, usages] = await Promise.all([
    db.journal.findMany({
      where: { referenceType: "UserMembership", referenceId: { in: ids }, status: "posted" },
      select: { referenceId: true, createdAt: true, entries: { select: { debit: true, account: { select: { code: true } } } } },
    }),
    db.paymentTransaction.findMany({
      where: { membershipId: { in: ids } },
      select: { membershipId: true, provider: true, status: true, amount: true, createdAt: true, paymentMethod: true },
    }),
    db.discountCodeUsage.findMany({ where: { membershipId: { in: ids } }, select: { membershipId: true, discountAmount: true, discountCode: { select: { code: true } } } }),
    dbx.managerCommission.findMany({ where: { userMembershipId: { in: ids } }, select: { userMembershipId: true, amount: true, status: true } }),
    dbx.managerPartnerCommission.findMany({ where: { userMembershipId: { in: ids } }, select: { userMembershipId: true, amount: true, status: true } }),
    dbx.coachMembershipEarning.findMany({ where: { userMembershipId: { in: ids } }, select: { userMembershipId: true, commissionAmountMinor: true, status: true, trainerNameSnapshot: true } }).catch(() => []),
    dbx.friendOfferCommission
      .findMany({ where: { participant: { userMembershipId: { in: ids } } }, select: { amount: true, status: true, participant: { select: { userMembershipId: true } } } })
      .catch(() => []),
    db.wallet.findMany({ where: { userId: { in: userIds } }, select: { id: true, userId: true } }),
    db.rewardPoints.findMany({ where: { userId: { in: userIds } }, select: { id: true, userId: true } }),
    db.referralUsage.findMany({
      where: { referredUserId: { in: userIds }, subscriptionActivated: true },
      select: { referredUserId: true, rewardGiven: true, rewardValue: true, rewardType: true, subscriptionActivatedAt: true, referral: { select: { user: { select: { name: true } } } } },
    }),
  ]);
  const walletByUser = new Map(wallets.map((w) => [w.userId, w.id]));
  const pointsByUser = new Map(pointRows.map((p) => [p.userId, p.id]));
  const [walletTxs, pointTxs] = await Promise.all([
    db.walletTransaction.findMany({
      where: { walletId: { in: wallets.map((w) => w.id) }, createdAt: { gte: windowFrom, lte: windowTo }, source: { in: ["referral", "general", "membership_bonus", "legacy"] } },
      select: { id: true, walletId: true, amount: true, type: true, source: true, description: true, createdAt: true },
    }),
    db.rewardHistory.findMany({
      where: { rewardId: { in: pointRows.map((p) => p.id) }, createdAt: { gte: windowFrom, lte: windowTo } },
      select: { id: true, rewardId: true, points: true, reason: true, createdAt: true },
    }),
  ]);

  const journalBy = new Map(journals.map((j) => [j.referenceId, j]));
  const paymentsBy = new Map<string, typeof payments>();
  for (const p of payments) {
    if (!p.membershipId) continue;
    paymentsBy.set(p.membershipId, [...(paymentsBy.get(p.membershipId) ?? []), p]);
  }
  const groupBy = <T extends { userMembershipId?: string | null }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) if (r.userMembershipId) m.set(r.userMembershipId, [...(m.get(r.userMembershipId) ?? []), r]);
    return m;
  };
  const managerBy = groupBy(managerRows as Array<{ userMembershipId: string | null; amount: number; status: string }>);
  const managerPartnerBy = groupBy(managerPartnerRows as Array<{ userMembershipId: string | null; amount: number; status: string }>);
  const coachBy = groupBy(coachRows as Array<{ userMembershipId: string; commissionAmountMinor: number; status: string; trainerNameSnapshot: string | null }>);
  const friendBy = new Map<string, number>();
  for (const f of friendRows as Array<{ amount: unknown; status: string; participant: { userMembershipId: string | null } | null }>) {
    const id = f.participant?.userMembershipId;
    if (!id || DEAD.has(f.status)) continue;
    friendBy.set(id, (friendBy.get(id) ?? 0) + num(f.amount));
  }
  const codeBy = new Map<string, { amount: number; codes: string[] }>();
  for (const c of codeUses) {
    if (!c.membershipId) continue;
    const cur = codeBy.get(c.membershipId) ?? { amount: 0, codes: [] };
    cur.amount += num(c.discountAmount);
    cur.codes.push(c.discountCode.code);
    codeBy.set(c.membershipId, cur);
  }
  // The referral reward the referrer got goes to the referred customer's FIRST activated subscription.
  const firstActivated = new Map<string, string>();
  for (const m of [...memberships].sort((a, b) => a.activatedAt!.getTime() - b.activatedAt!.getTime())) {
    if (!firstActivated.has(m.userId)) firstActivated.set(m.userId, m.id);
  }
  const usageBy = new Map(usages.map((u) => [u.referredUserId, u]));

  const usedTx = new Set<string>();
  const rows: UESubscription[] = [];

  for (const m of memberships) {
    const plan = m.offerTitle || m.membership.name;
    const flags: string[] = [];
    const lines: UELine[] = [];
    const j = journalBy.get(m.id);
    const pays = paymentsBy.get(m.id) ?? [];
    const anchors = [m.activatedAt!, ...(j ? [j.createdAt] : []), ...pays.map((p) => p.createdAt)];
    const original = r2(m.snapshotOriginalPrice ?? m.membership.price);
    if (m.status === "cancelled") flags.push("الاشتراك ده اتلغى بعد ما اتفعّل — لو الفلوس رجعت للعميلة، الصافي الحقيقي أقل من المكتوب");

    // What paid it (from the subscription's own journal).
    let ext = 0;
    let wallet = 0;
    let points = 0;
    if (j) {
      for (const e of j.entries) {
        const d = num(e.debit);
        if (e.account.code === "1020" || e.account.code === "1030") ext += d;
        else if (e.account.code === "2020") wallet += d;
        else if (e.account.code === "2030") points += d;
      }
    } else {
      ext = num(m.paymentAmount);
      if (ext > 0 || original > 0) flags.push("مفيش قيد محاسبي للاشتراك ده — المدفوع اتاخد من مبلغ الدفع المسجل عليه");
    }
    ext = r2(ext);
    wallet = r2(wallet);
    points = r2(points);

    // Which part of the wallet money was referral credit (promotional) vs money she topped up.
    let walletReferral = 0;
    const walletId = walletByUser.get(m.userId);
    if (wallet > 0 && walletId) {
      for (const t of walletTxs as Tx[]) {
        if (usedTx.has(t.id) || t.walletId !== walletId || t.type !== "debit" || t.source !== "referral") continue;
        if (!near(t.createdAt, anchors)) continue;
        if (t.description && !t.description.includes(m.membership.name) && !(m.offerTitle && t.description.includes(m.offerTitle))) continue;
        walletReferral += t.amount;
        usedTx.add(t.id);
      }
      walletReferral = r2(Math.min(walletReferral, wallet));
    }
    const walletGeneral = r2(wallet - walletReferral);
    const due = r2(ext + wallet + points);

    // Discounts.
    lines.push({ key: "original", label: `السعر الأصلي — ${plan}`, amount: original, group: "price" });
    const code = codeBy.get(m.id);
    const totalDiscount = r2(Math.max(0, original - due));
    const codeDiscount = r2(Math.min(totalDiscount, code?.amount ?? 0));
    const offerDiscount = r2(totalDiscount - codeDiscount);
    if (offerDiscount > 0) lines.push({ key: "offer", label: m.offerTitle ? `خصم العرض «${m.offerTitle}»` : "خصم على السعر (عرض / سعر خاص)", amount: -offerDiscount, group: "discount" });
    if (codeDiscount > 0) lines.push({ key: "code", label: `خصم كود ${code!.codes.join("، ")}`, amount: -codeDiscount, group: "discount" });
    lines.push({ key: "due", label: "المطلوب من العميلة بعد الخصومات", amount: due, group: "info" });

    // How she paid.
    const paidByPaymob = pays.some((p) => p.status === "paid" && p.provider === "paymob");
    if (ext > 0) lines.push({ key: "ext", label: paidByPaymob ? "اتدفع أونلاين (Paymob)" : m.paymentMethod === "cash" ? "اتدفع كاش" : "اتدفع (كاش / أونلاين)", amount: ext, group: "paid" });
    if (walletGeneral > 0) lines.push({ key: "wallet", label: "اتدفع من رصيد محفظتها (فلوس هي شحنتها)", amount: walletGeneral, group: "paid", note: "فلوس حقيقية دخلت وقت الشحن. لو الشحن كان عليه بونص، البونص اتحسب تكلفة وقتها." });
    if (walletReferral > 0) lines.push({ key: "wallet_ref", label: "اتدفع من رصيد مكافآت الإحالة", amount: 0, group: "info", note: `${walletReferral} ج مش فلوس جديدة: تكلفتها اتحسبت على الاشتراك اللي كسّبها.` });
    if (points > 0) lines.push({ key: "points_used", label: "اتدفع بالفيتزونات", amount: 0, group: "info", note: `${points} ج مش فلوس جديدة: تكلفتها اتحسبت لما اتمنحت.` });
    const cashIn = r2(ext + walletGeneral);
    const nonCash = r2(walletReferral + points);

    // Costs this subscription caused.
    let costs = 0;
    const cost = (key: string, label: string, amount: number, note?: string, estimated?: boolean) => {
      const a = r2(amount);
      if (!(a > 0)) return;
      costs += a;
      lines.push({ key, label, amount: -a, group: "cost", note, estimated });
    };
    const alive = (row: { amount: unknown; status: string } | null | undefined) => (row && !DEAD.has(row.status) ? num(row.amount) : 0);
    cost("partner", `عمولة شريك${m.partnerCommission?.partner?.name ? ` (${m.partnerCommission.partner.name})` : ""}`, alive(m.partnerCommission));
    cost("manager_partner", "عمولة مدير الشركاء", (managerPartnerBy.get(m.id) ?? []).reduce((s, r) => s + alive(r), 0));
    cost("sales_agent", "عمولة مندوب التعاقدات", alive(m.salesAgentCommission));
    cost("manager", "عمولة مدير التعاقدات", (managerBy.get(m.id) ?? []).reduce((s, r) => s + alive(r), 0));
    cost("agent", "عمولة كود خصم (موظف / مدرب)", alive(m.agentCommission));
    cost("staff", "عمولة لينك موظف", alive(m.staffCommission));
    cost("trainer", "عمولة لينك مدرب", alive(m.trainerCommission));
    cost("nutrition", "عمولة أخصائي التغذية", alive(m.nutritionCommission));
    cost("marketing", "عمولة التسويق والمتابعة", alive(m.marketingCommission));
    cost("friend", "عمولة عرض الصحاب", friendBy.get(m.id) ?? 0);
    const coach = (coachBy.get(m.id) ?? []).filter((c) => !DEAD.has(c.status));
    cost("coach", `نصيب المدرب من الاشتراك${coach[0]?.trainerNameSnapshot ? ` (${coach[0].trainerNameSnapshot})` : ""}`, coach.reduce((s, c) => s + num(c.commissionAmountMinor) / 100, 0));

    const usage = usageBy.get(m.userId);
    if (usage && usage.rewardGiven && firstActivated.get(m.userId) === m.id && usage.rewardType === "wallet") {
      cost("referral_reward", `مكافأة إحالة لـ ${usage.referral.user?.name ?? "اللي جابتها"}`, num(usage.rewardValue), "رصيد بيتصرف في تجديدها بس، مش فلوس كاش.");
    }
    if (walletId) {
      let bonus = 0;
      for (const t of walletTxs as Tx[]) {
        if (usedTx.has(t.id) || t.walletId !== walletId || t.type !== "credit" || t.source !== "membership_bonus") continue;
        if (!near(t.createdAt, anchors)) continue;
        bonus += t.amount;
        usedTx.add(t.id);
      }
      cost("wallet_bonus", "رصيد هدية في محفظتها مع الاشتراك", bonus, "رصيد بيتصرف بعدين، اتحسب تكلفة وقت ما اتمنح.");
    }
    const pointsId = pointsByUser.get(m.userId);
    if (pointsId && pointValue > 0) {
      let granted = 0;
      for (const p of pointTxs) {
        if (usedTx.has(p.id) || p.rewardId !== pointsId || p.reason !== "membership_purchase" || !(p.points > 0)) continue;
        if (!near(p.createdAt, anchors)) continue;
        granted += p.points;
        usedTx.add(p.id);
      }
      cost("points_granted", `فيتزونات اتمنحت لها (${granted} فيتزون)`, granted * pointValue, "قيمتها لو استخدمتها. لو ما استخدمتهاش ما بتكلفش حاجة.");
    }
    for (const f of fees(rules, { unit: "club", purpose: "membership", provider: paidByPaymob ? "paymob" : m.paymentMethod, paymentMethod: m.paymentMethod, amount: ext })) {
      cost(`fee_${f.label}`, f.label, f.amount, "من «قواعد العمولات» في الحسابات", true);
    }

    costs = r2(costs);
    lines.push({ key: "net", label: "الصافي اللي فاضل لـ FitZone", amount: r2(cashIn - costs), group: "info" });
    rows.push({
      id: m.id,
      customer: m.user?.name ?? m.user?.phone ?? "—",
      plan,
      at: m.activatedAt?.toISOString() ?? null,
      status: m.status,
      original,
      discounts: totalDiscount,
      due,
      cashIn,
      nonCash,
      costs,
      net: r2(cashIn - costs),
      lines,
      flags,
    });
  }
  return { rows };
}

// ───────────────────────────── Store orders ─────────────────────────────

export async function ordersUnitEconomics(period: { from: Date | null; to: Date | null }, rules: UEFeeRule[]) {
  const when = period.from || period.to ? { ...(period.from ? { gte: period.from } : {}), ...(period.to ? { lt: period.to } : {}) } : undefined;
  const orders = await db.order.findMany({
    where: { businessUnit: "store", ...(when ? { createdAt: when } : {}), status: { notIn: ["pending", "cancelled", "failed", "expired"] } },
    orderBy: { createdAt: "desc" },
    take: 3000,
    select: {
      id: true,
      status: true,
      createdAt: true,
      deliveredAt: true,
      subtotal: true,
      discountTotal: true,
      shippingFee: true,
      total: true,
      isClubPickup: true,
      paymentMethod: true,
      adminNotes: true,
      deliveryLabel: true,
      courierShippingCost: true,
      courierCodFee: true,
      refundAmount: true,
      refundStatus: true,
      recipientName: true,
      user: { select: { name: true } },
      paymentTransactions: { select: { provider: true, status: true, amount: true } },
      items: {
        select: {
          quantity: true,
          price: true,
          costPrice: true,
          vatAmount: true,
          product: { select: { name: true, price: true } },
          fulfillmentLine: { select: { unitSupplierAmount: true } },
          allocations: { where: { status: { in: ["sold", "returned", "reserved"] } }, select: { quantity: true, unitCost: true } },
          returnItems: { where: { returnRequest: { status: { in: ["received", "refunded", "closed"] } } }, select: { quantity: true } },
        },
      },
      returnRequests: { where: { status: { in: ["refunded", "closed"] } }, select: { refundAmount: true, shippingRefund: true } },
    },
  });
  if (!orders.length) return { rows: [] as UEOrder[] };
  const ids = orders.map((o) => o.id);
  const [walletPays, pointPays] = await Promise.all([
    db.walletTransaction.findMany({
      where: { type: "debit", OR: ids.map((id) => ({ description: { contains: id } })) },
      select: { amount: true, description: true },
    }),
    db.rewardHistory.findMany({ where: { OR: ids.map((id) => ({ reason: { contains: id } })) }, select: { points: true, reason: true } }),
  ]);

  const rows: UEOrder[] = [];
  for (const o of orders) {
    const flags: string[] = [];
    const lines: UELine[] = [];
    let itemsValue = 0;
    let giftsValue = 0;
    let goodsCost = 0;
    let giftsCost = 0;
    let vat = 0;
    let missingCost = false;
    for (const i of o.items) {
      const returned = i.returnItems.reduce((s, r) => s + r.quantity, 0);
      const kept = Math.max(0, i.quantity - returned);
      const allocQty = i.allocations.reduce((s, a) => s + a.quantity, 0);
      const allocCost = i.allocations.reduce((s, a) => s + a.quantity * num(a.unitCost), 0);
      const unitCost = i.fulfillmentLine ? num(i.fulfillmentLine.unitSupplierAmount) : allocQty > 0 ? allocCost / allocQty : num(i.costPrice);
      if (!i.fulfillmentLine && !(allocQty > 0) && i.costPrice == null) missingCost = true;
      if (i.price > 0) {
        itemsValue += i.price * i.quantity;
        goodsCost += kept * unitCost;
        vat += num(i.vatAmount) * kept;
      } else {
        giftsValue += num(i.product.price) * i.quantity;
        giftsCost += kept * unitCost;
      }
    }
    itemsValue = r2(itemsValue);
    const wallet = r2(walletPays.filter((w) => w.description?.includes(o.id)).reduce((s, w) => s + w.amount, 0));
    const pointsUsed = r2(Math.max(0, o.discountTotal - wallet));
    const promoDiscount = r2(Math.max(0, o.subtotal + o.shippingFee - o.discountTotal - o.total));
    const campaign = /هدية الحملة: خصم/.test(o.adminNotes ?? "");
    void pointPays;

    lines.push({ key: "items", label: "قيمة المنتجات بسعر البيع", amount: itemsValue, group: "price" });
    if (giftsValue > 0) lines.push({ key: "gifts_value", label: "منتجات هدية (ببلاش للعميلة)", amount: 0, group: "info", note: `قيمتها بسعر البيع ${r2(giftsValue)} ج` });
    if (promoDiscount > 0) lines.push({ key: "promo", label: campaign ? "خصم هدية الحملة" : "خصم لعبة الهدايا", amount: -promoDiscount, group: "discount" });
    if (o.shippingFee > 0) lines.push({ key: "shipping", label: "مصاريف شحن اتحصلت", amount: o.shippingFee, group: "price" });
    else if (!o.isClubPickup) lines.push({ key: "free_shipping", label: "شحن مجاني للعميلة", amount: 0, group: "info", note: "تكلفة المندوب الحقيقية تحت في التكاليف." });
    const due = r2(itemsValue - promoDiscount + o.shippingFee);
    lines.push({ key: "due", label: "المطلوب من العميلة بعد الخصومات", amount: due, group: "info" });

    const paidByPaymob = o.paymentTransactions.some((p) => p.status === "paid" && p.provider === "paymob");
    if (o.total > 0) lines.push({ key: "ext", label: paidByPaymob ? "اتدفع أونلاين (Paymob)" : o.paymentMethod === "cod" ? "دفع عند الاستلام" : "اتدفع", amount: r2(o.total), group: "paid" });
    if (wallet > 0) lines.push({ key: "wallet", label: "اتدفع من رصيد محفظتها", amount: wallet, group: "paid" });
    if (pointsUsed > 0) lines.push({ key: "points_used", label: "اتدفع بالفيتزونات", amount: 0, group: "info", note: `${pointsUsed} ج مش فلوس جديدة: تكلفتها اتحسبت لما اتمنحت.` });

    const refunds = r2(num(o.refundStatus === "done" ? o.refundAmount : 0) + o.returnRequests.reduce((s, r) => s + num(r.refundAmount), 0));
    let cashIn = r2(o.total + wallet);
    if (refunds > 0) {
      lines.push({ key: "refunds", label: "فلوس رجعت للعميلة (مرتجع / إلغاء)", amount: -refunds, group: "paid" });
      cashIn = r2(cashIn - refunds);
    }

    let costs = 0;
    const cost = (key: string, label: string, amount: number, note?: string, estimated?: boolean) => {
      const a = r2(amount);
      if (!(a > 0)) return;
      costs += a;
      lines.push({ key, label, amount: -a, group: "cost", note, estimated });
    };
    cost("goods", "تكلفة المنتجات (اللي دفعناه فيها / نصيب المحل)", goodsCost);
    cost("gifts", "تكلفة منتجات الهدية", giftsCost);
    if (missingCost) flags.push("فيه منتج من غير تكلفة متسجلة — التكلفة ممكن تكون أقل من الحقيقة");
    const courier = num(o.courierShippingCost) + num(o.courierCodFee);
    if (o.isClubPickup) lines.push({ key: "pickup", label: "استلام من النادي — مفيش مندوب", amount: 0, group: "info" });
    else if (o.courierShippingCost == null && o.status !== "delivered") flags.push("تكلفة المندوب لسه ما اتحددتش");
    else cost("courier", "أجرة المندوب / شركة الشحن", courier);
    cost("vat", "ضريبة القيمة المضافة (بتتورد للدولة)", vat);
    const provider = o.paymentTransactions.find((p) => p.status === "paid")?.provider ?? null;
    for (const f of fees(rules, { unit: "store", purpose: "order", provider, paymentMethod: o.paymentMethod, amount: o.total })) {
      cost(`fee_${f.label}`, f.label, f.amount, "من «قواعد العمولات» في الحسابات", true);
    }
    if (o.status !== "delivered" && o.status !== "returned") flags.push("الطلب لسه ماوصلش — الأرقام ممكن تتغير");

    costs = r2(costs);
    lines.push({ key: "net", label: "الصافي اللي فاضل لـ FitZone", amount: r2(cashIn - costs), group: "info" });
    rows.push({
      id: o.id,
      number: `ORD-${o.id.slice(-8).toUpperCase()}`,
      customer: o.user?.name ?? o.recipientName ?? "—",
      at: o.createdAt.toISOString(),
      status: o.status,
      original: r2(itemsValue + o.shippingFee),
      discounts: promoDiscount,
      due,
      cashIn,
      nonCash: pointsUsed,
      costs,
      net: r2(cashIn - costs),
      lines,
      flags,
    });
  }
  return { rows };
}

// ─────────────────── Promises not used yet (outstanding) ───────────────────

export async function outstandingPromises() {
  const reward = await getRewardSettings();
  const pointValue = Number(reward.pointValueEGP ?? 0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dbx = db as any;
  const [wallet, points, gifts, ...commissions] = await Promise.all([
    db.wallet.aggregate({ _sum: { balance: true, referralBalance: true } }),
    db.rewardPoints.aggregate({ _sum: { points: true } }),
    db.storeGiftCampaignClaim.findMany({ where: { status: "earned" }, select: { rewardType: true, rewardValue: true } }),
    dbx.partnerCommission.aggregate({ where: { status: "pending" }, _sum: { amount: true } }),
    dbx.salesAgentCommission.aggregate({ where: { status: "earned" }, _sum: { amount: true } }),
    dbx.agentCommission.aggregate({ where: { status: "earned" }, _sum: { amount: true } }),
    dbx.managerCommission.aggregate({ where: { status: "earned" }, _sum: { amount: true } }),
    dbx.managerPartnerCommission.aggregate({ where: { status: "earned" }, _sum: { amount: true } }),
    dbx.staffCommission.aggregate({ where: { status: "earned" }, _sum: { amount: true } }),
    dbx.trainerCommission.aggregate({ where: { status: "earned" }, _sum: { amount: true } }),
    dbx.nutritionCommission.aggregate({ where: { status: "earned" }, _sum: { amount: true } }),
    dbx.marketingCommission.aggregate({ where: { status: "earned" }, _sum: { amount: true } }),
  ]);
  const referral = r2(num(wallet._sum.referralBalance));
  const general = r2(num(wallet._sum.balance) - referral);
  const pts = num(points._sum.points);
  const giftCount = gifts.length;
  const giftMoney = r2(gifts.filter((g) => g.rewardType === "discount").reduce((s, g) => s + num(g.rewardValue), 0));
  const commissionsOpen = r2(commissions.reduce((s: number, c: { _sum: { amount: unknown } }) => s + num(c._sum.amount), 0));
  return {
    referralBalance: referral,
    generalWallet: general,
    points: pts,
    pointsValue: r2(pts * pointValue),
    giftsEarnedUnused: giftCount,
    giftsDiscountValue: giftMoney,
    commissionsOpen,
  };
}

/** Rewards given in the period that no single sale caused (sign-up bonus, top-up bonus). */
export async function periodPromotions(period: { from: Date | null; to: Date | null }) {
  const when = period.from || period.to ? { ...(period.from ? { gte: period.from } : {}), ...(period.to ? { lt: period.to } : {}) } : undefined;
  const rows = await db.walletTransaction.groupBy({
    by: ["source"],
    where: { type: "credit", source: { in: ["referral_signup_bonus", "topup_bonus", "store_gift"] }, ...(when ? { createdAt: when } : {}) },
    _sum: { amount: true },
    _count: true,
  });
  const get = (s: string) => rows.find((r) => r.source === s);
  return {
    signupBonus: { amount: r2(num(get("referral_signup_bonus")?._sum.amount)), count: get("referral_signup_bonus")?._count ?? 0 },
    topupBonus: { amount: r2(num(get("topup_bonus")?._sum.amount)), count: get("topup_bonus")?._count ?? 0 },
    storeGiftWallet: { amount: r2(num(get("store_gift")?._sum.amount)), count: get("store_gift")?._count ?? 0 },
  };
}
