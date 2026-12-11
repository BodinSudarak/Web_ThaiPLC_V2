// ThaiPLC IoT V2 Lightweight Service Worker — Cache App Shell เท่านั้น (ไม่แคช /api/* หรือ SSE)
const CACHE_NAME = 'thaiplc-v2-shell-v10';
const SHELL_ASSETS = [
  '/assets/css/app.css',
  '/assets/css/dashboard.css',
  '/assets/css/v2.css',
  '/assets/js/app.js',
  '/assets/js/ext-health.js',
  '/assets/js/ext-audit.js',
  '/assets/js/ext-guard.js',
  '/assets/js/ext-mutes.js',
  '/assets/js/ext-explorer.js',
  '/assets/js/ext-reports.js',
  '/assets/js/ext-calc.js',
  '/assets/js/ext-widgets.js',
  '/assets/js/ext-branding.js',
  '/assets/js/ext-mobile.js',
  '/assets/js/ext-i18n.js',
  '/assets/vendor/chart.umd.min.js',
  '/assets/vendor/hammer.min.js',
  '/assets/vendor/chartjs-plugin-zoom.min.js',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // ห้ามแคช API, SSE, Healthz, Manifest หรือ Uploads
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/') || url.pathname === '/healthz' || url.pathname === '/manifest.json') {
    return;
  }
  // HTML: Network-first (ให้ Session Redirect ทำงานถูกต้องเสมอ)
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }
  // Static shell assets: Network-first with cache fallback (อัปเดตโค้ดใหม่ได้ทันทีเมื่อออนไลน์)
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(req))
    );
  }
});
