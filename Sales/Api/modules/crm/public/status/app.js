/* Status Checking : ข้อมูลจริงผ่าน Sales API (/api/status)
   โหลดทุกรอบครั้งเดียว กรองในเบราว์เซอร์  สถานะมาจากวันที่เอกสาร  บันทึกได้แค่พักงานและหมายเหตุ */
(async function () {
"use strict";
const API = "/api/status/";
const USER_KEY = "status_user";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtD = s => s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "";
const fmtM = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DAY = 86400000;
const ST = { RECV: "รับเครื่องแล้ว", INLAB: "กำลังสอบเทียบ", CAL: "สอบเทียบเสร็จ", CERT: "ออก Cert แล้ว", RETURNED: "ส่งคืนแล้ว", INVOICED: "ออก Invoice แล้ว", PAID: "รับชำระแล้ว (RV)" };
const STK = Object.keys(ST);

function currentUser() {
  const typed = $("uName") && $("uName").value.trim();
  return typed || localStorage.getItem("quotation_user") || "";
}
async function api(path, body) {
  const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  opt.headers = Object.assign(opt.headers || {}, { "X-User": encodeURIComponent(currentUser()) });
  let r;
  try { r = await fetch(API + path, opt); }
  catch (e) { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ (" + e.message + ")"); }
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok || j.ok === false) throw new Error(j.error || ("HTTP " + r.status));
  return j;
}
let busyN = 0;
function busy(on) { busyN += on ? 1 : -1; document.body.classList.toggle("busy", busyN > 0); }
function toast(t) { const el = $("toast"); el.textContent = t; el.style.display = "block"; setTimeout(() => { el.style.display = "none"; }, 1800); }

$("uName").value = localStorage.getItem(USER_KEY) || localStorage.getItem("quotation_user") || "";
$("uName").addEventListener("change", () => { try { localStorage.setItem(USER_KEY, $("uName").value.trim()); } catch (e) {} });

let DATA, E = [], byCal = new Map(), SLA = 14, PAY = 30, HOLDS = [], SEND_SINCE = "";
function load(D) {
  DATA = D;
  SLA = D.sla || 14;
  SEND_SINCE = D.asof ? new Date(Date.parse(D.asof) - 60 * DAY).toISOString().slice(0, 10) : "";   // ใบรับรองที่ออกใน 60 วัน
  PAY = D.payDays || 30;
  HOLDS = D.holds || [];
  const F = {};
  D.fields.forEach((f, i) => F[f] = i);
  const s = v => v == null ? "" : String(v);
  E = D.rows.map((r, i) => ({
    i, id: r[F.TrackID], calid: s(r[F.CalID]), rn: s(r[F.ReceiveNo]), cid: s(r[F.CustomerID]), cust: s(r[F.CustomerName]),
    certName: s(r[F.CertName]) || s(r[F.CustomerName]), sale: s(r[F.ControlBy]), desc: s(r[F.Description]), model: s(r[F.Model]),
    manuf: s(r[F.Manufacturer]), sn: s(r[F.SerialNo]), asset: s(r[F.AssetNo]), type: s(r[F.ServiceType]), req: s(r[F.CustomerReqNo]),
    qn: s(r[F.QNNo]), price: r[F.UnitPrice], recv: s(r[F.Received]), wo: s(r[F.WONo]), woD: s(r[F.WODate]), cal: s(r[F.CalDate]),
    cert: s(r[F.CertNo]), certD: s(r[F.CertDate]), ret: s(r[F.Returned]), inv: s(r[F.InvoiceNo]), invD: s(r[F.InvoiceDate]),
    rv: s(r[F.TaxInvoiceNo]), rvD: s(r[F.TaxInvoiceDate]), st: s(r[F.StatusCode]), hold: s(r[F.HoldCode]), holdText: s(r[F.HoldText]),
    remark: s(r[F.Remarks]), tat: +r[F.TatDays] || 0, inLab: !!r[F.IsInLab], late: !!r[F.IsLate], waitRet: !!r[F.WaitReturn],
    waitInv: !!r[F.WaitInvoice], waitPay: !!r[F.WaitPay], latest: !!r[F.IsLatest], certSent: s(r[F.CertSent]),
  }));
  E.forEach(e => { e.search = (e.calid + " " + e.sn + " " + e.asset + " " + e.rn + " " + e.wo + " " + e.qn + " " + e.cert + " " + e.inv + " " + e.rv + " " + e.req).toUpperCase(); });
  byCal = new Map();
  E.forEach(e => { if (!byCal.has(e.calid)) byCal.set(e.calid, []); byCal.get(e.calid).push(e); });
  byCal.forEach(a => a.sort((x, y) => (y.recv || "").localeCompare(x.recv || "") || y.id - x.id));
}

let DATA0;
try { DATA0 = await api("data"); }
catch (e) {
  $("asof").textContent = "โหลดข้อมูลไม่ได้";
  $("tbody").innerHTML = `<tr><td style="padding:30px">โหลดข้อมูลไม่ได้: ${esc(e.message)} <button class="btn" id="bRetry">ลองใหม่</button></td></tr>`;
  $("bRetry").onclick = () => location.reload();
  return;
}
load(DATA0);

const machines = byCal.size;
$("asof").textContent = "ข้อมูล ณ วันที่ " + fmtD(DATA.asof) + " · " + E.length.toLocaleString() + " รอบ / " + machines.toLocaleString() + " เครื่อง";
const custSeen = new Set();
$("custList").innerHTML = E.filter(e => e.cid && custSeen.size !== custSeen.add(e.cid).size).map(e => `<option value="${esc(e.cid)} · ${esc(e.cust)}">`).join("");
const years = [...new Set(E.map(e => e.recv.slice(0, 4)))].filter(Boolean).sort().reverse();
$("fYear").innerHTML = `<option value="">ทุกปี</option>` + years.map(y => `<option>${esc(y)}</option>`).join("");
$("fType").innerHTML = `<option value="">ทุกประเภท</option>` + [...new Set(E.map(e => e.type).filter(Boolean))].sort().map(t => `<option>${esc(t)}</option>`).join("");
$("fSale").innerHTML = `<option value="">ทุกคน</option>` + [...new Set(E.map(e => e.sale).filter(Boolean))].sort().map(t => `<option>${esc(t)}</option>`).join("");
let stOn = new Set(STK);
$("stChips").innerHTML = STK.map(k => `<label><input type="checkbox" data-st="${k}" checked> <span class="badge s-${k}">${ST[k]}</span></label>`).join(" ");

const VIEWS = {
  all: { t: "ทั้งหมด", f: () => true },
  inlab: { t: "เครื่องที่อยู่ในแล็บ", f: e => e.inLab, k: "k1", s: "ยังไม่ส่งคืนลูกค้า" },
  late: { t: `รับเกิน ${SLA} วันยังไม่ออก Cert`, f: e => e.late, k: "k2", s: "เกินเป้า Turnaround" },
  hold: { t: "พักงาน", f: e => e.inLab && !!e.hold, k: "k3", s: "รออะไหล่ / ลูกค้า / Sub-contract" },
  waitRet: { t: "ออก Cert แล้ว ยังไม่ส่งคืน", f: e => e.waitRet, k: "k4", s: "เตรียมส่งคืนลูกค้า" },
  waitInv: { t: "ส่งคืนแล้ว ยังไม่ออก Invoice", f: e => e.waitInv, k: "k5", s: "แจ้งบัญชีออก Invoice" },
  waitPay: { t: `Invoice เกินกำหนดตามเครดิตเทอม ยังไม่มี RV`, f: e => e.waitPay, k: "k6", s: "ติดตามการชำระเงิน" },
  noSend: { t: "ออก Cert แล้ว ยังไม่บันทึกส่ง", f: e => !!e.cert && !e.certSent && e.certD >= SEND_SINCE, k: "k7", s: "ใบรับรองที่ออกใน 60 วัน" },
};
let view = "all", sortK = "recv", sortDesc = true, shown = 200, rows = [];

function drawKpis() {
  $("kpis").innerHTML = Object.entries(VIEWS).filter(([k]) => k !== "all").map(([k, v]) => {
    const n = E.filter(v.f).length;
    return `<div class="kpi ${v.k} ${view === k ? "on" : ""}" data-v="${k}"><div class="l">${esc(v.t)}</div><div class="v">${n.toLocaleString()}</div><div class="s">${esc(v.s)}</div></div>`;
  }).join("");
  $("kpis").querySelectorAll(".kpi").forEach(d => d.onclick = () => {
    view = view === d.dataset.v ? "all" : d.dataset.v;
    if (view !== "all") { $("fLatest").checked = false; $("fYear").value = ""; }
    shown = 200;
    render();
  });
}
function filtered() {
  const q = $("q").value.trim().toUpperCase(), cu = $("fCust").value.trim().toLowerCase(), y = $("fYear").value;
  const t = $("fType").value, s = $("fSale").value, d = $("fDesc").value.trim().toLowerCase();
  const cuId = cu.split(" · ")[0];
  const latest = $("fLatest").checked && !q, noCert = $("fNoCert").checked, V = VIEWS[view].f;
  return E.filter(e => (!latest || e.latest) && V(e) && stOn.has(e.st) && (!noCert || !e.certD)
    && (!q || e.search.includes(q)) && (!cu || e.cid.toLowerCase() === cuId || e.cust.toLowerCase().includes(cu))
    && (!y || e.recv.startsWith(y)) && (!t || e.type === t) && (!s || e.sale === s)
    && (!d || (e.desc + " " + e.model + " " + e.manuf).toLowerCase().includes(d)));
}
const COLS = [
  ["calid", "Cal. ID", e => `<b>${esc(e.calid)}</b>`],
  ["st", "สถานะ", e => `<span class="badge s-${e.st}">${ST[e.st] || esc(e.st)}</span>${e.inLab && e.holdText ? ` <span class="badge hold" title="${esc(e.holdText)}">พักงาน</span>` : ""}${e.certSent ? `<br><span class="age" title="บันทึกส่งใบรับรองแล้ว">ส่ง Cert ${fmtD(e.certSent)}</span>` : ""}`],
  ["tat", "วันในแล็บ", e => e.recv ? `<span class="age ${e.late ? "late" : ""}">${e.tat} วัน${e.certD ? "" : " ⏳"}</span>` : "", "r"],
  ["cust", "ลูกค้า", e => `${esc(e.cust)}<br><span class="age">${esc(e.cid)}</span>`, "c"],
  ["desc", "Description", e => esc(e.desc), "d"],
  ["model", "Model", e => esc(e.model)],
  ["manuf", "Manufacturer", e => esc(e.manuf)],
  ["sn", "Serial No.", e => esc(e.sn)],
  ["rn", "Rec. No.", e => esc(e.rn)],
  ["recv", "รับเครื่อง", e => fmtD(e.recv)],
  ["wo", "WO No.", e => esc(e.wo)],
  ["qn", "Quotation", e => esc(e.qn)],
  ["cert", "Cert. No.", e => esc(e.cert)],
  ["cal", "Cal. Date", e => fmtD(e.cal)],
  ["ret", "ส่งคืน", e => fmtD(e.ret)],
  ["inv", "Invoice No.", e => esc(e.inv)],
  ["rv", "Tax Inv. (RV)", e => esc(e.rv)],
  ["req", "Customer Req. No.", e => esc(e.req)],
];
function render() {
  drawKpis();
  rows = filtered();
  const dir = sortDesc ? -1 : 1, ord = s => STK.indexOf(s);
  rows.sort((a, b) => {
    let x = a[sortK], y = b[sortK];
    if (sortK === "st") { x = ord(x); y = ord(y); }
    return (x > y ? 1 : x < y ? -1 : 0) * dir || (b.recv > a.recv ? 1 : b.recv < a.recv ? -1 : 0);
  });
  $("viewName").textContent = VIEWS[view].t;
  const latestNote = $("fLatest").checked && !$("q").value.trim() ? " · รอบล่าสุดของแต่ละเครื่อง" : "";
  $("count").textContent = rows.length.toLocaleString() + " รายการ" + latestNote;
  $("thead").innerHTML = "<tr>" + COLS.map(c => `<th data-k="${c[0]}" class="${c[0] === sortK ? "sorted" + (sortDesc ? " desc" : "") : ""}">${c[1]}</th>`).join("") + "</tr>";
  $("thead").querySelectorAll("th").forEach(th => th.onclick = () => {
    if (sortK === th.dataset.k) sortDesc = !sortDesc; else { sortK = th.dataset.k; sortDesc = false; }
    render();
  });
  $("tbody").innerHTML = rows.slice(0, shown).map(e => `<tr data-i="${e.i}">${COLS.map(c => `<td class="${c[3] || ""}">${c[2](e)}</td>`).join("")}</tr>`).join("")
    || `<tr><td colspan="${COLS.length}" style="text-align:center;padding:30px;color:var(--muted)">ไม่พบข้อมูลตามตัวกรอง</td></tr>`;
  $("more").innerHTML = rows.length > shown ? `<button class="btn" id="bMore">แสดงเพิ่มอีก 200 (แสดง ${shown.toLocaleString()} จาก ${rows.length.toLocaleString()})</button>` : "";
  if ($("bMore")) $("bMore").onclick = () => { shown += 200; render(); };
}

function steps(e) {
  const S = [
    ["RECV", "รับเครื่อง", e.recv, e.rn], ["INLAB", "เปิด WO", e.woD, e.wo], ["CAL", "สอบเทียบ", e.cal, ""], ["CERT", "ออก Cert", e.certD, e.cert],
    ["RETURNED", "ส่งคืนลูกค้า", e.ret, ""], ["INVOICED", "ออก Invoice", e.invD, e.inv], ["PAID", "ใบกำกับ/รับเงิน", e.rvD, e.rv],
  ];
  const cur = S.findIndex(s => !s[2]);
  return `<div class="steps">${S.map((s, k) => {
    const done = !!s[2];
    const late = !done && k === cur && e.late && k <= 3;
    return `<div class="step ${done ? "done" : ""} ${k === cur ? "cur" : ""} ${late ? "late" : ""}"><div class="dot">${done ? "✓" : k + 1}</div>
      <div class="t">${s[1]}</div><div class="dt">${done ? fmtD(s[2]) : (k === cur ? (late ? `ค้าง ${e.tat} วัน` : "ขั้นถัดไป") : "-")}</div>
      <div class="no">${esc(s[3] || "")}</div></div>`;
  }).join("")}</div>`;
}
function nextDue(cal) {
  if (!cal) return "";
  const d = new Date(cal + "T00:00:00");
  d.setDate(d.getDate() + 365);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
let cur = null;
function openE(e) {
  cur = e;
  const all = byCal.get(e.calid) || [e];
  const LQ = q => `../quotation/#qn=${encodeURIComponent(q)}`;
  const LC = q => `../quotation-calibration/#qn=${encodeURIComponent(q)}`;
  $("mHead").innerHTML = `<h3>${esc(e.calid)} · ${esc(e.desc)}</h3><span class="badge s-${e.st}">${ST[e.st] || esc(e.st)}</span>${e.inLab && e.holdText ? `<span class="badge hold">พักงาน: ${esc(e.holdText)}</span>` : ""}<span class="sp"></span>
    <button class="btn" id="bPrint">Print Data Record</button><button class="btn" id="bClose">ปิด</button>`;
  $("mBody").innerHTML = `
   <div class="info">
    <div><b>ลูกค้า</b>${esc(e.cust)} (${esc(e.cid)})</div><div><b>Certificate Name</b>${esc(e.certName)}</div><div><b>Control By</b>${esc(e.sale) || "-"}</div><div><b>Service Type</b>${esc(e.type) || "-"}</div>
    <div><b>Model</b>${esc(e.model) || "-"}</div><div><b>Manufacturer</b>${esc(e.manuf) || "-"}</div><div><b>Serial No.</b>${esc(e.sn) || "-"}</div><div><b>Asset No.</b>${esc(e.asset) || "-"}</div>
   </div>
   <h4>รอบที่เลือก: ${esc(e.rn)} · รับเครื่อง ${fmtD(e.recv)}${e.req ? ` · Customer Req. No. ${esc(e.req)}` : ""}</h4>
   ${steps(e)}
   <div class="info">
    <div><b>Turnaround (รับ → ออก Cert)</b><span class="${e.late ? "age late" : ""}">${e.tat} วัน ${e.certD ? "" : "(ยังไม่เสร็จ)"}</span> · เป้า ${SLA} วัน</div>
    <div><b>Quotation</b>${e.qn ? `${esc(e.qn)} &nbsp;<a href="${LQ(e.qn)}" target="_blank">List ↗</a> · <a href="${LC(e.qn)}" target="_blank">Calibration ↗</a>` : "-"}</div>
    <div><b>ราคา/เครื่อง</b>${fmtM(e.price)}</div><div><b>Next Due (Recall)</b>${e.cal ? fmtD(nextDue(e.cal)) : "-"}</div>
   </div>
   <div class="links"><a class="btn" href="../quotation/#calid=${encodeURIComponent(e.calid)}" target="_blank">ดูใบเสนอราคาทั้งหมดของเครื่องนี้ ↗</a></div>
   <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
    <div><h4>พักงาน / หมายเหตุ</h4>
     <select id="dHold" ${e.inLab ? "" : "disabled"}><option value="">- ไม่พักงาน -</option>${HOLDS.map(h => `<option value="${esc(h.code)}" ${h.code === e.hold ? "selected" : ""}>${esc(h.text)}</option>`).join("")}</select>
     <textarea id="dRemark" style="margin-top:6px;min-height:60px" placeholder="Remarks">${esc(e.remark)}</textarea>
     <div style="margin-top:6px"><button class="btn primary" id="dSave">บันทึก</button> <span class="age">สถานะหลักไม่ต้องกด Update ระบบอ่านจากวันที่ในเอกสาร</span></div></div>
    <div><h4>ประวัติการสอบเทียบของเครื่องนี้ (${all.length} รอบ)</h4>
     <table class="sub"><thead><tr><th>Rec. No.</th><th>รับเครื่อง</th><th>Cal. Date</th><th>Cert. No.</th><th>QN</th><th>Invoice</th><th>สถานะ</th></tr></thead><tbody>
     ${all.map(x => `<tr data-i="${x.i}" class="${x === e ? "sel" : ""}"><td>${esc(x.rn)}</td><td>${fmtD(x.recv)}</td><td>${fmtD(x.cal)}</td><td>${esc(x.cert)}</td><td>${esc(x.qn)}</td><td>${esc(x.inv)}</td><td><span class="badge s-${x.st}">${ST[x.st] || esc(x.st)}</span></td></tr>`).join("")}
     </tbody></table></div>
   </div>
   ${deliverBox(e)}`;
  $("modal").classList.add("show");
  if (e.cert) wireDeliver(e);
  $("bClose").onclick = close;
  $("bPrint").onclick = () => printRec(e);
  $("mBody").querySelectorAll("tr[data-i]").forEach(tr => tr.onclick = () => openE(E[+tr.dataset.i]));
  $("dSave").onclick = () => saveHold(e);
}
function close() { $("modal").classList.remove("show"); cur = null; }

/* ---------- ส่งใบรับรองให้ลูกค้า ---------- */
const CH = { EMAIL: "อีเมล", POST: "ไปรษณีย์", HAND: "ส่งมอบพร้อมเครื่อง", MESSENGER: "แมสเซนเจอร์", PORTAL: "พอร์ทัลลูกค้า", OTHER: "อื่น ๆ" };
function sameRnPending(e) { return E.filter(x => x.rn === e.rn && x !== e && x.cert && !x.certSent); }
function deliverBox(e) {
  if (!e.cert) return `<h4>ส่งใบรับรอง</h4><p class="age">ยังไม่ออกใบรับรอง จึงยังบันทึกส่งไม่ได้</p>`;
  const others = sameRnPending(e);
  return `<h4>ส่งใบรับรอง ${esc(e.cert)}${e.certSent ? ` · ส่งล่าสุด ${fmtD(e.certSent)}` : ""}</h4>
   <div class="dl">
    <div><label>วันที่ส่ง</label><input type="date" id="cvDate" value="${DATA.asof}" max="${DATA.asof}"></div>
    <div><label>ช่องทาง</label><select id="cvCh">${Object.entries(CH).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
    <div><label>ผู้รับ / อีเมล</label><input id="cvTo"></div>
    <div><label>เลขพัสดุ</label><input id="cvTrack"></div>
    <div style="grid-column:1/4"><label>หมายเหตุ</label><input id="cvNote"></div>
    <div><button class="btn primary" id="cvSave">บันทึกการส่ง</button></div>
   </div>
   ${others.length ? `<label style="display:block;margin-top:6px;font-size:12px"><input type="checkbox" id="cvAll" checked> รวมเครื่องอื่นใน ${esc(e.rn)} ที่ออก Cert แล้วยังไม่ส่ง (${others.length} เครื่อง)</label>` : ""}
   <div id="cvHist" class="age" style="margin-top:6px">กำลังโหลดประวัติการส่ง…</div>`;
}
async function wireDeliver(e) {
  $("cvSave").onclick = async () => {
    const items = [{ calid: e.calid, rn: e.rn }].concat($("cvAll") && $("cvAll").checked ? sameRnPending(e).map(x => ({ calid: x.calid, rn: x.rn })) : []);
    busy(true);
    try {
      const r = await api("cert-delivery", { items, date: $("cvDate").value, ch: $("cvCh").value, to: $("cvTo").value, track: $("cvTrack").value, note: $("cvNote").value });
      load(await api("data")); render();
      const again = E.find(x => x.calid === e.calid && x.rn === e.rn);
      if (again) openE(again);
      toast(`บันทึกส่งใบรับรอง ${r.added} เครื่อง`);
    } catch (err) { alert("บันทึกไม่สำเร็จ: " + err.message); }
    finally { busy(false); }
  };
  try {
    const h = await api(`cert-delivery?calid=${encodeURIComponent(e.calid)}&rn=${encodeURIComponent(e.rn)}`);
    if (!$("cvHist")) return;
    $("cvHist").innerHTML = h.rows.length ? `<table class="sub"><thead><tr><th>วันที่</th><th>Cert</th><th>ช่องทาง</th><th>ผู้รับ</th><th>เลขพัสดุ</th><th>ผู้บันทึก</th><th></th></tr></thead><tbody>
      ${h.rows.map(x => `<tr style="${x.void ? "text-decoration:line-through;opacity:.6" : ""}" title="${esc(x.void ? "ยกเลิก: " + x.voidReason : x.note)}"><td>${fmtD(x.date)}</td><td>${esc(x.cert)}</td><td>${esc(CH[x.ch] || x.ch)}</td><td>${esc(x.to)}</td><td>${esc(x.track)}</td><td>${esc(x.by)}</td>
        <td>${x.void ? "" : `<button class="btn" data-void="${x.id}">ยกเลิก</button>`}</td></tr>`).join("")}</tbody></table>` : "ยังไม่เคยบันทึกส่ง";
    $("cvHist").querySelectorAll("[data-void]").forEach(b => b.onclick = async ev => {
      ev.stopPropagation();
      const reason = prompt("เหตุผลที่ยกเลิกรายการนี้");
      if (!reason) return;
      try { await api("cert-delivery-void", { id: +b.dataset.void, reason }); load(await api("data")); render(); const again = E.find(x => x.calid === e.calid && x.rn === e.rn); if (again) openE(again); }
      catch (err) { alert(err.message); }
    });
  } catch (err) { if ($("cvHist")) $("cvHist").textContent = "โหลดประวัติไม่ได้: " + err.message; }
}
async function saveHold(e) {
  const calid = e.calid, rn = e.rn;
  busy(true);
  try {
    await api("hold", { calid, rn, hold: $("dHold").value, remark: $("dRemark").value });
    load(await api("data"));
    render();
    const again = E.find(x => x.calid === calid && x.rn === rn);
    if (again) openE(again);
    toast("บันทึกแล้ว");
  } catch (err) { alert("บันทึกไม่สำเร็จ: " + err.message); }
  finally { busy(false); }
}
function printRec(e) {
  const all = byCal.get(e.calid) || [e];
  $("printArea").innerHTML = `<h2 style="margin:0 0 4px">Data Record · ${esc(e.calid)}</h2>
   <div>${esc(e.desc)} · ${esc(e.model)} · ${esc(e.manuf)} · S/N ${esc(e.sn)}</div>
   <div style="margin-bottom:8px">ลูกค้า ${esc(e.cust)} (${esc(e.cid)}) · Service Type ${esc(e.type)} · พิมพ์ ${fmtD(DATA.asof)}</div>
   <table><thead><tr><th>Rec. No.</th><th>รับเครื่อง</th><th>WO</th><th>QN</th><th>Cal. Date</th><th>Cert. No.</th><th>ส่งคืน</th><th>Invoice</th><th>RV</th><th>สถานะ</th></tr></thead><tbody>
   ${all.map(x => `<tr><td>${esc(x.rn)}</td><td>${fmtD(x.recv)}</td><td>${esc(x.wo)}</td><td>${esc(x.qn)}</td><td>${fmtD(x.cal)}</td><td>${esc(x.cert)}</td><td>${fmtD(x.ret)}</td><td>${esc(x.inv)}</td><td>${esc(x.rv)}</td><td>${ST[x.st] || esc(x.st)}</td></tr>`).join("")}
   </tbody></table>`;
  window.print();
}
$("bCsv").onclick = () => {
  const H = ["Cal ID", "Status", "Days in lab", "Customer ID", "Customer", "Description", "Model", "Manufacturer", "Serial", "Asset", "Service Type", "Rec No", "Received", "WO", "Quotation", "Cert No", "Cal Date", "Cert Date", "Returned", "Invoice", "Invoice Date", "RV", "Customer Req No", "Hold", "Remark"];
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const body = rows.map(e => [e.calid, ST[e.st] || e.st, e.tat, e.cid, e.cust, e.desc, e.model, e.manuf, e.sn, e.asset, e.type, e.rn, e.recv, e.wo, e.qn, e.cert, e.cal, e.certD, e.ret, e.inv, e.invD, e.rv, e.req, e.inLab ? e.holdText : "", e.remark].map(q).join(","));
  const blob = new Blob(["\uFEFF" + [H.join(","), ...body].join("\r\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "Status_Checking_" + (DATA.asof || "") + ".csv";
  a.click();
};

let tmr;
const later = () => { clearTimeout(tmr); tmr = setTimeout(() => { shown = 200; render(); }, 250); };
["q", "fCust", "fDesc"].forEach(id => $(id).addEventListener("input", later));
$("q").addEventListener("keydown", ev => {
  if (ev.key !== "Enter") return;
  clearTimeout(tmr); shown = 200; render();
  if (rows.length) openE(rows[0]);
});
["fYear", "fType", "fSale", "fLatest", "fNoCert"].forEach(id => $(id).addEventListener("change", () => { shown = 200; render(); }));
$("stChips").addEventListener("change", e => {
  const k = e.target.dataset.st;
  if (!k) return;
  e.target.checked ? stOn.add(k) : stOn.delete(k);
  shown = 200; render();
});
$("tbody").addEventListener("click", e => { const tr = e.target.closest("tr[data-i]"); if (tr) openE(E[+tr.dataset.i]); });
$("bClear").onclick = () => {
  ["q", "fCust", "fDesc"].forEach(id => $(id).value = "");
  ["fYear", "fType", "fSale"].forEach(id => $(id).value = "");
  $("fLatest").checked = true; $("fNoCert").checked = false;
  stOn = new Set(STK);
  document.querySelectorAll("[data-st]").forEach(c => c.checked = true);
  view = "all"; shown = 200; render();
};
$("modal").addEventListener("click", ev => { if (ev.target.id === "modal") close(); });
document.addEventListener("keydown", ev => { if (ev.key === "Escape") close(); });

function fromHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const v = p.get("q") || p.get("calid") || p.get("rn") || p.get("qn");
  if (v) { $("q").value = v; shown = 200; render(); }
}
render();
fromHash();
window.addEventListener("hashchange", fromHash);
})();
