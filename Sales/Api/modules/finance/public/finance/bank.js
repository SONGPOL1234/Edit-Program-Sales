(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const dlg = ListView.dialog("dlg");
const csvDlg = ListView.dialog("dlgCsv");
const nowY = new Date().getFullYear();
$("year").innerHTML = [nowY, nowY - 1, nowY - 2].map(y => `<option value="${y}">${y}</option>`).join("");
const lv = ListView($("list"), {
  search: { ph: "รายการ อ้างอิง หมายเหตุ", keys: ["detail", "ref", "note"] },
  dates: { k: "date", label: "วันที่" },
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "detail", t: "รายการ", wrap: true },
    { k: "ref", t: "อ้างอิง" }, { k: "amount", t: "ยอด", type: "money" },
    { k: "match", t: "จับคู่" }, { k: "matchRef", t: "คู่กับ" },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm" data-match="${x.id}">จับคู่</button> <button class="btn sm danger" data-id="${x.id}">ยกเลิก</button>` }],
  title: "รายการเดินบัญชี", unit: "รายการ", sum: "amount", csvName: "Bank_Statement", empty: "ยังไม่มีรายการในปีนี้", sort: { k: "date", desc: true },
  actions: [
    { t: "+ บันทึกรายการ", cls: "primary", on: () => { $("date").value = new Date().toISOString().slice(0, 10); ["detail", "ref", "note", "amt"].forEach(k => { $(k).value = ""; }); dlg.open(); } },
    { t: "นำเข้า CSV", on: () => csvDlg.open() },
  ],
});
function tile(l, v, s, tone) {
  return `<div class="kpi"><div class="l">${esc(l)}</div><div class="v" style="color:var(--${tone || "text"})">${money(v)}</div><div class="s">${esc(s || "")}</div></div>`;
}
async function load() {
  const d = await api("/api/account/bank?year=" + $("year").value);
  const gap = Math.round((d.bankIn - d.bankOut - (d.systemIn - d.systemOut)) * 100) / 100;
  $("tiles").innerHTML = [
    tile("เงินเข้าในเดินบัญชี", d.bankIn, "ยอดบวกที่บันทึก", "success"),
    tile("เงินออกในเดินบัญชี", d.bankOut, "ยอดลบที่บันทึก", "danger"),
    tile("เงินเข้าในระบบ", d.systemIn, "รับเงินสอบเทียบ สินค้า และอบรม", "brand"),
    tile("เงินออกในระบบ", d.systemOut, "รายจ่ายและการจ่ายเจ้าหนี้", "warning"),
    tile("ส่วนต่าง", gap, "เดินบัญชีสุทธิลบด้วยระบบสุทธิ", gap ? "danger" : "success"),
  ].join("");
  $("asof").textContent = "ปี " + d.year + " · " + d.rows.length + " รายการ";
  lv.set(d.rows);
}
$("year").onchange = () => load().catch(e => { $("asof").textContent = e.message; });
$("bSave").onclick = async () => {
  try {
    await api("/api/account/bank", { date: $("date").value, detail: $("detail").value, amount: +$("amt").value, ref: $("ref").value, note: $("note").value });
    dlg.close();
    await load();
  } catch (e) { dlg.err(e.message); }
};
$("bCsv").onclick = async () => {
  try { await api("/api/account/bank-import", { csv: $("csv").value }); csvDlg.close(); await load(); }
  catch (e) { csvDlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const m = e.target.closest("button[data-match]");
  if (m) {
    const kind = prompt("จับคู่เป็น RV, EXP, PAY, CASH หรือเว้นว่างเพื่อเลิกจับ", "");
    if (kind == null) return;
    const ref = kind.trim() ? prompt("เลขอ้างอิงที่จับคู่", "") : "";
    if (ref == null) return;
    try { await api("/api/account/bank-match", { id: +m.dataset.match, kind: kind.trim(), ref }); await load(); }
    catch (err) { alert(err.message); }
    return;
  }
  const b = e.target.closest("button[data-id]");
  if (!b || !confirm("ยกเลิกรายการนี้?")) return;
  try { await api("/api/account/bank-void", { id: +b.dataset.id }); await load(); } catch (err) { alert(err.message); }
});
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
