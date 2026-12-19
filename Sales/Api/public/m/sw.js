/* ออกพบลูกค้า (/m/) : ให้เปิดหน้าได้ตอนสัญญาณไม่ดี
   - เก็บเฉพาะเปลือกหน้า (HTML / CSS / JS ของ /m/ และ /shared/) ไม่เก็บข้อมูลจาก /api/ (ข้อมูลลูกค้าไม่ค้างในเครื่อง)
   - หน้า : ลองเน็ตก่อน ถ้าไม่ได้ใช้ฉบับที่เก็บไว้  ไฟล์ประกอบ : ใช้ที่เก็บไว้ แล้วอัปเดตเบื้องหลัง
   - เปลี่ยน V เมื่อแก้รายการไฟล์ */
const V = "m-v1";
const SHELL = ["/m/", "/m/manifest.webmanifest", "/m/icon.svg", "/shared/sales.css", "/shared/auth.js", "/shared/nav.js"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { credentials: "same-origin" })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then(r => {
      /* เก็บเฉพาะหน้าที่เปิดได้จริง ไม่เก็บหน้าเข้าระบบที่ถูกส่งต่อมา */
      if (r.ok && !r.redirected && u.pathname.startsWith("/m/")) { const c = r.clone(); caches.open(V).then(x => x.put("/m/", c)); }
      return r;
    }).catch(() => caches.match("/m/")));
    return;
  }
  if (!SHELL.includes(u.pathname)) return;
  e.respondWith(caches.match(u.pathname).then(hit => {
    const net = fetch(e.request).then(r => { if (r.ok && !r.redirected) { const c = r.clone(); caches.open(V).then(x => x.put(u.pathname, c)); } return r; });
    return hit || net;
  }));
});
