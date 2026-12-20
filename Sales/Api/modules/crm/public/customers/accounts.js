(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money;
const ST = { DONE: ["ถึงเป้าแล้ว", "success"], ON: ["ตามแผน", "info"], BEHIND: ["ช้ากว่าแผน", "warning"], FAR: ["ห่างแผนมาก", "danger"] };
const thisYear = new Date().getFullYear();
let year = thisYear, ROWS = [];
async function api(path, body) {
  const r = await fetch("/api/crm/" + path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const dlg = ListView.dialog("dlg");
function openDlg(x) {
  $("dTitle").textContent = x ? "แก้เป้า " + (x.cust || x.cid) + " ปี " + year : "ตั้งเป้าลูกค้าหลัก ปี " + year;
  $("cid").value = x ? x.cid : ""; $("cid").disabled = !!x;
  $("target").value = x ? x.target : ""; $("note").value = x ? x.note : "";
  dlg.open();
}
const sumBy = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const lv = ListView($("list"), {
  head: `<div><label for="year">ปี</label><select id="year">${[thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map(y => `<option${y === thisYear ? " selected" : ""}>${y}</option>`).join("")}</select></div>`,
  search: { ph: "ลูกค้า แผน", keys: ["cid", "cust", "note"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "st", label: "เทียบแผน", tones: ST },
  kpis: [
    { l: "เป้ารวม", tone: "brand", v: sumBy("target"), money: true, s: rs => rs.length + " ลูกค้า" },
    { l: "ได้แล้ว", tone: "success", v: sumBy("actual"), money: true, s: rs => { const t = sumBy("target")(rs); return t ? Math.round(sumBy("actual")(rs) * 100 / t) + "% ของเป้า" : ""; } },
    { l: "ขาดจากแผนถึงวันนี้", tone: "danger", f: x => x.st === "BEHIND" || x.st === "FAR", v: sumBy("behind"), money: true, s: rs => rs.length + " ลูกค้าต่ำกว่าแผน" },
    { l: "รอ PO", tone: "warning", v: sumBy("openQuote"), money: true, s: rs => sumBy("openQuoteN")(rs) + " ใบ" },
    { l: "Recall ที่ยังไม่ออกใบ", tone: "violet", v: sumBy("recallDue"), money: true, s: rs => sumBy("recallDueN")(rs) + " เครื่อง" },
  ],
  cols: [
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true },
    { k: "sale", t: "Sale" },
    { k: "target", t: "เป้า", type: "money" },
    { k: "actual", t: "ได้แล้ว", type: "money" },
    { k: "pct", t: "% เป้า", sortBy: x => x.pct || 0, csv: x => x.pct,
      html: x => `${x.pct == null ? "–" : x.pct + "%"}<span class="meter" style="--k:var(--${ST[x.st][1]})"><i style="width:${Math.min(100, x.pct || 0)}%"></i></span>` },
    { k: "st", t: "เทียบแผน", type: "badge", tones: ST },
    { k: "behind", t: "ขาดจากแผน", type: "money" },
    { k: "growth", t: "เทียบปีก่อน", sortBy: x => x.growth ?? -1e9, csv: x => x.growth,
      html: x => x.growth == null ? `<span class="age">ปีก่อน ${money(x.prevSame)}</span>` : `<span class="badge t-${x.growth >= 0 ? "success" : "danger"}">${x.growth > 0 ? "+" : ""}${x.growth}%</span><span class="age">ปีก่อนช่วงเดียวกัน ${money(x.prevSame)}</span>` },
    { k: "openQuote", t: "รอ PO", type: "money" },
    { k: "recallDue", t: "Recall ยังไม่ออกใบ", type: "money" },
    { k: "last", t: "ซื้อล่าสุด", type: "date" },
    { k: "note", t: "แผน", wrap: true },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm" data-edit="${esc(x.cid)}">แก้</button> <button class="btn sm ghost" data-del="${esc(x.cid)}">ลบ</button>` },
  ],
  title: "ลูกค้าหลัก", unit: "ลูกค้า", sum: "target", sumText: "เป้ารวม", csvName: "Key_Accounts", empty: "ยังไม่ได้ตั้งเป้าลูกค้าหลักของปีนี้ · กด + ตั้งเป้าลูกค้า", sort: { k: "behind", desc: true },
  actions: [{ t: "+ ตั้งเป้าลูกค้า", cls: "primary", on: () => openDlg(null) }],
});
async function load() {
  const d = await api("account-plan?year=" + year);
  ROWS = d.rows || [];
  lv.set(ROWS);
  $("asof").textContent = "ปี " + year + " · " + ROWS.length + " ลูกค้าหลัก";
}
$("year").addEventListener("change", () => { year = Number($("year").value); load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; }); });
$("bSave").onclick = async () => {
  try {
    await api("account-plan", { cid: $("cid").value.trim(), year, target: Number($("target").value), note: $("note").value.trim() });
    dlg.close(); await load();
  } catch (e) { dlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const ed = e.target.closest("button[data-edit]");
  if (ed) { const x = ROWS.find(r => r.cid === ed.dataset.edit); if (x) openDlg(x); return; }
  const del = e.target.closest("button[data-del]");
  if (!del || !confirm("ลบเป้าของลูกค้ารายนี้ในปี " + year + "?")) return;
  try { await api("account-plan-delete", { cid: del.dataset.del, year }); await load(); } catch (err) { alert(err.message); }
});
fetch("/api/crm/customers").then(r => r.json()).then(d => {
  $("custList").innerHTML = (d.rows || d || []).slice(0, 5000).map(c => `<option value="${esc(c.cid || c.no)}">${esc(c.name)}</option>`).join("");
}).catch(() => {});
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
