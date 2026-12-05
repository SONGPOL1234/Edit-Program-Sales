/* ลูกหนี้ส่วนบัญชี : อ่านอย่างเดียวจาก /api/account/data */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtD = s => s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "";
const fmtM = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const BIZ = { CAL: "สอบเทียบ", PRD: "สินค้า" };
const ST = { OPEN: "ค้างชำระ", PARTIAL: "รับบางส่วน", PAID: "รับชำระแล้ว" };

let DATA, ROWS = [], LINES = [], view = "all", shown = ROWS;
async function api(path) {
  const r = await fetch("/api/account/" + path);
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok || j.ok === false) throw new Error(j.error || ("HTTP " + r.status));
  return j;
}
try { DATA = await api("data"); }
catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; return; }

const F = {}; DATA.fields.forEach((f, i) => F[f] = i);
const LF = {}; DATA.lineFields.forEach((f, i) => LF[f] = i);
const PAY = DATA.payDays || 30;
ROWS = DATA.rows.map(r => ({
  no: r[F.InvoiceNo], date: r[F.InvoiceDate] || "", cid: r[F.CustomerID] || "", cust: r[F.CustomerName] || "",
  sale: r[F.SaleName] || "", biz: r[F.Biz], items: r[F.Items], amount: r[F.Amount],
  rv: r[F.TaxInvoiceNo] || "", rvD: r[F.TaxInvoiceDate] || "", days: r[F.Days], st: r[F.Status],
}));
ROWS.forEach(e => { e.over = e.st !== "PAID" && e.days > PAY; e.search = (e.no + " " + e.rv + " " + e.cid + " " + e.cust + " " + e.sale).toUpperCase(); });
LINES = DATA.lines.map(r => ({ no: r[LF.InvoiceNo], ref: r[LF.Ref] || "", desc: r[LF.Description] || "", amount: r[LF.Amount], biz: r[LF.Biz] }));

$("asof").textContent = "ข้อมูล ณ " + fmtD(DATA.asof) + " · เกณฑ์เกินกำหนด " + PAY + " วัน · " + ROWS.length.toLocaleString() + " ใบ";
const years = [...new Set(ROWS.map(e => e.date.slice(0, 4)))].filter(Boolean).sort().reverse();
$("fYear").innerHTML = `<option value="">ทุกปี</option>` + years.map(y => `<option>${esc(y)}</option>`).join("");
$("fSale").innerHTML = `<option value="">ทุกคน</option>` + [...new Set(ROWS.map(e => e.sale).filter(Boolean))].sort().map(s => `<option>${esc(s)}</option>`).join("");

const VIEWS = {
  all: { t: "ทั้งหมด", f: () => true, k: "k1" },
  open: { t: "ค้างชำระ", f: e => e.st !== "PAID", k: "k2" },
  over: { t: "เกินกำหนด", f: e => e.over, k: "k3" },
  paid: { t: "รับชำระแล้ว", f: e => e.st === "PAID", k: "k4" },
};
function moneyOf(list) { return list.reduce((a, e) => a + e.amount, 0); }
function drawKpis() {
  $("kpis").innerHTML = Object.entries(VIEWS).map(([k, v]) => {
    const list = ROWS.filter(v.f);
    const label = k === "all" ? list.length.toLocaleString() + " ใบ" : fmtM(moneyOf(list));
    return `<div class="kpi ${v.k} ${view === k ? "on" : ""}" data-v="${k}"><div class="l">${esc(v.t)}</div><div class="v">${label}</div><div class="l">${k === "all" ? fmtM(moneyOf(list)) : list.length.toLocaleString() + " ใบ"}</div></div>`;
  }).join("");
  $("kpis").querySelectorAll(".kpi").forEach(d => d.onclick = () => { view = d.dataset.v; render(); });
}
function filtered() {
  const q = $("q").value.trim().toUpperCase(), y = $("fYear").value, biz = $("fBiz").value, sale = $("fSale").value;
  return ROWS.filter(e => VIEWS[view].f(e) && (!q || e.search.includes(q)) && (!y || e.date.startsWith(y)) && (!biz || e.biz === biz) && (!sale || e.sale === sale));
}
function badge(e) {
  if (e.over) return `<span class="badge s-OVER">เกิน ${e.days} วัน</span>`;
  return `<span class="badge s-${e.st}">${ST[e.st] || esc(e.st)}</span>`;
}
function render() {
  drawKpis();
  shown = filtered().sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
  $("viewName").textContent = VIEWS[view].t;
  $("count").textContent = shown.length.toLocaleString() + " ใบ · " + fmtM(moneyOf(shown));
  $("tbody").innerHTML = shown.slice(0, 300).map(e => `<tr data-no="${esc(e.no)}">
    <td><b>${esc(e.no)}</b></td><td>${fmtD(e.date)}</td><td>${esc(e.cust)}<br><span class="count">${esc(e.cid)}</span></td>
    <td>${esc(e.sale)}</td><td>${BIZ[e.biz] || esc(e.biz)}</td><td class="r">${e.items}</td><td class="r">${fmtM(e.amount)}</td>
    <td class="r">${e.st === "PAID" ? "-" : e.days}</td><td>${badge(e)}</td><td>${esc(e.rv)}</td></tr>`).join("")
    || `<tr><td colspan="10" style="text-align:center;padding:28px;color:var(--muted)">ไม่พบใบแจ้งหนี้</td></tr>`;
}
function openInv(no) {
  const e = ROWS.find(x => x.no === no);
  if (!e) return;
  const lines = LINES.filter(l => l.no === no);
  $("mHead").innerHTML = `<h3>${esc(e.no)}</h3>${badge(e)}<span class="sp"></span><button class="btn" id="bClose">ปิด</button>`;
  $("mBody").innerHTML = `<p>${esc(e.cust)} (${esc(e.cid)}) · ${esc(e.sale) || "-"} · ${fmtD(e.date)} · ยอด ${fmtM(e.amount)}${e.rv ? ` · RV ${esc(e.rv)} ${fmtD(e.rvD)}` : ""}</p>
    <p><a href="../status/#q=${encodeURIComponent(e.no)}">เปิดใน Status Checking</a></p>
    <table><thead><tr><th>อ้างอิง</th><th>รายการ</th><th class="r">ยอด</th></tr></thead><tbody>
    ${lines.map(l => `<tr><td>${esc(l.ref)}</td><td>${esc(l.desc)}</td><td class="r">${fmtM(l.amount)}</td></tr>`).join("") || `<tr><td colspan="3">ไม่มีรายการย่อย</td></tr>`}
    </tbody></table>`;
  $("modal").classList.add("show");
  $("bClose").onclick = () => $("modal").classList.remove("show");
}
$("tbody").addEventListener("click", e => { const tr = e.target.closest("tr[data-no]"); if (tr) openInv(tr.dataset.no); });
$("modal").addEventListener("click", e => { if (e.target.id === "modal") $("modal").classList.remove("show"); });
document.addEventListener("keydown", e => { if (e.key === "Escape") $("modal").classList.remove("show"); });
let tmr;
$("q").addEventListener("input", () => { clearTimeout(tmr); tmr = setTimeout(render, 200); });
["fYear", "fBiz", "fSale"].forEach(id => $(id).addEventListener("change", render));
$("bCsv").onclick = () => {
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const H = ["Invoice", "Date", "Customer ID", "Customer", "Sale", "Biz", "Items", "Amount", "Days", "Status", "RV"];
  const body = shown.map(e => [e.no, e.date, e.cid, e.cust, e.sale, e.biz, e.items, e.amount, e.days, e.over ? "OVERDUE" : e.st, e.rv].map(q).join(","));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + [H.join(","), ...body].join("\r\n")], { type: "text/csv" }));
  a.download = "Account_" + (DATA.asof || "") + ".csv";
  a.click();
};
function fromHash() {
  const v = new URLSearchParams(location.hash.slice(1)).get("inv");
  if (v) { $("q").value = v; render(); openInv(v); }
}
render();
fromHash();
})();
