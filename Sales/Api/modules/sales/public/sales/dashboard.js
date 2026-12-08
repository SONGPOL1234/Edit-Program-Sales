/* หน้าแรกโมดูล sales : ภาพรวมใบเสนอราคา  /api/quotation/dashboard
   การ์ดงานค้างลิงก์ไปหน้ารายการพร้อมตัวกรอง (../quotation/#f=…)  Sale เห็นเฉพาะใบของตัวเอง
   แดชบอร์ดของผู้จัดการอยู่ที่ /kpi/dashboard.html */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const LV = window.ListView, esc = LV.esc, money = LV.money, num = LV.num;
const pct = (a, b) => b ? Math.round(a * 100 / b) : null;
const rateCell = (won, lost) => {
  const p = pct(won, won + lost);
  return p == null ? `<span class="note" style="margin:0">-</span>` : `${p}%<span class="meter" title="ได้ ${won} · ไม่ได้ ${lost}"><i style="width:${p}%"></i></span>`;
};
const ym = s => s ? s.slice(5, 7) + "/" + s.slice(0, 4) : "";
const qnHref = r => (r.type === "Calibration" ? "../quotation-calibration/#qn=" : "../quotation/#qn=") + encodeURIComponent(r.no);
let D = null;
const saleQ = () => D && D.sale ? "&sale=" + encodeURIComponent(D.sale) : "";

const lvMonth = LV($("monthly"), {
  title: "รายเดือน", unit: "เดือน", csvName: "ใบเสนอราคา_รายเดือน", sort: { k: "ym" }, empty: "ไม่มีใบในช่วงนี้",
  cols: [
    { k: "ym", t: "เดือน", type: "key", html: r => `<b>${ym(r.ym)}</b>`, csv: r => ym(r.ym) },
    { k: "sent", t: "ส่งใบ", type: "num" }, { k: "sentAmt", t: "มูลค่าเสนอ", type: "money" },
    { k: "won", t: "ได้งาน", type: "num" }, { k: "wonAmt", t: "มูลค่า PO", type: "money" }, { k: "lost", t: "ไม่ได้", type: "num" },
    { k: "rate", t: "อัตราได้งาน", sortBy: r => pct(r.won, r.won + r.lost) ?? -1, csv: r => pct(r.won, r.won + r.lost) ?? "", html: r => rateCell(r.won, r.lost) },
  ],
});
const lvSale = LV($("bySale"), {
  title: "ราย Sale", unit: "คน", csvName: "ใบเสนอราคา_ราย_Sale", sort: { k: "sentAmt", desc: true }, empty: "ไม่มีข้อมูล",
  cols: [
    { k: "sale", t: "Sale", type: "key" }, { k: "sent", t: "ส่งใบ", type: "num" }, { k: "sentAmt", t: "มูลค่าเสนอ", type: "money" },
    { k: "won", t: "ได้", type: "num" }, { k: "lost", t: "ไม่ได้", type: "num" },
    { k: "rate", t: "อัตราได้งาน", sortBy: r => pct(r.won, r.won + r.lost) ?? -1, csv: r => pct(r.won, r.won + r.lost) ?? "", html: r => rateCell(r.won, r.lost) },
    { k: "openAmt", t: "รอ PO (฿)", type: "money", html: r => r.open ? `${money(r.openAmt)}<span class="age">${r.open} ใบ</span>` : "-" },
  ],
  onRow: r => { if (D.seeAll && r.sale !== "(ไม่ระบุ)") { $("fSale").value = r.sale; load(); } },
});
const lvTop = LV($("top"), {
  title: "ใบรอ PO มูลค่าสูงสุด", unit: "ใบ", csvName: "ใบรอ_PO_มูลค่าสูงสุด", sort: { k: "amount", desc: true }, empty: "ไม่มีใบรอ PO",
  cols: [
    { k: "no", t: "QN", type: "key", html: r => `<a href="${qnHref(r)}"><b>${esc(r.no)}</b></a>` },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "sale", t: "Sale" },
    { k: "amount", t: "มูลค่า", type: "money" }, { k: "sub", t: "ส่งเมื่อ", type: "date" },
    { k: "validTo", t: "ยืนราคาถึง", csv: r => r.validTo, html: r => {
      if (!r.validTo) return "";
      const d = Math.round((new Date(r.validTo) - new Date(D.asof)) / 864e5);
      return LV.date(r.validTo) + (d < 0 ? `<span class="age late">หมดอายุแล้ว ${-d} วัน</span>` : d <= D.soonDays ? `<span class="badge t-amber">อีก ${d} วัน</span>` : "")
        + (r.validEst ? `<span class="age">ประมาณ</span>` : "");
    } },
  ],
  onRow: r => { location.href = qnHref(r); },
});
const lvLost = LV($("lost"), {
  title: "เหตุผลที่ไม่ได้งาน 5 อันดับแรก", unit: "เหตุผล", csvName: "เหตุผลไม่ได้งาน", sort: { k: "n", desc: true }, empty: "ไม่มีใบที่ไม่ได้งานในช่วงนี้",
  cols: [
    { k: "text", t: "เหตุผล", type: "key", wrap: true }, { k: "n", t: "ใบ", type: "num" },
    { k: "share", t: "สัดส่วน", sortBy: r => r.n, csv: r => r.share, html: r => `${r.share}%<span class="meter"><i style="width:${r.share}%"></i></span>` },
    { k: "amount", t: "มูลค่า", type: "money" },
  ],
  onRow: () => { location.href = "../quotation/#f=LOST" + saleQ(); },
});
const lvType = LV($("byType"), {
  title: "ตามประเภทงาน", unit: "ประเภท", csvName: "ใบเสนอราคา_ตามประเภท", sort: { k: "sentAmt", desc: true }, empty: "ไม่มีข้อมูล",
  cols: [
    { k: "type", t: "ประเภท", type: "key" }, { k: "sent", t: "ส่งใบ", type: "num" }, { k: "sentAmt", t: "มูลค่าเสนอ", type: "money" },
    { k: "won", t: "ได้", type: "num" }, { k: "wonAmt", t: "มูลค่า PO", type: "money" }, { k: "lost", t: "ไม่ได้", type: "num" },
    { k: "rate", t: "อัตราได้งาน", sortBy: r => pct(r.won, r.won + r.lost) ?? -1, csv: r => pct(r.won, r.won + r.lost) ?? "", html: r => rateCell(r.won, r.lost) },
  ],
});
const lvLostSale = LV($("lostSale"), {
  title: "เหตุผลที่ไม่ได้งาน ราย Sale", unit: "รายการ", csvName: "เหตุผลไม่ได้งาน_ราย_Sale", sort: { k: "n", desc: true }, empty: "ไม่มีใบที่ไม่ได้งานในช่วงนี้",
  cols: [
    { k: "sale", t: "Sale", type: "key" }, { k: "text", t: "เหตุผล", wrap: true }, { k: "n", t: "ใบ", type: "num" },
  ],
});

function tile(href, l, v, s, tone) {
  return `<a class="kpi" href="${href}" style="--k:var(--${tone})"><div class="l">${esc(l)}</div><div class="v">${v}</div><div class="s">${s}</div></a>`;
}
function draw() {
  const by = st => D.byStatus.filter(x => st.includes(x.st));
  const sum = (a, k) => a.reduce((s, x) => s + x[k], 0);
  const sent = D.byStatus.filter(x => x.st !== "DRAFT" && x.st !== "CANCEL");
  const won = by(["PARTIAL", "PO", "JOB", "INV"]), lost = by(["LOST"]);
  const wonN = sum(won, "n"), lostN = sum(lost, "n"), rate = pct(wonN, wonN + lostN);
  const wonAmt = won.reduce((s, x) => s + (x.ordered || x.amount), 0);
  const P = D.pending, c = D.cycle;
  $("kpis").innerHTML = [
    tile("../quotation/", "มูลค่าเสนอ", money(sum(sent, "amount")), `${num(sum(sent, "n"))} ใบที่ส่งแล้ว · ${D.months} เดือน`, "brand"),
    tile("../quotation/", "ได้งาน (มูลค่า PO ที่ได้รับ)", money(wonAmt), `${num(wonN)} ใบ · ใบที่ไม่มียอด PO ใช้ยอดในใบ`, "success"),
    tile("../quotation/#f=LOST" + saleQ(), "อัตราได้งาน", rate == null ? "-" : rate + "%", `ได้ ${num(wonN)} · ไม่ได้ ${num(lostN)} (ไม่นับใบที่ยังรอ)`, "teal"),
    tile("../quotation/", "เวลาเฉลี่ยส่งใบถึงได้ PO", c.avg == null ? "-" : (Math.round(c.avg * 10) / 10) + " วัน",
      c.n ? `${num(c.n)} ใบ · ได้ภายใน 14 วัน ${pct(c.within14, c.n)}%` : "ยังไม่มีใบที่ได้ PO ในช่วงนี้", "indigo"),
    tile("../quotation/#f=WAIT" + saleQ(), "รอ PO ตอนนี้", money(P.openAmt), `${num(P.open)} ใบที่ยังยืนราคา · ไม่นับใบหมดอายุ`, "warning"),
  ].join("");
  $("pending").innerHTML = [
    tile("../quotation/#f=FU" + saleQ(), "ต้องติดตามวันนี้", num(P.followUps), "ครบ 7 / 14 / 30 วันหลังส่ง หรือถึงวันนัด", P.followUps ? "danger" : "neutral"),
    tile("../quotation/#f=EXPS" + saleQ(), `ราคาใกล้หมดอายุ (${D.soonDays} วัน)`, num(P.expSoon), `${money(P.expSoonAmt)} ฿ · ยังไม่ได้ PO`, P.expSoon ? "amber" : "neutral"),
    tile("../quotation/#f=EXPX" + saleQ(), "ราคาหมดอายุ ยังไม่ได้ PO", num(P.expired), `${money(P.expiredAmt)} ฿ · ออก Revision หรือกดปิดใบหมดอายุ`, P.expired ? "danger" : "neutral"),
    tile("../quotation/#f=DRAFT" + saleQ(), "ร่างที่ยังไม่ส่ง", num(P.drafts), "ใบร่างทั้งหมด", "neutral"),
    tile("../quotation/review.html", "รอทบทวนสัญญา", num(P.reviews), "ใบสอบเทียบที่ยังไม่ผ่าน", P.reviews ? "warning" : "neutral"),
    tile("../quotation/approve.html", "ค้างอนุมัติ", num(P.approvals), "รอผู้มีอำนาจอนุมัติ", P.approvals ? "warning" : "neutral"),
    tile("../quotation/review.html#disc", "ใบไม่ตรงสัญญา / PO", num(P.discrepancies), "ยังไม่ปิดเรื่อง", P.discrepancies ? "danger" : "neutral"),
  ].join("");
  lvMonth.set(D.monthly);
  lvSale.set(D.bySale);
  lvTop.set(D.top);
  const lostTotal = D.lost.reduce((s, x) => s + x.n, 0) || 1;
  lvLost.set(D.lost.map(x => ({ ...x, share: Math.round(x.n * 100 / lostTotal) })));
  lvType.set(D.byType || []);
  lvLostSale.set(D.lostBySale || []);
  $("asof").textContent = `ข้อมูล ณ ${LV.date(D.asof)} · ${D.sale || "ทุกคน"}`;
  $("foot").textContent = `ช่วงเวลานับจากวันส่งใบ (ใบที่ยังไม่ส่งนับจากวันรับคำขอ) ตั้งแต่ ${LV.date(D.from)} · อัตราได้งาน = ได้งาน ÷ (ได้งาน + ไม่ได้งาน) `
    + `· วันยืนราคา = Due Date ของใบ ใบที่ไม่มี (ใบเก่าจาก CalLAB) ประมาณจากวันส่ง + ${D.validDays} วัน · งานที่ค้างไม่จำกัดช่วงเวลา`;
}
async function load() {
  const qs = new URLSearchParams({ months: $("fMonths").value });
  if ($("fSale").value) qs.set("sale", $("fSale").value);
  const r = await fetch("/api/quotation/dashboard?" + qs);
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || r.status);
  D = j;
  if (D.seeAll && $("fSale").options.length <= 1)
    $("fSale").insertAdjacentHTML("beforeend", D.sales.map(s => `<option>${esc(s)}</option>`).join(""));
  $("saleBox").hidden = !D.seeAll;
  draw();
}
const run = () => load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
await window.authReady;
$("fMonths").onchange = run;
$("fSale").onchange = run;
$("bClear").onclick = () => { $("fMonths").value = "12"; $("fSale").value = ""; run(); };
run();
})();
