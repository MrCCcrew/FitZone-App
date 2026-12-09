/* ─── FitZone Service Worker ─────────────────────────────────────────────── */

self.addEventListener("install", (_event) => { self.skipWaiting(); });

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/* ─── Push Notifications ─────────────────────────────────────────────────── */

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload = { title: "FitZone", body: "", url: "/" };
  try { payload = Object.assign(payload, event.data.json()); } catch {}

  // A customer asked AI Coach for a staff member: show it as a ringing call.
  if (payload.kind === "support_call") {
    event.waitUntil(
      Promise.all([
        self.registration.showNotification(payload.title, {
          body: payload.body,
          icon: "/brand/logo.png",
          badge: "/fitzone-logo.jpeg",
          data: { url: payload.url || "/admin?section=chat", kind: "support_call", sessionId: payload.sessionId || null },
          tag: "fitzone-support-call-" + (payload.sessionId || "x"),
          renotify: true,
          requireInteraction: true,
          vibrate: [700, 300, 700, 300, 700, 300, 700, 900, 700, 300, 700, 300, 700],
          actions: [
            { action: "accept", title: "✅ رد" },
            { action: "decline", title: "✖ تجاهل" },
          ],
        }),
        // Pages that are open start their own ringtone straight away.
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
          list.forEach(function (client) {
            client.postMessage({ type: "fitzone-support-call", sessionId: payload.sessionId || null });
          });
        }),
      ])
    );
    return;
  }

  // Her order's courier is calling from his app: ring until she opens the site and answers there.
  if (payload.kind === "courier_call") {
    event.waitUntil(
      Promise.all([
        self.registration.showNotification(payload.title, {
          body: payload.body,
          icon: "/brand/logo.png",
          badge: "/fitzone-logo.jpeg",
          data: { url: payload.url || "/?courierCall=1", kind: "courier_call" },
          tag: "fitzone-courier-call",
          renotify: true,
          requireInteraction: true,
          vibrate: [700, 300, 700, 300, 700, 300, 700, 900, 700, 300, 700],
          actions: [{ action: "open", title: "📞 افتحي وردي" }],
        }),
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
          list.forEach(function (client) {
            client.postMessage({ type: "fitzone-courier-call" });
          });
        }),
      ])
    );
    return;
  }

  // A customer ordered from a shop: ring the shop's device until someone opens the portal.
  if (payload.kind === "supplier_order") {
    event.waitUntil(
      Promise.all([
        self.registration.showNotification(payload.title, {
          body: payload.body,
          icon: "/brand/logo.png",
          badge: "/fitzone-logo.jpeg",
          data: { url: payload.url || "/admin?section=supplier-portal", kind: "supplier_order" },
          tag: "fitzone-supplier-order",
          renotify: true,
          requireInteraction: true,
          vibrate: [700, 300, 700, 300, 700, 300, 700],
          actions: [{ action: "open", title: "📦 افتح الأوردر" }],
        }),
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
          list.forEach(function (client) {
            client.postMessage({ type: "fitzone-supplier-order" });
          });
        }),
      ])
    );
    return;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/fitzone-logo.jpeg",
      badge: "/fitzone-logo.jpeg",
      data: { url: payload.url || "/" },
      vibrate: [200, 100, 200],
      tag: "fitzone-push",
      renotify: true,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  if (data.kind === "support_call" && event.action === "decline") return;

  let url = data.url || "/";
  if (data.kind === "support_call") url += (url.indexOf("?") >= 0 ? "&" : "?") + "answer=1";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(function (windowClients) {
        for (var i = 0; i < windowClients.length; i++) {
          var client = windowClients[i];
          if ("focus" in client) {
            client.navigate(url);
            return client.focus();
          }
        }
        if (self.clients.openWindow) return self.clients.openWindow(url);
      })
  );
});
