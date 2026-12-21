/* หน้ารายการแบบเดียวกับ Quotation / Recall / Status (ธีม Precision)
   กล่องตัวกรอง → การ์ดตัวเลข (คลิกเพื่อกรอง) → แถบเครื่องมือ (จำนวน ยอดรวม ปุ่ม Export) → ตารางเรียงได้

   const lv = ListView(el, {
     head: "<div>…</div>",                                              ช่องของหน้าเอง (ใส่หน้าสุดในกล่องตัวกรอง)
     search: { ph: "ค้นหา…", keys: ["no", "cust", "cid"] },          ช่องค้นหาข้อความ
     selects: [{ k: "sale", label: "Sale", all: "ทุกคน", text: v => v }], ตัวเลือก (ค่ามาจากข้อมูล หรือ options: [[v, text]]
                                                                          เงื่อนไขเอง f: (r, v) => true/false)
     dates: { k: "date", label: "วันที่" },                             ช่วงวันที่ (ค่า YYYY-MM-DD)
     chips: { k: "status", label: "สถานะ", tones: { PAID: ["จ่ายแล้ว", "success"] }, off: ["CANCEL"] },
     quick: [{ t: "เกิน 30 วัน", f: r => r.days > 30 }],               ปุ่มกรองด่วน (กดซ้ำ = ยกเลิก)
     kpis: [{ l: "เกินกำหนด", tone: "danger", f: r => r.days > 0, v: rs => …, money: true, s: rs => "…" }],
     cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "cid", t: "ลูกค้า", type: "cust", name: "cust" },
            { k: "status", t: "สถานะ", type: "badge", tones }, { k: "amount", t: "ยอด", type: "money" },
            { k: "date", t: "วันที่", type: "date" }, { t: "อื่น", html: r => "…", csv: r => "…", sortBy: r => … }],
     title: "ทั้งหมด", unit: "รายการ", sum: "amount", csv: "ชื่อไฟล์", actions: [{ t: "+ เพิ่ม", cls: "primary", on: () => … }],
     sort: { k: "date", desc: true }, limit: 500, empty: "ไม่มีรายการ", onRow: r => …, rowClass: r => "",
     detail: r => "<table>…</table>", maxHeight: "calc(100vh - 220px)",
     url: true                                                           รับตัวกรองจากที่อยู่หน้า (ค่าเริ่มต้น : เฉพาะรายการแรกของหน้า  false = ไม่รับ)
   });
   ตัวกรองจากที่อยู่หน้า : ?q=คำค้น&from=YYYY-MM-DD&to=YYYY-MM-DD&chip=CODE1,CODE2&quick=ข้อความบนปุ่มกรองด่วน (ใช้เฉพาะตัวกรองที่หน้านั้นมี)
   lv.set(rows)   lv.shown() (แถวที่ผ่านตัวกรอง)   lv.refresh()   lv.select(pred) */
(function () {
"use strict";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = v => v == null || v === "" ? "" : (+v).toLocaleString("en-US", { maximumFractionDigits: 2 });
const fdate = s => window.fmtDate ? window.fmtDate(s) : String(s || "");
let seq = 0;

function ListView(root, o) {
  const id = "lv" + (++seq), q = s => root.querySelector(s);
  const st = { rows: [], text: "", sel: {}, from: "", to: "", chips: null, quick: -1, kpi: -1, sort: o.sort ? { ...o.sort } : null, page: 1 };
  const cols = o.cols || [];
  const tones = (o.chips && o.chips.tones) || {};
  const val = (r, k) => typeof k === "function" ? k(r) : r[k];
  const P = o.url === false ? null : (o.url || seq === 1) && location.search ? new URLSearchParams(location.search) : null;
  if (P) {
    if (o.search && P.get("q")) st.text = P.get("q").trim().toLowerCase();
    if (o.dates) { if (/^\d{4}-\d{2}-\d{2}$/.test(P.get("from") || "")) st.from = P.get("from"); if (/^\d{4}-\d{2}-\d{2}$/.test(P.get("to") || "")) st.to = P.get("to"); }
    if (o.chips && P.get("chip")) st.chipWant = new Set(P.get("chip").split(",").map(x => x.trim()).filter(Boolean));
    if (P.get("quick")) st.quick = (o.quick || []).findIndex(x => x.t === P.get("quick"));
  }

  /* ---------- โครงหน้า ---------- */
  const hasFilter = o.head || o.search || (o.selects || []).length || o.dates || o.chips || (o.quick || []).length;
  root.innerHTML = (hasFilter ? `<div class="panel lv-f">
      <div class="filters">
        ${o.head || ""}
        ${o.search ? `<div class="lv-q"><label>${esc(o.search.label || "ค้นหา")}</label><input type="search" data-lv="q" placeholder="${esc(o.search.ph || "")}"></div>` : ""}
        ${(o.selects || []).map((s, i) => `<div><label>${esc(s.label)}</label><select data-lv="s${i}"></select></div>`).join("")}
        ${o.dates ? `<div><label>${esc(o.dates.label || "วันที่")} ตั้งแต่</label><input type="date" data-lv="from"></div><div><label>ถึง</label><input type="date" data-lv="to"></div>` : ""}
      </div>
      ${o.chips ? `<div class="chk lv-chips"><span class="lv-cap">${esc(o.chips.label || "สถานะ")}</span><span data-lv="chips" class="chk"></span></div>` : ""}
      <div class="lv-quick">${(o.quick || []).map((x, i) => `<button class="btn" data-quick="${i}">${esc(x.t)}</button>`).join("")}<button class="btn ghost" data-lv="clear">ล้างตัวกรอง</button></div>
    </div>` : "")
    + `<div class="kpis" data-lv="kpis"${(o.kpis || []).length ? "" : ' style="display:none"'}></div>`
    + `<div class="toolbar"><b>${esc(o.title || "ทั้งหมด")}</b><span class="count" data-lv="count"></span><span class="sp"></span>
        ${(o.actions || []).map((a, i) => `<button class="btn ${a.cls || ""}" data-act="${i}"${a.id ? ` id="${esc(a.id)}"` : ""}>${esc(a.t)}</button>`).join("")}
        ${o.csv === false ? "" : `<button class="btn" data-lv="csv">Export Excel (CSV)</button><button class="btn" data-lv="pdf">พิมพ์ / PDF</button>`}</div>`
    + `<div class="gridwrap"${o.maxHeight ? ` style="max-height:${esc(o.maxHeight)}"` : ""}><table class="grid"><thead><tr>${cols.map((c, i) =>
        `<th data-col="${i}" class="${c.type === "money" || c.type === "num" || c.r ? "r" : ""}"${c.title ? ` title="${esc(c.title)}"` : ""}>${esc(c.t || "")}</th>`).join("")}</tr></thead><tbody data-lv="body"></tbody></table></div>`
    + `<div class="more" data-lv="more" style="display:none"><button class="btn">แสดงเพิ่ม</button></div>`;

  if (P) {
    if (st.text && q('[data-lv="q"]')) q('[data-lv="q"]').value = P.get("q").trim();
    if (st.from) q('[data-lv="from"]').value = st.from;
    if (st.to) q('[data-lv="to"]').value = st.to;
  }

  /* ---------- ค่าที่แสดงในแต่ละคอลัมน์ ---------- */
  function cell(c, r) {
    const v = c.k != null ? val(r, c.k) : null;
    if (c.html) return c.html(r);
    switch (c.type) {
      case "key": return `<b>${esc(v)}</b>`;
      case "cust": return (v ? `<span class="cid">${esc(v)}</span>` : "") + (c.name ? ` ${esc(val(r, c.name))}` : "");
      case "name": return `${esc(v)}${c.sub ? `<span class="age">${esc(val(r, c.sub))}</span>` : ""}`;
      case "badge": { const t = (c.tones || tones)[v]; return v == null || v === "" ? "" : `<span class="badge t-${t ? t[1] : "neutral"}">${esc(t ? t[0] : v)}</span>`; }
      case "money": return v == null || v === "" ? "" : money(v);
      case "num": return num(v);
      case "date": return fdate(v);
      case "bool": return v ? `<span class="badge t-success">${esc(c.yes || "ใช่")}</span>` : "";
      default: return esc(v);
    }
  }
  function csvVal(c, r) {
    if (c.csv) return c.csv(r);
    const v = c.k != null ? val(r, c.k) : "";
    if (c.type === "badge") { const t = (c.tones || tones)[v]; return t ? t[0] : v; }
    if (c.type === "cust" && c.name) return [v, val(r, c.name)].filter(Boolean).join(" ");
    if (c.type === "date") return fdate(v);
    if (c.html && c.k == null) return String(c.html(r)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return v;
  }
  const sortKey = (c, r) => c.sortBy ? c.sortBy(r) : c.k != null ? val(r, c.k) : csvVal(c, r);

  /* ---------- กรอง ---------- */
  function passBase(r) {
    if (st.text) {
      const keys = o.search.keys || cols.filter(c => c.k != null && typeof c.k === "string").map(c => c.k);
      const hay = keys.map(k => val(r, k)).join(" ").toLowerCase();
      if (!st.text.split(/\s+/).every(w => hay.includes(w))) return false;
    }
    for (const [i, v] of Object.entries(st.sel)) {
      const se = o.selects[i];
      if (v !== "" && !(se.f ? se.f(r, v) : String(val(r, se.k) ?? "") === v)) return false;
    }
    if (o.dates) { const d = String(val(r, o.dates.k) || "").slice(0, 10); if (st.from && (!d || d < st.from)) return false; if (st.to && (!d || d > st.to)) return false; }
    if (st.chips) { const v = String(val(r, o.chips.k) ?? ""); if (st.chips.has(v) === false && st.chipAll.has(v)) return false; }
    if (st.quick >= 0 && !o.quick[st.quick].f(r)) return false;
    return true;
  }
  const base = () => st.rows.filter(passBase);
  function shown() {
    let list = base();
    if (st.kpi >= 0 && o.kpis[st.kpi].f) list = list.filter(o.kpis[st.kpi].f);
    if (st.sort) {
      const c = st.sort.col != null ? cols[st.sort.col] : cols.find(x => x.k === st.sort.k) || { k: st.sort.k };
      const dir = st.sort.desc ? -1 : 1;
      list = list.slice().sort((a, b) => {
        let x = sortKey(c, a), y = sortKey(c, b);
        if (x == null || x === "") return 1; if (y == null || y === "") return -1;
        if (typeof x === "number" && typeof y === "number") return (x - y) * dir;
        return String(x).localeCompare(String(y), "th", { numeric: true }) * dir;
      });
    }
    return list;
  }

  /* ---------- วาด ---------- */
  function fillOptions() {
    (o.selects || []).forEach((s, i) => {
      const el = q(`[data-lv="s${i}"]`), cur = el.value;
      const opts = typeof s.options === "function" ? s.options(st.rows) : s.options || [...new Set(st.rows.map(r => val(r, s.k)).filter(v => v != null && v !== ""))].sort((a, b) => String(a).localeCompare(String(b), "th", { numeric: true })).map(v => [v, s.text ? s.text(v) : v]);
      el.innerHTML = `<option value="">${esc(s.all || "ทั้งหมด")}</option>` + opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");
      if ([...el.options].some(x => x.value === cur)) el.value = cur; else if (s.value != null && st.sel[i] == null) { el.value = s.value; st.sel[i] = el.value; }
    });
    if (o.chips) {
      const have = [...new Set(st.rows.map(r => String(val(r, o.chips.k) ?? "")))];
      const order = Object.keys(tones);
      const codes = order.filter(k => have.includes(k)).concat(have.filter(k => !order.includes(k) && k !== ""));
      if (!st.chips) st.chips = st.chipWant ? new Set(st.chipWant) : new Set(codes.filter(k => !(o.chips.off || []).includes(k)));
      else if (!st.chipWant) codes.forEach(k => { if (!st.chipAll.has(k) && !(o.chips.off || []).includes(k)) st.chips.add(k); });
      st.chipAll = new Set(codes);
      q(".lv-chips").style.display = codes.length ? "" : "none";
      q('[data-lv="chips"]').innerHTML = codes.map(k => `<label><input type="checkbox" value="${esc(k)}"${st.chips.has(k) ? " checked" : ""}> <span class="badge t-${tones[k] ? tones[k][1] : "neutral"}">${esc(tones[k] ? tones[k][0] : k)}</span></label>`).join("")
        || `<span class="note" style="margin:0">-</span>`;
    }
  }
  function draw() {
    const b = base();
    const K = o.kpis || [];
    q('[data-lv="kpis"]').innerHTML = K.map((k, i) => {
      const sub = k.f ? b.filter(k.f) : b;
      const v = k.v ? k.v(sub, b) : sub.length;
      return `<div class="kpi${k.f ? " click" : ""}${st.kpi === i ? " on" : ""}" data-kpi="${i}" style="--k:var(--${k.tone || "brand"})">
        <div class="l">${esc(k.l)}</div><div class="v">${typeof v === "number" ? (k.money ? money(v) : num(v)) : esc(v)}</div>
        <div class="s">${esc(k.s ? k.s(sub, b) : k.money ? sub.length + " " + (o.unit || "รายการ") : "")}</div></div>`;
    }).join("");
    const list = shown();
    const lim = (o.limit || 500) * st.page;
    const sum = o.sum ? list.reduce((a, r) => a + (+val(r, o.sum) || 0), 0) : null;
    q('[data-lv="count"]').textContent = `${list.length.toLocaleString("en-US")} ${o.unit || "รายการ"}` + (sum != null ? ` · ${o.sumText || "ยอดรวม"} ${money(sum)}` : "")
      + (list.length < st.rows.length ? ` (จาก ${st.rows.length.toLocaleString("en-US")})` : "");
    root.querySelectorAll("th[data-col]").forEach(th => {
      const i = +th.dataset.col, on = st.sort && (st.sort.col === i || (st.sort.col == null && cols[i].k === st.sort.k));
      th.classList.toggle("sorted", !!on); th.classList.toggle("desc", !!(on && st.sort.desc));
    });
    q('[data-lv="body"]').innerHTML = list.slice(0, lim).map((r, i) => {
      const row = `<tr data-i="${i}"${o.rowClass ? ` class="${esc(o.rowClass(r) || "")}"` : ""}>${cols.map(c =>
        `<td class="${[c.type === "money" || c.type === "num" || c.r ? "r" : "", c.wrap ? "wrap" : "", c.cls || ""].join(" ").trim()}">${cell(c, r)}</td>`).join("")}</tr>`;
      const extra = o.detail ? o.detail(r) : "";
      return extra ? row + `<tr class="lv-detail"><td colspan="${cols.length}">${extra}</td></tr>` : row;
    }).join("")
      || `<tr><td colspan="${cols.length}" class="note">${esc(st.rows.length ? "ไม่มีรายการตามตัวกรอง" : (o.empty || "ไม่มีรายการ"))}</td></tr>`;
    q('[data-lv="more"]').style.display = list.length > lim ? "" : "none";
    root.querySelectorAll("[data-quick]").forEach(x => x.classList.toggle("on", +x.dataset.quick === st.quick));
    st.view = list;
    if (o.onDraw) o.onDraw(list, b);
  }

  /* ---------- เหตุการณ์ ---------- */
  root.addEventListener("input", e => {
    const k = e.target.dataset.lv;
    if (k === "q") { st.text = e.target.value.trim().toLowerCase(); st.page = 1; draw(); }
  });
  root.addEventListener("change", e => {
    const k = e.target.dataset.lv;
    if (k && k[0] === "s" && k !== "q") st.sel[k.slice(1)] = e.target.value;
    else if (k === "from") st.from = e.target.value;
    else if (k === "to") st.to = e.target.value;
    else if (e.target.closest('[data-lv="chips"]')) { e.target.checked ? st.chips.add(e.target.value) : st.chips.delete(e.target.value); }
    else return;
    st.page = 1; draw();
  });
  root.addEventListener("click", e => {
    const t = e.target;
    const kp = t.closest("[data-kpi]");
    if (kp) { const i = +kp.dataset.kpi; if (!o.kpis[i].f) return; st.kpi = st.kpi === i ? -1 : i; st.page = 1; draw(); return; }
    const qb = t.closest("[data-quick]");
    if (qb) { const i = +qb.dataset.quick; st.quick = st.quick === i ? -1 : i; st.page = 1; draw(); return; }
    const ac = t.closest("[data-act]");
    if (ac) { o.actions[+ac.dataset.act].on(ac); return; }
    if (t.closest('[data-lv="clear"]')) {
      st.text = ""; st.sel = {}; st.from = st.to = ""; st.quick = st.kpi = -1; st.chips = null; st.chipWant = null; st.page = 1;
      root.querySelectorAll(".lv-f input, .lv-f select").forEach(x => { if (x.type !== "checkbox") x.value = ""; });
      fillOptions(); draw(); return;
    }
    if (t.closest('[data-lv="csv"]')) { exportCsv(); return; }
    if (t.closest('[data-lv="pdf"]')) { exportPdf(); return; }
    if (t.closest('[data-lv="more"]')) { st.page++; draw(); return; }
    const th = t.closest("th[data-col]");
    if (th) {
      const i = +th.dataset.col;
      if (cols[i].sort === false) return;
      const on = st.sort && (st.sort.col === i || (st.sort.col == null && cols[i].k === st.sort.k));
      st.sort = { col: i, desc: on ? !st.sort.desc : false }; draw(); return;
    }
    const tr = t.closest('tbody[data-lv="body"] tr[data-i]');
    if (tr && o.onRow && !t.closest("a,button,input,select,label")) {
      root.querySelectorAll("tbody tr.sel").forEach(x => x.classList.remove("sel")); tr.classList.add("sel");
      o.onRow(st.view[+tr.dataset.i], tr);
    }
  });
  function exportCsv() {
    const list = shown(), cs = cols.filter(c => c.csv !== false && c.t);
    const cv = v => { v = String(v == null ? "" : v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const text = "﻿" + [cs.map(c => cv(c.t))].concat(list.map(r => cs.map(c => cv(csvVal(c, r))))).map(r => r.join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = (o.csvName || o.title || "รายการ").replace(/[\\/:*?"<>|\s]+/g, "_") + "_" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
  }
  function exportPdf() {
    const list = shown(), cs = cols.filter(c => c.csv !== false && c.t);
    const th = cs.map(c => `<th>${esc(c.t)}</th>`).join("");
    const tr = list.map(r => `<tr>${cs.map(c => `<td>${esc(csvVal(c, r))}</td>`).join("")}</tr>`).join("");
    const w = window.open("", "_blank");
    if (!w) return;
    const title = esc(o.title || "รายการ");
    w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>${title}</title><link rel="stylesheet" href="/shared/sales.css"><style>@media print{.noprint{display:none}}</style></head><body><main><h1>${title}</h1><p class="noprint"><button class="btn primary" onclick="print()">พิมพ์หรือบันทึกเป็น PDF</button></p><table class="grid"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></main></body></html>`);
    w.document.close();
  }

  const api = {
    set(rows) { st.rows = rows || []; st.page = 1; fillOptions(); draw(); return api; },
    refresh() { draw(); return api; },
    shown: () => st.view || [],
    all: () => st.rows,
    root,
    select(pred) { const i = (st.view || []).findIndex(pred); root.querySelectorAll("tbody tr.sel").forEach(x => x.classList.remove("sel")); if (i >= 0) { const tr = q(`tbody tr[data-i="${i}"]`); if (tr) tr.classList.add("sel"); } },
  };
  root.id = root.id || id;
  if (o.rows) api.set(o.rows); else draw();
  return api;
}
/* สถานะใบเสนอราคา (สีเดียวกับหน้า Quotation) : ListView.qst(code, text) */
ListView.QST = { DRAFT: ["ร่าง (ยังไม่ส่ง)", "neutral"], WAIT_PO: ["รอ PO", "warning"], PARTIAL_PO: ["ได้ PO บางรายการ", "amber"], PO_RECEIVED: ["ได้ PO แล้ว", "success"],
  JOB_RECEIVED: ["รับงานแล้ว", "info"], INVOICED: ["ออก Invoice ครบ", "teal"], LOST: ["ไม่ได้งาน", "danger"], CANCEL: ["ยกเลิก", "neutral"], CANCELLED: ["ยกเลิก", "neutral"] };
ListView.qst = (code, text) => { const t = ListView.QST[code]; return code ? `<span class="badge t-${t ? t[1] : "neutral"}">${esc(text || (t ? t[0] : code))}</span>` : ""; };
ListView.esc = esc; ListView.money = money; ListView.num = num; ListView.date = fdate;
/* การ์ดตัวเลขอย่างเดียว (หน้าที่ไม่ใช่รายการ) : ListView.kpis(el, [{l, v, s, tone, money}]) */
ListView.kpis = (el, list) => {
  el.classList.add("kpis");
  el.innerHTML = list.map(k => `<div class="kpi" style="--k:var(--${k.tone || "brand"})"><div class="l">${esc(k.l)}</div><div class="v">${typeof k.v === "number" ? (k.money ? money(k.v) : num(k.v)) : esc(k.v)}</div><div class="s">${esc(k.s || "")}</div></div>`).join("");
};
/* หน้าต่างฟอร์ม : <div class="mback" id="dlg"><div class="mbox"><div class="mhead"><h3>…</h3><button class="btn x" data-close>✕</button></div>
   <div class="mcont">…</div><div class="mfoot"><span class="err" data-err></span><span class="sp"></span><button class="btn" data-close>ปิด</button>…</div></div></div>
   const d = ListView.dialog("dlg");  d.open()  d.close()  d.err("ข้อความ") */
ListView.dialog = id => {
  const el = document.getElementById(id);
  const d = {
    el,
    open() { d.err(""); el.classList.add("show"); const f = el.querySelector("input:not([type=hidden]):not(:disabled),select,textarea"); if (f) setTimeout(() => f.focus(), 30); return d; },
    close() { el.classList.remove("show"); return d; },
    err(m) { const e = el.querySelector("[data-err]"); if (e) e.textContent = m || ""; return d; },
  };
  el.addEventListener("click", e => { if (e.target === el || e.target.closest("[data-close]")) d.close(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && el.classList.contains("show")) d.close(); });
  return d;
};
/* แท็บแบบเส้นใต้เหมือนหน้า Recall : <div class="utabs" id="tabs"><button data-t="a">…</button>…</div> แต่ละแท็บคือ <section id="a">
   ListView.tabs("tabs", t => …)  จำแท็บใน location.hash */
ListView.tabs = (id, onChange) => {
  const nav = document.getElementById(id);
  const btns = [...nav.querySelectorAll("button[data-t]")];
  const show = t => {
    if (!btns.some(b => b.dataset.t === t)) t = btns[0].dataset.t;
    btns.forEach(b => { b.classList.toggle("on", b.dataset.t === t); const p = document.getElementById(b.dataset.t); if (p) p.hidden = b.dataset.t !== t; });
    if (onChange) onChange(t);
    return t;
  };
  nav.addEventListener("click", e => { const b = e.target.closest("button[data-t]"); if (b) { history.replaceState(null, "", "#" + b.dataset.t); show(b.dataset.t); } });
  show(location.hash.slice(1).split("&")[0]);
  window.addEventListener("hashchange", () => { const t = location.hash.slice(1).split("&")[0]; if (btns.some(b => b.dataset.t === t)) show(t); });
  return { show };
};
window.ListView = ListView;
})();
