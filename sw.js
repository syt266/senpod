/* 简听大学 senpod — Service Worker
   预缓存应用壳;音频走 cache-first(离线听);其余资源 stale-while-revalidate。
   发新内容时把 VERSION 号 +1。 */
const VERSION = "senpod-v12";
/* 音频全量缓冲备忘(命中缓存切分片时避免每个 Range 请求都重读整个文件) */
const audioBufs = new Map();
const SHELL = [
  "index.html",
  "assets/css/style.css",
  "assets/js/app.js",
  "assets/fonts/fusion-pixel/index.css",
  "assets/fonts/fusion-pixel/files/fusion-pixel-12px-proportional-sc-latin-400-normal.woff2",
  "assets/hero.webp",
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

  /* 音频策略:
     - 缓存命中 + Range:从全量缓存切 206 分片(回 200 全量会被 Chromium 判成
       "内容从头开始",seek 打回 0);全量缓冲按 URL 记忆,别每个分片都重读。
     - 缓存命中 + 无 Range:直接回缓存全量。
     - 未缓存 + Range:带 Range 头直传网络(部署端支持 206),秒级跳到断点,
       分片不进缓存。
     - 未缓存 + 无 Range(存离线按钮):抓全量存档再返回。 */
  if (url.pathname.includes("/audio/")) {
    e.respondWith((async () => {
      const hit = await caches.match(url.href);
      const range = req.headers.get("range");
      if (hit && range) {
        const m = range.match(/bytes=(\d+)-(\d*)/);
        if (m) {
          let buf = audioBufs.get(url.href);
          if (!buf) {
            buf = await hit.arrayBuffer();
            audioBufs.set(url.href, buf);
            while (audioBufs.size > 2) audioBufs.delete(audioBufs.keys().next().value);
          }
          const start = Math.min(Number(m[1]), buf.byteLength - 1);
          const end = m[2] ? Math.min(Number(m[2]), buf.byteLength - 1) : buf.byteLength - 1;
          const chunk = buf.slice(start, end + 1);
          return new Response(chunk, {
            status: 206,
            headers: {
              "Content-Type": hit.headers.get("Content-Type") || "audio/mpeg",
              "Content-Range": `bytes ${start}-${end}/${buf.byteLength}`,
              "Content-Length": String(chunk.byteLength),
              "Accept-Ranges": "bytes",
            },
          });
        }
      }
      if (hit) return hit;
      if (range) return fetch(req);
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
