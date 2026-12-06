(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const ST = { P: ["รออนุมัติ", "warning"], A: ["อนุมัติ", "success"], R: ["ปฏิเสธ", "danger"] };
async function api(path, body) {
  const r = await fetch("/api/product/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
const dlg = ListView.dialog("dlg");
const lv = ListView($("list"), {
  search: { ph: "SKU สินค้า QN Invoice เหตุผล", keys: ["sku", "name", "qn", "invoice", "reason", "by"] },
  chips: { k: "st", tones: ST },
  kpis: [{ l: "คำขอทั้งหมด", tone: "brand" }, ...Object.entries(ST).map(([k, v]) => ({ l: v[0], tone: v[1], f: x => x.st === k }))],
  cols: [{ k: "sku", t: "SKU", type: "key" }, { k: "name", t: "สินค้า", wrap: true }, { k: "qn", t: "QN / Invoice", html: x => esc(x.qn || x.invoice || "") },
    { k: "price", t: "ราคาที่ขอ", type: "money" }, { k: "gp", t: "GP%", type: "num", html: x => `<b style="color:var(--${x.gp < x.minGp ? "danger" : "success"})">${x.gp}</b>` },
    { k: "minGp", t: "เกณฑ์", type: "num" }, { k: "st", t: "สถานะ", type: "badge", tones: ST }, { k: "reason", t: "เหตุผล", wrap: true }, { k: "by", t: "ผู้ขอ" },
    { t: "", csv: false, sort: false, html: x => x.st === "P" ? `<button class="btn sm ok" data-id="${x.id}" data-d="A">อนุมัติ</button> <button class="btn sm danger" data-id="${x.id}" data-d="R">ปฏิเสธ</button>` : esc(x.approvedBy || "") }],
  title: "คำขออนุมัติ GP", unit: "รายการ", csvName: "GP_Approval", empty: "ยังไม่มีคำขอ",
  actions: [{ t: "+ ขออนุมัติ", cls: "primary", on: () => { $("price").value = $("reason").value = ""; dlg.open(); } }],
});
const low = ListView($("lowList"), {
  search: { ph: "Invoice SKU", keys: ["invoice", "sku", "name"] },
  kpis: [{ l: "ขายต่ำกว่าเกณฑ์", tone: "danger", v: rs => rs.reduce((a, x) => a + x.qty * x.price, 0), money: true }],
  cols: [{ k: "invoice", t: "Invoice", type: "key" }, { k: "sku", t: "SKU" }, { k: "name", t: "สินค้า", wrap: true }, { k: "qty", t: "จำนวน", type: "num" },
    { k: "price", t: "ราคา", type: "money" }, { k: "gp", t: "GP%", type: "num" }, { k: "minGp", t: "เกณฑ์", type: "num" },
    { k: "approval", t: "การอนุมัติ", type: "badge", tones: ST }],
  title: "ขายแล้ว", unit: "รายการ", csvName: "GP_Low", empty: "ไม่มีรายการขายที่กำไรต่ำกว่าเกณฑ์",
});
function paintCats(rows) {
  $("cats").innerHTML = `<div class="gridwrap"><table class="grid"><thead><tr><th>หมวด</th><th class="r">GP ขั้นต่ำ %</th><th class="r">ภาษีนำเข้า %</th><th class="r">ยอดขาย 12 เดือน</th><th class="r">GP จริง</th></tr></thead><tbody>${rows.map(c => `<tr><td>${esc(c.name)}</td><td class="r"><input data-min="${c.id}" type="number" min="0" max="99.99" step="0.01" value="${c.minGp}" style="width:88px"></td><td class="r"><input data-duty="${c.id}" type="number" min="0" max="100" step="0.01" value="${c.duty}" style="width:88px"></td><td class="r">${ListView.money(c.sales)}</td><td class="r">${c.gp == null ? "—" : c.gp + "%"}</td></tr>`).join("")}</tbody></table></div>`;
}
$("bCat").onclick = async () => {
  const rows = [...$("cats").querySelectorAll("input[data-min]")];
  try {
    for (const el of rows) {
      const duty = $("cats").querySelector(`input[data-duty="${el.dataset.min}"]`);
      await api("category", { id: +el.dataset.min, minGp: +el.value, duty: duty ? +duty.value : 0 });
    }
    await reload();
  } catch (e) { alert(e.message); }
};
$("list").addEventListener("click", e => {
  const b = e.target.closest("button[data-d]");
  if (b) api("gp-decide", { id: +b.dataset.id, decision: b.dataset.d }).then(reload).catch(err => alert(err.message));
});
$("bAsk").onclick = async () => {
  try { await api("gp-request", { id: +$("pid").value, price: +$("price").value, reason: $("reason").value }); dlg.close(); await reload(); } catch (e) { dlg.err(e.message); }
};
async function reload() {
  const D = await api("gp-queue");
  $("asof").textContent = D.queue.filter(x => x.st === "P").length + " รายการรออนุมัติ";
  paintCats(D.categories || []);
  lv.set(D.queue); low.set(D.low);
}
api("data").then(d => { $("pid").innerHTML = d.products.map(p => `<option value="${p.id}">${esc(p.sku)} · ${esc(p.name)}</option>`).join(""); }).catch(() => {});
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
