/* Global Search : กด Ctrl+K หรือ Cmd+K ทุกหน้า (โหลดหลัง nav.js)
   เรียก /api/crm/search แล้วพาไปหน้าที่เกี่ยวข้อง */
(function () {
  "use strict";
  if (window.SalesSearch) return;

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let box, input, list, timer, idx = -1, flat = [];

  function ensure() {
    if (box) return;
    box = document.createElement("div");
    box.className = "gs-back";
    box.hidden = true;
    box.innerHTML = `<div class="gs-box" role="dialog" aria-label="ค้นหาทั้งระบบ">
      <input type="search" class="gs-q" placeholder="ค้นหา QN · ลูกค้า · CalID · SN · Invoice (Ctrl+K)" autocomplete="off">
      <div class="gs-list" role="listbox"></div>
      <div class="gs-foot"><span>Enter เปิด · ↑↓ เลือก · Esc ปิด</span><a href="/track/">ติดตามงาน 360°</a></div>
    </div>`;
    document.body.appendChild(box);
    input = box.querySelector(".gs-q");
    list = box.querySelector(".gs-list");
    box.addEventListener("click", e => { if (e.target === box) close(); });
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => run(input.value.trim()), 180);
    });
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (e.key === "Enter") { e.preventDefault(); go(); }
    });
  }

  function open() {
    ensure();
    box.hidden = false;
    input.value = "";
    list.innerHTML = `<div class="gs-empty">พิมพ์อย่างน้อย 2 ตัวอักษร · หรือเปิด <a href="/track/">ติดตามงาน 360°</a></div>`;
    flat = []; idx = -1;
    input.focus();
  }
  function close() { if (box) box.hidden = true; }

  function paint() {
    list.querySelectorAll("[data-i]").forEach(el => {
      el.classList.toggle("on", Number(el.dataset.i) === idx);
    });
  }
  function move(d) {
    if (!flat.length) return;
    idx = (idx + d + flat.length) % flat.length;
    paint();
    const el = list.querySelector(`[data-i="${idx}"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  }
  function go() {
    const hit = flat[idx] || flat[0];
    if (!hit) {
      const q = input.value.trim();
      if (q.length >= 2) location.href = "/track/#q=" + encodeURIComponent(q);
      return;
    }
    location.href = hit.href;
  }

  async function run(q) {
    if (q.length < 2) {
      list.innerHTML = `<div class="gs-empty">พิมพ์อย่างน้อย 2 ตัวอักษร</div>`;
      flat = []; idx = -1;
      return;
    }
    list.innerHTML = `<div class="gs-empty">กำลังค้นหา…</div>`;
    try {
      const r = await fetch("/api/crm/search?" + new URLSearchParams({ q }));
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || r.status);
      flat = [];
      if (!(d.groups || []).length) {
        list.innerHTML = `<div class="gs-empty">ไม่พบ · <a href="/track/#q=${encodeURIComponent(q)}">ค้นหาในติดตามงาน 360°</a></div>`;
        return;
      }
      let html = "";
      let i = 0;
      for (const g of d.groups) {
        html += `<div class="gs-g">${esc(g.label)}</div>`;
        for (const row of g.rows) {
          flat.push(row);
          html += `<button type="button" class="gs-row" role="option" data-i="${i}">
            <b>${esc(row.key)}</b><span>${esc(row.title)}</span>
            <span class="age">${esc(row.sub || "")}</span></button>`;
          i++;
        }
      }
      list.innerHTML = html;
      idx = 0;
      paint();
      list.querySelectorAll("[data-i]").forEach(btn => {
        btn.onclick = () => { idx = Number(btn.dataset.i); go(); };
      });
    } catch (e) {
      list.innerHTML = `<div class="gs-empty">ค้นหาไม่ได้: ${esc(e.message)}</div>`;
      flat = []; idx = -1;
    }
  }

  document.addEventListener("keydown", e => {
    const tag = (e.target && e.target.tagName) || "";
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable);
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "k") {
      e.preventDefault();
      open();
      return;
    }
    if (!typing && e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      open();
    }
  });

  window.SalesSearch = { open, close };
})();
