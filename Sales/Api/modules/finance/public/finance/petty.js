(async function () {
"use strict";
const $ = id => document.getElementById(id);
const money = ListView.money;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const ST = { WAIT: ["รอเบิกชดเชย", "warning"], DONE: ["ชดเชยแล้ว", "success"], VOID: ["ยกเลิก", "neutral"] };
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const dV = ListView.dialog("dV"), dR = ListView.dialog("dR");
let d = null, cur = null;
const lv = ListView($("list"), {
  search: { ph: "เลขที่ ผู้รับเงิน รายการ", keys: ["no", "payee", "title", "receipt"] },
  dates: { k: "date", label: "วันที่" },
  chips: { k: "st", tones: ST, off: ["VOID"] },
  cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, { k: "payee", t: "ผู้รับเงิน" }, { k: "title", t: "รายการ", wrap: true },
    { k: "expCode", t: "รหัสค่าใช้จ่าย" }, { k: "amount", t: "จำนวนเงิน", type: "money" }, { k: "vat", t: "ภาษีซื้อ", type: "money" }, { k: "receipt", t: "ใบเสร็จ" },
    { k: "st", t: "สถานะ", type: "badge", tones: ST }, { k: "replenished", t: "ชดเชยเมื่อ", type: "date" }],
  title: "ใบสำคัญจ่ายเงินสดย่อย", unit: "ใบ", sum: "amount", csvName: "Petty_Cash", sort: { k: "date", desc: true }, empty: "ยังไม่มีใบสำคัญ",
  actions: [{ t: "เบิกชดเชย", on: () => openR() }, { t: "+ จ่ายเงินสดย่อย", cls: "primary", on: () => openV(null) }],
  onRow: x => openV(x),
});
const repl = ListView($("repl"), {
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "amount", t: "ยอด", type: "money" }, { k: "n", t: "ใบ", type: "num" }, { k: "bankRef", t: "อ้างอิงธนาคาร" }, { k: "by", t: "โดย" }],
  title: "ประวัติเบิกชดเชย", unit: "ครั้ง", sum: "amount", csvName: "Petty_Replenish", sort: { k: "date", desc: true }, empty: "ยังไม่เคยเบิกชดเชย",
});
async function load() {
  d = await api("/api/account/petty");
  d.vouchers.forEach(v => { v.st = v.void ? "VOID" : v.replenished ? "DONE" : "WAIT"; });
  lv.set(d.vouchers); repl.set(d.replenish);
  ListView.kpis($("sum"), [{ l: "วงเงิน", v: d.float, money: true, tone: "brand" }, { l: "จ่ายรอชดเชย", v: d.spent, money: true, tone: "warning", s: d.pending + " ใบ" },
    { l: "คงเหลือในมือ", v: d.balance, money: true, tone: d.balance > 0 ? "success" : "danger" }]);
  $("asof").textContent = "คงเหลือ " + money(d.balance) + " จากวงเงิน " + money(d.float);
}
function openV(x) {
  cur = x;
  $("vDate").value = x ? x.date : today; $("vPayee").value = x ? x.payee : ""; $("vTitle").value = x ? x.title : ""; $("vAmt").value = x ? x.amount : "";
  $("vVat").value = x ? x.vat || "" : ""; $("vExp").value = x ? x.expCode || "" : ""; $("vRcpt").value = x ? x.receipt || "" : ""; $("vWhy").value = "";
  ["vDate", "vPayee", "vTitle", "vAmt", "vVat", "vExp", "vRcpt"].forEach(k => { $(k).disabled = !!x; });
  $("vSave").hidden = !!x; $("vVoid").hidden = !x || x.st !== "WAIT"; $("vWhy").parentElement.hidden = $("vVoid").hidden;
  dV.open();
}
function openR() { $("rDate").value = today; $("rRef").value = ""; $("rInfo").textContent = `ชดเชยใบที่รอทั้งหมดถึงวันที่เบิก : ${d.pending} ใบ · ${money(d.spent)} บาท`; dR.open(); }
$("vSave").onclick = async () => {
  try {
    const r = await api("/api/account/petty-voucher", { date: $("vDate").value, payee: $("vPayee").value, title: $("vTitle").value, amount: $("vAmt").value, vat: $("vVat").value, expCode: $("vExp").value, receipt: $("vRcpt").value });
    dV.close(); await load(); $("asof").textContent = "บันทึก " + r.no + " · " + $("asof").textContent;
  } catch (e) { dV.err(e.message); }
};
$("vVoid").onclick = async () => { try { await api("/api/account/petty-voucher-void", { id: cur.id, reason: $("vWhy").value }); dV.close(); await load(); } catch (e) { dV.err(e.message); } };
$("rSave").onclick = async () => { try { await api("/api/account/petty-replenish", { date: $("rDate").value, bankRef: $("rRef").value }); dR.close(); await load(); } catch (e) { dR.err(e.message); } };
try {
  if (window.authReady) await authReady; await load();
  const ec = await api("/api/account/expcodes").catch(() => ({ rows: [] }));
  $("expCodes").innerHTML = ec.rows.map(x => `<option value="${ListView.esc(x.code)}">${ListView.esc(x.name || "")}</option>`).join("");
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
