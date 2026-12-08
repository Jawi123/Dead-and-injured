// Bored Together service worker: makes the app installable and shows push notifications.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {}); // network only — the game is live, nothing to cache
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: "Bored Together", body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Bored Together", {
    body: d.body || "", tag: d.tag || "bt", renotify: true, icon: "/icon-192.png", badge: "/badge.png", data: { url: d.url || "/" }, vibrate: [60, 40, 60]
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) if ("focus" in c) return c.focus();
    return self.clients.openWindow(e.notification.data && e.notification.data.url || "/");
  }));
});
