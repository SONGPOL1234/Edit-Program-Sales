(async function () {
"use strict";
const $ = id => document.getElementById(id);
const money = ListView.money;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const ST = { USE: ["ใช้งาน", "success"], FULL: ["ตัดครบแล้ว", "neutral"], SOLD: ["จำหน่ายแล้ว", "warning"], VOID: ["ยกเลิก", "neutral"] };
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const dlg = ListView.dialog("dlg");
let cur = null;
const lv = ListView($("list"), {
  head: `<div><label>ณ วันที่</label><input type="date" id="asofD" value="${today}"></div>`,
  search: { ph: "รหัส ชื่อ ที่ตั้ง", keys: ["code", "name", "location", "docRef"] },
  selects: [{ k: "category", label: "หมวด", all: "ทุกหมวด" }],
  chips: { k: "st", tones: ST, off: ["VOID"] },
  kpis: [{ l: "ราคาทุน", tone: "brand", v: s("cost"), money: true, s: rs => rs.length + " รายการ" }, { l: "ค่าเสื่อมสะสม", tone: "warning", v: s("acc"), money: true },
    { l: "มูลค่าสุทธิ", tone: "success", v: s("book"), money: true }, { l: "ค่าเสื่อมเดือนนี้", tone: "danger", v: s("monthDep"), money: true }],
  cols: [{ k: "code", t: "รหัส", type: "key" }, { k: "name", t: "ชื่อ", wrap: true }, { k: "category", t: "หมวด" }, { k: "location", t: "ที่ตั้ง" },
    { k: "acquire", t: "ได้มา", type: "date" }, { k: "life", t: "อายุ (ด.)", type: "num" }, { k: "cost", t: "ราคาทุน", type: "money" },
    { k: "monthDep", t: "เดือนนี้", type: "money" }, { k: "acc", t: "สะสม", type: "money" }, { k: "book", t: "สุทธิ", type: "money" },
    { k: "st", t: "สถานะ", type: "badge", tones: ST }],
  title: "สินทรัพย์", unit: "รายการ", sum: "book", sumText: "มูลค่าสุทธิ", csvName: "Fixed_Assets", sort: { k: "code" }, empty: "ยังไม่มีสินทรัพย์",
  actions: [{ t: "+ เพิ่มสินทรัพย์", cls: "primary", on: () => open(null) }],
  onRow: x => open(x),
});
async function load() {
  const d = await api("/api/account/assets?all=1&asof=" + $("asofD").value);
  d.rows.forEach(x => { x.st = !x.active ? "VOID" : x.disposeDate ? "SOLD" : x.book <= x.salvage + 0.005 ? "FULL" : "USE"; });
  lv.set(d.rows);
  $("asof").textContent = "ณ " + ListView.date(d.asof) + " · สุทธิ " + money(d.book);
}
$("asofD").onchange = () => load().catch(e => alert(e.message));
function per() { const c = +$("fCost").value || 0, sv = +$("fSalv").value || 0, l = +$("fLife").value || 0; $("fPer").value = l && c > sv ? money((c - sv) / l) : ""; }
["fCost", "fSalv", "fLife"].forEach(k => $(k).addEventListener("input", per));
const sched = ListView($("sched"), {
  cols: [{ k: "seq", t: "งวด", type: "num" }, { k: "month", t: "เดือน", type: "key" }, { k: "dep", t: "ค่าเสื่อม", type: "money" }, { k: "acc", t: "สะสม", type: "money" }],
  title: "ตารางค่าเสื่อม", unit: "เดือน", sum: "dep", csvName: "Depreciation", maxHeight: "260px", empty: "",
});
async function open(x) {
  cur = x;
  $("dT").textContent = x ? x.code + " " + x.name : "เพิ่มสินทรัพย์";
  $("fCode").value = x ? x.code : ""; $("fName").value = x ? x.name : ""; $("fCat").value = x ? x.category || "" : ""; $("fLoc").value = x ? x.location || "" : "";
  $("fDate").value = x ? x.acquire : today; $("fRef").value = x ? x.docRef || "" : ""; $("fCost").value = x ? x.cost : ""; $("fSalv").value = x ? x.salvage : 1;
  $("fLife").value = x ? x.life : 60; $("fNote").value = x ? x.note || "" : ""; per();
  const live = x && x.active && !x.disposeDate;
  $("dispBox").hidden = !live; $("bDisp").hidden = !live; $("bVoid").hidden = !live; $("bSave").hidden = !!x && !live;
  $("xDate").value = today; $("xAmt").value = ""; $("xNote").value = "";
  sched.set(x ? (await api("/api/account/assets/" + x.id)).rows : []);
  $("sched").hidden = !x;
  dlg.open();
}
$("bSave").onclick = async () => {
  try {
    await api("/api/account/asset", { id: cur ? cur.id : null, code: $("fCode").value, name: $("fName").value, category: $("fCat").value, location: $("fLoc").value,
      acquire: $("fDate").value, docRef: $("fRef").value, cost: $("fCost").value, salvage: $("fSalv").value, life: $("fLife").value, note: $("fNote").value });
    dlg.close(); await load();
  } catch (e) { dlg.err(e.message); }
};
$("bDisp").onclick = async () => {
  if (!confirm("บันทึกจำหน่าย " + cur.code + " ?")) return;
  try { await api("/api/account/asset-dispose", { id: cur.id, date: $("xDate").value, amount: $("xAmt").value, note: $("xNote").value }); dlg.close(); await load(); }
  catch (e) { dlg.err(e.message); }
};
$("bVoid").onclick = async () => {
  if (!confirm("ยกเลิก " + cur.code + " (บันทึกผิด) ?")) return;
  try { await api("/api/account/asset-void", { id: cur.id, reason: $("xNote").value }); dlg.close(); await load(); }
  catch (e) { dlg.err(e.message); }
};
try { if (window.authReady) await authReady; await load(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
