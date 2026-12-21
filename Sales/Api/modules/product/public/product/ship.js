(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
let pick = null;
async function api(path, body) {
  const r = await fetch("/api/product/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
const lv = ListView($("list"), {
  search: { ph: "QN ลูกค้า SKU PO", keys: ["no", "cust", "cid", "sku", "po", "sale"], scan: true },
  selects: [{ k: "sale", label: "Sale", all: "ทุก Sale" }],
  kpis: [
    { l: "พร้อมส่ง", tone: "success" },
    { l: "ของฉัน", tone: "info", f: r => r.mine },
  ],
  cols: [
    { k: "no", t: "QN", type: "key", html: r => r.no ? `<a href="../quotation/?no=${encodeURIComponent(r.no)}"><b>${esc(r.no)}</b></a>` : "" },
    { k: "line", t: "บรรทัด", type: "num" },
    { k: "sku", t: "SKU", type: "key" }, { k: "name", t: "สินค้า" },
    { k: "qty", t: "จำนวน", type: "num" }, { k: "available", t: "พร้อมขาย", type: "num" },
    { k: "price", t: "ราคา", type: "money" },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust" },
    { k: "po", t: "PO" }, { k: "poDate", t: "วัน PO", type: "date" }, { k: "sale", t: "Sale" },
    { t: "", csv: false, sort: false, html: r => `<button class="btn sm primary" data-ship="${esc(r.no)}|${r.line}">ส่งของ</button>` },
  ],
  title: "รอส่งของ", unit: "บรรทัด", csvName: "ProductShip", empty: "ยังไม่มีรายการที่ของพอส่ง",
  sort: { k: "poDate" },
});
const dlg = $("dlg");
const errEl = dlg.querySelector("[data-err]");
dlg.addEventListener("click", e => { if (e.target === dlg || e.target.closest("[data-close]")) dlg.classList.remove("show"); });
$("list").addEventListener("click", e => {
  const b = e.target.closest("button[data-ship]");
  if (!b) return;
  const [no, line] = b.dataset.ship.split("|");
  pick = lv.all().find(x => x.no === no && String(x.line) === line);
  if (!pick) return;
  errEl.textContent = "";
  $("shipWhat").textContent = `${pick.no} บรรทัด ${pick.line} · ${pick.sku} × ${pick.qty} · ${pick.cust || ""}`;
  $("fInv").value = "";
  $("fPrice").value = pick.price == null ? "" : pick.price;
  dlg.classList.add("show");
  $("fInv").focus();
});
$("bShip").onclick = async () => {
  if (!pick) return;
  errEl.textContent = "";
  try {
    await api("ship", { qn: pick.no, line: pick.line, invoice: $("fInv").value });
    dlg.classList.remove("show");
    pick = null;
    await reload();
  } catch (e) { errEl.textContent = e.message; }
};
async function reload() {
  const D = await api("ship");
  $("asof").textContent = (D.rows || []).length + " บรรทัดพร้อมส่ง"
    + (D.unmapped ? " · ยังไม่จับคู่ " + D.unmapped + " บรรทัด (ดูหน้าจับคู่ชื่อ)" : "");
  lv.set(D.rows || []);
}
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
