/* Status Checking : ข้อมูลจริงผ่าน Sales API (/api/status)
   โหลดทุกรอบครั้งเดียว กรองในเบราว์เซอร์  สถานะมาจากวันที่เอกสาร  บันทึกได้แค่พักงานและหมายเหตุ */
(async function () {
"use strict";
const API = "/api/status/";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtD = s => window.fmtDate(s);
const fmtM = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DAY = 86400000;
const ST = { RECV: "รับเครื่องแล้ว", INLAB: "กำลังสอบเทียบ", CAL: "สอบเทียบเสร็จ", CERT: "ออก Cert แล้ว", RETURNED: "ส่งคืนแล้ว", INVOICED: "ออก Invoice แล้ว", BILLED: "วางบิลแล้ว", PAID: "รับชำระแล้ว (RV)" };

async function api(path, body) {
  const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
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
    waitInv: !!r[F.WaitInvoice], waitPay: !!r[F.WaitPay], latest: !!r[F.IsLatest], certSent: s(r[F.CertSent]), bl: s(r[F.BillNo]), blD: s(r[F.BillDate]),
  }));
  E.forEach(e => {
    /* วางบิลไม่ได้อยู่ในสถานะที่ซิงก์ (v_St_Status) : ออก Invoice แล้วมีใบวางบิล ยังไม่มี RV = วางบิลแล้ว */
    if (e.st === "INVOICED" && e.bl) e.st = "BILLED";
    e.waitBill = !!e.inv && !e.bl && !e.rv;
    e.year = (e.recv || "").slice(0, 4);
    e.search = (e.calid + " " + e.sn + " " + e.asset + " " + e.rn + " " + e.wo + " " + e.qn + " " + e.cert + " " + e.inv + " " + e.rv + " " + e.req + " " + e.cust + " " + e.cid + " " + e.desc + " " + e.model + " " + e.manuf).toUpperCase();
  });
  byCal = new Map();
  E.forEach(e => { if (!byCal.has(e.calid)) byCal.set(e.calid, []); byCal.get(e.calid).push(e); });
  byCal.forEach(a => a.sort((x, y) => (y.recv || "").localeCompare(x.recv || "") || y.id - x.id));
}

let DATA0;
try { DATA0 = await api("data"); }
catch (e) {
  $("asof").textContent = "โหลดข้อมูลไม่ได้";
  $("list").innerHTML = `<p class="note">โหลดข้อมูลไม่ได้: ${esc(e.message)} <button class="btn" id="bRetry">ลองใหม่</button></p>`;
  $("bRetry").onclick = () => location.reload();
  return;
}
load(DATA0);

$("asof").textContent = "ข้อมูล ณ วันที่ " + fmtD(DATA.asof) + " · " + E.length.toLocaleString() + " รอบ / " + byCal.size.toLocaleString() + " เครื่อง";
let latestOnly = true, wantOpen = false, shownRows = [];
const lv = ListView($("list"), {
  title: "สถานะเครื่อง", unit: "รอบ", csvName: "Status_Checking", limit: 200, sort: { k: "recv", desc: true },
  search: { ph: "Cal ID, Serial, RN, QN, Cert, ลูกค้า แล้วกด Enter", keys: ["search"] },
  selects: [{ k: "year", label: "ปีที่รับเครื่อง" }, { k: "type", label: "ประเภทงาน" }, { k: "sale", label: "Sale" }],
  chips: { k: "st", tones: {
    RECV: ["รับเครื่องแล้ว", "info"], INLAB: ["กำลังสอบเทียบ", "indigo"], CAL: ["สอบเทียบเสร็จ", "violet"],
    CERT: ["ออก Cert แล้ว", "teal"], RETURNED: ["ส่งคืนแล้ว", "warning"], INVOICED: ["ออก Invoice แล้ว", "teal"], BILLED: ["วางบิลแล้ว", "amber"], PAID: ["รับชำระแล้ว", "neutral"],
  } },
  kpis: [
    { l: "อยู่ในแล็บ", f: e => e.inLab, s: () => "ยังไม่ส่งคืน", tone: "info" },
    { l: `เกิน ${SLA} วันยังไม่ออก Cert`, f: e => e.late, s: () => "เกินเป้า", tone: "danger" },
    { l: "พักงาน", f: e => e.inLab && !!e.hold, s: () => "รออะไหล่หรือลูกค้า", tone: "warning" },
    { l: "Cert แล้ว ยังไม่ส่งคืน", f: e => e.waitRet, tone: "violet" },
    { l: "ส่งคืนแล้ว ยังไม่ออก Invoice", f: e => e.waitInv, tone: "teal" },
    { l: "ออก Invoice แล้ว ยังไม่วางบิล", f: e => e.waitBill, tone: "warning" },
    { l: "Invoice เกินกำหนด ยังไม่มี RV", f: e => e.waitPay, tone: "neutral" },
    { l: "Cert แล้วยังไม่บันทึกส่ง", f: e => !!e.cert && !e.certSent && e.certD >= SEND_SINCE, s: () => "ใน 60 วัน", tone: "indigo" },
  ],
  quick: [{ t: "ยังไม่มีใบ Cert", f: e => !e.certD }],
  actions: [{ t: "แสดงทุกรอบ", on: () => { latestOnly = !latestOnly; render(); } }],
  cols: [
    { k: "calid", t: "Cal. ID", type: "key" },
    { k: "st", t: "สถานะ", type: "badge", html: e => `<span class="badge s-${e.st}">${ST[e.st] || esc(e.st)}</span>${e.inLab && e.holdText ? ` <span class="badge hold">${esc(e.holdText)}</span>` : ""}${e.certSent ? `<br><span class="note">ส่ง Cert ${fmtD(e.certSent)}</span>` : ""}`, csv: e => ST[e.st] || e.st },
    { k: "tat", t: "วันในแล็บ", type: "num", html: e => e.recv ? `${e.tat}` : "" },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust" },
    { k: "desc", t: "เครื่องมือ", wrap: true },
    { k: "model", t: "รุ่น" },
    { k: "sn", t: "Serial" },
    { k: "rn", t: "เลขรับ" },
    { k: "recv", t: "รับเครื่อง", type: "date" },
    { k: "qn", t: "ใบเสนอราคา" },
    { k: "cert", t: "Cert" },
    { k: "ret", t: "ส่งคืน", type: "date" },
    { k: "inv", t: "Invoice" },
    { k: "bl", t: "วางบิล", html: e => e.bl ? `${esc(e.bl)}<br><span class="note">${fmtD(e.blD)}</span>` : "", csv: e => e.bl },
  ],
  onRow: e => openE(e),
  onDraw(list) {
    shownRows = list;
    const b = $("list").querySelector("[data-act='0']");
    if (b) b.textContent = latestOnly ? "แสดงทุกรอบ" : "เฉพาะรอบล่าสุด";
    if (wantOpen && list[0]) { wantOpen = false; openE(list[0]); }
  },
});
function render() { lv.set(latestOnly ? E.filter(e => e.latest) : E); }
$("list").addEventListener("keydown", ev => {
  if (ev.key !== "Enter" || ev.target.dataset.lv !== "q") return;
  if (shownRows[0]) openE(shownRows[0]);
});

function steps(e) {
  const S = [
    ["RECV", "รับเครื่อง", e.recv, e.rn], ["INLAB", "เปิด WO", e.woD, e.wo], ["CAL", "สอบเทียบ", e.cal, ""], ["CERT", "ออก Cert", e.certD, e.cert],
    ["RETURNED", "ส่งคืนลูกค้า", e.ret, ""], ["INVOICED", "ออก Invoice", e.invD, e.inv],
    /* ลูกค้าบางรายจ่ายโดยไม่วางบิล : รับเงินแล้วถือว่าผ่านขั้นนี้ */
    ["BILLED", "วางบิล", e.blD || (e.rv ? "-" : ""), e.bl || (e.rv ? "ไม่ได้วางบิล" : "")], ["PAID", "ใบกำกับ/รับเงิน", e.rvD, e.rv],
  ];
  const cur = S.findIndex(s => !s[2]);
  return `<div class="steps">${S.map((s, k) => {
    const done = !!s[2];
    const late = !done && k === cur && e.late && k <= 3;
    return `<div class="step ${done ? "done" : ""} ${k === cur ? "cur" : ""} ${late ? "late" : ""}"><div class="dot">${done ? "✓" : k + 1}</div>
      <div class="t">${s[1]}</div><div class="dt">${done ? (s[2] === "-" ? "-" : fmtD(s[2])) : (k === cur ? (late ? `ค้าง ${e.tat} วัน` : "ขั้นถัดไป") : "-")}</div>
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
   <div id="dDept"></div>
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
  loadDept(e);
}
/* เวลาแต่ละแผนกจาก tblTracking ของโปรแกรมเดิม : แสดงเมื่อมีบันทึก */
async function loadDept(e) {
  let rows = [];
  try { rows = (await api(`dept?calid=${encodeURIComponent(e.calid)}&rn=${encodeURIComponent(e.rn)}`)).rows || []; } catch (_) { return; }
  if (cur !== e || !rows.length) return;
  const hm = h => h == null ? "-" : h < 24 ? h + " ชม." : (h / 24).toFixed(1) + " วัน";
  $("dDept").innerHTML = `<h4>เวลาแต่ละแผนก (โปรแกรมเดิม)</h4><table class="sub"><thead><tr><th>แผนก</th><th>เข้า</th><th>ออก</th><th>ใช้เวลา</th><th>ผู้บันทึก</th><th>หมายเหตุ</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.in || "-")}</td><td>${esc(x.out || "-")}</td><td>${hm(x.hours)}</td><td>${esc(x.by)}</td><td>${esc(x.note)}</td></tr>`).join("")}</tbody></table>`;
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
$("modal").addEventListener("click", ev => { if (ev.target.id === "modal") close(); });
document.addEventListener("keydown", ev => { if (ev.key === "Escape") close(); });

function fromHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const v = p.get("q") || p.get("calid") || p.get("rn") || p.get("qn");
  if (!v) return;
  latestOnly = false;
  render();
  const q = $("list").querySelector('[data-lv="q"]');
  if (!q) return;
  wantOpen = true;
  q.value = v;
  q.dispatchEvent(new Event("input", { bubbles: true }));
}
render();
fromHash();
window.addEventListener("hashchange", fromHash);
})();
