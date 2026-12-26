// Service worker: makes the site installable (and packageable for Play) and shows phone alerts.
// It does no caching: every request still goes to the network.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

// The page registers this file as /sw.js?api=<API address>, so opens can be reported from here.
const API = new URL(self.location.href).searchParams.get("api") || "";

// A push message is JSON: { title, body, url, tag, silent, b }. `b` is set on messages sent from admin.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch {}
  e.waitUntil(self.registration.showNotification(d.title || "Bhojaa", {
    body: d.body || "",
    icon: "/icons/icon-192.png",
    // The small white shape in the phone's status bar. Without it Android shows a blank square.
    badge: "/icons/badge-96.png",
    tag: d.tag || undefined,
    silent: !!d.silent,
    data: { url: d.url || "/", b: d.b || "" }
  }));
});

async function reportOpen(id) {
  if (!id || !API) return;
  try {
    const sub = await self.registration.pushManager.getSubscription();
    await fetch(API + "/api/push/open", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, endpoint: sub ? sub.endpoint : "" })
    });
  } catch {}
}

// Tapping an alert opens its page, in the app window that is already open when there is one.
async function openPage(path) {
  const url = new URL(path || "/", self.location.origin).href;
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const win = wins.find((w) => "focus" in w);
  if (!win) return self.clients.openWindow(url);
  await win.focus();
  try { return await win.navigate(url); } catch { return self.clients.openWindow(url); }
}

self.addEventListener("notificationclick", (e) => {
  const d = e.notification.data || {};
  e.notification.close();
  e.waitUntil(Promise.all([reportOpen(d.b), openPage(d.url)]));
});
