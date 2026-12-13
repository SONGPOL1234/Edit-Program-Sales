/* ลูกหนี้ส่วนบัญชี : อ่านจาก /api/account/data  บันทึก / แก้ / ยกเลิกรับเงินที่ /api/account/cash */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmtD = ListView.date, fmtM = ListView.money;
const BIZ = { CAL: ["สอบเทียบ", "info"], PRD: ["สินค้า", "violet"], TRN: ["อบรม", "teal"] };
const ST = { OPEN: ["ค้างชำระ", "warning"], OVER: ["เกินกำหนด", "danger"], PARTIAL: ["รับบางส่วน", "amber"], PAID: ["รับชำระแล้ว", "success"], WO: ["ตัดหนี้แล้ว", "neutral"] };
let DATA;
try {
  const r = await fetch("/api/account/data" + (location.search.includes("all=1") ? "" : "?open=1&lines=0"));
  DATA = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok || DATA.ok === false) throw new Error(DATA.error || ("HTTP " + r.status));
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; return; }
const F = {}; DATA.fields.forEach((f, i) => F[f] = i);
const LF = {}; DATA.lineFields.forEach((f, i) => LF[f] = i);
const PAY = DATA.payDays || 30;
const ROWS = DATA.rows.map(r => ({
  no: r[F.InvoiceNo], date: r[F.InvoiceDate] || "", cid: r[F.CustomerID] || "", cust: r[F.CustomerName] || "",
  sale: r[F.SaleName] || "", biz: r[F.Biz], items: r[F.Items], amount: r[F.Amount],
  rv: r[F.TaxInvoiceNo] || "", rvD: r[F.TaxInvoiceDate] || "", days: r[F.Days], st: r[F.Status],
  overdue: r[F.Over] === "1", due: r[F.Due] || "",
}));
/* เกินกำหนด = เลยวันครบกำหนดตามเครดิตเทอมของลูกค้า (นิยามเดียวกับหน้าทวงหนี้ ลูกค้าที่ไม่มีเทอมใช้ PAY วัน) */
const today = DATA.asof || "";
const lateDays = e => e.due && today > e.due ? Math.round((new Date(today) - new Date(e.due)) / 864e5) : 0;
ROWS.forEach(e => { e.over = e.st !== "PAID" && e.overdue; e.late = e.over ? lateDays(e) : 0; e.state = e.over ? "OVER" : e.st; e.year = e.date.slice(0, 4); });
const LINES = (DATA.lines || []).map(r => ({ no: r[LF.InvoiceNo], ref: r[LF.Ref] || "", desc: r[LF.Description] || "", amount: r[LF.Amount] }));
$("asof").textContent = "ข้อมูล ณ " + fmtD(DATA.asof) + " · เกินกำหนดตามเครดิตเทอมลูกค้า (ไม่มีเทอม " + PAY + " วัน) · " + ROWS.length.toLocaleString() + " ใบ";
const sum = rs => rs.reduce((a, e) => a + e.amount, 0);
const badge = e => e.over ? `<span class="badge t-danger">เกินกำหนด ${e.late} วัน</span>` : `<span class="badge t-${(ST[e.st] || ["", "neutral"])[1]}">${esc((ST[e.st] || [e.st])[0])}</span>`;
const lv = ListView($("list"), {
  search: { label: "ค้นหา Invoice · RV · ลูกค้า · Sale", ph: "เช่น IV01158/26", keys: ["no", "rv", "cid", "cust", "sale"] },
  selects: [{ k: "year", label: "ปีของใบแจ้งหนี้", all: "ทุกปี" }, { k: "biz", label: "ธุรกิจ", all: "ทั้งหมด", text: v => (BIZ[v] || [v])[0] }, { k: "sale", label: "Sale", all: "ทุกคน" }],
  dates: { k: "date", label: "วันที่ใบแจ้งหนี้" },
  chips: { k: "state", tones: ST },
  quick: [{ t: "เกิน 60 วัน", f: e => e.st !== "PAID" && e.days > 60 }, { t: "เกิน 90 วัน", f: e => e.st !== "PAID" && e.days > 90 }, { t: "ยังไม่มีเลข RV", f: e => !e.rv }],
  kpis: [
    { l: "ใบแจ้งหนี้ทั้งหมด", tone: "brand", v: sum, money: true, s: rs => rs.length.toLocaleString() + " ใบ" },
    { l: "ค้างชำระ", tone: "warning", f: e => e.st !== "PAID", v: sum, money: true, s: rs => rs.length.toLocaleString() + " ใบ" },
    { l: "เกินกำหนด", tone: "danger", f: e => e.over, v: sum, money: true, s: rs => rs.length.toLocaleString() + " ใบ" },
    { l: "รับชำระแล้ว", tone: "success", f: e => e.st === "PAID", v: sum, money: true, s: rs => rs.length.toLocaleString() + " ใบ" },
  ],
  cols: [{ k: "no", t: "Invoice", type: "key" }, { k: "date", t: "วันที่", type: "date" }, { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true },
    { k: "sale", t: "Sale" }, { k: "biz", t: "ธุรกิจ", type: "badge", tones: BIZ }, { k: "items", t: "รายการ", type: "num" }, { k: "amount", t: "ยอด", type: "money" },
    { k: "days", t: "อายุหนี้", type: "num", html: e => e.st === "PAID" ? "-" : String(e.days) },
    { k: "due", t: "ครบกำหนด", type: "date" },
    { k: "state", t: "สถานะ", html: badge, csv: e => e.over ? "เกินกำหนด" : (ST[e.st] || [e.st])[0] }, { k: "rv", t: "RV" }],
  title: "ลูกหนี้", unit: "ใบ", sum: "amount", csvName: "Account_" + (DATA.asof || ""), sort: { k: "date", desc: true }, limit: 300,
  onRow: e => openInv(e.no), rows: ROWS,
  actions: [{ t: "รวมใบที่ปิดแล้ว", on: () => { location.href = location.pathname + "?all=1"; } }],
});
const dlg = ListView.dialog("modal");
const cashDlg = ListView.dialog("dlgCash");
let cashRow = null, cashEdit = null;
/* รับเงินที่บันทึกในระบบนี้ของใบ : แก้ / ยกเลิกได้เมื่อเดือนยังไม่ปิด */
async function drawCash(no) {
  const box = $("mCash"); if (!box) return;
  const r = await fetch("/api/account/cash?invoice=" + encodeURIComponent(no));
  const j = await r.json().catch(() => ({ rows: [] }));
  const rows = j.rows || [];
  box.innerHTML = rows.length ? `<h4>รับเงินที่บันทึกในระบบนี้</h4><div class="subwrap"><table class="sub"><thead><tr><th>วันที่</th><th class="r">รับ</th><th class="r">ส่วนลด</th><th class="r">ค่าธรรมเนียม</th><th class="r">หัก ณ ที่จ่าย</th><th>ใบเสร็จ / 50 ทวิ</th><th>ผู้บันทึก</th><th></th></tr></thead><tbody>
    ${rows.map(c => `<tr><td>${fmtD(c.date)}</td><td class="r">${fmtM(c.amount)}</td><td class="r">${fmtM(c.discount)}</td><td class="r">${fmtM(c.fee)}</td><td class="r">${fmtM(c.wht)}</td>
      <td>${esc([c.receipt, c.cert].filter(Boolean).join(" · "))}</td><td>${esc(c.by)}</td>
      <td>${c.canEdit ? `<button class="btn sm" data-cedit="${c.id}">แก้</button> <button class="btn sm danger" data-cvoid="${c.id}">ยกเลิก</button>` : `<span class="note">ปิดเดือนแล้ว</span>`}</td></tr>`).join("")}
    </tbody></table></div>` : "";
  box.querySelectorAll("[data-cedit]").forEach(b => b.onclick = () => openCash(rows.find(c => c.id === +b.dataset.cedit)));
  box.querySelectorAll("[data-cvoid]").forEach(b => b.onclick = async () => {
    const why = prompt("ยกเลิกรับเงินรายการนี้ ยอดจะกลับเป็นหนี้ค้าง\nเหตุผล (จำเป็น)", ""); if (why === null) return;
    try {
      const x = await fetch("/api/account/cash-void", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: +b.dataset.cvoid, reason: why.trim() }) });
      const y = await x.json().catch(() => ({}));
      if (!x.ok) throw new Error(y.error || x.status);
      location.reload();
    } catch (err) { alert(err.message); }
  });
}
/* c = รายการเดิม (แก้) ว่าง = บันทึกใหม่ */
function openCash(c) {
  cashEdit = c || null;
  $("cTitle").textContent = c ? "แก้รับเงิน" : "บันทึกรับเงิน";
  $("bCash").textContent = c ? "บันทึกการแก้ไข" : "บันทึกรับเงิน";
  $("cWhyBox").hidden = !c; $("cWhy").value = "";
  $("cInv").value = cashRow.no;
  $("cDate").value = c ? c.date : today;
  [["cAmt", "amount"], ["cDisc", "discount"], ["cFee", "fee"], ["cWht", "wht"]].forEach(([k, f]) => { $(k).value = c ? c[f] : 0; });
  [["cRcpt", "receipt"], ["cCert", "cert"], ["cCertD", "certDate"], ["cNote", "note"]].forEach(([k, f]) => { $(k).value = c ? c[f] || "" : ""; });
  cashDlg.open();
}
async function openInv(no) {
  const e = ROWS.find(x => x.no === no);
  if (!e) return;
  let lines = LINES.filter(l => l.no === no);
  if (!lines.length) {
    const r = await fetch("/api/account/lines?invoice=" + encodeURIComponent(no));
    const j = await r.json().catch(() => ({ rows: [] }));
    lines = (j.rows || []).map(l => ({ ref: l.ref, desc: l.desc, amount: l.amount }));
  }
  $("mTitle").textContent = e.no; $("mBadge").innerHTML = badge(e);
  const pay = e.st !== "PAID" && e.st !== "WO" ? `<p><button class="btn" id="bOpenCash">บันทึกรับเงิน / หัก ณ ที่จ่าย</button></p>` : "";
  $("mBody").innerHTML = `<div id="mk"></div>
    <p><span class="cid">${esc(e.cid)}</span> ${esc(e.cust)} · Sale ${esc(e.sale) || "-"} · <a href="../status/#q=${encodeURIComponent(e.no)}">เปิดใน Status Checking</a></p>${pay}<div id="mCash"></div>
    <div class="subwrap"><table class="sub"><thead><tr><th>อ้างอิง</th><th>รายการ</th><th class="r">ยอด</th></tr></thead><tbody>
    ${lines.map(l => `<tr><td><b>${esc(l.ref)}</b></td><td>${esc(l.desc)}</td><td class="r">${fmtM(l.amount)}</td></tr>`).join("") || `<tr><td colspan="3" class="note">ไม่มีรายการย่อย</td></tr>`}
    </tbody></table></div>`;
  ListView.kpis($("mk"), [
    { l: "ยอด", v: e.amount, money: true, s: e.items + " รายการ", tone: "brand" },
    { l: "วันที่ใบแจ้งหนี้", v: fmtD(e.date), s: e.st === "PAID" ? "" : "อายุ " + e.days + " วัน", tone: e.over ? "danger" : "warning" },
    { l: "รับชำระ (RV)", v: e.rv || "-", s: fmtD(e.rvD), tone: e.rv ? "success" : "neutral" },
  ]);
  dlg.open();
  cashRow = e;
  const bOpen = $("bOpenCash");
  if (bOpen) bOpen.onclick = () => openCash(null);
  drawCash(e.no).catch(() => {});
}
$("bCash").onclick = async () => {
  if (!cashRow) return;
  try {
    if (cashEdit && !$("cWhy").value.trim()) throw new Error("กรุณาใส่เหตุผลที่แก้");
    const r = await fetch("/api/account/cash", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      id: cashEdit ? cashEdit.id : undefined, reason: $("cWhy").value, biz: cashRow.biz, invoice: cashRow.no, date: $("cDate").value,
      amount: +$("cAmt").value || 0, discount: +$("cDisc").value || 0, fee: +$("cFee").value || 0, wht: +$("cWht").value || 0,
      receipt: $("cRcpt").value, cert: $("cCert").value, certDate: $("cCertD").value || null, note: $("cNote").value,
    }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.status);
    location.reload();
  } catch (err) { cashDlg.err(err.message); }
};
function fromHash() { const v = new URLSearchParams(location.hash.slice(1)).get("inv"); if (v) openInv(v); }
window.addEventListener("hashchange", fromHash);
fromHash();
})();
