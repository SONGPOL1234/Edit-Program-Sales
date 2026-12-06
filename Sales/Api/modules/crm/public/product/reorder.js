(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const ST = { NEW: ["ยังไม่ติดต่อ", "warning"], C: ["ติดต่อแล้ว", "info"], O: ["ได้สั่ง", "success"], X: ["ไม่สั่งแล้ว", "neutral"] };
async function api(path, body) {
  const r = await fetch("/api/product/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
const lv = ListView($("list"), {
  search: { ph: "ลูกค้า SKU Sale", keys: ["cid", "sku", "note", "sale"] },
  selects: [{ k: "sku", label: "SKU", all: "ทุกรายการ" }, { k: "sale", label: "Sale", all: "ทุก Sale" }],
  dates: { k: "due", label: "ครบรอบ" },
  chips: { k: "follow", label: "ติดตาม", tones: ST, off: ["X"] },
  quick: [{ t: "เลยรอบแล้ว", f: x => x.days < 0 }, { t: "ภายใน 30 วัน", f: x => x.days >= 0 && x.days <= 30 }],
  kpis: [{ l: "ลูกค้าที่ถึงรอบ", tone: "brand" }, { l: "เลยรอบแล้ว", tone: "danger", f: x => x.days < 0 }, { l: "ภายใน 30 วัน", tone: "warning", f: x => x.days >= 0 && x.days <= 30 },
    { l: "ได้สั่งแล้ว", tone: "success", f: x => x.follow === "O" }],
  cols: [{ k: "cid", t: "ลูกค้า", type: "cust" }, { k: "sku", t: "SKU", type: "key" }, { k: "last", t: "ซื้อล่าสุด", type: "date" }, { k: "due", t: "ครบรอบ", type: "date" },
    { k: "days", t: "อีก (วัน)", type: "num", html: x => x.days < 0 ? `<span class="badge t-danger">เลย ${-x.days}</span>` : String(x.days) },
    { k: "follow", t: "ติดตาม", type: "badge", tones: ST }, { k: "note", t: "หมายเหตุ", wrap: true },
    { k: "sale", t: "Sale" },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm" data-i="${esc(x.cid)}|${x.id}|${esc(x.last)}|C">ติดต่อแล้ว</button> <button class="btn sm ok" data-i="${esc(x.cid)}|${x.id}|${esc(x.last)}|O">ได้สั่ง</button> <button class="btn sm danger" data-i="${esc(x.cid)}|${x.id}|${esc(x.last)}|X">ไม่สั่งแล้ว</button>` }],
  title: "รอบซื้อซ้ำ", unit: "รายการ", csvName: "Reorder", empty: "ยังไม่มีลูกค้าที่ถึงรอบ สินค้าต้องมีรอบใช้งานและมีการขายแล้ว", sort: { k: "days" },
});
$("list").addEventListener("click", e => {
  const b = e.target.closest("button[data-i]");
  if (!b) return;
  const [customer, id, last, status] = b.dataset.i.split("|");
  api("reorder", { customer, id: +id, last, status }).then(reload).catch(err => alert(err.message));
});
async function reload() {
  const D = await api("reorder");
  D.rows.forEach(x => { if (!x.follow) x.follow = "NEW"; });
  $("asof").textContent = D.rows.length + " รายการ";
  lv.set(D.rows);
}
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
