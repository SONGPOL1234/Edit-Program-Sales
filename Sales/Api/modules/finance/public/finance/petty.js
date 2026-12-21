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
let d = null, cur = null, att = { requiredOver: 0, counts: {} };
const needPic = x => att.requiredOver > 0 && x.amount >= att.requiredOver && !x.pics && x.st === "WAIT";
PartyPick.bind($("vPayee"));
const openAtt = x => Attach.open({ kind: "PCV", id: x.id, title: `${x.no} ${x.payee || ""} ${money(x.amount)}`, onChange: n => { x.pics = n; lv.refresh(); } });
const lv = ListView($("list"), {
  search: { ph: "เลขที่ ผู้รับเงิน รายการ", keys: ["no", "payee", "title", "receipt"] },
  dates: { k: "date", label: "วันที่" },
  chips: { k: "st", tones: ST, off: ["VOID"] },
  quick: [{ t: "ยังไม่แนบรูป", f: x => !x.pics && x.st !== "VOID" }],
  cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, { k: "payee", t: "ผู้รับเงิน" }, { k: "title", t: "รายการ", wrap: true },
    { k: "expCode", t: "รหัสค่าใช้จ่าย" }, { k: "amount", t: "จำนวนเงิน", type: "money" }, { k: "vat", t: "ภาษีซื้อ", type: "money" }, { k: "receipt", t: "ใบเสร็จ" },
    { k: "st", t: "สถานะ", type: "badge", tones: ST }, { k: "replenished", t: "ชดเชยเมื่อ", type: "date" },
    { k: "pics", t: "รูป", csv: x => x.pics || "", html: x => x.st === "VOID" ? "" : `<button class="btn sm${needPic(x) ? " danger" : ""}" data-att="${x.id}">${x.pics ? "รูป " + x.pics : needPic(x) ? "ต้องแนบรูป" : "+ รูป"}</button>` }],
  title: "ใบสำคัญจ่ายเงินสดย่อย", unit: "ใบ", sum: "amount", csvName: "Petty_Cash", sort: { k: "date", desc: true }, empty: "ยังไม่มีใบสำคัญ",
  actions: [{ t: "เบิกชดเชย", on: () => openR() }, { t: "+ จ่ายเงินสดย่อย", cls: "primary", on: () => openV(null) }],
  onRow: x => openV(x),
});
const repl = ListView($("repl"), {
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "amount", t: "ยอด", type: "money" }, { k: "n", t: "ใบ", type: "num" }, { k: "bankRef", t: "อ้างอิงธนาคาร" }, { k: "by", t: "โดย" }],
  title: "ประวัติเบิกชดเชย", unit: "ครั้ง", sum: "amount", csvName: "Petty_Replenish", sort: { k: "date", desc: true }, empty: "ยังไม่เคยเบิกชดเชย",
});
async function load() {
  [d, att] = await Promise.all([api("/api/account/petty"), Attach.counts("PCV")]);
  d.vouchers.forEach(v => { v.st = v.void ? "VOID" : v.replenished ? "DONE" : "WAIT"; v.pics = att.counts[v.id] || 0; });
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
  $("vSave").hidden = !!x; $("vVoid").hidden = !x || x.st !== "WAIT"; $("vAtt").hidden = !x || x.st === "VOID";
  PartyPick.refresh($("vPayee")); $("vWhy").parentElement.hidden = $("vVoid").hidden;
  dV.open();
}
function openR() { $("rDate").value = today; $("rRef").value = ""; $("rInfo").textContent = `ชดเชยใบที่รอทั้งหมดถึงวันที่เบิก : ${d.pending} ใบ · ${money(d.spent)} บาท`; dR.open(); }
$("vSave").onclick = async () => {
  try {
    const r = await api("/api/account/petty-voucher", { date: $("vDate").value, payee: $("vPayee").value, title: $("vTitle").value, amount: $("vAmt").value, vat: $("vVat").value, expCode: $("vExp").value, receipt: $("vRcpt").value });
    dV.close(); await load(); $("asof").textContent = "บันทึก " + r.no + " · " + $("asof").textContent;
    const v = d.vouchers.find(y => y.id === r.id);
    if (v && confirm("บันทึก " + r.no + " แล้ว แนบรูปใบเสร็จเลยไหม?")) openAtt(v);
  } catch (e) { dV.err(e.message); }
};
$("vVoid").onclick = async () => { try { await api("/api/account/petty-voucher-void", { id: cur.id, reason: $("vWhy").value }); dV.close(); await load(); } catch (e) { dV.err(e.message); } };
$("vAtt").onclick = () => { dV.close(); openAtt(cur); };
$("list").addEventListener("click", e => { const b = e.target.closest("button[data-att]"); if (b) openAtt(d.vouchers.find(y => y.id === +b.dataset.att)); });
$("rSave").onclick = async () => { try { await api("/api/account/petty-replenish", { date: $("rDate").value, bankRef: $("rRef").value }); dR.close(); await load(); } catch (e) { dR.err(e.message); } };
try {
  if (window.authReady) await authReady; await load();
  const ec = await api("/api/account/expcodes").catch(() => ({ rows: [] }));
  $("expCodes").innerHTML = ec.rows.map(x => `<option value="${ListView.esc(x.code)}">${ListView.esc(x.name || "")}</option>`).join("");
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
