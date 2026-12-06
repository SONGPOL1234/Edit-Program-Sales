/* หน้าแรกโมดูล crm : ภาพรวมลูกค้า ไปป์ไลน์ และงานค้าง  /api/crm/board
   Sale เห็นเฉพาะลูกค้าและงานของตัวเอง  ผู้จัดการ / บัญชี / ผู้ดูแล เลือกดูราย Sale ได้ */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const LV = window.ListView, esc = LV.esc, money = LV.money, num = LV.num;
const SEG = { "มีงานเปิด": ["มีงานเปิด", "info"], "ใช้งาน": ["ใช้งาน", "success"], "ต้องดูแล": ["ต้องดูแล", "danger"], "ยังเงียบ": ["ยังเงียบ", "neutral"] };
let D = null;

const lvCare = LV($("care"), {
  title: "ลูกค้าที่ต้องดูแล 10 รายแรก", unit: "ราย", csvName: "ลูกค้าที่ต้องดูแล", sort: { k: "score" }, empty: "ไม่มีลูกค้าที่ต้องดูแล",
  cols: [
    { k: "cid", t: "ลูกค้า", type: "cust", name: "name", wrap: true },
    { k: "segment", t: "สุขภาพ", type: "badge", tones: SEG }, { k: "score", t: "คะแนน", type: "num" },
    { k: "overAr", t: "หนี้เกิน 30 วัน", type: "money" },
    { k: "late", t: "เครื่องเลยกำหนด", type: "num", html: r => r.late ? `<span class="badge t-danger">${r.late}</span>` : "" },
    { k: "sale", t: "ผู้ดูแล" },
  ],
  onRow: r => { location.href = "../customers/#cid=" + encodeURIComponent(r.cid); },
});
const lvSale = LV($("bySale"), {
  title: "ราย Sale", unit: "คน", csvName: "crm_ราย_Sale", sort: { k: "weighted", desc: true }, empty: "ไม่มีข้อมูล",
  cols: [
    { k: "sale", t: "Sale", type: "key" },
    { k: "cust", t: "ลูกค้าที่ดูแล", type: "num", html: r => num(r.cust) + (r.care ? `<span class="age late">ต้องดูแล ${r.care}</span>` : "") },
    { k: "overAr", t: "หนี้เกิน 30 วัน", type: "money" },
    { k: "weighted", t: "ไปป์ไลน์ (ถ่วงโอกาส)", type: "money", html: r => r.deals ? `${money(r.weighted)}<span class="age">${r.deals} ดีล</span>` : "-" },
    { k: "waitAmt", t: "รอ PO", type: "money", html: r => r.wait ? `${money(r.waitAmt)}<span class="age">${r.wait} ใบ</span>` : "-" },
  ],
  onRow: r => { if (D.seeAll && r.key && $("fSale").value !== r.sale) { $("fSale").value = r.sale; run(); } },
});

function tile(href, l, v, s, tone) {
  return `<a class="kpi" href="${href}" style="--k:var(--${tone})"><div class="l">${esc(l)}</div><div class="v">${v}</div><div class="s">${s}</div></a>`;
}
function draw() {
  const C = D.customers, P = D.pipeline;
  const mineTxt = D.seeAll && !D.sale ? "ลูกค้าทั้งหมด" : "ลูกค้าของฉัน";
  $("kpis").innerHTML = [
    tile("../customers/", D.seeAll && !D.sale ? "ลูกค้าทั้งหมด" : "ลูกค้าที่ดูแล", num(C.n), `ต้องดูแล ${num(C.care)} ราย`, "brand"),
    tile("../customers/", "หนี้คงค้าง", money(C.openAr), `เกิน 30 วัน ${money(C.overAr)} · ${num(C.overArN)} ราย`, C.overAr ? "danger" : "neutral"),
    tile("../pipeline/", "ไปป์ไลน์ที่เปิด (ถ่วงโอกาส)", money(P.weighted), `${num(P.n)} ดีล · มูลค่าเต็ม ${money(P.value)}`, "indigo"),
    tile("../quotation/#f=WAIT" + (D.sale ? "&sale=" + encodeURIComponent(D.sale) : ""), "ใบรอ PO", money(D.wait.amount), `${num(D.wait.n)} ใบ`, "warning"),
  ].join("");
  const pend = [
    tile("../recall/", "Recall เลยกำหนด", num(D.recall.late), `ถึงกำหนดใน 30 วัน ${num(D.recall.soon)} งาน`, D.recall.late ? "danger" : "neutral"),
    tile("../pipeline/", `ดีลไม่ขยับเกิน ${D.staleDays} วัน`, num(P.stale), "ยังไม่ปิด ไม่มีการแก้ไข", P.stale ? "amber" : "neutral"),
    tile("../kpi/quality.html", "ข้อร้องเรียนที่ยังไม่ปิด", num(D.complaints), "เปิด / กำลังตรวจสอบ", D.complaints ? "danger" : "neutral"),
    tile("../customers/contracts.html", "สัญญารายปีถึงรอบออกใบ", num(D.contracts.late + D.contracts.soon), `เลยรอบ ${num(D.contracts.late)} · ภายใน 30 วัน ${num(D.contracts.soon)}`, D.contracts.late ? "danger" : D.contracts.soon ? "warning" : "neutral"),
  ];
  if (D.commission) pend.push(tile("../customers/commission.html", "ค่าคอมรอจ่าย", num(D.commission.n), `${money(D.commission.amount)} ฿ · รออนุมัติ / รอจ่าย`, D.commission.n ? "warning" : "neutral"));
  $("pending").innerHTML = pend.join("");
  lvCare.set(D.care);
  lvSale.set(D.bySale);
  $("cardComm").style.display = D.seeAll ? "" : "none";
  $("asof").textContent = `ข้อมูล ณ ${LV.date(D.asof)} · ${D.sale || "ทุกคน"}`;
  $("foot").textContent = `${mineTxt} = เป็นผู้ดูแลกลุ่ม 1 หรือกลุ่ม 2 หรือเคยเป็น Control By / ผู้แนะนำในใบเสนอราคา หรือเจ้าของโอกาสขาย`
    + ` · ตาราง "ราย Sale" นับเฉพาะผู้ดูแลกลุ่ม 1 / 2 · คะแนนสุขภาพเดียวกับหน้าลูกค้า 360 (ต่ำกว่า 60 = ต้องดูแล)`
    + ` · ไปป์ไลน์ถ่วงโอกาส = มูลค่า × โอกาสได้งาน`;
}
async function load() {
  const qs = new URLSearchParams();
  if ($("fSale").value) qs.set("sale", $("fSale").value);
  const r = await fetch("/api/crm/board?" + qs);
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
$("fSale").onchange = run;
$("bClear").onclick = () => { $("fSale").value = ""; run(); };
run();
})();
