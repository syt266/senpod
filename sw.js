/* 简听大学 senpod — Service Worker
   预缓存应用壳;音频走 cache-first(离线听);其余资源 stale-while-revalidate。
   发新内容时把 VERSION 号 +1。 */
const VERSION = "senpod-v6";
const SHELL = [
  "index.html",
  "assets/css/style.css",
  "assets/js/app.js",
  "assets/fonts/noto-serif-sc.css",
  "data/episodes.json",
  "manifest.webmanifest",
  "assets/icons/favicon.svg",
  "assets/icons/apple-touch-icon.png",
  "assets/icons/icon-192.png",
  "assets/icons/icon-512.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  /* 页面导航:网络优先,断网回壳 */
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).catch(() => caches.match("index.html"))
    );
    return;
  }

  /* 音频:cache-first,首次抓全量存起来(对 Range 请求回 200 全量即可) */
  if (url.pathname.includes("/audio/")) {
    e.respondWith((async () => {
      const hit = await caches.match(url.href);
      if (hit) return hit;
      const full = await fetch(new Request(url.href));
      if (full.ok) {
        const c = await caches.open(VERSION);
        c.put(url.href, full.clone());
      }
      return full;
    })());
    return;
  }

  /* 其余同源资源:SWR */
  e.respondWith((async () => {
    const hit = await caches.match(req);
    const net = fetch(req).then(res => {
      if (res.ok) caches.open(VERSION).then(c => c.put(req, res.clone()));
      return res;
    }).catch(() => hit);
    return hit || net;
  })());
});
