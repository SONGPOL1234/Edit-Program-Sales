/* ผู้ออกเอกสารบัญชีแต่ละชนิด (ขั้น D) : อ่านได้ทุกคนในการเงิน เปลี่ยนได้เฉพาะผู้จัดการ (SALES_MGR / GM / MD) */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const WHO = { CALLAB: ["โปรแกรมเดิม", "neutral"], SALES: ["ระบบนี้", "indigo"] };
const PAGE = { EI: "expense.html", EE: "expense.html", WH: "wht.html", IV: "invoice.html", BL: "bill.html", RV: "receipt.html", CT: "creditnote.html", AP: "ap.html#ap", PM: "ap.html#pm" };
/* ความพร้อมย้าย : ดูจากใบล่าสุดในโปรแกรมเดิม (v_Ac_DocReadiness) */
const READY = {
  CLASH: ["เลขชน : เดิมยังออกอยู่", "danger"], MOVED: ["ย้ายแล้ว", "success"], USED: ["ยังใช้ในโปรแกรมเดิม", "amber"],
  READY: ["พร้อมย้าย", "indigo"], NA: ["ยังย้ายไม่ได้", "neutral"],
};
const readyOf = x => x.issuer === "SALES" ? (x.legacyAfter > 0 ? "CLASH" : "MOVED") : !x.canMove ? "NA" : x.legacy30 > 0 ? "USED" : "READY";
const dlg = ListView.dialog("dlg");
const mgr = () => window.AUTH && AUTH.can("SALES_MGR", "GM", "MD");
let cur = null;

const lv = ListView($("list"), {
  chips: { k: "issuer", label: "ผู้ออก", tones: WHO },
  kpis: [
    { l: "ระบบนี้ออก", tone: "indigo", f: x => x.issuer === "SALES", v: rs => rs.length, s: () => "ชนิด" },
    { l: "พร้อมย้าย", tone: "indigo", f: x => x.ready === "READY", v: rs => rs.length, s: () => "ชนิด (เดิมไม่ออก 30 วัน)" },
    { l: "ยังใช้ในโปรแกรมเดิม", tone: "amber", f: x => x.ready === "USED", v: rs => rs.length, s: () => "ชนิด" },
    { l: "เดิมออกหลังวันเริ่ม", tone: "danger", f: x => x.legacyAfter > 0, v: rs => rs.reduce((a, x) => a + x.legacyAfter, 0), s: () => "ใบ (ต้องเป็น 0)" },
  ],
  cols: [{ k: "kind", t: "ชนิด", type: "key" }, { k: "name", t: "เอกสาร", html: x => `<a href="${PAGE[x.kind]}">${esc(x.name)}</a>` },
    { k: "issuer", t: "ผู้ออก", type: "badge", tones: WHO }, { k: "onFrom", t: "ตั้งแต่", type: "date" },
    { k: "canMove", t: "ย้ายได้", type: "bool", yes: "ได้" }, { k: "newN", t: "ระบบนี้ออกแล้ว", type: "num" },
    { k: "legacyAfter", t: "เดิมออกหลังวันเริ่ม", type: "num", html: x => x.legacyAfter ? `<span class="badge t-danger">${x.legacyAfter}</span>` : "" },
    { k: "legacyLast", t: "ใบล่าสุดในโปรแกรมเดิม", type: "date" }, { k: "legacy30", t: "เดิม 30 วัน", type: "num" }, { k: "legacy365", t: "เดิม 1 ปี", type: "num" },
    { k: "ready", t: "ความพร้อม", type: "badge", tones: READY },
    { k: "note", t: "เหตุผล" }, { k: "by", t: "ผู้เปลี่ยน" },
    { t: "", csv: false, sort: false, html: x => x.canMove && mgr() ? `<button class="btn sm" data-k="${esc(x.kind)}">เปลี่ยน</button>` : "" }],
  title: "เอกสารบัญชี", unit: "ชนิด", csvName: "Doc_Issuer", empty: "ยังไม่ได้ติดตั้ง Account_Issue.sql", sort: { k: "canMove", desc: true },
});
const hist = ListView($("hist"), {
  cols: [{ k: "at", t: "เมื่อ", sortBy: x => x.at, html: x => esc(String(x.at || "").replace("T", " ").slice(0, 16)) },
    { k: "kind", t: "ชนิด", type: "key" }, { k: "from", t: "จาก", type: "badge", tones: WHO }, { k: "to", t: "เป็น", type: "badge", tones: WHO },
    { k: "onFrom", t: "วันเริ่ม", type: "date" }, { k: "note", t: "เหตุผล" }, { k: "by", t: "ผู้เปลี่ยน" }],
  title: "ประวัติ", unit: "ครั้ง", csvName: "Doc_Issuer_History", empty: "ยังไม่เคยเปลี่ยน", sort: { k: "at", desc: true },
});
async function load() {
  const d = await api("/api/account/series");
  d.rows.forEach(x => { x.ready = readyOf(x); });
  lv.set(d.rows); hist.set(d.hist);
  const on = d.rows.filter(x => x.issuer === "SALES").map(x => x.kind);
  $("asof").textContent = on.length ? "ระบบนี้ออก : " + on.join(", ") : "ทุกชนิดยังออกในโปรแกรมเดิม";
}
$("list").addEventListener("click", e => {
  const b = e.target.closest("button[data-k]");
  if (!b) return;
  cur = lv.shown().find(x => x.kind === b.dataset.k);
  $("dT").textContent = "เปลี่ยนผู้ออก " + cur.kind + " " + cur.name;
  $("dIssuer").value = cur.issuer === "SALES" ? "CALLAB" : "SALES";
  $("dFrom").value = cur.onFrom || new Date().toISOString().slice(0, 10);
  $("dWarn").textContent = cur.issuer !== "SALES" && cur.legacy30 > 0
    ? `โปรแกรมเดิมยังออก ${cur.kind} ${cur.legacy30} ใบใน 30 วัน (ล่าสุด ${cur.legacyLast}) : เลิกใช้หน้าจอนั้นก่อน และวันเริ่มต้องหลังใบสุดท้าย` : "";
  $("dNote").value = "";
  dlg.open();
});
$("dSave").onclick = async () => {
  try {
    await api("/api/account/series", { kind: cur.kind, issuer: $("dIssuer").value, onFrom: $("dIssuer").value === "SALES" ? $("dFrom").value : "", note: $("dNote").value });
    dlg.close(); await load();
  } catch (e) { dlg.err(e.message); }
};
if (window.authReady) await authReady;
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
