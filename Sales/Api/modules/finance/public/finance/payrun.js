(async function () {
"use strict";
const $ = id => document.getElementById(id);
const money = ListView.money, esc = ListView.esc;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const ST = { DRAFT: ["ร่าง รออนุมัติ", "warning"], APPROVED: ["อนุมัติแล้ว รอจ่าย", "info"], PAID: ["จ่ายครบ", "success"], VOID: ["ยกเลิก", "neutral"] };
const SRC = { PO: ["ใบรับของ", "info"], BOOK: ["APN", "indigo"] };
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const dNew = ListView.dialog("dNew"), dRun = ListView.dialog("dRun");
let canApprove = false, cur = null, picked = new Set();
const key = x => x.src + "|" + x.ref;

const lv = ListView($("list"), {
  search: { ph: "เลขรอบ หมายเหตุ ผู้สร้าง", keys: ["no", "note", "by"] },
  chips: { k: "status", tones: ST, off: ["VOID"] },
  kpis: [
    { l: "รออนุมัติ", tone: "warning", f: x => x.status === "DRAFT", v: sum, money: true, s: rs => rs.length + " รอบ" },
    { l: "รอจ่าย", tone: "info", f: x => x.status === "APPROVED", v: sum, money: true, s: rs => rs.length + " รอบ" },
    { l: "จ่ายแล้ว", tone: "success", f: x => x.status === "PAID", v: sum, money: true, s: rs => rs.length + " รอบ" },
  ],
  cols: [{ k: "no", t: "เลขรอบ", type: "key" }, { k: "payDate", t: "วันจ่าย", type: "date" }, { k: "status", t: "สถานะ", type: "badge", tones: ST },
    { k: "n", t: "รายการ", type: "num" }, { k: "ok", t: "จ่ายแล้ว", type: "num" }, { k: "amount", t: "ยอด", type: "money" },
    { k: "by", t: "ผู้สร้าง" }, { k: "approvedBy", t: "ผู้อนุมัติ" }, { k: "note", t: "หมายเหตุ", wrap: true }],
  title: "รอบจ่าย", unit: "รอบ", sum: "amount", csvName: "Pay_Run", sort: { k: "no", desc: true }, empty: "ยังไม่มีรอบจ่าย",
  actions: [{ t: "+ สร้างรอบจ่าย", cls: "primary", on: () => openNew() }],
  onRow: x => openRun(x.id),
});
async function load() {
  const d = await api("/api/account/payrun");
  canApprove = d.canApprove; lv.set(d.rows);
  const w = d.rows.filter(x => x.status === "DRAFT" || x.status === "APPROVED");
  $("asof").textContent = "ค้างในรอบ " + w.length + " รอบ · " + money(sum(w));
}

/* เลือกใบค้างจ่าย */
const cand = ListView($("cand"), {
  search: { ph: "ผู้ขาย เลขเอกสาร ใบแจ้งหนี้", keys: ["supplier", "ref", "supInv"] },
  selects: [{ k: "supplier", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  quick: [{ t: "ครบกำหนดภายในวันจ่าย", f: x => x.due && x.due <= ($("nDate").value || today) }],
  cols: [{ t: "", html: x => x.blocked ? "" : `<input type="checkbox" data-k="${esc(key(x))}"${picked.has(key(x)) ? " checked" : ""}>`, csv: () => "" },
    { k: "src", t: "ที่มา", type: "badge", tones: SRC }, { k: "supplier", t: "ผู้ขาย", wrap: true }, { k: "ref", t: "เลขเอกสาร" }, { k: "supInv", t: "ใบแจ้งหนี้ผู้ขาย" },
    { k: "due", t: "ครบกำหนด", type: "date" }, { k: "amount", t: "ยอดค้าง", type: "money" },
    { t: "หมายเหตุ", html: x => x.inRun ? `<span class="badge t-neutral">อยู่ในรอบอื่น</span>` : x.noInv ? `<span class="badge t-warning">ยังไม่มีเลขใบแจ้งหนี้</span>` : "" }],
  title: "ใบค้างจ่าย", unit: "ใบ", sum: "amount", csv: false, sort: { k: "due" }, empty: "ไม่มีใบค้างจ่าย", maxHeight: "50vh",
});
$("cand").addEventListener("change", e => {
  const k = e.target.dataset && e.target.dataset.k; if (!k) return;
  if (e.target.checked) picked.add(k); else picked.delete(k);
  showSum();
});
let candRows = [];
function showSum() { const rs = candRows.filter(x => picked.has(key(x))); $("nSum").textContent = rs.length ? `เลือก ${rs.length} ใบ · ${money(sum(rs))}` : ""; }
async function openNew() {
  picked = new Set(); $("nDate").value = today; $("nNote").value = "";
  candRows = (await api("/api/account/payrun/candidates")).rows.map(x => ({ ...x, blocked: x.inRun || x.noInv }));
  cand.set(candRows); showSum(); dNew.open();
}
$("bCreate").onclick = async () => {
  try {
    const items = candRows.filter(x => picked.has(key(x))).map(x => ({ src: x.src, ref: x.ref }));
    const r = await api("/api/account/payrun", { payDate: $("nDate").value, note: $("nNote").value, items });
    dNew.close(); await load(); openRun(r.id);
  } catch (e) { dNew.err(e.message); }
};

/* รายละเอียดรอบ */
const lines = ListView($("rLines"), {
  cols: [{ k: "ln", t: "#", type: "num" }, { k: "src", t: "ที่มา", type: "badge", tones: SRC }, { k: "supplier", t: "ผู้ขาย", wrap: true }, { k: "ref", t: "เลขเอกสาร" },
    { k: "supInv", t: "ใบแจ้งหนี้" }, { k: "due", t: "ครบกำหนด", type: "date" }, { k: "amount", t: "ยอด", type: "money" },
    { t: "บัญชีรับโอน", html: x => x.acct ? esc((x.bank || "") + " " + x.acct) : `<span class="badge t-warning">ไม่มีในทะเบียน</span>` },
    { t: "ผล", html: x => x.ok ? `<span class="badge t-success">${esc(x.result || "จ่ายแล้ว")}</span>` : x.result ? `<span class="badge t-danger">${esc(x.result)}</span>` : "" }],
  title: "รายการในรอบ", unit: "ใบ", sum: "amount", csvName: "Pay_Run_Lines", empty: "",
});
async function openRun(id) {
  try {
    cur = await api("/api/account/payrun/" + id);
    $("rT").textContent = "รอบจ่าย " + cur.no; $("rSt").innerHTML = `<span class="badge t-${ST[cur.status][1]}">${ST[cur.status][0]}</span>`;
    $("rInfo").textContent = `วันจ่าย ${ListView.date(cur.payDate)} · สร้างโดย ${cur.by || "-"}` + (cur.approvedBy ? ` · อนุมัติโดย ${cur.approvedBy}` : "") + (cur.paidBy ? ` · บันทึกจ่ายโดย ${cur.paidBy}` : "")
      + (cur.voidReason ? ` · ยกเลิก : ${cur.voidReason}` : "") + (cur.note ? ` · ${cur.note}` : "");
    lines.set(cur.lines); $("rWhy").value = "";
    const live = cur.status === "DRAFT" || cur.status === "APPROVED";
    $("bApprove").hidden = cur.status !== "DRAFT" || !canApprove;
    $("bPay").hidden = cur.status !== "APPROVED";
    $("bCsv").hidden = !(cur.status === "APPROVED" || cur.status === "PAID"); $("bCsv").href = "/api/account/payrun/" + cur.id + "/bank.csv";
    $("bVoid").hidden = !live || cur.lines.some(l => l.ok); $("rWhy").parentElement.hidden = $("bVoid").hidden;
    dRun.open();
  } catch (e) { alert(e.message); }
}
const act = (path, body, msg) => async () => {
  if (msg && !confirm(msg)) return;
  try { await api(path, body()); await load(); await openRun(cur.id); } catch (e) { dRun.err(e.message); }
};
$("bApprove").onclick = act("/api/account/payrun-approve", () => ({ id: cur.id }));
$("bPay").onclick = act("/api/account/payrun-pay", () => ({ id: cur.id }), "บันทึกจ่ายทุกรายการในรอบนี้ (โอนเงินที่ธนาคารแล้ว)?");
$("bVoid").onclick = async () => { try { await api("/api/account/payrun-void", { id: cur.id, reason: $("rWhy").value }); dRun.close(); await load(); } catch (e) { dRun.err(e.message); } };
try {
  if (window.authReady) await authReady; await load();
  /* payrun.html?id=N : ลิงก์จากแจ้งเตือนรออนุมัติ / ถึงวันจ่าย */
  const qid = +new URLSearchParams(location.search).get("id");
  if (qid > 0) await openRun(qid);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
