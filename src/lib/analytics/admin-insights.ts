import "server-only";
import { db } from "@/lib/db";
import { dateRange, safeRate, type AdminAnalyticsFilters } from "@/lib/analytics/admin-filters";
import { sanitizeAnalyticsPath } from "@/lib/analytics/privacy";

/**
 * Extra insights for the analytics page: live visitors, traffic channels, new vs returning,
 * busiest hours, cities, daily business (signups / activations / revenue) and the
 * same numbers for the previous period of equal length.
 */

export const CHANNELS = ["facebook", "instagram", "whatsapp", "google", "tiktok", "youtube", "direct", "internal", "other"] as const;
export type Channel = (typeof CHANNELS)[number];

export function classifyChannel(referrer: string | null | undefined, utmSource: string | null | undefined, siteHost?: string | null): Channel {
  const src = (utmSource ?? "").toLowerCase();
  const ref = (referrer ?? "").toLowerCase();
  let host = "";
  try {
    host = ref ? new URL(ref.startsWith("http") ? ref : `https://${ref}`).hostname.replace(/^www\./, "") : "";
  } catch {
    host = ref;
  }
  const hay = `${src} ${host}`;
  if (/(^|\W)(fb|facebook|meta)(\W|$)|facebook\.com|fb\.me|fb\.com|m\.facebook|l\.facebook|lm\.facebook/.test(hay)) return "facebook";
  if (/instagram|(^|\W)ig(\W|$)/.test(hay)) return "instagram";
  if (/whatsapp|wa\.me|(^|\W)wa(\W|$)/.test(hay)) return "whatsapp";
  if (/google|gclid|googleads|(^|\W)adwords/.test(hay)) return "google";
  if (/tiktok/.test(hay)) return "tiktok";
  if (/youtube|youtu\.be/.test(hay)) return "youtube";
  if (!src && !host) return "direct";
  if (siteHost && host && (host === siteHost || host.endsWith(`.${siteHost}`))) return "internal";
  return "other";
}

const dayKey = (value: Date, timezone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);

function weekdayHour(value: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(value);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  // Saturday first, the club's week.
  const order = ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"];
  return { weekday: Math.max(0, order.indexOf(wd)), hour };
}

async function periodTotals(from: Date, to: Date) {
  const range = { gte: from, lte: to };
  const [sessions, pageViews, visitors, signups, activations, paid] = await Promise.all([
    db.analyticsSession.count({ where: { startedAt: range } }),
    db.analyticsPageView.count({ where: { enteredAt: range } }),
    db.analyticsSession.findMany({ where: { startedAt: range }, distinct: ["visitorId"], select: { visitorId: true } }),
    db.user.count({ where: { role: "member", adminAccess: false, createdAt: range } }),
    db.userMembership.count({ where: { activatedAt: range } }),
    db.paymentTransaction.aggregate({ where: { status: "paid", purpose: { in: ["membership", "order"] }, paidAt: range }, _sum: { amount: true }, _count: true }),
  ]);
  return {
    sessions,
    pageViews,
    visitors: visitors.length,
    signups,
    activations,
    revenue: Math.round((paid._sum.amount ?? 0) * 100) / 100,
    payments: paid._count,
  };
}

/** Who is on the site right now (last 5 minutes) — cheap enough to refresh every 30 seconds. */
export async function getAnalyticsLive() {
  const now = new Date();
  const since = new Date(now.getTime() - 5 * 60_000);
  const [sessions, pages] = await Promise.all([
    db.analyticsSession.findMany({ where: { lastActivityAt: { gte: since } }, select: { visitorId: true, deviceType: true } }),
    db.analyticsPageView.findMany({ where: { enteredAt: { gte: since } }, select: { path: true, visitorId: true } }),
  ]);
  const pageMap = new Map<string, Set<string>>();
  for (const pv of pages) {
    const path = sanitizeAnalyticsPath(pv.path) || pv.path;
    const set = pageMap.get(path) ?? new Set<string>();
    set.add(pv.visitorId);
    pageMap.set(path, set);
  }
  const devices = new Map<string, number>();
  for (const s of sessions) devices.set(s.deviceType || "unknown", (devices.get(s.deviceType || "unknown") ?? 0) + 1);
  return {
    visitors: new Set(sessions.map((s) => s.visitorId)).size,
    pages: [...pageMap].map(([path, v]) => ({ path, visitors: v.size })).sort((a, b) => b.visitors - a.visitors).slice(0, 8),
    devices: [...devices].map(([name, count]) => ({ name, count })),
    at: now.toISOString(),
  };
}

export async function getAnalyticsInsights(filters: AdminAnalyticsFilters, siteHost?: string | null) {
  const range = dateRange(filters);
  const now = new Date();
  const liveSince = new Date(now.getTime() - 5 * 60_000);
  const span = filters.to.getTime() - filters.from.getTime() + 1;
  const prevTo = new Date(filters.from.getTime() - 1);
  const prevFrom = new Date(prevTo.getTime() - span + 1);

  const [sessions, liveSessions, livePages, newVisitors, signupsRows, activationRows, paidRows, current, previous] = await Promise.all([
    db.analyticsSession.findMany({
      where: { startedAt: range },
      select: { startedAt: true, visitorId: true, referrer: true, utmSource: true, utmCampaign: true, utmMedium: true, city: true, countryCode: true, deviceType: true, isBounce: true, durationSeconds: true, pageViewCount: true },
    }),
    db.analyticsSession.findMany({ where: { lastActivityAt: { gte: liveSince } }, select: { visitorId: true, deviceType: true } }),
    db.analyticsPageView.findMany({ where: { enteredAt: { gte: liveSince } }, select: { path: true, visitorId: true } }),
    db.analyticsVisitor.findMany({ where: { firstSeenAt: range, isBot: false }, select: { id: true } }),
    db.user.findMany({ where: { role: "member", adminAccess: false, createdAt: range }, select: { createdAt: true } }),
    db.userMembership.findMany({ where: { activatedAt: range }, select: { activatedAt: true, paymentAmount: true } }),
    db.paymentTransaction.findMany({ where: { status: "paid", purpose: { in: ["membership", "order"] }, paidAt: range }, select: { paidAt: true, amount: true, purpose: true } }),
    periodTotals(filters.from, filters.to),
    periodTotals(prevFrom, prevTo),
  ]);

  // Live now
  const liveVisitors = new Set(liveSessions.map((s) => s.visitorId)).size;
  const livePageMap = new Map<string, Set<string>>();
  for (const pv of livePages) {
    const path = sanitizeAnalyticsPath(pv.path) || pv.path;
    const set = livePageMap.get(path) ?? new Set<string>();
    set.add(pv.visitorId);
    livePageMap.set(path, set);
  }
  const liveDevices = new Map<string, number>();
  for (const s of liveSessions) liveDevices.set(s.deviceType || "unknown", (liveDevices.get(s.deviceType || "unknown") ?? 0) + 1);

  // Channels
  const channelMap = new Map<Channel, { sessions: number; visitors: Set<string>; bounces: number; duration: number }>();
  const campaignMap = new Map<string, { source: string; medium: string; campaign: string; sessions: number }>();
  const cityMap = new Map<string, number>();
  const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  const sessionVisitors = new Set<string>();
  for (const s of sessions) {
    sessionVisitors.add(s.visitorId);
    const ch = classifyChannel(s.referrer, s.utmSource, siteHost);
    const bucket = channelMap.get(ch) ?? { sessions: 0, visitors: new Set<string>(), bounces: 0, duration: 0 };
    bucket.sessions++;
    bucket.visitors.add(s.visitorId);
    bucket.bounces += s.isBounce ? 1 : 0;
    bucket.duration += s.durationSeconds;
    channelMap.set(ch, bucket);
    if (s.utmCampaign || s.utmSource) {
      const key = `${s.utmSource ?? ""}|${s.utmMedium ?? ""}|${s.utmCampaign ?? ""}`;
      const c = campaignMap.get(key) ?? { source: s.utmSource ?? "—", medium: s.utmMedium ?? "—", campaign: s.utmCampaign ?? "—", sessions: 0 };
      c.sessions++;
      campaignMap.set(key, c);
    }
    if (s.city) cityMap.set(s.city, (cityMap.get(s.city) ?? 0) + 1);
    const { weekday, hour } = weekdayHour(s.startedAt, filters.timezone);
    heat[weekday][hour]++;
  }
  const newSet = new Set(newVisitors.map((v) => v.id));
  let newCount = 0;
  for (const id of sessionVisitors) if (newSet.has(id)) newCount++;

  // Daily business
  const daily = new Map<string, { date: string; signups: number; activations: number; revenue: number; sessions: number }>();
  const bucket = (key: string) => {
    const row = daily.get(key) ?? { date: key, signups: 0, activations: 0, revenue: 0, sessions: 0 };
    daily.set(key, row);
    return row;
  };
  for (let t = filters.from.getTime(); t <= filters.to.getTime(); t += 86_400_000) bucket(dayKey(new Date(t), filters.timezone));
  for (const u of signupsRows) bucket(dayKey(u.createdAt, filters.timezone)).signups++;
  for (const m of activationRows) if (m.activatedAt) bucket(dayKey(m.activatedAt, filters.timezone)).activations++;
  for (const p of paidRows) if (p.paidAt) bucket(dayKey(p.paidAt, filters.timezone)).revenue += p.amount;
  for (const s of sessions) bucket(dayKey(s.startedAt, filters.timezone)).sessions++;

  const revenueByPurpose = { membership: 0, order: 0 };
  for (const p of paidRows) revenueByPurpose[p.purpose === "order" ? "order" : "membership"] += p.amount;

  const change = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : cur > 0 ? null : 0);

  return {
    live: {
      visitors: liveVisitors,
      pages: [...livePageMap].map(([path, v]) => ({ path, visitors: v.size })).sort((a, b) => b.visitors - a.visitors).slice(0, 8),
      devices: [...liveDevices].map(([name, count]) => ({ name, count })),
      at: now.toISOString(),
    },
    channels: [...channelMap]
      .map(([channel, b]) => ({ channel, sessions: b.sessions, visitors: b.visitors.size, bounceRate: safeRate(b.bounces, b.sessions), averageDuration: b.sessions ? Math.round(b.duration / b.sessions) : 0 }))
      .sort((a, b) => b.sessions - a.sessions),
    campaigns: [...campaignMap.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 15),
    cities: [...cityMap].map(([city, count]) => ({ city, count })).sort((a, b) => b.count - a.count).slice(0, 12),
    newVsReturning: { new: newCount, returning: Math.max(0, sessionVisitors.size - newCount) },
    heatmap: heat,
    daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)).map((r) => ({ ...r, revenue: Math.round(r.revenue * 100) / 100 })),
    revenueByPurpose: { membership: Math.round(revenueByPurpose.membership * 100) / 100, order: Math.round(revenueByPurpose.order * 100) / 100 },
    comparison: {
      previousFrom: prevFrom.toISOString(),
      previousTo: prevTo.toISOString(),
      current,
      previous,
      change: Object.fromEntries(Object.keys(current).map((k) => [k, change(current[k as keyof typeof current], previous[k as keyof typeof previous])])) as Record<keyof typeof current, number | null>,
      conversion: { current: safeRate(current.activations, current.visitors), previous: safeRate(previous.activations, previous.visitors) },
    },
  };
}
