(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = s => s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "";
const BUCKET = { OVER: "เกินกำหนดแล้ว", D30: "ภายใน 30 วัน", D60: "31–60 วัน", LATER: "หลังจากนั้น" };
let D;
try {
  const r = await fetch("/api/account/collect");
  D = await r.json();
  if (!r.ok) throw new Error(D.error || r.status);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; return; }
const sum = list => list.reduce((a, x) => a + x.amount, 0);
$("asof").textContent = "ข้อมูล ณ " + fmt(D.asof) + " · เกณฑ์ " + D.payDays + " วันเมื่อลูกค้าไม่มีเทอม";
function rvTable(list) {
  return `<table><thead><tr><th>เลข RV</th><th>วันที่</th><th>ลูกค้า</th><th class="r">ใบแจ้งหนี้</th><th class="r">ยอด</th></tr></thead><tbody>`
    + (list.slice(0, 300).map(x => `<tr><td>${esc(x.rv)}</td><td>${fmt(x.date)}</td><td>${esc(x.cust)}<br><span class="note">${esc(x.cid)}</span></td><td class="r">${x.invoices}</td><td class="r">${money(x.amount)}</td></tr>`).join("")
      || `<tr><td colspan="5" class="note">ยังไม่มีเลข RV</td></tr>`) + `</tbody></table>`;
}
$("receipt").innerHTML = `<div class="kpis"><div class="kpi k-ok"><div class="l">รับชำระแล้ว</div><div class="v">${money(sum(D.receipts))}</div><div class="s">${D.receipts.length} ใบ RV</div></div></div><div class="panel" style="padding:0">${rvTable(D.receipts)}</div>`;
$("tax").innerHTML = `<div class="panel" style="padding:0">${rvTable(D.receipts)}</div><p class="note">ในข้อมูลที่ซิงก์มา เลขใบกำกับคือเลข RV ยอดเป็นฐานจากรายการสอบเทียบ ยังไม่แยกภาษีมูลค่าเพิ่มออกจากยอด</p>`;
$("credit").innerHTML = `<div class="panel grid">
  <div><label>รหัสลูกค้า</label><input id="ccid" placeholder="เช่น C00081"></div>
  <div><label>วงเงิน (บาท)</label><input id="clim" type="number" min="0" placeholder="เว้นว่าง = ล้างวงเงิน"></div>
  <div><button class="btn primary" id="bLim">บันทึกวงเงิน</button></div>
</div><div class="panel" style="padding:0;overflow:auto"><table><thead><tr>
  <th>ลูกค้า</th><th>เทอม</th><th class="r">วัน</th><th class="r">วงเงิน</th><th class="r">คงค้าง</th><th class="r">เกินกำหนด</th><th>ครบกำหนดถัดไป</th>
</tr></thead><tbody>${D.credit.slice(0, 300).map(x => `<tr><td>${esc(x.name)}<br><span class="note">${esc(x.cid)}</span></td><td>${esc(x.term)}</td><td class="r">${x.days == null ? D.payDays : x.days}</td><td class="r">${x.limit == null ? "ยังไม่กำหนด" : money(x.limit) + (x.open > x.limit ? " <span class=\"badge s-OVER\">เกินวงเงิน</span>" : "")}</td><td class="r">${money(x.open)}</td><td class="r">${money(x.over)}</td><td>${fmt(x.due)}</td></tr>`).join("")}</tbody></table></div>`;
$("bLim").onclick = async () => {
  const raw = $("clim").value.trim();
  const r = await fetch("/api/account/credit", { method: "POST", headers: { "Content-Type": "application/json", "X-User": encodeURIComponent(localStorage.getItem("quotation_user") || "") }, body: JSON.stringify({ cid: $("ccid").value, limit: raw === "" ? null : +raw }) });
  const j = await r.json();
  if (!r.ok) { alert(j.error || "บันทึกไม่ได้"); return; }
  location.hash = "credit";
  location.reload();
};
const order = ["OVER", "D30", "D60", "LATER"];
const tone = { OVER: "k-over", D30: "k-wait", D60: "k-job", LATER: "k-amt" };
const by = Object.fromEntries(D.forecast.map(x => [x.bucket, x]));
$("forecast").innerHTML = `<div class="kpis">${order.map(k => { const x = by[k] || { n: 0, amount: 0 }; return `<div class="kpi ${tone[k]}"><div class="l">${BUCKET[k]}</div><div class="v">${money(x.amount)}</div><div class="s">${x.n} ใบ</div></div>`; }).join("")}</div>
  <p class="note">คาดจากใบที่ยังไม่มีเลข RV วันครบกำหนด = วันที่ใบแจ้งหนี้ + เทอมของลูกค้า รวมบรรทัดขายสินค้าที่ยังไม่มีการรับชำระ</p>`;
const byMonth = {};
D.receipts.forEach(x => { const m = (x.date || "").slice(0, 7) || "ไม่ทราบเดือน"; if (!byMonth[m]) byMonth[m] = { n: 0, amount: 0 }; byMonth[m].n += 1; byMonth[m].amount += x.amount; });
const months = Object.keys(byMonth).sort().reverse();
$("cash").innerHTML = `<div class="panel" style="padding:0"><table><thead><tr><th>เดือนของเลข RV</th><th class="r">จำนวนใบ</th><th class="r">เงินเข้า</th></tr></thead><tbody>`
  + (months.map(m => `<tr><td>${esc(m)}</td><td class="r">${byMonth[m].n}</td><td class="r">${money(byMonth[m].amount)}</td></tr>`).join("") || `<tr><td colspan="3" class="note">ยังไม่มีเลข RV</td></tr>`)
  + `</tbody></table></div><p class="note">นับจากใบรับชำระที่ซิงก์แล้วเท่านั้น ยังไม่มีรายการเงินออก จึงยังไม่ใช่งบกระแสเงินสด</p>`;
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => {
  document.querySelectorAll(".tabs button").forEach(x => x.classList.toggle("on", x === b));
  ["receipt", "tax", "credit", "forecast", "cash"].forEach(id => $(id).style.display = b.dataset.t === id ? "" : "none");
  location.hash = b.dataset.t;
});
const tab = location.hash.slice(1);
const btn = document.querySelector(`.tabs button[data-t="${tab}"]`);
if (btn) btn.click();
})();