/* หน้าแรกโมดูล sales : คิวงานที่ต้องทำวันนี้
   ตัวเลขรวมอยู่ที่แดชบอร์ดของโมดูล kpi  Sale เห็นเฉพาะใบของตัวเอง */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = v => (+v || 0).toLocaleString("en-US");
let D = null;
const saleQ = () => D && D.sale ? "&sale=" + encodeURIComponent(D.sale) : "";

function tile(href, l, v, s, tone) {
  return `<a class="kpi" href="${href}" style="--k:var(--${tone})"><div class="l">${esc(l)}</div><div class="v">${v}</div><div class="s">${s}</div></a>`;
}
function draw() {
  const P = D.pending;
  $("urgent").innerHTML = [
    tile("../quotation/#f=FU" + saleQ(), "ต้องติดตามวันนี้", num(P.followUps), "ครบ 3 / 7 / 14 / 30 วันหลังส่ง หรือถึงวันนัด", P.followUps ? "danger" : "neutral"),
    tile("../quotation/#f=EXPX" + saleQ(), "ราคาหมดอายุ ยังไม่ได้ PO", num(P.expired), `${money(P.expiredAmt)} ฿ · ต่ออายุหรือปิดใบ`, P.expired ? "danger" : "neutral"),
    tile("../quotation/approve.html", "ค้างอนุมัติ", num(P.approvals), "รอผู้มีอำนาจอนุมัติ", P.approvals ? "warning" : "neutral"),
    tile("../quotation/review.html#disc", "ใบไม่ตรงสัญญา / PO", num(P.discrepancies), "ยังไม่ปิดเรื่อง", P.discrepancies ? "danger" : "neutral"),
  ].join("");
  $("watch").innerHTML = [
    tile("../quotation/#f=EXPS" + saleQ(), `ราคาใกล้หมดอายุ (${D.soonDays} วัน)`, num(P.expSoon), `${money(P.expSoonAmt)} ฿ · ยังไม่ได้ PO`, P.expSoon ? "amber" : "neutral"),
    tile("../quotation/#f=DRAFT" + saleQ(), "ร่างที่ยังไม่ส่ง", num(P.drafts), "ใบร่างทั้งหมด", "neutral"),
    tile("../quotation/review.html", "รอทบทวนสัญญา", num(P.reviews), "ใบสอบเทียบที่ยังไม่ผ่าน", P.reviews ? "warning" : "neutral"),
  ].join("");
  $("asof").textContent = `ข้อมูล ณ ${window.fmtDate(D.asof)} · ${D.sale || "ทุกคน"}`;
  $("foot").textContent = "งานที่ค้างไม่จำกัดช่วงเวลา ตัวเลขรวมของใบเสนอราคาเปิดจากแดชบอร์ดขาย";
}
async function load() {
  const r = await fetch("/api/quotation/dashboard?months=12");
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || r.status);
  D = j;
  draw();
}
await window.authReady;
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
