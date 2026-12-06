(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const KIND = { QUOTE: ["ใบเสนอราคา", "info"], RECALL: ["Recall", "violet"], CONTRACT: ["สัญญา", "teal"], INVOICE: ["ใบแจ้งหนี้", "danger"] };
const MINE = { OWN: ["ดูแลเอง", "info"], REFER: ["อีกกลุ่มส่งมา", "violet"] };
const href = x => x.kind === "QUOTE" ? `../quotation/#qn=${encodeURIComponent(x.title)}` : x.kind === "RECALL" ? "../recall/" : x.kind === "INVOICE" ? "../finance/collect.html#aging" : "../customers/contracts.html";
const today = new Date().toISOString().slice(0, 10);
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
ListView.tabs("tabs");
const due = ListView($("dueList"), {
  search: { ph: "เรื่อง ลูกค้า เหตุ", keys: ["title", "who", "why"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "kind", label: "ชนิด", tones: KIND },
  kpis: [{ l: "งานที่ถึงกำหนด", tone: "brand" }, ...Object.entries(KIND).map(([k, v]) => ({ l: v[0], tone: v[1], f: x => x.kind === k }))],
  cols: [{ k: "when", t: "เมื่อ", type: "date", html: x => `<span class="${x.when < today ? "age late" : ""}">${ListView.date(x.when)}</span>` },
    { k: "kind", t: "ชนิด", type: "badge", tones: KIND }, { k: "title", t: "เรื่อง", html: x => `<a href="${href(x)}"><b>${esc(x.title)}</b></a>` },
    { k: "who", t: "ลูกค้า", wrap: true }, { k: "why", t: "เหตุ", wrap: true }, { k: "sale", t: "Sale" }],
  title: "วันนี้ต้องทำ", unit: "งาน", csvName: "My_Work_Due", empty: "ไม่มีงานที่ถึงกำหนด", sort: { k: "when" },
});
const open = ListView($("openList"), {
  search: { ph: "QN ลูกค้า Sale", keys: ["no", "cid", "cust", "sale", "refer"] },
  selects: [{ k: "type", label: "ธุรกิจ", all: "ทุกประเภท" }, { k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "st", tones: ListView.QST },
  quick: [{ t: "ถึงนัดติดตาม", f: x => x.next && x.next <= today }, { t: "เลยกำหนด", f: x => x.due && x.due < today }, { t: "อีกกลุ่มส่งมา", f: x => x.mine === "REFER" }],
  kpis: [
    { l: "ใบที่ยังเปิด", tone: "brand", v: sum, money: true },
    { l: "รอ PO", tone: "warning", f: x => x.st === "WAIT_PO", v: sum, money: true },
    { l: "ร่าง (ยังไม่ส่ง)", tone: "neutral", f: x => x.st === "DRAFT", v: sum, money: true },
    { l: "ถึงนัดติดตาม", tone: "danger", f: x => x.next && x.next <= today, v: sum, money: true },
    { l: "อีกกลุ่มส่งมา", tone: "violet", f: x => x.mine === "REFER", v: sum, money: true },
  ],
  cols: [{ k: "no", t: "QN", html: x => `<a href="../quotation/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "type", t: "ธุรกิจ" },
    { k: "st", t: "สถานะ", html: x => ListView.qst(x.st, x.stText), csv: x => x.stText },
    { k: "mine", t: "ที่มา", type: "badge", tones: MINE }, { k: "due", t: "กำหนด", type: "date" },
    { k: "next", t: "นัดติดตาม", type: "date", html: x => x.next ? `<span class="${x.next <= today ? "badge t-danger" : ""}">${ListView.date(x.next)}</span>` : "" },
    { k: "amount", t: "มูลค่า", type: "money" },
    { k: "sale", t: "Sale", html: x => esc(x.sale) + (x.refer && x.mine !== "REFER" ? `<span class="age">ผู้แนะนำ ${esc(x.refer)}</span>` : "") }],
  title: "ใบที่ยังเปิด", unit: "ใบ", sum: "amount", csvName: "My_Work_Open", empty: "ไม่มีใบที่ยังเปิดอยู่", sort: { k: "next" },
});
const train = ListView($("trainList"), {
  search: { ph: "รุ่น หลักสูตร ลูกค้า", keys: ["classNo", "course", "cid"] },
  kpis: [{ l: "รุ่นที่ส่งต่อมา", tone: "brand", v: sum, money: true }],
  cols: [{ k: "classNo", t: "รุ่น", type: "key" }, { k: "course", t: "หลักสูตร", wrap: true }, { k: "cid", t: "ลูกค้า", type: "cust" },
    { k: "start", t: "วันเริ่ม", type: "date" }, { k: "amount", t: "ยอด", type: "money" }],
  title: "อบรมที่ส่งต่อมา", unit: "รุ่น", sum: "amount", csvName: "My_Work_Training", empty: "ไม่มีรุ่นที่เป็นผู้แนะนำ", sort: { k: "start", desc: true },
});
try {
  const r = await fetch("/api/crm/my-work");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  const referred = d.rows.filter(x => x.mine === "REFER").length;
  $("asof").textContent = (d.user ? d.user + " · " : "ทุกคน · ") + (d.due || []).length + " งานวันนี้ · " + d.rows.length + " ใบ" + (referred ? " · ส่งต่อ " + referred : "");
  d.rows.forEach(x => { if (x.mine !== "REFER") x.mine = "OWN"; });
  due.set(d.due || []); open.set(d.rows); train.set(d.training || []);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
