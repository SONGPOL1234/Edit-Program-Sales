(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const dlg = ListView.dialog("dlg");
const csvDlg = ListView.dialog("dlgCsv");
let editRow = null;
function openForm(x) {
  editRow = x || null;
  $("bTitle").textContent = x ? "แก้รายการเดินบัญชี" : "บันทึกรายการเดินบัญชี";
  $("whyBox").hidden = !x; $("why").value = "";
  $("date").value = x ? x.date : new Date().toISOString().slice(0, 10);
  $("detail").value = x ? x.detail || "" : ""; $("ref").value = x ? x.ref || "" : ""; $("note").value = x ? x.note || "" : ""; $("amt").value = x ? x.amount : "";
  dlg.open();
}
const nowY = new Date().getFullYear();
$("year").innerHTML = [nowY, nowY - 1, nowY - 2].map(y => `<option value="${y}">${y}</option>`).join("");
const qy = +new URLSearchParams(location.search).get("year");
if (qy >= 2000 && qy <= nowY) { if (![...$("year").options].some(o => +o.value === qy)) $("year").insertAdjacentHTML("beforeend", `<option value="${qy}">${qy}</option>`); $("year").value = String(qy); }
const lv = ListView($("list"), {
  search: { ph: "รายการ อ้างอิง หมายเหตุ", keys: ["detail", "ref", "note"] },
  dates: { k: "date", label: "วันที่" },
  quick: [{ t: "ยังไม่จับคู่", f: x => !x.match }, { t: "เงินเข้า", f: x => x.amount > 0 }, { t: "เงินออก", f: x => x.amount < 0 }],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "detail", t: "รายการ", wrap: true },
    { k: "ref", t: "อ้างอิง" }, { k: "amount", t: "ยอด", type: "money" },
    { k: "match", t: "จับคู่" }, { k: "matchRef", t: "คู่กับ" },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm" data-match="${x.id}">จับคู่</button> <button class="btn sm" data-edit="${x.id}">แก้</button> <button class="btn sm danger" data-id="${x.id}">ยกเลิก</button>` }],
  title: "รายการเดินบัญชี", unit: "รายการ", sum: "amount", csvName: "Bank_Statement", empty: "ยังไม่มีรายการในปีนี้", sort: { k: "date", desc: true },
  actions: [
    { t: "+ บันทึกรายการ", cls: "primary", on: () => openForm(null) },
    { t: "นำเข้าไฟล์ธนาคาร", on: () => openImport() },
    { t: "จับคู่อัตโนมัติ", on: autoMatch },
  ],
});
function tile(l, v, s, tone) {
  return `<div class="kpi"><div class="l">${esc(l)}</div><div class="v" style="color:var(--${tone || "text"})">${money(v)}</div><div class="s">${esc(s || "")}</div></div>`;
}
async function load() {
  const d = await api("/api/account/bank?year=" + $("year").value);
  const gap = Math.round((d.bankIn - d.bankOut - (d.systemIn - d.systemOut)) * 100) / 100;
  $("tiles").innerHTML = [
    tile("เงินเข้าในเดินบัญชี", d.bankIn, "ยอดบวกที่บันทึก", "success"),
    tile("เงินออกในเดินบัญชี", d.bankOut, "ยอดลบที่บันทึก", "danger"),
    tile("เงินเข้าในระบบ", d.systemIn, "รับเงินสอบเทียบ สินค้า และอบรม", "brand"),
    tile("เงินออกในระบบ", d.systemOut, "รายจ่ายและการจ่ายเจ้าหนี้", "warning"),
    tile("ส่วนต่าง", gap, "เดินบัญชีสุทธิลบด้วยระบบสุทธิ", gap ? "danger" : "success"),
  ].join("");
  $("asof").textContent = "ปี " + d.year + " · " + d.rows.length + " รายการ";
  lv.set(d.rows);
}
async function autoMatch() {
  const w = prompt("ช่วงวันที่ห่างกันที่ยอมให้จับได้ (วัน, 0 = วันเดียวกัน) ค่าเริ่มต้น 3", "3");
  if (w == null) return;
  const windowDays = Math.max(0, Math.min(30, parseInt(w) || 3));
  try {
    const p = await api("/api/account/bank-automatch", { year: +$("year").value, windowDays, preview: true });
    const s = p.summary || {};
    const list = (p.rows || []).slice(0, 30).map(r => `${r.direction === "IN" ? "เข้า" : "ออก"}  ${r.date}  ${money(r.amount)}  ->  ${r.kind} ${r.ref || ""}`).join("\n");
    const msg = `ตรวจพบรายการที่จับได้อย่างชัดเจน\nเงินเข้า ${s.InMatch} รายการ · เงินออก ${s.OutMatch} รายการ` +
      (list ? `\n\n${list}` + ((p.rows || []).length > 30 ? "\n(แสดง 30 แรก …)" : "") : "") +
      `\n\nต้องการบันทึกการจับคู่เลยหรือไม่?`;
    if (!confirm(msg)) return;
    const r = await api("/api/account/bank-automatch", { year: +$("year").value, windowDays });
    alert("จับคู่แล้ว " + r.Matched + " รายการ (เงินเข้า " + r.InMatch + " · เงินออก " + r.OutMatch + ")\nยังเหลือรอจับเองอีก เงินเข้า " + r.RemainingIn + " · เงินออก " + r.RemainingOut);
    await load();
  } catch (e) { alert(e.message); }
}
$("year").onchange = () => load().catch(e => { $("asof").textContent = e.message; });
$("bSave").onclick = async () => {
  try {
    if (editRow && !$("why").value.trim()) throw new Error("กรุณาใส่เหตุผลที่แก้");
    await api("/api/account/bank", { id: editRow ? editRow.id : undefined, reason: $("why").value, date: $("date").value, detail: $("detail").value, amount: +$("amt").value, ref: $("ref").value, note: $("note").value });
    dlg.close();
    await load();
  } catch (e) { dlg.err(e.message); }
};
/* ---------- นำเข้าไฟล์ธนาคาร : อ่านไฟล์ → จับคอลัมน์ → ดูตัวอย่าง → ส่งแถวที่อ่านได้ ---------- */
const COLS = { date: "cDate", detail: "cDetail", amount: "cAmount", debit: "cDebit", credit: "cCredit", ref: "cRef" };
let fileText = "", fileName = "", profiles = [], parsed = { ok: [], bad: [] };
async function readFile(f) {
  const buf = await f.arrayBuffer();
  /* ไฟล์จากธนาคารไทยบางแห่งเป็น Windows-874 (TIS-620) ไม่ใช่ UTF-8 */
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { return new TextDecoder("windows-874").decode(buf); }
}
function mapNow() {
  const m = { skip: +$("iSkip").value || 0, dateFmt: $("iFmt").value, sep: $("iSep").value };
  for (const [k, id] of Object.entries(COLS)) m[k] = $(id).value === "" ? null : +$(id).value;
  return m;
}
function setMap(m) {
  if (!m) return;
  if (m.sep) $("iSep").value = m.sep;
  $("iSkip").value = m.skip || 0; $("iFmt").value = m.dateFmt || "DMY";
  fillCols();
  for (const [k, id] of Object.entries(COLS)) $(id).value = m[k] == null ? "" : String(m[k]);
}
function fillCols() {
  const cells = BankFile.split(fileText, $("iSep").value);
  const head = cells[Math.max(0, (+$("iSkip").value || 0) - 1)] || [];
  const n = Math.max(0, ...cells.slice(0, 30).map(r => r.length));
  const opts = `<option value="">-</option>` + Array.from({ length: n }, (_, i) => `<option value="${i}">${i + 1}. ${esc(String(head[i] || "").slice(0, 24))}</option>`).join("");
  document.querySelectorAll("#dlgCsv select[data-col]").forEach(s => { const v = s.value; s.innerHTML = opts; if ([...s.options].some(o => o.value === v)) s.value = v; });
}
function guessCols() {
  const cells = BankFile.split(fileText, $("iSep").value);
  const head = (cells[Math.max(0, (+$("iSkip").value || 0) - 1)] || []).map(x => String(x).toLowerCase());
  const find = re => { const i = head.findIndex(h => re.test(h)); return i < 0 ? "" : String(i); };
  if ($("cDate").value === "") $("cDate").value = find(/วันที่|date/);
  if ($("cDetail").value === "") $("cDetail").value = find(/รายการ|รายละเอียด|description|detail|transaction|narrative/);
  if ($("cDebit").value === "" && $("cAmount").value === "") $("cDebit").value = find(/ถอน|withdraw|debit|จ่าย/);
  if ($("cCredit").value === "" && $("cAmount").value === "") $("cCredit").value = find(/ฝาก|deposit|credit|รับ/);
  if ($("cDebit").value === "" && $("cCredit").value === "" && $("cAmount").value === "") $("cAmount").value = find(/จำนวน|amount|ยอด/);
  if ($("cRef").value === "") $("cRef").value = find(/อ้างอิง|ref|เช็ค|cheque|channel|ช่องทาง/);
}
function preview() {
  if (!fileText) { $("iHead").innerHTML = ""; $("iBody").innerHTML = ""; return; }
  parsed = BankFile.rows(BankFile.split(fileText, $("iSep").value), mapNow());
  const sum = parsed.ok.reduce((a, x) => a + x.amount, 0);
  const span = parsed.ok.length ? ListView.date(parsed.ok.map(x => x.date).sort()[0]) + " ถึง " + ListView.date(parsed.ok.map(x => x.date).sort().pop()) : "";
  $("iInfo").textContent = `${fileName} · อ่านได้ ${parsed.ok.length} แถว ${span} · สุทธิ ${money(sum)}` + (parsed.bad.length ? ` · อ่านไม่ได้ ${parsed.bad.length} แถว (เช่น แถว ${parsed.bad.slice(0, 3).map(x => x.line + " " + x.why).join(", ")})` : "");
  $("iHead").innerHTML = `<tr><th>แถว</th><th>วันที่</th><th>รายการ</th><th>อ้างอิง</th><th class="r">ยอด</th></tr>`;
  $("iBody").innerHTML = parsed.ok.slice(0, 50).map(x => `<tr><td>${x.line}</td><td>${esc(ListView.date(x.date))}</td><td class="wrap">${esc(x.detail)}</td><td>${esc(x.ref)}</td><td class="r">${money(x.amount)}</td></tr>`).join("")
    + (parsed.ok.length > 50 ? `<tr><td colspan="5" class="note">… อีก ${parsed.ok.length - 50} แถว</td></tr>` : "");
}
async function openImport() {
  csvDlg.open();
  try {
    const r = await api("/api/account/bank/profiles");
    profiles = r.rows;
    $("iProf").innerHTML = `<option value="">ไม่ใช้ / จับคอลัมน์เอง</option>` + profiles.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join("");
  } catch (e) { csvDlg.err(e.message); }
}
$("iFile").onchange = async () => {
  const f = $("iFile").files[0]; if (!f) return;
  try {
    if (f.size > 5e6) throw new Error("ไฟล์ใหญ่เกิน 5 MB : แยกเป็นช่วงเดือน");
    if (/\.xlsx?$/i.test(f.name)) throw new Error("ไฟล์ Excel : เปิดใน Excel แล้ว Save As เป็น CSV ก่อน");
    fileText = await readFile(f); fileName = f.name;
    if ($("iProf").value === "") { $("iSep").value = BankFile.guessSep(fileText); fillCols(); guessCols(); } else setMap(profiles[+$("iProf").value].map);
    csvDlg.err(""); preview();
  } catch (e) { csvDlg.err(e.message); }
};
$("iProf").onchange = () => { const p = profiles[+$("iProf").value]; if (p) { setMap(p.map); $("iName").value = p.name; } preview(); };
["iSep", "iSkip"].forEach(id => $(id).addEventListener("change", () => { fillCols(); preview(); }));
document.querySelectorAll("#dlgCsv select[data-col], #iFmt").forEach(s => s.addEventListener("change", preview));
$("bCsv").onclick = async () => {
  try {
    let body;
    if (fileText) {
      if (!parsed.ok.length) throw new Error("ยังไม่มีแถวที่อ่านได้ ตรวจคอลัมน์วันที่และยอด");
      if (parsed.bad.length && !confirm(`มี ${parsed.bad.length} แถวที่อ่านไม่ได้และจะข้ามไป นำเข้า ${parsed.ok.length} แถวที่เหลือ?`)) return;
      if ($("iName").value.trim()) await api("/api/account/bank/profiles", { name: $("iName").value.trim(), map: mapNow() });
      body = { rows: parsed.ok.map(x => ({ date: x.date, amount: x.amount, detail: x.detail, ref: x.ref })), fileName, profile: $("iName").value.trim() || null, autoMatch: $("iAuto").checked };
    } else body = { csv: $("csv").value, autoMatch: $("iAuto").checked };
    const r = await api("/api/account/bank-import", body);
    csvDlg.close();
    fileText = ""; fileName = ""; $("iFile").value = ""; preview();
    if (r.to && r.to.slice(0, 4) !== $("year").value && [...$("year").options].some(o => o.value === r.to.slice(0, 4))) $("year").value = r.to.slice(0, 4);
    await load();
    alert(`นำเข้า ${r.n} แถว` + (r.skipped ? ` · ข้าม ${r.skipped} แถวที่มีอยู่แล้ว` : "") + (r.matched != null ? ` · จับคู่อัตโนมัติได้ ${r.matched} รายการ` : ""));
  } catch (e) { csvDlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const m = e.target.closest("button[data-match]");
  if (m) {
    const kind = prompt("จับคู่เป็น RV, EXP, PAY, CASH หรือเว้นว่างเพื่อเลิกจับ", "");
    if (kind == null) return;
    const ref = kind.trim() ? prompt("เลขอ้างอิงที่จับคู่", "") : "";
    if (ref == null) return;
    try { await api("/api/account/bank-match", { id: +m.dataset.match, kind: kind.trim(), ref }); await load(); }
    catch (err) { alert(err.message); }
    return;
  }
  const ed = e.target.closest("button[data-edit]");
  if (ed) { openForm(lv.shown().find(r => r.id === +ed.dataset.edit)); return; }
  const b = e.target.closest("button[data-id]");
  if (!b) return;
  const why = prompt("ยกเลิกรายการนี้\nเหตุผล (จำเป็น)", ""); if (why === null) return;
  try { await api("/api/account/bank-void", { id: +b.dataset.id, reason: why.trim() }); await load(); } catch (err) { alert(err.message); }
});
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
