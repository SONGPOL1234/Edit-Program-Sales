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
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const TYPE = { A: ["สินทรัพย์", "info"], L: ["หนี้สิน", "warning"], Q: ["ทุน", "violet"], R: ["รายได้", "success"], E: ["ค่าใช้จ่าย", "danger"] };
ListView.tabs("tabs");
const m0 = new Date(), qm = new URLSearchParams(location.search).get("month");
$("month").value = /^\d{4}-\d{2}$/.test(qm || "") ? qm : m0.toISOString().slice(0, 7);
let gl = null;
const jLv = ListView($("jList"), {
  search: { ph: "เลขเอกสาร คู่ค้า รหัสบัญชี", keys: ["no", "party", "acct", "acctName"] },
  selects: [{ k: "src", label: "ที่มา", all: "ทุกแหล่ง" }, { k: "acctName", label: "บัญชี", all: "ทุกบัญชี" }],
  quick: [{ t: "ไม่มีรหัสบัญชี", f: x => !x.acct }],
  kpis: [{ l: "เดบิต", tone: "brand", v: s("dr"), money: true, s: rs => new Set(rs.map(x => x.src + x.no)).size + " เอกสาร" }, { l: "เครดิต", tone: "teal", v: s("cr"), money: true }],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "src", t: "ที่มา" }, { k: "no", t: "เลขที่", type: "key" }, { k: "party", t: "คู่ค้า", wrap: true },
    { k: "acct", t: "รหัส", html: x => x.acct ? esc(x.acct) : `<span class="badge t-danger">ไม่มี ${esc(x.expCode || x.key || "")}</span>` }, { k: "acctName", t: "ชื่อบัญชี" },
    { k: "dr", t: "เดบิต", type: "money" }, { k: "cr", t: "เครดิต", type: "money" }],
  title: "รายการบัญชี", unit: "บรรทัด", sum: "dr", sumText: "เดบิต", csv: false, sort: { k: "date" }, empty: "ไม่มีรายการในเดือนนี้", limit: 2000,
});
const tbLv = ListView($("tbList"), {
  chips: { k: "type", label: "ประเภท", tones: TYPE },
  cols: [{ k: "acct", t: "รหัส", type: "key" }, { k: "name", t: "ชื่อบัญชี" }, { k: "type", t: "ประเภท", type: "badge", tones: TYPE },
    { k: "dr", t: "เดบิตเดือนนี้", type: "money" }, { k: "cr", t: "เครดิตเดือนนี้", type: "money" }, { k: "ydr", t: "เดบิตสะสมปี", type: "money" },
    { k: "ycr", t: "เครดิตสะสมปี", type: "money" }, { k: "bal", t: "คงเหลือ (เดบิต +)", type: "money" }],
  title: "งบทดลอง (ตั้งแต่มกราคมถึงเดือนที่เลือก)", unit: "บัญชี", csv: false, sort: { k: "acct" }, empty: "ไม่มีรายการ",
});
async function load() {
  const m = $("month").value;
  $("xJ").href = "/api/account/journal?fmt=csv&month=" + m; $("xT").href = "/api/account/journal/tb?fmt=csv&month=" + m;
  const [j, tb] = await Promise.all([api("/api/account/journal?month=" + m), api("/api/account/journal/tb?month=" + m)]);
  jLv.set(j.rows); tbLv.set(tb.rows);
  const diff = Math.round((j.dr - j.cr) * 100) / 100;
  $("asof").textContent = m + " · เดบิต " + ListView.money(j.dr) + " · เครดิต " + ListView.money(j.cr) + (diff ? " · ไม่สมดุล " + ListView.money(diff) : " · สมดุล");
}
$("month").onchange = () => load().catch(e => alert(e.message));

/* ผังบัญชี */
const dAcc = ListView.dialog("dAcc");
const accLv = ListView($("accList"), {
  chips: { k: "type", label: "ประเภท", tones: TYPE },
  cols: [{ k: "code", t: "รหัส", type: "key" }, { k: "name", t: "ชื่อบัญชี" }, { k: "type", t: "ประเภท", type: "badge", tones: TYPE },
    { t: "ใช้งาน", html: x => x.active ? "" : `<span class="badge t-neutral">เลิกใช้</span>` }],
  title: "ผังบัญชี", unit: "บัญชี", csvName: "Chart_of_Accounts", sort: { k: "code" },
  actions: [{ t: "+ เพิ่มบัญชี", cls: "primary", id: "bAcc", on: () => openAcc({ type: "E", active: true }) }],
  onRow: x => openAcc(x),
});
const opts = sel => gl.accounts.filter(a => a.active).map(a => `<option value="${esc(a.code)}"${a.code === sel ? " selected" : ""}>${esc(a.code + " " + a.name)}</option>`).join("");
const mapLv = ListView($("mapList"), {
  cols: [{ k: "key", t: "รายการ", type: "key" }, { k: "name", t: "คำอธิบาย" },
    { t: "รหัสบัญชี", html: x => gl.canEdit ? `<select data-map="${esc(x.key)}">${opts(x.acct)}</select>` : esc(x.acct), csv: x => x.acct }],
  title: "คู่บัญชี", unit: "รายการ", csvName: "GL_Map", sort: { k: "key" },
});
const expLv = ListView($("expList"), {
  search: { ph: "รหัสค่าใช้จ่าย", keys: ["expCode"] },
  cols: [{ k: "expCode", t: "รหัสค่าใช้จ่าย", type: "key" },
    { t: "รหัสบัญชี", html: x => gl.canEdit ? `<select data-exp="${esc(x.expCode)}"><option value="">(บัญชีค่าใช้จ่ายรวม)</option>${opts(x.acct)}</select>` : esc(x.acct || ""), csv: x => x.acct || "" }],
  title: "จับคู่รหัสค่าใช้จ่าย", unit: "รหัส", csvName: "GL_ExpMap", sort: { k: "expCode" }, empty: "ยังไม่มีรหัสค่าใช้จ่ายในสมุดรายวัน",
});
async function loadGl() {
  gl = await api("/api/account/gl");
  accLv.set(gl.accounts); mapLv.set(gl.maps);
  expLv.set([...gl.expMaps, ...gl.unmapped.map(e => ({ expCode: e, acct: null }))]);
  const b = $("bAcc"); if (b) b.hidden = !gl.canEdit;
}
function openAcc(x) {
  if (!gl.canEdit) return;
  $("aCode").value = x.code || ""; $("aCode").disabled = !!x.code; $("aName").value = x.name || ""; $("aType").value = x.type || "E"; $("aActive").checked = x.active !== false;
  dAcc.open();
}
$("aSave").onclick = async () => {
  try { await api("/api/account/gl/account", { code: $("aCode").value, name: $("aName").value, type: $("aType").value, active: $("aActive").checked }); dAcc.close(); await loadGl(); }
  catch (e) { dAcc.err(e.message); }
};
$("gl").addEventListener("change", async e => {
  const t = e.target;
  try {
    if (t.dataset.map) await api("/api/account/gl/map", { key: t.dataset.map, acct: t.value });
    else if (t.dataset.exp) await api("/api/account/gl/expmap", { expCode: t.dataset.exp, acct: t.value });
    else return;
    await Promise.all([loadGl(), load()]);
  } catch (err) { alert(err.message); }
});
try { if (window.authReady) await authReady; await Promise.all([load(), loadGl()]); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
