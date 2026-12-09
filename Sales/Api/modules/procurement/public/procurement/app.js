(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmt = ListView.num, fmtM = ListView.money;
const POST = {
  DRAFT: ["ร่าง", "neutral"], WAITAPP: ["รออนุมัติ", "warning"], APPROVED: ["อนุมัติแล้ว", "teal"], SENT: ["ส่งแล้ว", "info"],
  PARTIAL: ["รับบางส่วน", "amber"], RECEIVED: ["รับครบ", "success"], CLOSED: ["ปิดยอดค้าง", "neutral"], CANCEL: ["ยกเลิก", "neutral"],
};
const goPo = o => { location.href = "../product/purchase.html#po&no=" + encodeURIComponent(o.no); };

async function api(path) {
  const r = await fetch("/api/procurement" + (path ? "/" + path : ""));
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}

ListView.tabs("tabs");
const recent = ListView($("ovRecent"), {
  cols: [{ k: "no", t: "ใบสั่ง", type: "key" }, { k: "supplier", t: "ผู้ขาย" }, { k: "date", t: "วันที่", type: "date" },
    { k: "eta", t: "กำหนดรับ", type: "date" }, { k: "st", t: "สถานะ", type: "badge", tones: POST }, { k: "amount", t: "มูลค่า", type: "money" }],
  title: "ใบสั่งล่าสุด", unit: "ใบ", empty: "ยังไม่มีใบสั่ง", csv: false, onRow: goPo,
});
const sup = ListView($("supList"), {
  search: { ph: "รหัสหรือชื่อผู้ขาย", keys: ["code", "name"] },
  kpis: [{ l: "ผู้ขาย", tone: "brand" }, { l: "มีรายการควรสั่ง", tone: "warning", f: r => r.suggest > 0 }, { l: "มีใบสั่งค้างรับ", tone: "info", f: r => r.open > 0 }],
  cols: [{ k: "code", t: "รหัส", type: "key" }, { k: "name", t: "ชื่อ", wrap: true }, { k: "lead", t: "ระยะส่ง (วัน)", type: "num" },
    { k: "suggest", t: "ควรสั่ง", type: "num" }, { k: "open", t: "ใบสั่งค้าง", type: "num" }, { k: "orders", t: "ใบสั่งทั้งหมด", type: "num" },
    { k: "landed", t: "ต้นทุนรับเข้า", type: "money" }],
  title: "ผู้ขาย", unit: "ราย", csvName: "Suppliers", empty: "ยังไม่มีผู้ขาย",
  actions: [{ t: "ทะเบียนผู้ขาย", cls: "primary", on: () => { location.href = "../product/purchase.html#sup"; } }],
});
const st = ListView($("stList"), {
  search: { ph: "เลขใบสั่ง ผู้ขาย", keys: ["no", "supplier"] },
  selects: [{ k: "supplier", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  chips: { k: "st", tones: POST, off: ["CANCEL"] },
  kpis: [{ l: "ใบสั่ง", tone: "brand" }, { l: "รออนุมัติ", tone: "warning", f: r => r.st === "WAITAPP" },
    { l: "ยังรับไม่ครบ", tone: "info", f: r => r.st === "SENT" || r.st === "PARTIAL" }, { l: "เลยกำหนดส่ง", tone: "danger", f: r => r.late },
    { l: "รับครบ", tone: "success", f: r => r.st === "RECEIVED" }],
  cols: [{ k: "no", t: "ใบสั่ง", type: "key" }, { k: "supplier", t: "ผู้ขาย" }, { k: "date", t: "วันที่", type: "date" }, { k: "eta", t: "กำหนดรับ", type: "date" },
    { k: "st", t: "สถานะ", type: "badge", tones: POST }, { k: "qty", t: "สั่ง", type: "num" }, { k: "received", t: "รับแล้ว", type: "num" },
    { k: "open", t: "ค้าง", type: "num" }, { k: "receipts", t: "ครั้งที่รับ", type: "num" }, { k: "amount", t: "มูลค่า", type: "money" }],
  title: "สถานะใบสั่ง", unit: "ใบ", sum: "amount", csvName: "PO_Status", empty: "ยังไม่มีใบสั่ง", onRow: goPo,
});
const late = ListView($("lateList"), {
  search: { ph: "เลขใบสั่ง ผู้ขาย", keys: ["no", "supplier", "supplierName"] },
  selects: [{ k: "supplierName", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  kpis: [{ l: "ใบเลยกำหนด", tone: "danger" }, { l: "ช้าเกิน 14 วัน", tone: "danger", f: r => r.daysLate > 14 },
    { l: "มูลค่าค้างรับ (บาท)", tone: "warning", v: rs => rs.reduce((a, r) => a + r.amount, 0), money: true }],
  cols: [{ k: "no", t: "ใบสั่ง", type: "key" }, { k: "supplierName", t: "ผู้ขาย", wrap: true }, { k: "sent", t: "ส่งใบ", type: "date" },
    { k: "eta", t: "นัดส่ง", type: "date" }, { k: "daysLate", t: "ช้า (วัน)", type: "num", html: r => `<span class="age late">${r.daysLate}</span>` },
    { k: "st", t: "สถานะ", type: "badge", tones: POST }, { k: "open", t: "ค้าง", type: "num" }, { k: "amount", t: "มูลค่า", type: "money" }],
  title: "ใบสั่งที่เลยกำหนดส่ง", unit: "ใบ", sum: "amount", csvName: "PO_Late", empty: "ไม่มีใบสั่งที่เลยกำหนดส่ง",
  sort: { k: "daysLate", desc: true }, onRow: goPo,
});
const cmp = ListView($("cmpList"), {
  search: { ph: "SKU สินค้า ผู้ขาย", keys: ["sku", "name", "supplierName"] },
  selects: [{ k: "supplierName", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  kpis: [{ l: "สินค้าที่ควรสั่ง", tone: "warning" }, { l: "ผู้ขาย", tone: "brand", v: rs => new Set(rs.map(x => x.supplier).filter(Boolean)).size }],
  cols: [{ k: "sku", t: "SKU", type: "key" }, { k: "name", t: "สินค้า", wrap: true }, { k: "supplierName", t: "ผู้ขาย" },
    { k: "qty", t: "จำนวนที่ควรสั่ง", type: "num" }, { k: "cost", t: "ทุน/หน่วย", type: "money" }],
  title: "ผู้ขายของสินค้าที่ควรสั่ง", unit: "รายการ", csvName: "Supplier_Compare", empty: "ไม่มีสินค้าที่ต่ำกว่าจุดสั่งซื้อ",
});
const hist = ListView($("histList"), {
  search: { ph: "เลขใบสั่ง ผู้ขาย", keys: ["no", "supplier"] },
  chips: { k: "st", tones: POST },
  cols: [{ k: "no", t: "ใบสั่ง", type: "key" }, { k: "supplier", t: "ผู้ขาย" }, { k: "date", t: "วันที่สั่ง", type: "date" },
    { k: "st", t: "สถานะ", type: "badge", tones: POST }, { k: "linesN", t: "บรรทัด", type: "num" }, { k: "receipts", t: "ครั้งที่รับ", type: "num" },
    { k: "landed", t: "ต้นทุนรับเข้า", type: "money" }],
  title: "ประวัติใบสั่ง", unit: "ใบ", csvName: "Purchase_History", empty: "ยังไม่มีใบสั่ง",
  onRow: showPo,
});
const doc = ListView($("docList"), {
  search: { ph: "เลขเอกสาร ใบสั่ง ผู้ขาย", keys: ["doc", "po", "supplier"] },
  selects: [{ k: "supplier", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  kpis: [{ l: "เอกสารรับของ", tone: "brand" }, { l: "มูลค่ารับเข้า", tone: "success", v: rs => rs.reduce((a, r) => a + r.amount, 0), money: true }],
  cols: [{ k: "doc", t: "เลขเอกสาร", type: "key" }, { k: "po", t: "ใบสั่ง" }, { k: "supplier", t: "ผู้ขาย" },
    { k: "date", t: "วันที่", type: "date" }, { k: "amount", t: "ต้นทุนรวม", type: "money" }],
  title: "เอกสารที่บันทึกตอนรับของ", unit: "ฉบับ", sum: "amount", csvName: "Goods_Receipts", empty: "ยังไม่มีการรับของ",
});
const cost = ListView($("costList"), {
  search: { ph: "ใบสั่ง ผู้ขาย เลขเอกสาร", keys: ["no", "supplier", "doc"] },
  selects: [{ k: "supplier", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  kpis: [{ l: "ครั้งที่รับ", tone: "brand" }, { l: "ต้นทุนรวม", tone: "success", v: rs => rs.reduce((a, r) => a + r.landed, 0), money: true }],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "no", t: "ใบสั่ง", type: "key" }, { k: "doc", t: "เอกสาร" }, { k: "supplier", t: "ผู้ขาย" },
    { k: "fx", t: "อัตรา", type: "num" }, { k: "goods", t: "สินค้า", type: "money" }, { k: "freight", t: "ขนส่ง", type: "money" },
    { k: "insurance", t: "ประกัน", type: "money" }, { k: "clearance", t: "พิธีการ", type: "money" }, { k: "other", t: "อื่น", type: "money" },
    { k: "duty", t: "ภาษี", type: "money" }, { k: "landed", t: "รวม", type: "money" }],
  title: "ต้นทุนนำเข้าจริง", unit: "ครั้ง", sum: "landed", csvName: "Landed_Cost", empty: "ยังไม่มีการรับของ",
});
const pct = v => v == null ? "" : fmt(v) + "%";
const rpt = ListView($("rptList"), {
  search: { ph: "รหัสหรือชื่อผู้ขาย", keys: ["code", "name"] },
  chips: { k: "act", tones: { Y: ["ใช้งาน", "success"], N: ["ปิดใช้งาน", "neutral"] }, off: ["N"] },
  quick: [{ t: "ส่งช้ากว่า 80%", f: r => r.onTimePct != null && r.onTimePct < 80 }, { t: "มีงานซ่อม", f: r => r.repairSends > 0 }],
  kpis: [{ l: "ผู้ขาย", tone: "brand" },
    { l: "ใบสั่งเลยกำหนดอยู่", tone: "danger", v: rs => rs.reduce((a, r) => a + r.latePo, 0), s: rs => rs.filter(r => r.latePo).length + " ราย" },
    { l: "ยอดซื้อรับเข้า", tone: "success", v: rs => rs.reduce((a, r) => a + r.spend, 0), money: true },
    { l: "ค่าซ่อมผู้รับเหมา", tone: "violet", v: rs => rs.reduce((a, r) => a + r.repairCost, 0), money: true, s: rs => rs.reduce((a, r) => a + r.repairSends, 0) + " ครั้งที่ส่ง" }],
  cols: [{ k: "code", t: "รหัส", type: "key" }, { k: "name", t: "ชื่อ", wrap: true },
    { k: "done", t: "ใบรับครบ", type: "num" },
    { k: "onTimePct", t: "ตรงเวลา", type: "num", html: r => r.onTimePct == null ? "" : `<span class="badge t-${r.onTimePct >= 90 ? "success" : r.onTimePct >= 70 ? "amber" : "danger"}">${pct(r.onTimePct)}</span>` },
    { k: "avgLead", t: "ใช้เวลาจริง (วัน)", type: "num", html: r => r.avgLead == null ? "" : fmt(r.avgLead) + ` <span class="count">ตั้งไว้ ${r.lead}</span>` },
    { k: "priceVar", t: "ราคาเบี่ยง", type: "num", html: r => r.priceVar == null ? "" : (r.priceVar > 0 ? "+" : "") + pct(r.priceVar) },
    { k: "openPo", t: "ใบค้าง", type: "num" }, { k: "latePo", t: "เลยกำหนด", type: "num" },
    { k: "spend", t: "ยอดซื้อ", type: "money" },
    { k: "repairSends", t: "ส่งซ่อม", type: "num" },
    { k: "repairDays", t: "ซ่อมเฉลี่ย (วัน)", type: "num" }, { k: "repairOnTimePct", t: "ซ่อมตรงเวลา", type: "num", html: r => pct(r.repairOnTimePct) },
    { k: "repairLate", t: "ซ่อมค้างเกิน", type: "num" }, { k: "repairCost", t: "ค่าซ่อม", type: "money" }],
  title: "ผลงานผู้ขายและผู้รับเหมาซ่อม", unit: "ราย", csvName: "Supplier_Evaluation", empty: "ยังไม่มีผู้ขาย", sort: { k: "spend", desc: true },
});

function round2(n) { return Math.round(n * 100) / 100; }
function poOf(o) {
  const lines = o.lines || [];
  const receipts = o.receipts || [];
  const qty = lines.reduce((a, l) => a + l.qty, 0);
  const received = lines.reduce((a, l) => a + l.received, 0);
  return {
    no: o.no, supplier: o.supplier, date: o.date || "", eta: o.eta || "", st: o.st, by: o.by || "",
    qty, received, open: round2(qty - received), supplierName: o.supplierName || o.supplier,
    amount: o.amountThb != null ? o.amountThb : round2(lines.reduce((a, l) => a + l.qty * (l.cost || 0), 0)),
    late: !!o.late, daysLate: o.daysLate || 0, sent: o.sent || "",
    linesN: lines.length, receipts: receipts.length,
    landed: round2(receipts.reduce((a, r) => a + (r.landed || 0), 0)),
    lines, receiptRows: receipts,
  };
}
function showPo(o) {
  $("tlTitle").textContent = "ใบสั่ง " + o.no;
  const lines = o.lines.length
    ? `<div class="gridwrap"><table class="grid"><thead><tr><th>SKU</th><th class="r">สั่ง</th><th class="r">รับแล้ว</th><th class="r">ทุน/หน่วย</th></tr></thead><tbody>${o.lines.map(l => `<tr><td>${esc(l.sku)}</td><td class="r">${fmt(l.qty)}</td><td class="r">${fmt(l.received)}</td><td class="r">${fmtM(l.cost)}</td></tr>`).join("")}</tbody></table></div>`
    : `<p class="note">ไม่มีบรรทัด</p>`;
  const rec = o.receiptRows.length
    ? `<div class="gridwrap"><table class="grid"><thead><tr><th>วันที่</th><th>เอกสาร</th><th class="r">ต้นทุนรวม</th></tr></thead><tbody>${o.receiptRows.map(r => `<tr><td>${esc(r.date || "")}</td><td>${esc(r.doc || "")}</td><td class="r">${fmtM(r.landed)}</td></tr>`).join("")}</tbody></table></div>`
    : `<p class="note">ยังไม่มีการรับของของใบนี้</p>`;
  $("tlDetail").innerHTML = lines + rec;
}

try {
  const [dash, suppliers, suggest, timeline, scores, costs] = await Promise.all([
    api(""), api("suppliers"), api("request-quotation"), api("timeline"), api("supplier-evaluation"), api("cost-analysis"),
  ]);
  const orders = (timeline.rows || []).map(poOf);
  const sug = suggest.rows || [];
  const supplierRows = (suppliers.rows || []).map(s => {
    const mine = orders.filter(o => o.supplier === s.code);
    return {
      code: s.code, name: s.name, lead: s.lead,
      suggest: sug.filter(x => x.supplier === s.code).length,
      open: mine.filter(o => o.st !== "RECEIVED" && o.st !== "CANCEL").length,
      orders: mine.length,
      receipts: (costs.rows || []).filter(r => r.supplier === s.code).length,
      landed: round2((costs.rows || []).filter(r => r.supplier === s.code).reduce((a, r) => a + r.landed, 0)),
    };
  });
  ListView.kpis($("ovK"), [
    { l: "ผู้ขาย", v: dash.suppliers, s: "ที่ใช้งาน" },
    { l: "ควรสั่ง", v: dash.suggest, s: dash.urgent ? "ด่วน ลูกค้ารอของ " + dash.urgent + " รายการ" : "ต่ำกว่าจุดสั่งซื้อ", tone: dash.urgent ? "danger" : "warning" },
    { l: "รออนุมัติ", v: dash.waitApprove, s: "เกิน " + fmtM(dash.settings.approve1) + " บาท ต้องอนุมัติ", tone: "warning" },
    { l: "ใบสั่งเปิด", v: dash.open, s: "จาก " + dash.orders + " ใบ" + (dash.late ? " · เลยกำหนดส่ง " + dash.late : ""), tone: dash.late ? "danger" : "info" },
    { l: "ครั้งที่รับ", v: dash.receipts, s: "ต้นทุนรวม " + fmtM(dash.landed), tone: "success" },
  ]);
  $("asof").textContent = dash.suppliers + " ผู้ขาย · " + dash.suggest + " รายการที่ควรสั่ง · " + dash.open + " ใบสั่งเปิด";
  recent.set(orders.slice(0, 8));
  sup.set(supplierRows);
  st.set(orders);
  cmp.set(sug.map(s => ({ sku: s.sku, name: s.name, supplier: s.supplier, supplierName: s.supplierName, qty: s.suggest, cost: s.cost })));
  hist.set(orders);
  doc.set((costs.rows || []).map(r => ({ doc: r.doc, po: r.no, supplier: r.supplier, date: r.date, amount: r.landed })));
  cost.set(costs.rows || []);
  late.set(orders.filter(o => o.late));
  rpt.set((scores.rows || []).map(r => ({ ...r, act: r.active ? "Y" : "N" })));
  if (orders[0]) showPo(orders[0]);
} catch (e) {
  $("asof").textContent = e.message;
}
})();
