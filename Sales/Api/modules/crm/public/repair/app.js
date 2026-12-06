(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const SHOP = { NONE: ["ยังไม่รับเครื่อง", "neutral"], RECV: ["รับเครื่อง", "info"], PART: ["รออะไหล่", "warning"], DONE: ["ซ่อมเสร็จ", "teal"], BACK: ["ส่งคืน", "success"], BILL: ["วางบิล", "violet"] };
$("stage").innerHTML = Object.entries(SHOP).filter(([k]) => k !== "NONE").map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("");
const today = new Date().toISOString().slice(0, 10);
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
async function post(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "บันทึกไม่ได้");
  return j;
}
const dN = ListView.dialog("dlgN"), dS = ListView.dialog("dlgS");
const lv = ListView($("list"), {
  search: { ph: "QN ลูกค้า เรื่อง", keys: ["no", "cid", "cust", "subject", "po"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }, { k: "st", label: "สถานะใบ", all: "ทุกสถานะ", text: v => (ListView.QST[v] || [v])[0] }],
  dates: { k: "inq", label: "วันที่รับเรื่อง" },
  chips: { k: "shop", label: "สถานะงาน", tones: SHOP },
  quick: [{ t: "ใบร่าง", f: x => x.st === "DRAFT" }, { t: "เลยกำหนด", f: x => x.due && x.due < today && !["BACK", "BILL"].includes(x.shop) }],
  kpis: [
    { l: "ใบซ่อมทั้งหมด", tone: "brand", v: sum, money: true },
    { l: "ยังไม่รับเครื่อง", tone: "neutral", f: x => x.shop === "NONE", v: sum, money: true },
    { l: "กำลังซ่อม / รออะไหล่", tone: "warning", f: x => x.shop === "RECV" || x.shop === "PART", v: sum, money: true },
    { l: "ซ่อมเสร็จ รอส่งคืน", tone: "teal", f: x => x.shop === "DONE", v: sum, money: true },
    { l: "ส่งคืน / วางบิล", tone: "success", f: x => x.shop === "BACK" || x.shop === "BILL", v: sum, money: true },
  ],
  cols: [{ k: "no", t: "QN", html: x => `<a href="../quotation/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "subject", t: "เรื่อง", wrap: true },
    { k: "st", t: "สถานะใบ", html: x => ListView.qst(x.st, x.stText), csv: x => x.stText },
    { k: "shop", t: "สถานะงาน", type: "badge", tones: SHOP }, { k: "inq", t: "รับเรื่อง", type: "date" },
    { k: "due", t: "กำหนด", type: "date" }, { k: "amount", t: "มูลค่า", type: "money" }, { k: "sale", t: "Sale" },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm" data-stage="${esc(x.no)}">สถานะงาน</button>` }],
  title: "งานซ่อม", unit: "ใบ", sum: "amount", csvName: "Repair", sort: { k: "inq", desc: true },
  actions: [{ t: "+ รับเรื่องซ่อม", cls: "primary", on: () => { $("cid").value = $("cname").value = ""; $("subj").value = "Repair Fee"; $("amt").value = 0; dN.open(); } }],
  onRow: x => { location.href = "../quotation/#qn=" + encodeURIComponent(x.no); },
});
async function load() {
  const res = await fetch("/api/crm/repair");
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "โหลดไม่ได้");
  data.rows.forEach(x => { if (!x.shop) x.shop = "NONE"; });
  $("asof").textContent = data.rows.length + " ใบ";
  lv.set(data.rows);
}
$("list").addEventListener("click", e => {
  const b = e.target.closest("button[data-stage]");
  if (!b) return;
  const x = lv.all().find(r => r.no === b.dataset.stage);
  $("qn").value = x.no + " · " + x.cust; $("qn").dataset.no = x.no;
  $("stage").value = x.shop === "NONE" ? "RECV" : x.shop; $("note").value = x.shopNote || "";
  dS.open();
});
$("bStage").onclick = async () => {
  try { await post("/api/crm/repair-stage", { no: $("qn").dataset.no, stage: $("stage").value, note: $("note").value }); dS.close(); await load(); }
  catch (e) { dS.err(e.message); }
};
$("bNew").onclick = async () => {
  try {
    const me = await window.authReady;
    await post("/api/quotation/save", { custId: $("cid").value, custName: $("cname").value, type: "Repair", subject: $("subj").value, amount: +$("amt").value || 0, sale: me.saleName || me.name, st: "DRAFT" });
    dN.close(); await load();
  } catch (e) { dN.err(e.message); }
};
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
