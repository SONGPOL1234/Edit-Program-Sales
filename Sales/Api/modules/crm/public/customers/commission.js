(async function () {
"use strict";
const $ = id => document.getElementById(id);
const ST = { PENDING: ["รออนุมัติ", "warning"], APPROVED: ["อนุมัติแล้ว", "info"], PAID: ["จ่ายแล้ว", "success"], CANCELLED: ["ยกเลิก", "neutral"] };
async function api(path, body) {
  const r = await fetch("/api/crm/" + path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
function actions(x) {
  if (x.status === "PENDING") return `<button class="btn sm" data-edit="${x.id}">แก้</button> <button class="btn sm ok" data-id="${x.id}" data-s="APPROVED">อนุมัติ</button> <button class="btn sm danger" data-id="${x.id}" data-s="CANCELLED">ยกเลิก</button>`;
  if (x.status === "APPROVED") return `<button class="btn sm" data-id="${x.id}" data-s="PAID">จ่ายแล้ว</button>`;
  return "";
}
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const dlg = ListView.dialog("dlg");
let ROWS = [], editId = null;
/* x = แก้รายการที่ยังรออนุมัติ (เปลี่ยนตัวแทน / ลูกค้าไม่ได้ ให้ยกเลิกแล้วบันทึกใหม่) */
function openDlg(x) {
  editId = x ? x.id : null;
  $("dTitle").textContent = x ? "แก้ค่าคอม (รออนุมัติ)" : "บันทึกค่าคอมตัวแทน";
  const v = x ? { agent: x.agentNo, user: x.userNo, doc: x.doc, date: x.date, base: x.base, pct: x.pct, wht: x.wht == null ? "" : x.wht } : {};
  ["agent", "user", "doc", "date", "base", "pct", "wht"].forEach(k => { $(k).value = v[k] == null ? "" : v[k]; });
  $("agent").disabled = $("user").disabled = !!x;
  dlg.open();
}
const lv = ListView($("list"), {
  search: { ph: "ตัวแทน ลูกค้า เลขเอกสาร", keys: ["agent", "agentNo", "user", "userNo", "doc"] },
  selects: [{ k: "agent", label: "ตัวแทน", all: "ทุกคน" }, { k: "agentType", label: "ประเภท", all: "ทุกประเภท" }],
  dates: { k: "date", label: "วันที่เอกสาร" },
  chips: { k: "status", tones: ST, off: ["CANCELLED"] },
  kpis: [
    { l: "ค่าคอมทั้งหมด", tone: "brand", v: sum, money: true },
    { l: "รออนุมัติ", tone: "warning", f: x => x.status === "PENDING", v: sum, money: true },
    { l: "อนุมัติแล้ว รอจ่าย", tone: "info", f: x => x.status === "APPROVED", v: sum, money: true },
    { l: "จ่ายแล้ว", tone: "success", f: x => x.status === "PAID", v: sum, money: true },
  ],
  cols: [
    { k: "doc", t: "เอกสาร", type: "key" }, { k: "date", t: "วันที่", type: "date" },
    { k: "agentNo", t: "ตัวแทน", type: "cust", name: "agent" }, { k: "agentType", t: "ประเภท" },
    { k: "userNo", t: "ลูกค้าปลายทาง", type: "cust", name: "user" },
    { k: "base", t: "ฐาน", type: "money" }, { k: "pct", t: "%", type: "num" }, { k: "amount", t: "ค่าคอม", type: "money" },
    { k: "status", t: "สถานะ", type: "badge", tones: ST },
    { t: "", csv: false, sort: false, html: actions },
  ],
  title: "ค่าคอมตัวแทน", unit: "รายการ", sum: "amount", csvName: "Commission", empty: "ยังไม่มีค่าคอม", sort: { k: "date", desc: true },
  actions: [{ t: "+ บันทึกค่าคอม", cls: "primary", on: () => openDlg(null) }],
});
async function load() {
  const d = await api("commission");
  $("asof").textContent = d.rows.filter(x => x.status === "PENDING").length + " รายการรออนุมัติ";
  ROWS = d.rows; lv.set(d.rows);
}
$("bSave").onclick = async () => {
  try {
    await api("commission", { id: editId, agentNo: $("agent").value.trim(), userNo: $("user").value.trim(), doc: $("doc").value.trim(), date: $("date").value, base: $("base").value, pct: $("pct").value, wht: $("wht").value });
    dlg.close(); await load();
  } catch (e) { dlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const ed = e.target.closest("button[data-edit]");
  if (ed) { const x = ROWS.find(r => r.id === +ed.dataset.edit); if (x) openDlg(x); return; }
  const b = e.target.closest("button[data-s]");
  if (!b) return;
  try { await api("commission-status", { id: +b.dataset.id, status: b.dataset.s }); await load(); } catch (err) { alert(err.message); }
});
/* ค่าคอมจากโปรแกรมเดิม (อ่านอย่างเดียว) */
const esc = ListView.esc, money = ListView.money;
const lv2 = ListView($("legacy"), {
  search: { ph: "เลขใบ ลูกค้า ผู้รับ", keys: ["no", "cust", "cid", "contact"] },
  dates: { k: "date", label: "วันที่ใบ" },
  kpis: [{ l: "ยอดจ่ายรวม", tone: "neutral", v: rs => rs.reduce((a, x) => a + (+x.grand || 0), 0), money: true }],
  cols: [
    { k: "no", t: "เลขใบ", type: "key" }, { k: "date", t: "วันที่", type: "date" }, { k: "month", t: "เดือนค่าคอม" },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "contact", t: "ผู้รับ" }, { k: "cond", t: "เงื่อนไข" },
    { k: "pct", t: "%", type: "num" }, { k: "total", t: "ฐาน", type: "money" }, { k: "grand", t: "ยอดจ่าย", type: "money" },
    { k: "bank", t: "ธนาคาร", html: x => esc([x.bank, x.account].filter(Boolean).join(" · ")) },
  ],
  onRow: x => alert(x.no + " · " + (x.contact || "") + "\n\n" + (x.lines.length
    ? x.lines.map(l => `${l.item}. ${l.date || ""} ${l.desc || ""}  ${money(l.amount)}`).join("\n") : "ไม่มีรายการในใบ")),
  title: "ค่าคอมผู้ติดต่อ (โปรแกรมเดิม)", unit: "ใบ", sum: "grand", csvName: "Commission_CalLAB", empty: "โปรแกรมเดิมไม่มีใบค่าคอม", sort: { k: "date", desc: true },
});
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
api("commission/legacy").then(d => lv2.set(d.rows)).catch(() => lv2.set([]));
})();
