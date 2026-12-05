import "server-only";
import { db } from "@/lib/db";
import { sanitizeAnalyticsPath } from "@/lib/analytics/privacy";
import { dateRange, safeRate, type AdminAnalyticsFilters } from "@/lib/analytics/admin-filters";

const TOP_LIMIT = 20;
const VIEW_EVENTS = new Set(["subscription_viewed", "package_viewed", "offer_viewed"]);
const ACTIVE_EVENTS = ["subscription_viewed", "package_viewed", "offer_viewed", "checkout_started", "payment_succeeded", "payment_failed", "membership_activated"];
type Metadata = Record<string, unknown> | null;

function numeric(value: unknown) { return typeof value === "number" && Number.isFinite(value) ? value : 0; }
function day(value: Date, timezone: string) { return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value); }
function metadataValue(metadata: Metadata, key: string) { const value = metadata?.[key]; return typeof value === "string" ? value.slice(0, 80) : undefined; }
function add(map: Map<string, number>, key: string, value = 1) { map.set(key, (map.get(key) ?? 0) + value); }
function ordered(map: Map<string, number>) { return [...map].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count).slice(0, TOP_LIMIT); }
function pageViewActorKey(entry: {
  visitorId: string;
  userId?: string | null;
  visitor?: { userId?: string | null } | null;
}) {
  const userId = entry.userId ?? entry.visitor?.userId;
  return userId ? `user:${userId}` : `visitor:${entry.visitorId}`;
}


/** Sessions keep only the other site's host; older rows may hold a full address, so reduce those too. */
function referrerHost(value: string) {
  try {
    return new URL(value.startsWith("http") ? value : `https://${value}`).hostname.replace(/^www\./, "").slice(0, 120) || "external";
  } catch {
    return "external";
  }
}

async function loadBase(filters: AdminAnalyticsFilters) {
  const range = dateRange(filters);
  const eventWhere = { createdAt: range, ...(filters.eventName ? { eventName: filters.eventName } : {}), ...(filters.entityType ? { entityType: filters.entityType } : {}) };
  const [pageViews, sessions, events] = await Promise.all([
    db.analyticsPageView.findMany({
      where: { enteredAt: range },
      select: {
        visitorId: true,
        userId: true,
        sessionId: true,
        path: true,
        enteredAt: true,
        durationSeconds: true,
        exitedAt: true,
        visitor: {
          select: {
            userId: true,
            countryCode: true,
            countryName: true,
            deviceType: true,
            browser: true,
            operatingSystem: true,
          },
        },
      },
    }),
    db.analyticsSession.findMany({
      where: {
        OR: [
          { startedAt: range },
          { lastActivityAt: range },
        ],
      },
      select: {
        id: true,
        startedAt: true,
        durationSeconds: true,
        pageViewCount: true,
        isBounce: true,
        landingPage: true,
        exitPage: true,
        referrer: true,
        visitorId: true,
      },
    }),
    db.analyticsEvent.findMany({
      where: eventWhere,
      select: {
        eventName: true,
        entityType: true,
        entityId: true,
        entityName: true,
        metadata: true,
        createdAt: true,
        visitorId: true,
        userId: true,
      },
    }),
  ]);
  const filteredEvents = filters.source ? events.filter((event) => metadataValue(event.metadata as Metadata, "source") === filters.source) : events;
  return { pageViews, sessions, events: filteredEvents };
}

export async function getAnalyticsOverview(filters: AdminAnalyticsFilters) {
  const { pageViews, sessions, events } = await loadBase(filters);

  // Financial truth comes from persisted paid transactions,
  // never from analytics events which may be missing historically.
  const paidTransactions = await db.paymentTransaction.findMany({
    where: {
      status: "paid",
      purpose: { in: ["membership", "order"] },
      paidAt: dateRange(filters),
    },
    select: {
      id: true,
      amount: true,
      currency: true,
    },
  });

  const voiceSessions = filters.source
    ? []
    : await db.voiceRealtimeSession.findMany({
        where: {
          startedAt: dateRange(filters),
        },
        select: {
          userId: true,
          startedAt: true,
          connectedAt: true,
          finalizedAt: true,
          billableSeconds: true,
          terminationReason: true,
        },
      });
  const count = (name: string) => events.filter((event) => event.eventName === name).length;
  const views = events.filter((event) => VIEW_EVENTS.has(event.eventName)).length;
  // Event success remains for behavioral funnel only.
  const trackedSucceeded = count("payment_succeeded");
  const activated = count("membership_activated");
  const checkout = count("checkout_started");

  // Financial payment count/value comes from PaymentTransaction.
  const succeeded = paidTransactions.length;

  const currencies = new Map<string, { currency: string; value: number; payments: number }>();

  for (const tx of paidTransactions) {
    const currency = tx.currency || "UNKNOWN";
    const current =
      currencies.get(currency) ??
      { currency, value: 0, payments: 0 };

    current.value += Number(tx.amount || 0);
    current.payments += 1;
    currencies.set(currency, current);
  }
  const currencyBreakdown = [...currencies.values()].map((entry) => ({
    ...entry,
    averageValue: entry.payments ? entry.value / entry.payments : 0,
  }));

  const aiEvents = events.filter(
    (event) => event.entityType === "ai_coach",
  );

  const aiActorKey = (event: (typeof aiEvents)[number]) =>
    event.userId
      ? `user:${event.userId}`
      : event.visitorId
        ? `visitor:${event.visitorId}`
        : event.entityId
          ? `chat-session:${event.entityId}`
          : null;

  const uniqueAiActors = (eventName: string) =>
    new Set(
      aiEvents
        .filter((event) => event.eventName === eventName)
        .map(aiActorKey)
        .filter((value): value is string => Boolean(value)),
    ).size;

  const aiOpens = aiEvents.filter(
    (event) => event.eventName === "ai_coach_open",
  ).length;

  const aiMessages = aiEvents.filter(
    (event) => event.eventName === "ai_coach_message",
  ).length;

  const aiResponses = aiEvents.filter(
    (event) => event.eventName === "ai_coach_response",
  ).length;

  const aiErrors = aiEvents.filter(
    (event) => event.eventName === "ai_coach_error",
  ).length;

  const voiceStarted = voiceSessions.length;
  const voiceConnected = voiceSessions.filter(
    (entry) => entry.connectedAt !== null,
  ).length;
  const voiceFinalized = voiceSessions.filter(
    (entry) => entry.finalizedAt !== null,
  ).length;
  const voiceTotalSeconds = voiceSessions.reduce(
    (sum, entry) => sum + Math.max(0, entry.billableSeconds),
    0,
  );

  const voiceTerminationMap = new Map<string, number>();
  for (const entry of voiceSessions) {
    const reason = entry.terminationReason ?? "active";
    voiceTerminationMap.set(
      reason,
      (voiceTerminationMap.get(reason) ?? 0) + 1,
    );
  }

  const voiceTerminationReasons = [...voiceTerminationMap.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);

  return {
    traffic: { visitors: new Set(pageViews.map(pageViewActorKey)).size, sessions: sessions.length, pageViews: pageViews.length, uniquePageViews: new Set(pageViews.map((entry) => `${pageViewActorKey(entry)}:${entry.path}`)).size, averageSessionDuration: sessions.length ? sessions.reduce((sum, entry) => sum + entry.durationSeconds, 0) / sessions.length : 0, averagePageViewDuration: pageViews.length ? pageViews.reduce((sum, entry) => sum + entry.durationSeconds, 0) / pageViews.length : 0, bounceRate: safeRate(sessions.filter((entry) => entry.isBounce).length, sessions.length) },
    business: { subscriptionViews: count("subscription_viewed"), packageViews: count("package_viewed"), offerViews: count("offer_viewed"), checkoutStarted: checkout, paymentSucceeded: succeeded, paymentFailed: count("payment_failed"), membershipActivated: activated },
    aiCoach: {
      opens: aiOpens,
      uniqueVisitorsOpened: uniqueAiActors("ai_coach_open"),
      messages: aiMessages,
      uniqueVisitorsMessaged: uniqueAiActors("ai_coach_message"),
      responses: aiResponses,
      errors: aiErrors,
      responseSuccessRate: safeRate(aiResponses, aiMessages),
      voice: {
        available: !filters.source,
        sessionsStarted: voiceStarted,
        sessionsConnected: voiceConnected,
        uniqueUsers: new Set(
          voiceSessions.map((entry) => entry.userId),
        ).size,
        sessionsFinalized: voiceFinalized,
        totalBillableSeconds: voiceTotalSeconds,
        averageBillableSeconds: voiceFinalized
          ? voiceTotalSeconds / voiceFinalized
          : 0,
        connectionRate: safeRate(
          voiceConnected,
          voiceStarted,
        ),
        terminationReasons: voiceTerminationReasons,
      },
    },
    revenue: { successfulPaymentValue: currencyBreakdown.length === 1 ? currencyBreakdown[0]!.value : null, currencyBreakdown, averageSuccessfulPaymentValue: currencyBreakdown.length === 1 ? currencyBreakdown[0]!.averageValue : null },
    conversion: { viewToCheckoutRate: safeRate(checkout, views), checkoutToPaymentRate: safeRate(trackedSucceeded, checkout), paymentToActivationRate: safeRate(activated, trackedSucceeded), overallViewToActivationRate: safeRate(activated, views) },
  };
}

export async function getAnalyticsTraffic(filters: AdminAnalyticsFilters) {
  const { pageViews, sessions } = await loadBase(filters);
  const daily = new Map<string, { date: string; visitors: Set<string>; sessions: number; pageViews: number; duration: number; bounces: number }>();
  for (const entry of pageViews) { const key = day(entry.enteredAt, filters.timezone); const bucket = daily.get(key) ?? { date: key, visitors: new Set(), sessions: 0, pageViews: 0, duration: 0, bounces: 0 }; bucket.visitors.add(pageViewActorKey(entry)); bucket.pageViews++; bucket.duration += entry.durationSeconds; daily.set(key, bucket); }
  for (const entry of sessions) { const key = day(entry.startedAt, filters.timezone); const bucket = daily.get(key) ?? { date: key, visitors: new Set(), sessions: 0, pageViews: 0, duration: 0, bounces: 0 }; bucket.sessions++; bucket.bounces += entry.isBounce ? 1 : 0; daily.set(key, bucket); }
  const pages = new Map<string, { path: string; views: number; visitors: Set<string>; duration: number; exits: number }>();
  for (const entry of pageViews) { const path = sanitizeAnalyticsPath(entry.path) ?? "/"; const item = pages.get(path) ?? { path, views: 0, visitors: new Set(), duration: 0, exits: 0 }; item.views++; item.visitors.add(pageViewActorKey(entry)); item.duration += entry.durationSeconds; item.exits += entry.exitedAt ? 1 : 0; pages.set(path, item); }
  const top = [...pages.values()].map((item) => ({ path: item.path, views: item.views, uniqueVisitors: item.visitors.size, averageDuration: item.views ? item.duration / item.views : 0, exits: item.exits })).sort((a, b) => b.views - a.views).slice(0, TOP_LIMIT);
  const landing = new Map<string, number>(), exit = new Map<string, number>(), referrer = new Map<string, number>();
  for (const entry of sessions) { if (entry.landingPage) add(landing, sanitizeAnalyticsPath(entry.landingPage) ?? "/"); if (entry.exitPage) add(exit, sanitizeAnalyticsPath(entry.exitPage) ?? "/"); if (entry.referrer) add(referrer, referrerHost(entry.referrer)); }
  const devices = new Map<string, Set<string>>();
  const browsers = new Map<string, Set<string>>();
  const countries = new Map<string, Set<string>>();
  // Device + system together ("mobile|iOS", "desktop|Windows") so the page can say iPhone / Android / laptop.
  const platforms = new Map<string, Set<string>>();

  for (const entry of pageViews) {
    const visitor = entry.visitor;

    const device = visitor?.deviceType ?? "Unknown";
    const browser = visitor?.browser ?? "Unknown";
    const country =
      visitor?.countryName ??
      visitor?.countryCode ??
      "Unknown";

    if (!devices.has(device)) devices.set(device, new Set());
    devices.get(device)!.add(pageViewActorKey(entry));

    if (!browsers.has(browser)) browsers.set(browser, new Set());
    browsers.get(browser)!.add(pageViewActorKey(entry));

    if (!countries.has(country)) countries.set(country, new Set());
    countries.get(country)!.add(pageViewActorKey(entry));

    const platform = `${device}|${visitor?.operatingSystem ?? "Unknown"}`;
    if (!platforms.has(platform)) platforms.set(platform, new Set());
    platforms.get(platform)!.add(pageViewActorKey(entry));
  }

  const breakdown = (map: Map<string, Set<string>>) =>
    [...map.entries()]
      .map(([name, visitors]) => ({
        name,
        visitors: visitors.size,
      }))
      .sort((a, b) => b.visitors - a.visitors)
      .slice(0, TOP_LIMIT);

  return {
    daily: [...daily.values()]
      .map((entry) => ({
        date: entry.date,
        visitors: entry.visitors.size,
        sessions: entry.sessions,
        pageViews: entry.pageViews,
        averageDuration: entry.pageViews
          ? entry.duration / entry.pageViews
          : 0,
        bounceRate: safeRate(entry.bounces, entry.sessions),
      }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    topPages: top,
    landingPages: ordered(landing).map(({ key, count }) => ({
      path: key,
      count,
    })),
    exitPages: ordered(exit).map(({ key, count }) => ({
      path: key,
      count,
    })),
    topReferrers: ordered(referrer).map(({ key, count }) => ({
      referrer: key,
      count,
    })),
    deviceBreakdown: breakdown(devices),
    browserBreakdown: breakdown(browsers),
    countryBreakdown: breakdown(countries),
    platformBreakdown: breakdown(platforms),
  };
}

export async function getAnalyticsEvents(filters: AdminAnalyticsFilters) {
  const { events } = await loadBase(filters);
  const totals = new Map<string, number>(), daily = new Map<string, number>(), entities = new Map<string, { entityType: string | null; entityId: string | null; entityName: string | null; count: number; successfulValue: number }>(), methods = new Map<string, number>(), failures = new Map<string, number>();
  for (const event of events) { add(totals, event.eventName); add(daily, day(event.createdAt, filters.timezone)); const metadata = event.metadata as Metadata; const key = `${event.entityType ?? "unknown"}:${event.entityId ?? ""}:${event.entityName ?? ""}`; const entity = entities.get(key) ?? { entityType: event.entityType, entityId: event.entityId, entityName: event.entityName, count: 0, successfulValue: 0 }; entity.count++; if (event.eventName === "payment_succeeded") entity.successfulValue += numeric(metadata?.value); entities.set(key, entity); const method = metadataValue(metadata, "paymentMethodType"); const failure = metadataValue(metadata, "failureCategory"); if (method) add(methods, method); if (failure) add(failures, failure); }
  return { totalsByEventName: ordered(totals).map(({ key, count }) => ({ eventName: key, count })), dailySeries: [...daily].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)), topEntities: [...entities.values()].sort((a, b) => b.count - a.count).slice(0, TOP_LIMIT), successFailure: { success: events.filter((event) => event.eventName === "payment_succeeded").length, failure: events.filter((event) => event.eventName === "payment_failed").length }, paymentMethodBreakdown: ordered(methods).map(({ key, count }) => ({ paymentMethodType: key, count })), failureCategoryBreakdown: ordered(failures).map(({ key, count }) => ({ failureCategory: key, count })) };
}

export async function getAnalyticsConversions(filters: AdminAnalyticsFilters) {
  const { events } = await loadBase(filters);
  const funnel = (entityType?: string, includeOrders = false) => { const subset = events.filter((entry) => !entityType || entry.entityType === entityType); const views = subset.filter((entry) => VIEW_EVENTS.has(entry.eventName)).length; const checkoutStarted = subset.filter((entry) => entry.eventName === "checkout_started").length; const paymentSucceeded = subset.filter((entry) => entry.eventName === "payment_succeeded").length; const membershipActivated = includeOrders ? 0 : subset.filter((entry) => entry.eventName === "membership_activated").length; return { views, checkoutStarted, paymentSucceeded, membershipActivated, viewToCheckoutRate: safeRate(checkoutStarted, views), checkoutToPaymentRate: safeRate(paymentSucceeded, checkoutStarted), paymentToActivationRate: includeOrders ? 0 : safeRate(membershipActivated, paymentSucceeded), totalRate: includeOrders ? safeRate(paymentSucceeded, checkoutStarted) : safeRate(membershipActivated, views) }; };
  // Store orders straight from the orders table, so cash-on-delivery orders count too (they never go through
  // online payment, so the payment events alone miss them). Cohort: orders placed in the period.
  const range = dateRange(filters);
  const storeWhere = { businessUnit: "store", createdAt: range };
  let storeOrders: { placed: number; confirmed: number; delivered: number; cancelled: number } | null = null;
  try {
    const [placed, confirmed, delivered, cancelled] = await Promise.all([
      db.order.count({ where: storeWhere }),
      db.order.count({ where: { ...storeWhere, confirmedAt: { not: null } } }),
      db.order.count({ where: { ...storeWhere, status: "delivered" } }),
      db.order.count({ where: { ...storeWhere, status: { in: ["cancelled", "returned"] } } }),
    ]);
    storeOrders = { placed, confirmed, delivered, cancelled };
  } catch {
    storeOrders = null;
  }
  return {
    definition: "event-based",
    membershipFunnel: funnel(),
    byEntityType: ["subscription", "package", "offer"].map((entityType) => ({ entityType, ...funnel(entityType) })),
    storeFunnel: { entityType: "order", ...funnel("order", true) },
    ...(storeOrders ? { storeOrders } : {}),
  };
}
