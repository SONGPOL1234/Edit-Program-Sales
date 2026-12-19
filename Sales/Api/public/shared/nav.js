/* แถบนำทางกลาง : ทุกหน้าโหลดไฟล์นี้ใน <head> ต่อจาก auth.js
   - เติม "เมนู · โมดูลของหน้า" ไว้หน้าลิงก์ใน <span class="nav"> ของแถบหัว  ในหน้าเขียนเฉพาะลิงก์ของหน้านั้นเอง
   - หน้าเมนูของโมดูล (hub) แสดงทุกโมดูล โมดูลปัจจุบันเป็นตัวหนา
   - โมดูลที่จำกัดบทบาทซ่อนพร้อมตัวคั่น
   เพิ่มโมดูล เปลี่ยนชื่อ หรือย้ายโฟลเดอร์หน้าจอ แก้ที่ MODS ที่เดียว (dirs = โฟลเดอร์ชั้นแรกของที่อยู่หน้าจอ) */
(function () {
  "use strict";
  const MGR = "SALES_MGR GM MD ADMIN";
  const HOME = "/home/";
  const MODS = [
    { id: "sales", hub: "/sales/", dirs: ["sales", "quotation", "quotation-calibration"] },
    { id: "crm", hub: "/crm/", dirs: ["crm", "customers", "my-work", "pipeline", "recall", "status", "track", "docs", "insights", "sales-overview", "m"] },
    { id: "account", hub: "/finance/menu.html", roles: "ACCOUNT " + MGR, dirs: ["finance", "account"] },
    { id: "training", hub: "/training/menu.html", dirs: ["training"] },
    { id: "repair", hub: "/repair/menu.html", dirs: ["repair"] },
    { id: "procurement", hub: "/procurement/menu.html", dirs: ["procurement"] },
    { id: "product", hub: "/product/menu.html", dirs: ["product"] },
    { id: "rental", hub: "/rental/menu.html", dirs: ["rental"] },
    { id: "kpi", hub: "/kpi/menu.html", roles: MGR, dirs: ["kpi"] },
    { id: "ops", hub: "/ops/", roles: MGR, dirs: ["ops"] },
  ];
  window.SalesNav = { MODS: MODS, HOME: HOME };

  const el = (tag, text, attrs) => {
    const e = document.createElement(tag);
    if (text) e.textContent = text;
    Object.keys(attrs || {}).forEach(k => e.setAttribute(k, attrs[k]));
    return e;
  };
  /* รายการของโมดูล : ตัวคั่นอยู่ในชิ้นเดียวกัน ซ่อนแล้วไม่เหลือจุดค้าง */
  function modItem(m, current) {
    const s = el("span", " · ", m.roles ? { "data-roles": m.roles } : null);
    s.appendChild(current ? el("b", m.id, { "aria-current": "page" }) : el("a", m.id, { href: m.hub }));
    return s;
  }

  function build() {
    const nav = document.querySelector("header .nav");
    const path = location.pathname.replace(/index\.html$/, "");
    if (!nav || nav.querySelector(".nav-g") || path === HOME) return;
    const dir = path.split("/")[1] || "";
    const mod = MODS.find(m => m.dirs.includes(dir));
    const g = el("span", "", { class: "nav-g" });
    g.appendChild(el("a", "เมนู", { href: HOME }));
    if (mod && path === mod.hub) MODS.forEach(m => g.appendChild(modItem(m, m === mod)));
    else if (mod) g.appendChild(modItem(mod, false));
    if (nav.textContent.trim()) g.appendChild(document.createTextNode(" · "));
    nav.insertBefore(g, nav.firstChild);
    /* auth.js ซ่อน [data-roles] ตอนวาดแถบหัว  ถ้าวาดไปก่อนแล้วให้ซ่อนเองที่นี่ */
    if (window.authReady) {
      window.authReady.then(u => {
        g.querySelectorAll("[data-roles]").forEach(s => {
          if (!s.dataset.roles.split(/[\s,]+/).some(r => u.roles.includes(r))) s.style.display = "none";
        });
      });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();

  /* Global Search (Ctrl+K) : โหลดครั้งเดียวต่อหน้า (ข้ามเมื่อไม่มี DOM จริง เช่นชุดทดสอบ nav) */
  if (typeof document.querySelector === "function" && document.head && document.createElement
      && !document.querySelector('script[src*="shared/search.js"]')) {
    const navSrc = (document.querySelector('script[src*="shared/nav.js"]') || {}).src || "/shared/nav.js";
    const s = document.createElement("script");
    s.src = String(navSrc).replace(/nav\.js.*$/, "search.js");
    document.head.appendChild(s);
  }
})();
