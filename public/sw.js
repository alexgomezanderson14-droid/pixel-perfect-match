// FestAlfàs PWA update worker.
// Deliberately does not cache HTML or application assets: Cloudflare remains the
// source of truth, so installed windows cannot get stuck on an obsolete bundle.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
