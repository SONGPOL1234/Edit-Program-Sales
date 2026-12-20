/* เข้าระบบ : ทุกหน้าโหลดไฟล์นี้ใน <head> ต่อจาก sales.css
   - ถามผู้ที่เข้าระบบจาก /api/auth/me  ได้ window.AUTH และ window.authReady (Promise)
   - แสดงชื่อ บทบาท เปลี่ยนรหัสผ่าน ออกจากระบบ ที่แถบหัว  ช่อง "ผู้บันทึก" เดิมซ่อนไว้ (ชื่อมาจากการเข้าระบบ)
   - API ตอบ 401 = ส่งไปหน้า login   403 + mustChange = ส่งไปเปลี่ยนรหัสผ่าน */
(function () {
  "use strict";
  const here = () => location.pathname + location.search + location.hash;
  const toLogin = q => { location.href = "/login.html?" + (q ? q + "&" : "") + "next=" + encodeURIComponent(here()); };
  const realFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const r = await realFetch(input, init);
    const url = String(input && input.url ? input.url : input);
    if (url.includes("/api/") && !url.includes("/api/auth/login")) {
      if (r.status === 401) toLogin("");
      else if (r.status === 403) r.clone().json().then(j => { if (j && j.mustChange) toLogin("change=1"); }).catch(() => {});
    }
    return r;
  };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  /* วันที่จะแสดงเป็น 09-Dec-2026  เวลาต่อท้ายถ้ามี  ช่อง input type=date ยังใช้ค่าปี-เดือน-วัน */
  window.fmtDate = function (s) {
    s = s == null ? "" : String(s);
    const m = /^(\d{4})-(\d{2})-(\d{2})(.*)$/.exec(s);
    if (!m) return s;
    const mon = MON[Number(m[2]) - 1];
    if (!mon) return s;
    const clock = /^[T ](\d{2}:\d{2})/.exec(m[4] || "");
    return m[3] + "-" + mon + "-" + m[1] + (clock ? " " + clock[1] : "");
  };
  const ready = fn => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", fn) : fn());

  window.authReady = realFetch("/api/auth/me", { credentials: "same-origin" })
    .then(r => (r.ok ? r.json() : Promise.reject(r.status)))
    .then(j => {
      const u = j.user;
      window.AUTH = u;
      window.AUTH.can = (...roles) => u.roles.some(x => roles.includes(x));
      try { localStorage.setItem("quotation_user", u.name); } catch (_) { /* โหมดส่วนตัว */ }
      ready(() => paint(u, j.roleText || {}));
      return u;
    })
    .catch(e => {
      /* ไม่มีสัญญาณ (เปิดจากเครื่องตอนออฟไลน์ เช่น หน้า /m/) : อย่าส่งไปหน้าเข้าระบบซึ่งโหลดไม่ได้ แจ้งแล้วรอ */
      if (typeof e !== "number" && !navigator.onLine) {
        ready(() => document.body.insertAdjacentHTML("afterbegin", '<p class="err" style="padding:8px 12px">ไม่มีสัญญาณ : ข้อมูลจะโหลดเมื่อกลับมาออนไลน์</p>'));
        window.addEventListener("online", () => location.reload(), { once: true });
      } else toLogin("");
      return new Promise(() => {});
    });

  function paint(u, roleText) {
    /* ลิงก์ / การ์ดที่ใช้ได้เฉพาะบางบทบาท : data-roles="ACCOUNT SALES_MGR GM MD ADMIN" ผู้ใช้ไม่มีบทบาทนั้นจะไม่เห็น */
    document.querySelectorAll("[data-roles]").forEach(el => {
      if (!el.dataset.roles.split(/[\s,]+/).some(r => u.roles.includes(r))) el.style.display = "none";
    });
    /* ช่องชื่อผู้บันทึกเดิม : ใส่ชื่อจากการเข้าระบบแล้วซ่อน */
    document.querySelectorAll("#uName").forEach(el => {
      el.value = u.name; el.readOnly = true;
      const lb = el.closest("label"); (lb || el).style.display = "none";
    });
    const h = document.querySelector("header");
    if (!h || h.querySelector(".who")) return;
    const admin = u.roles.includes("ADMIN");
    const w = document.createElement("span");
    w.className = "who";
    w.innerHTML = `<b title="${esc(u.login)}">${esc(u.name)}</b><span class="roles">${u.roles.map(r => esc(roleText[r] || r)).join(" · ")}</span>`
      + (admin ? `<a href="/admin/users.html">ผู้ใช้</a>` : "")
      + `<a href="/login.html?security=1&next=${encodeURIComponent(here())}">ยืนยัน 2 ชั้น</a>`
      + `<a href="/login.html?change=1&next=${encodeURIComponent(here())}">เปลี่ยนรหัสผ่าน</a><a href="#" data-logout>ออกจากระบบ</a>`;
    h.appendChild(w);
    w.querySelector("[data-logout]").onclick = async e => {
      e.preventDefault();
      await realFetch("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
      try { localStorage.removeItem("quotation_user"); } catch (_) { /* ไม่เป็นไร */ }
      location.href = "/login.html";
    };
  }
})();
