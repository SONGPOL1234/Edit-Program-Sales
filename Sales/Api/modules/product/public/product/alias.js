(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
let PRODUCTS = [], edit = null;
async function api(path, body) {
  const r = await fetch("/api/product/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
const unmap = ListView($("unmap"), {
  search: { ph: "ชื่อ รุ่น", keys: ["desc", "model", "lastQn"] },
  kpis: [{ l: "ยังไม่จับคู่", tone: "warning" }],
  cols: [
    { k: "desc", t: "ชื่อในใบเสนอราคา", type: "key" }, { k: "model", t: "รุ่น" },
    { k: "lines", t: "บรรทัด", type: "num" }, { k: "qty", t: "จำนวน", type: "num" },
    { k: "lastQn", t: "QN ล่าสุด" }, { k: "last", t: "วันที่", type: "date" },
    { t: "", csv: false, sort: false, html: r => `<button class="btn sm primary" data-map="${esc(r.desc)}|${esc(r.model)}">จับคู่</button>` },
  ],
  title: "ชื่อในใบที่ยังไม่จับคู่ SKU", unit: "ชื่อ", csvName: "ProductUnmapped",
  empty: "จับคู่ครบแล้ว — ลูกค้ารอของจะนับจากชื่อที่จับคู่แล้ว",
});
const lv = ListView($("list"), {
  search: { ph: "ชื่อ SKU รุ่น", keys: ["desc", "sku", "model", "name"] },
  kpis: [{ l: "จับคู่แล้ว", tone: "success" }],
  cols: [
    { k: "desc", t: "ชื่อในใบเสนอราคา", type: "key" }, { k: "model", t: "รุ่น" },
    { k: "sku", t: "SKU", type: "key" }, { k: "name", t: "สินค้า" },
    { t: "", csv: false, sort: false, html: r => `<button class="btn sm" data-edit="${r.id}">แก้</button> <button class="btn sm danger" data-del="${r.id}">ลบ</button>` },
  ],
  title: "รายการจับคู่", unit: "รายการ", csvName: "ProductAlias", empty: "ยังไม่มีการจับคู่",
  actions: [{ t: "+ จับคู่ใหม่", cls: "primary", on: () => openDlg(null) }],
});
const dlg = $("dlg");
const errEl = dlg.querySelector("[data-err]");
dlg.addEventListener("click", e => { if (e.target === dlg || e.target.closest("[data-close]")) dlg.classList.remove("show"); });
function fillProducts(sel) {
  $("fPid").innerHTML = PRODUCTS.map(p => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(p.sku)} — ${esc(p.name)}</option>`).join("");
}
function openDlg(row, preset) {
  edit = row;
  errEl.textContent = "";
  $("dlgTitle").textContent = row ? "แก้การจับคู่" : "จับคู่ชื่อกับ SKU";
  $("fDesc").value = row ? row.desc : (preset && preset.desc) || "";
  $("fModel").value = row ? row.model : (preset && preset.model) || "";
  $("fDesc").readOnly = !!(row || (preset && preset.desc));
  $("fModel").readOnly = !!(row || (preset && preset.desc));
  fillProducts(row ? row.productId : (PRODUCTS[0] && PRODUCTS[0].id));
  dlg.classList.add("show");
  $("fPid").focus();
}
$("bSave").onclick = async () => {
  errEl.textContent = "";
  try {
    await api("alias", { desc: $("fDesc").value, model: $("fModel").value, productId: +$("fPid").value });
    dlg.classList.remove("show");
    await reload();
  } catch (e) { errEl.textContent = e.message; }
};
$("unmap").addEventListener("click", e => {
  const b = e.target.closest("button[data-map]");
  if (!b) return;
  const [desc, model] = b.dataset.map.split("|");
  openDlg(null, { desc, model });
});
$("list").addEventListener("click", async e => {
  const editBtn = e.target.closest("button[data-edit]");
  if (editBtn) {
    const row = lv.all().find(x => String(x.id) === editBtn.dataset.edit);
    if (row) openDlg(row);
    return;
  }
  const del = e.target.closest("button[data-del]");
  if (!del) return;
  if (!confirm("ลบการจับคู่นี้?")) return;
  try { await api("alias/delete", { id: +del.dataset.del }); await reload(); }
  catch (err) { alert(err.message); }
});
async function reload() {
  const D = await api("alias");
  PRODUCTS = D.products || [];
  $("asof").textContent = (D.rows || []).length + " จับคู่แล้ว · ยังไม่จับคู่ " + (D.unmapped || []).length + " ชื่อ";
  unmap.set(D.unmapped || []);
  lv.set(D.rows || []);
}
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
