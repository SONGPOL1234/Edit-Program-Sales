/* Quotation Calibration : อ่าน/บันทึกฐานผ่าน /api/quotation (โค้ดหน้าจอมาจากต้นแบบ Quotation Calibration/Quotation_Calibration.html) */
(async function(){
"use strict";
const $ = id => document.getElementById(id);
let ASOF = "", DB = "";
const DAY = 86400000;
const fmtM = n => (+n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fmtN = n => (+n||0).toLocaleString("en-US");
const fmtD = s => s ? s.slice(8,10)+"/"+s.slice(5,7)+"/"+s.slice(0,4) : "";
const esc = s => String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const iso = d => d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
const addDays = (s,n) => { const d=new Date(s+"T00:00:00"); d.setDate(d.getDate()+n); return iso(d); };
const days = (a,b) => Math.round((new Date(b+"T00:00:00")-new Date(a+"T00:00:00"))/DAY);
const r2 = n => Math.round((+n||0)*100)/100;
const toast = t => { const e=$("toast"); e.textContent=t; e.style.display="block"; clearTimeout(e._t); e._t=setTimeout(()=>e.style.display="none",3200); };

const FEES = ["Calibration Fee","Repair Fee","Training Fee","Product Sale","Rental Fee"];
const BRANCH = ["Main Office","Branch 1"];
const SENDER = ["Professional Calibration & Services"];
const APPR = ["Sales Manager","General Manager","Managing Director"];
const TERMS = ["Cash","Credit 15 Days","Credit 30 Days","Credit 45 Days","Credit 60 Days"];
let NOTES = {};
const LST = {SUBMIT:"Submit (รอ PO)", PO:"ได้ PO", JOB:"รับเครื่อง / เปิด RN", INV:"ออก Invoice แล้ว", LOST:"ไม่ได้งาน", CANCEL:"ยกเลิก"};
let REASON = {};
const CHANNEL = {PHONE:"โทรศัพท์",EMAIL:"อีเมล",LINE:"LINE",VISIT:"เข้าพบ",OTHER:"อื่น ๆ"};
const FRESULT = {CONSIDER:"ลูกค้ากำลังพิจารณา",BUDGET_WAIT:"รออนุมัติงบ",PO_SOON:"จะออก PO เร็ว ๆ นี้",REVISE:"ขอแก้ไข / ต่อราคา",NO_ANSWER:"ติดต่อไม่ได้",PO_RECEIVED:"ได้รับ PO",LOST:"ไม่ได้งาน"};
const QST = {DRAFT:"ร่าง",SUBMIT:"ส่งแล้ว รอ PO",PARTIAL:"ได้ PO บางรายการ",PO:"ได้ PO แล้ว",JOB:"รับงานแล้ว",INV:"ออก Invoice ครบ",LOST:"ไม่ได้งาน",CANCEL:"ยกเลิก"};
const GP_TARGET = 30;

/* ---------- API ---------- */
const USER_KEY = "quotation_user";      // ชื่อผู้ใช้ที่เลือกในหน้า Quotation List (ยังไม่มีระบบ login)
async function api(path, body){
  const o = {headers:{"X-User":encodeURIComponent(localStorage.getItem(USER_KEY)||"")}};
  if (body !== undefined) { o.method = "POST"; o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
  const r = await fetch("/api/quotation/"+path, o);
  const j = await r.json().catch(()=>({error:"เซิร์ฟเวอร์ตอบผิดรูปแบบ (HTTP "+r.status+")"}));
  if (!r.ok) throw new Error(j.error || "HTTP "+r.status);
  return j;
}
/* แนบไฟล์ (PO / ใบขอลูกค้า) : ส่งตัวไฟล์ไปเก็บที่ server  รับ PDF / PNG / JPG ไม่เกิน 10 MB */
const FILE_ACCEPT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";
async function upload(no, kind, file){
  if (file.size > 10*1024*1024) throw new Error("ไฟล์ใหญ่เกิน 10 MB");
  const r = await fetch(`/api/quotation/file?no=${encodeURIComponent(no)}&kind=${kind}&name=${encodeURIComponent(file.name)}`,
    {method:"POST", headers:{"Content-Type":"application/octet-stream","X-User":encodeURIComponent(localStorage.getItem(USER_KEY)||"")}, body:file});
  const j = await r.json().catch(()=>({error:"HTTP "+r.status}));
  if (!r.ok) throw new Error(j.error || "HTTP "+r.status);
  return j;
}
const fileLink = (kind, name) => name && Q.no && !Q.isNew ? `<a href="/api/quotation/file?no=${encodeURIComponent(Q.no)}&kind=${kind}" target="_blank" title="เปิดไฟล์ที่แนบไว้" style="flex:0 0 auto;align-self:center">เปิด ↗</a>` : "";
let busyN = 0;
const busy = on => { busyN += on?1:-1; document.body.classList.toggle("busy", busyN>0); };
/* เรียก API (แสดงข้อผิดพลาดเป็น toast) คืน null ถ้าไม่สำเร็จ */
async function call(path, body){
  busy(true);
  try { return await api(path, body); }
  catch(e) { toast(e.message); return null; }
  finally { busy(false); }
}

/* ---------- lookups ---------- */
let SALE = [], CUST = [], CID = [], custIdx = new Map(), NUMS = [];
async function loadLookups(){
  const [L, N] = await Promise.all([api("lookups"), api("numbers")]);
  ASOF = L.asof; DB = L.db; SALE = L.sale; REASON = L.reasons; NOTES = L.notes;
  CID = L.cust.map(c=>c[0]); CUST = L.cust.map(c=>c[1]);
  custIdx = new Map(); CID.forEach((c,i)=>{ if(!custIdx.has(c.toUpperCase())) custIdx.set(c.toUpperCase(),i); });
  NUMS = N;
  $("qnList").innerHTML = NUMS.slice(0,5000).map(n=>`<option value="${esc(n)}">`).join("");
}
const UIST = s => s==="WAIT" ? "SUBMIT" : s;   // สถานะจาก API ใช้ WAIT = ส่งแล้ว รอ PO
async function getDoc(no){ const d = await api("doc?no="+encodeURIComponent(no)); d.st = UIST(d.st); return d; }
const CUSTINFO = new Map();
async function custInfo(cid){
  if (!cid) return null;
  if (!CUSTINFO.has(cid)) { try { CUSTINFO.set(cid, await api("customer?cid="+encodeURIComponent(cid))); } catch(e) { return null; } }
  return CUSTINFO.get(cid);
}
const blankLine = o => Object.assign({ln:null,k:null,rc:null,desc:"",manuf:"-",model:"-",sn:"",disc:0,qty:1,up:0,last:null,tisi:"Not",anab:"ANAB",type:"-",cert:"Not",st:"SUBMIT",po:"",poDate:"",fc:"",inv:"",invDate:"",rn:"",lost:""}, o);
function blankQuote(){
  return { no:"", isNew:true, rev:0, st:"DRAFT", legacy:false, date:ASOF, cn:"", branch:BRANCH[0], sender:SENDER[0], quoteBy:localStorage.getItem(USER_KEY)||"", appr:APPR[0],
    recall:false, ref:false, refNo:"", fee:FEES[0], project:FEES[0], referSale:"", validity:"30 Days", delivery:"7 - 14 Days", deliverTo:"",
    cust:"", cid:"", contact:"", addr:"", telC:"", email:"", reference:"", credit:"Credit", due:addDays(ASOF,30), term:"Credit 30 Days", discPerItem:true,
    special:0, curr:"THB", cnFile:"", poFile:"", remark:"", noteItem:"", lines:[], hasCost:false,
    cost:{onDate:"",area:"",eng:0,engN:0,lead:0,leadN:0,oil:0,km:0,trans:"",transC:0,transN:0,hotel:"",hotelC:0,hotelN:0,com:0,others:0,sub:0,remark:"",pCost:0,pCom:0,pTax:0,pOthers:0,pRemark:""},
    logs:[], hist:[], revs:[] };
}

/* ---------- state ---------- */
let Q = null, edit = false, tab = "cover", selRows = new Set(), lastNo = "";
function lineTotal(l){ return r2(l.up*l.qty*(1-(+l.disc||0)/100)); }
function totals(q){ const sub = r2(q.lines.reduce((s,l)=>s+lineTotal(l),0)); const net = r2(sub-(+q.special||0)); const vat = r2(net*(PCal.form().vat||0)/100); return {sub, net, vat, grand:r2(net+vat)}; }
function qStatus(q){ return q.isNew ? "DRAFT" : q.st; }
function costCalc(c, net){ net=+net||0; const v = { eng:r2(c.eng*c.engN), lead:r2(c.lead*c.leadN), oil:r2(c.oil*c.km), trans:r2(c.transC*c.transN), hotel:r2(c.hotelC*c.hotelN) };
  v.com = r2(net*(+c.com||0)/100); v.pcom = r2(net*(+c.pCom||0)/100);
  v.cal = r2(v.eng+v.lead+v.oil+v.trans+v.hotel+v.com+(+c.others||0)+(+c.sub||0)); v.prod = r2((+c.pCost||0)+v.pcom+(+c.pTax||0)+(+c.pOthers||0)); return v; }

/* ---------- open / nav ---------- */
async function open(no, opts){
  opts = opts || {};
  busy(true);
  try { const q = await getDoc(no); Q = q; lastNo = q.no; }
  catch(e) { toast(e.message); return false; }
  finally { busy(false); }
  edit = !!opts.edit; if (!opts.keepTab) tab = "cover"; selRows.clear();
  if (location.hash !== "#qn="+encodeURIComponent(Q.no)) history.replaceState(null, "", "#qn="+encodeURIComponent(Q.no));
  render(); return true;
}
const leaveOk = () => !edit || confirm("ยังไม่ได้บันทึกการแก้ไข ต้องการออกจากใบนี้หรือไม่?");
$("bOpen").onclick = ()=>{ const n=$("openNo").value.trim().toUpperCase(); if(n && leaveOk()) open(n); };
$("openNo").addEventListener("keydown", e=>{ if(e.key==="Enter") $("bOpen").click(); });
const step = d => { if(!Q||Q.isNew||!leaveOk()) return; const i=NUMS.indexOf(Q.no); if(i<0) return; const j=i+d; if(j>=0&&j<NUMS.length) open(NUMS[j]); };
$("bPrev").onclick = ()=>step(1); $("bNext").onclick = ()=>step(-1);
$("tabs").onclick = e=>{ const b=e.target.closest("[data-t]"); if(!b) return; if(edit) readForm(); tab=b.dataset.t; render(); };

/* ---------- top bar ---------- */
function sendWhy(q){
  if (!q.cust) return "กรุณาเลือกลูกค้า";
  if (!q.lines.length) return "ยังไม่มีรายการในแท็บ Calculation Items";
  if (!q.quoteBy) return "กรุณาเลือก Quote By";
  const cal = (q.type || "Calibration") === "Calibration";
  if (cal && q.review !== "PASS") return "ทบทวนสัญญายังไม่ผ่าน";
  const amt = Math.max(Number(q.amount) || 0, totals(q).net);
  const needAppr = q.high || amt >= 500000 || q.below;
  if (needAppr && q.approval === "STALE") return "ยอดหรือกำไรเปลี่ยนหลังอนุมัติ ต้องขออนุมัติใหม่";
  if (needAppr && q.approval === "PENDING") return "ยังรออนุมัติไม่ครบทุกระดับ";
  if ((q.high || amt >= 500000) && q.approval !== "APPROVED") return "ยอดตั้งแต่ 500,000 ยังไม่อนุมัติ";
  if (q.below && q.approval !== "APPROVED") return "กำไรต่ำกว่า 30% ยังไม่อนุมัติ";
  if (cal && q.revStale) return "ทบทวนสัญญาหลัง Revision ก่อนส่งฉบับนี้";
  return "";
}
function renderBar(){
  const st = qStatus(Q), t = totals(Q);
  const reviewHref = !Q.isNew && Q.no ? `../quotation/review.html?no=${encodeURIComponent(Q.no)}` : "";
  const revBadge = !Q.isNew && (st === "DRAFT" || st === "SUBMIT") && Q.revStale && Q.review === "PASS"
    ? `<a class="badge s-DRAFT" href="${reviewHref}" style="text-decoration:none">Revision ใหม่ยังไม่ทบทวนสัญญา</a>` : "";
  const gate = !Q.isNew && st === "DRAFT"
    ? `${Q.review === "PASS" ? "" : `<a class="badge s-DRAFT" href="${reviewHref}" style="text-decoration:none">ทบทวนสัญญายังไม่ผ่าน</a>`}${(Q.high || Q.amount >= 500000) && Q.approval !== "APPROVED" ? `<span class="badge s-LOST">ยอดตั้งแต่ 500,000 ยังไม่อนุมัติ</span>` : ""}${Q.below && Q.approval !== "APPROVED" ? `<span class="badge s-LOST">กำไรต่ำกว่า 30% ยังไม่อนุมัติ</span>` : ""}`
    : "";
  const apprHref = !Q.isNew && Q.no ? `../quotation/approve.html?no=${encodeURIComponent(Q.no)}` : "";
  const apprBadge = !Q.isNew && (st === "DRAFT" || st === "SUBMIT") && (Q.high || Q.below) && (Q.approval === "STALE" || Q.approval === "PENDING")
    ? `<a class="badge s-LOST" href="${apprHref}" style="text-decoration:none">${Q.approval === "STALE" ? "ยอดเปลี่ยนหลังอนุมัติ ต้องขอใหม่" : "รออนุมัติ"}</a>` : "";
  const discBadge = !Q.isNew && Q.openDisc
    ? `<a class="badge s-LOST" href="${reviewHref}#disc" style="text-decoration:none" title="ต้องตกลงกับลูกค้าก่อนรับงาน">ไม่ตรงกับสัญญา ${Q.openDisc} เรื่อง</a>` : "";
  const why = sendWhy(Q);
  const sendBtn = (label, blocked) => `<button class="btn ok" data-a="send" ${blocked ? `disabled title="${esc(blocked)}"` : ""}>${label}</button>`;
  const canExport = Q.lines.some(l => l.st === "PO" || l.st === "JOB");
  $("bar").innerHTML = `<span class="qn">${esc(Q.no||"ใบใหม่ (ได้เลขเมื่อ Save)")}</span><span>Rev. ${Q.rev}</span><span class="badge s-${st}">${QST[st]||st}</span>${revBadge}${gate}${apprBadge}${discBadge}${Q.recall?'<span class="badge src-R">จาก Recall</span>':""}${Q.legacy?'<span class="badge s-DRAFT" title="หัวใบและสถานะรายการดึงจากโปรแกรมเดิมทุกคืน">จากโปรแกรมเดิม</span>':""}
    <span>${esc(Q.cust)}</span><span style="color:var(--muted)">· ${esc(Q.quoteBy)}</span><span class="sp"></span>
    <span>ยอดสุทธิ <b>${fmtM(t.net)}</b> ${Q.curr} <span style="color:var(--muted);font-size:11px">(ไม่รวม VAT)</span></span>
    ${edit ? `<button class="btn" data-a="undo">Undo</button><button class="btn primary" data-a="save">Save</button>`
           : `${st==="DRAFT"?sendBtn("ส่งลูกค้าแล้ว", why):""}${st==="SUBMIT" && Q.unsentRev ? sendBtn("ส่งฉบับแก้ไข", why) : ""}<button class="btn" data-a="new">New</button><button class="btn" data-a="copy">Copy</button><button class="btn" data-a="revise" title="เก็บฉบับเดิมไว้ในประวัติแล้วเพิ่มเลข Revision">New Revision</button>
              <button class="btn primary" data-a="edit">Edit</button>${st==="DRAFT"&&!Q.legacy?`<button class="btn danger" data-a="delete">Delete</button>`:""}
              <button class="btn" data-a="print">Print / PDF</button><a class="btn" href="../quotation/jobcard.html#qn=${encodeURIComponent(Q.no)}" target="_blank" style="text-decoration:none;color:inherit" title="ใบงานสำหรับช่าง ไม่มีราคา">Job Card ↗</a>${canExport?`<button class="btn" data-a="iv">Export → IV</button><button class="btn" data-a="cr">Export → CR</button>`:""}`}`;
}
$("bar").addEventListener("click", async e=>{ const b=e.target.closest("[data-a]"); if(!b) return; const a=b.dataset.a;
  if (a==="edit"){ edit=true; render(); }
  else if (a==="undo"){ if (Q.isNew) { if (lastNo) await open(lastNo, {keepTab:true}); else { Q = blankQuote(); render(); } } else await open(Q.no, {keepTab:true}); }
  else if (a==="save"){ readForm(); const err=validate(); if(err){ toast(err); return; }
    const r = await call("doc", payload()); if(!r) return;
    if (Q.isNew) await loadLookups();
    if (await open(r.no, {keepTab:true})) toast(Q.isNew ? "สร้าง "+r.no+" แล้ว" : "บันทึกแล้ว"); }
  else if (a==="new"){ newQuote(); }
  else if (a==="send"){ const err=validate(); if(err){ toast(err); return; }
    const again = !!Q.unsentRev;
    if (!(await call("status", {no:Q.no, st:"SUBMIT"}))) return;
    await open(Q.no, {keepTab:true}); toast(again ? "ส่งฉบับแก้ไขแล้ว" : "สถานะ: ส่งแล้ว รอ PO · เริ่มนับวันแจ้งเตือนติดตาม 7/14/30 วัน"); }
  else if (a==="copy"){ const r = await call("copy", {no:Q.no}); if(!r) return; await loadLookups(); await open(r.no, {edit:true}); toast("คัดลอกเป็น "+r.no+" แล้ว (ไม่คัดลอกเครื่องจาก Recall / สถานะ / PO) แก้ไขแล้วกด Save"); }
  else if (a==="revise"){ if(!confirm(`เก็บ Rev. ${Q.rev} ไว้ในประวัติ แล้วออก Rev. ${Q.rev+1} ?`)) return;
    if (!(await call("revision", {no:Q.no}))) return; await open(Q.no, {edit:true, keepTab:true}); toast("Revision "+Q.rev+" แก้ไขแล้วกด Save"); }
  else if (a==="delete"){ if(!confirm("ลบใบร่าง "+Q.no+" ทั้งใบ?")) return;
    if (!(await call("delete", {no:Q.no}))) return; const no = Q.no; await loadLookups(); toast("ลบ "+no+" แล้ว"); lastNo = ""; if (NUMS.length) open(NUMS[0]); else newQuote(); }
  else if (a==="print"){ PCal.print(Q, $("printArea")); }
  else if (a==="iv"||a==="cr"){ const ok = Q.lines.filter(l=>l.st==="PO"||l.st==="JOB"); if(!ok.length){ toast("ยังไม่มีรายการที่ได้ PO สำหรับส่งไป "+(a==="iv"?"Invoice":"CR")); return; }
      toast(`${ok.length} รายการ (${fmtM(ok.reduce((s,l)=>s+lineTotal(l),0))} บาท) · ยังไม่ได้เชื่อมกับหน้า ${a==="iv"?"Invoice":"CR"} ของโปรแกรมเดิม`); }
});
function newQuote(){ if(!leaveOk()) return; Q = blankQuote(); edit=true; tab="cover"; selRows.clear(); history.replaceState(null, "", "#new"); render(); }
function validate(){ if(!Q.cust) return "กรุณาเลือกลูกค้า"; if(!Q.lines.length) return "ยังไม่มีรายการในแท็บ Calculation Items"; if(!Q.quoteBy) return "กรุณาเลือก Quote By"; return ""; }
function payload(){
  const h = {}; ["date","cn","branch","sender","quoteBy","appr","recall","ref","refNo","fee","project","referSale","validity","delivery","deliverTo","cid","cust","contact",
    "addr","telC","email","reference","credit","due","term","discPerItem","special","curr","cnFile","poFile","remark","noteItem"].forEach(k=>h[k]=Q[k]);
  return { no:Q.isNew?null:Q.no, h, cost:Q.cost, costNew:!Q.hasCost,
    lines:Q.lines.map(l=>({ln:l.ln, k:l.k, desc:l.desc, manuf:l.manuf, model:l.model, sn:l.sn, disc:l.disc, qty:l.qty, up:l.up, last:l.last, tisi:l.tisi, anab:l.anab, type:l.type, cert:l.cert})) };
}

/* ---------- render ---------- */
function render(){ document.querySelectorAll("#tabs button").forEach(b=>b.classList.toggle("on",b.dataset.t===tab)); renderBar();
  ({cover:renderCover, items:renderItems, status:renderStatus, fu:renderFu, cost:renderCost, hist:renderHist})[tab](); }
const D = () => edit ? "" : "disabled";
const sel = (id, arr, v) => `<select id="${id}" ${D()}>${(v&&!arr.includes(v)?[v]:[]).concat(arr).map(a=>`<option ${a===v?"selected":""}>${esc(a)}</option>`).join("")}</select>`;
const saleOpts = (v, filter) => (v&&!SALE.includes(v)?[v]:[]).concat(SALE).filter(filter||(()=>true)).map(s=>`<option ${s===v?"selected":""}>${esc(s)}</option>`).join("");

function renderCover(){
  const q=Q, t=totals(q), cons = contactsFor(q.cid);
  $("view").innerHTML = `${q.legacy?`<div class="hint">ใบนี้มาจากโปรแกรมเดิม (CalLAB) · ระบบดึงหัวใบและสถานะรายการจากโปรแกรมเดิมทุกคืน ถ้าแก้ที่นี่ ค่าที่โปรแกรมเดิมมีจะเขียนทับในคืนนั้น ให้แก้ที่โปรแกรมเดิมด้วย</div>`:""}
  ${q.recall?recallBox():""}
  <div class="grid2"><div>
   <fieldset><legend>SENDER</legend><div class="f">
    <label>No.</label><div class="row"><input type="text" value="${esc(q.no||"(ได้เลขเมื่อ Save)")}" disabled><label style="flex:0">Revision</label><input type="text" value="${q.rev}" disabled style="width:60px;flex:0 0 60px"></div>
    <label>Date</label><div class="row"><input type="date" id="cDate" value="${q.date||""}" ${D()}><label style="flex:0;white-space:nowrap" title="Customer Request No.">Cust. Req. No.</label><input type="text" id="cCn" value="${esc(q.cn)}" ${D()}></div>
    <label>Branch</label>${sel("cBranch",BRANCH,q.branch)}
    <label>Sender</label>${sel("cSender",SENDER,q.sender)}
    <label>Quote By</label><select id="cQuoteBy" ${D()}><option></option>${saleOpts(q.quoteBy)}</select>
    <label>Appr. By</label>${sel("cAppr",APPR,q.appr)}
    <label>QN Type</label><div class="chk"><label><input type="checkbox" id="cRecall" ${q.recall?"checked":""} ${D()}> Recall</label><label><input type="checkbox" id="cRef" ${q.ref?"checked":""} ${D()}> Reference</label>
      <input type="text" id="cRefNo" value="${esc(q.refNo)}" placeholder="QN อ้างอิง" ${D()} style="${q.ref?"":"display:none"}"></div>
    <label>Fee</label>${sel("cFee",FEES,q.fee)}
    <label title="Sale ที่แนะนำงานนี้ (เครดิตขายข้ามกลุ่ม ใช้ใน KPI XREFER) ต้องไม่ใช่ Quote By">ผู้แนะนำ</label><select id="cRefer" ${D()}><option value="">— ไม่มี —</option>${saleOpts(q.referSale, s=>!s.includes(",")&&s!==q.quoteBy)}</select>
    <label>Project</label><input type="text" id="cProject" value="${esc(q.project)}" ${D()}>
   </div></fieldset>
   <fieldset><legend>DELIVERY</legend><div class="f">
    <label>Price Validity</label><div class="row"><input type="text" id="cValid" value="${esc(q.validity)}" ${D()}><label style="flex:0;white-space:nowrap">Delivery</label><input type="text" id="cDeliv" value="${esc(q.delivery)}" ${D()}></div>
    <label>Delivery to</label><input type="text" id="cDelivTo" value="${esc(q.deliverTo)}" ${D()}>
   </div></fieldset>
  </div><div>
   <fieldset><legend>CUSTOMER</legend><div class="f">
    <label>Customer ID</label><div class="row"><input type="text" id="cCid" list="cidListG" value="${esc(q.cid)}" ${D()} placeholder="พิมพ์รหัส หรือเลือกชื่อด้านล่าง"><span class="ccode">${esc(q.cid)}</span></div>
    <label>Customer</label><input type="text" id="cCust" list="custListG" value="${esc(q.cust)}" ${D()}>
    <label>Contact</label><input type="text" id="cContact" list="conList" value="${esc(q.contact)}" ${D()} placeholder="ชื่อ (เบอร์โทร)"><datalist id="conList">${cons.map(c=>`<option value="${esc(c)}">`).join("")}</datalist>
    <label>Address</label><textarea id="cAddr" ${D()} style="min-height:44px">${esc(q.addr||"")}</textarea>
    <div class="note" id="custReqs" style="grid-column:2;margin:0">คำขอลูกค้า: กำลังโหลด…</div>
    <label>Telephone</label><div class="row"><input type="text" id="cTelC" value="${esc(q.telC||"")}" ${D()}><label style="flex:0">Email</label><input type="text" id="cEmail" value="${esc(q.email||"")}" ${D()}></div>
    <label>Reference</label><input type="text" id="cReference" value="${esc(q.reference)}" ${D()}>
   </div></fieldset>
   <fieldset><legend>PAYMENT</legend><div class="f">
    <label>Credit Term</label><div class="chk">${["Cash","Credit","Post Cheque"].map(c=>`<label><input type="radio" name="cCredit" value="${c}" ${q.credit===c?"checked":""} ${D()}> ${c}</label>`).join("")}</div>
    <label>Due Date</label><div class="row"><input type="date" id="cDue" value="${q.due||""}" ${D()}><label style="flex:0;white-space:nowrap"><input type="checkbox" id="cDpi" ${q.discPerItem?"checked":""} ${D()}> Discount per Item</label></div>
    <label>Term of Payment</label>${sel("cTerm",TERMS,q.term)}
    <label>Special Discount</label><div class="row"><input type="number" step="0.01" id="cSpecial" value="${q.special||0}" ${D()}><select id="cCurr" ${D()} style="flex:0 0 90px">${(["THB","USD","EUR","JPY"].includes(q.curr)?[]:[q.curr]).concat(["THB","USD","EUR","JPY"]).map(c=>`<option ${c===q.curr?"selected":""}>${esc(c)}</option>`).join("")}</select></div>
    <label>Total</label><div><b style="font-size:15px">${fmtM(t.net)}</b> ${q.curr} <span style="color:var(--info);font-size:11px">(Exclude VAT &amp; WHT)</span> · VAT ${PCal.form().vat}% ${fmtM(t.vat)} · รวม ${fmtM(t.grand)}</div>
   </div></fieldset>
  </div></div>
  <fieldset><legend>ไฟล์แนบ Customer Request / PO</legend><div class="f">
    <label>Cust. Req. File</label><div class="row"><input type="text" id="cCnFile" value="${esc(q.cnFile)}" disabled><input type="file" id="fCn" accept="${FILE_ACCEPT}" ${D()} style="flex:0 0 230px">${fileLink("CN", q.cnFile)}</div>
    <label>PO File</label><div class="row"><input type="text" id="cPoFile" value="${esc(q.poFile)}" disabled><input type="file" id="fPo" accept="${FILE_ACCEPT}" ${D()} style="flex:0 0 230px">${fileLink("PO", q.poFile)}</div>
    <div></div><div class="note" style="margin:0">เก็บเฉพาะชื่อไฟล์ (ยังไม่มีที่เก็บไฟล์แนบบน server)</div>
  </div></fieldset>
  <div class="grid2"><fieldset><legend>Remark (Report)</legend><textarea id="cRemark" ${D()}>${esc(q.remark)}</textarea></fieldset>
   <fieldset><legend>Note (In Item)</legend><textarea id="cNote" ${D()}>${esc(q.noteItem)}</textarea>
    <div class="row" style="margin-top:6px"><label style="flex:0;white-space:nowrap;font-size:12px">Used in note</label><select id="cNoteT" ${D()}><option value="">— เลือกข้อความสำเร็จรูป —</option>${Object.keys(NOTES).map(k=>`<option>${esc(k)}</option>`).join("")}</select></div></fieldset></div>`;
  if (!edit) return;
  fillLists();
  $("cCid").onchange = ()=>pickCustomer(custIdx.get($("cCid").value.trim().toUpperCase()));
  $("cCust").onchange = ()=>pickCustomer(CUST.indexOf($("cCust").value.trim()));
  $("cRecall").onchange = e=>{ readForm(); if(e.target.checked){ if(!Q.cid){ e.target.checked=false; Q.recall=false; toast("เลือกลูกค้าก่อน แล้วติ๊ก Recall"); return; } openRecall(); } else { Q.recall=false; render(); } };
  $("cRef").onchange = e=>{ $("cRefNo").style.display = e.target.checked?"":"none"; };
  $("cRefNo").onchange = async ()=>{ const no=$("cRefNo").value.trim().toUpperCase(); if(!no) return; readForm();
    let r; try { busy(true); r = await getDoc(no); } catch(e) { toast("ไม่พบ QN อ้างอิง "+no); return; } finally { busy(false); }
    Q.lines = Q.lines.concat(r.lines.map(l=>blankLine({desc:l.desc,manuf:l.manuf,model:l.model,sn:l.sn,disc:l.disc,qty:l.qty,up:l.up,last:l.up,tisi:l.tisi,anab:l.anab,type:l.type,cert:l.cert})));
    toast(`คัดลอก ${r.lines.length} รายการจาก ${r.no}`); render(); };
  $("cNoteT").onchange = e=>{ if(e.target.value){ const t=$("cNote"); t.value = (t.value?t.value+"\n":"")+NOTES[e.target.value]; e.target.value=""; } };
  /* เลือกไฟล์แล้วอัปโหลดทันที (ใบที่บันทึกแล้วเท่านั้น) */
  const pick = (input, box, kind, key) => $(input).onchange = async e=>{
    const f = e.target.files[0]; if (!f) return;
    if (!Q.no || Q.isNew) { e.target.value = ""; toast("Save ใบก่อน แล้วจึงแนบไฟล์"); return; }
    busy(true);
    try { const r = await upload(Q.no, kind, f); $(box).value = r.name; Q[key] = r.name; toast("แนบไฟล์ " + r.name + " แล้ว"); }
    catch(err){ e.target.value = ""; toast(err.message); }
    finally { busy(false); }
  };
  pick("fCn", "cCnFile", "CN", "cnFile");
  pick("fPo", "cPoFile", "PO", "poFile");
}
let listsFilled=false;
function fillLists(){ if(listsFilled) return; listsFilled=true;
  document.body.insertAdjacentHTML("beforeend", `<datalist id="cidListG">${CID.map((c,i)=>`<option value="${esc(c)}">${esc(CUST[i])}</option>`).join("")}</datalist><datalist id="custListG">${[...new Set(CUST)].sort().map(v=>`<option value="${esc(v)}">`).join("")}</datalist>`); }
/* ผู้ติดต่อของลูกค้า : ทะเบียนลูกค้า + ใบเสนอราคาเดิม (โหลดครั้งแรกที่ใช้) */
function contactsFor(cid){
  if (!cid) return [];
  if (CUSTINFO.has(cid)) return (CUSTINFO.get(cid)||{contacts:[]}).contacts;
  custInfo(cid).then(i=>{
    const dl=$("conList"); if(i && dl && Q && Q.cid===cid) dl.innerHTML = i.contacts.map(c=>`<option value="${esc(c)}">`).join("");
    const box=$("custReqs"); if(box && i && Q && Q.cid===cid) box.textContent = (i.requests||[]).length ? "คำขอลูกค้า: " + i.requests.map(x=>x.label).join(" · ") : "คำขอลูกค้า: ยังไม่ได้ติ๊ก";
  });
  return [];
}
async function pickCustomer(ci){
  if (ci==null||ci<0) return; readForm();
  const cid = CID[ci];
  Object.assign(Q,{cust:CUST[ci], cid, deliverTo:Q.deliverTo||CUST[ci]});
  render();
  const i = await custInfo(cid); if (!i || Q.cid!==cid) return;
  if (edit) readForm();
  if (!Q.quoteBy && i.lastSale) Q.quoteBy = i.lastSale;
  if (!Q.contact && i.contacts.length) Q.contact = i.contacts[0];
  if (!Q.addr) Q.addr = i.addr; if (!Q.telC) Q.telC = i.tel; if (!Q.email) Q.email = i.email;
  render(); toast("เติม Quote By / Contact / ที่อยู่ จากทะเบียนลูกค้าและใบล่าสุดแล้ว");
}
function readForm(){
  if (!edit) return; const g=id=>$(id)?$(id).value:undefined, set=(k,v)=>{ if(v!==undefined) Q[k]=v; };
  if (tab==="cover" && $("cDate")){
    set("date",g("cDate")); set("cn",g("cCn")); set("branch",g("cBranch")); set("sender",g("cSender")); set("quoteBy",g("cQuoteBy")); set("appr",g("cAppr"));
    Q.ref=$("cRef").checked; set("refNo",g("cRefNo")); set("fee",g("cFee")); set("project",g("cProject")); set("referSale",g("cRefer")); if(Q.referSale&&Q.referSale===Q.quoteBy) Q.referSale=""; set("validity",g("cValid")); set("delivery",g("cDeliv")); set("deliverTo",g("cDelivTo"));
    set("contact",g("cContact")); set("reference",g("cReference")); const cr=document.querySelector('input[name=cCredit]:checked'); if(cr) Q.credit=cr.value;
    set("due",g("cDue")); Q.discPerItem=$("cDpi").checked; set("term",g("cTerm")); Q.special=+g("cSpecial")||0; set("curr",g("cCurr")); set("cnFile",g("cCnFile")); set("poFile",g("cPoFile")); set("remark",g("cRemark")); set("addr",g("cAddr")); set("telC",g("cTelC")); set("email",g("cEmail")); set("noteItem",g("cNote"));
    const ci = custIdx.get((g("cCid")||"").trim().toUpperCase()); if (ci!=null) { Q.cid=CID[ci]; Q.cust=CUST[ci]; } else if (g("cCust")) { Q.cust=g("cCust"); Q.cid=(g("cCid")||"").trim(); }
  }
  if (tab==="cost"){ document.querySelectorAll("[data-c]").forEach(el=>{ const k=el.dataset.c; Q.cost[k] = el.type==="number" ? (+el.value||0) : el.value; }); }
}

/* ---------- Recall link ---------- */
let rcLeft = { cid:"", xs:null, loading:false };
function freeRecall(xs){
  const inQ = new Set(Q.lines.filter(l=>l.k!=null).map(l=>+l.k));
  return xs.filter(x => !inQ.has(+x.id) && !(x.inQn && x.inQn !== Q.no));
}
function ensureRecallLeft(){
  if (!Q || !Q.cid || !Q.recall || !ASOF) return;
  if (rcLeft.cid === Q.cid && (rcLeft.xs || rcLeft.loading)) return;
  const cid = Q.cid;
  rcLeft = { cid, xs:null, loading:true };
  api(`recall-candidates?cid=${encodeURIComponent(cid)}&from=${addDays(ASOF,-180)}&to=${addDays(ASOF,120)}`)
    .then(xs => { if (!Q || Q.cid !== cid) return; rcLeft = { cid, xs, loading:false }; paintRecallLeft(); })
    .catch(() => { if (!Q || Q.cid !== cid) return; rcLeft = { cid, xs:[], loading:false }; });
}
function leftRecallHtml(){
  ensureRecallLeft();
  const n = rcLeft.xs && rcLeft.cid === Q.cid ? freeRecall(rcLeft.xs).length : 0;
  const text = n ? `อีก ${fmtN(n)} เครื่องของลูกค้านี้ครบกำหนดสอบเทียบในช่วง -180 ถึง +120 วัน ยังไม่อยู่ในใบนี้` : "";
  const btn = n && !edit ? `<button type="button" class="btn" data-rc-open data-rc-view>ดูเครื่องที่ยังไม่ใส่</button>` : "";
  return `<span data-rc-left>${text}</span>${btn}`;
}
function paintRecallLeft(){
  const slot = document.querySelector("[data-rc-left]");
  if (!slot || !Q || rcLeft.cid !== Q.cid || !rcLeft.xs || !Q.recall) return;
  const n = freeRecall(rcLeft.xs).length;
  slot.textContent = n ? `อีก ${fmtN(n)} เครื่องของลูกค้านี้ครบกำหนดสอบเทียบในช่วง -180 ถึง +120 วัน ยังไม่อยู่ในใบนี้` : "";
  const old = slot.parentElement.querySelector("[data-rc-view]");
  if (n && !edit && !old) slot.insertAdjacentHTML("afterend", `<button type="button" class="btn" data-rc-open data-rc-view>ดูเครื่องที่ยังไม่ใส่</button>`);
  else if ((!n || edit) && old) old.remove();
}
function recallBox(){
  const its = Q.lines.filter(l=>l.k!=null&&l.rc).map(l=>l.rc);
  const extra = leftRecallHtml();
  if(!its.length) return `<div class="linkbox"><b>QN Type: Recall</b> ยังไม่ได้เลือกเครื่อง ${extra} ${edit?`<button class="btn vio" data-rc-open>+ เพิ่มเครื่องจาก Recall</button>`:""}</div>`;
  const dues = its.map(x=>x.due).filter(Boolean).sort();
  return `<div class="linkbox"><b>เชื่อมกับ Recall</b><span>เครื่อง ${its.length}</span><span>RN เดิม: ${esc([...new Set(its.map(x=>x.rn).filter(Boolean))].join(", "))}</span>
    <span>QN เดิม: ${esc([...new Set(its.map(x=>x.oldqn).filter(Boolean))].join(", "))}</span><span>ครบกำหนดสอบเทียบ ${fmtD(dues[0])} – ${fmtD(dues[dues.length-1])}</span>
    ${extra}${edit?`<button class="btn vio" data-rc-open>+ เพิ่มเครื่องจาก Recall</button>`:""}</div>`;
}
document.addEventListener("click", e=>{ if(e.target.closest("[data-rc-open]")){ readForm(); openRecall(); } });
async function openRecall(){
  let xs;
  busy(true);
  try { xs = await api(`recall-candidates?cid=${encodeURIComponent(Q.cid)}&from=${addDays(ASOF,-180)}&to=${addDays(ASOF,120)}`); }
  catch(e) { toast(e.message); return; } finally { busy(false); }
  const inQ = new Set(Q.lines.filter(l=>l.k!=null).map(l=>+l.k));
  showModal(`<h3>เลือกเครื่องที่ครบกำหนดจาก Recall · ${esc(Q.cust)}</h3>`, `<div class="mcont"><div class="hint">ระบบจะเติม <b>Description + Cal. ID, Manufacturer, Model, Serial, ราคาครั้งก่อน</b> และตั้ง Quote By ตาม Sale ที่ดูแลเครื่อง</div>
    ${xs.length?`<div class="tw" style="max-height:420px"><table class="t"><thead><tr><th><input type="checkbox" id="rAll" ${edit?"":"disabled"}></th><th>Cal. ID</th><th>Description</th><th>Manuf.</th><th>Model</th><th>Serial</th><th>Due</th><th>สถานะ</th><th>RN เดิม</th><th>QN เดิม</th><th class="r">ราคาครั้งก่อน</th></tr></thead><tbody>
    ${xs.map((x,i)=>{ const u = x.inQn && x.inQn!==Q.no ? x.inQn : "", mine = inQ.has(+x.id), d=days(ASOF,x.due), dis=u||mine||!edit;
      return `<tr><td><input type="checkbox" data-k="${i}" ${dis?"disabled":""} ${mine?"checked":""}></td><td><b>${esc(x.calid)}</b></td><td>${esc(x.desc)}</td><td>${esc(x.manuf)}</td><td>${esc(x.model)}</td><td>${esc(x.sn)}</td><td>${fmtD(x.due)}</td>
      <td>${u?`<span class="badge src-R">อยู่ใน ${esc(u)}</span>`:mine?'<span class="badge s-PO">อยู่ในใบนี้</span>':d<0?`<span class="badge s-LOST">เกิน ${-d} วัน</span>`:`<span class="badge s-WAIT">อีก ${d} วัน</span>`}</td><td>${esc(x.rn)}</td><td>${esc(x.oldqn)}</td><td class="r">${fmtM(x.price)}</td></tr>`; }).join("")}</tbody></table></div>`
      : `<div class="empty">ลูกค้ารายนี้ไม่มีเครื่องที่ครบกำหนดในช่วง -180 ถึง +120 วัน</div>`}</div>
    <div class="mfoot"><span id="rSum" style="color:var(--muted)"></span><span class="sp"></span>${edit?"":`<span style="color:var(--muted)">กด Edit ก่อน จึงจะเพิ่มเครื่องลงใบนี้</span>`}<button class="btn" data-close>ปิด</button>${edit?`<button class="btn primary" id="rOk">เพิ่มรายการ</button>`:""}</div>`);
  const picked = ()=>[...document.querySelectorAll("#mBody input[data-k]:checked:not(:disabled)")].map(e=>xs[+e.dataset.k]);
  const sum=()=>{ const c=picked(); $("rSum").textContent=c.length?`เลือก ${c.length} เครื่อง · ${fmtM(c.reduce((s,x)=>s+x.price,0))} บาท`:""; };
  $("mBody").onchange = e=>{ if(e.target.id==="rAll") document.querySelectorAll("#mBody input[data-k]:not(:disabled)").forEach(c=>c.checked=e.target.checked); sum(); };
  if ($("rOk")) $("rOk").onclick = ()=>{ const c=picked();
    if(!c.length){ closeModal(); if(!Q.lines.some(l=>l.k!=null)){ Q.recall=false; render(); } return; }
    Q.recall=true; Q.lines = Q.lines.concat(c.map(x=>blankLine({k:x.id, rc:{calid:x.calid, due:x.due, rn:x.rn, oldqn:x.oldqn}, desc:(x.desc+"  "+x.calid).trim(), manuf:x.manuf, model:x.model, sn:x.sn, up:r2(x.price), last:r2(x.price)})));
    const cnt={}; c.forEach(x=>{ if(x.sale) cnt[x.sale]=(cnt[x.sale]||0)+1; }); const top=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0]; if(top) Q.quoteBy=top;
    if (Q.fee==="Calibration Fee" && (!Q.project||Q.project==="Calibration Fee")) Q.project = "Calibration Fee - Recall "+c.length+" เครื่อง";
    closeModal(); toast(`เพิ่ม ${c.length} เครื่องจาก Recall แล้ว`); render(); };
  sum();
}

/* ---------- Calculation Items ---------- */
let CATX = [];
function renderItems(){
  const q=Q, t=totals(q), dis=D();
  $("view").innerHTML = `${q.recall?recallBox():""}
  <div class="tw" style="border-radius:8px 8px 0 0"><table class="t"><thead><tr><th>No.</th><th>Description</th><th>Manufacturer</th><th>Model</th><th>Serial No.</th><th class="r">Discount %</th><th class="r">Qty</th><th class="r">UPrice</th><th class="r">TPrice</th><th>TISI</th><th>ANAB</th><th>Type</th><th>Cert.</th>${edit?"<th></th>":""}</tr></thead><tbody>
  ${q.lines.map((l,i)=>`<tr data-i="${i}"><td>${i+1}${l.st!=="SUBMIT"?`<div><span class="badge s-${l.st}" style="font-size:10px">${esc(LST[l.st])}</span></div>`:""}</td><td><input type="text" class="desc" data-f="desc" value="${esc(l.desc)}" ${dis}></td><td><input type="text" data-f="manuf" value="${esc(l.manuf)}" ${dis} style="width:120px"></td>
    <td><input type="text" data-f="model" value="${esc(l.model)}" ${dis} style="width:110px"></td><td><input type="text" data-f="sn" value="${esc(l.sn)}" ${dis} style="width:110px"></td>
    <td><input type="number" class="num" data-f="disc" value="${l.disc}" ${dis||(q.discPerItem?"":"disabled")}></td><td><input type="number" class="num" data-f="qty" value="${l.qty}" ${dis}></td>
    <td style="white-space:nowrap"><input type="number" class="num2" step="0.01" data-f="up" value="${l.up}" ${dis}><button class="btn phb" data-ph="${i}" title="ประวัติราคา (แทนหน้า Instrument Detail)">📈</button>${l.last!=null&&l.up<l.last?`<span class="below">ต่ำกว่าครั้งก่อน ${fmtM(l.last)}</span>`:""}</td>
    <td class="r">${fmtM(lineTotal(l))}</td>
    <td><select data-f="tisi" ${dis}>${["Not","TISI"].map(o=>`<option ${o===l.tisi?"selected":""}>${o}</option>`).join("")}</select></td>
    <td><select data-f="anab" ${dis}>${["ANAB","Not"].map(o=>`<option ${o===l.anab?"selected":""}>${o}</option>`).join("")}</select></td>
    <td><select data-f="type" ${dis} title="SUB = ส่งสอบเทียบภายนอก (ติ๊กช่อง SUB ในใบเสนอราคา)">${(["-","SUB","On-site"].includes(l.type)?[]:[l.type]).concat(["-","SUB","On-site"]).map(o=>`<option ${o===l.type?"selected":""}>${esc(o)}</option>`).join("")}</select></td>
    <td><select data-f="cert" ${dis}>${(["Not","Cert.","Report"].includes(l.cert)?[]:[l.cert]).concat(["Not","Cert.","Report"]).map(o=>`<option ${o===l.cert?"selected":""}>${esc(o)}</option>`).join("")}</select></td>
    ${edit?`<td><button class="btn" data-mv="-1" title="ขึ้น">↑</button><button class="btn" data-mv="1" title="ลง">↓</button><button class="btn danger" data-del ${l.ln!=null&&l.st!=="SUBMIT"?'disabled title="ได้ PO / รับงาน / ไม่ได้งานแล้ว ลบไม่ได้"':""}>✕</button></td>`:""}</tr>`).join("") || `<tr><td colspan="14" class="empty">ยังไม่มีรายการ ${edit?"· เพิ่มจากรายการ Description ด้านล่าง หรือจาก Recall":""}</td></tr>`}
  </tbody></table></div>
  <div class="tot">${edit?`<button class="btn" id="bBlank">+ เพิ่มบรรทัดว่าง</button><button class="btn vio" id="bRc">+ จาก Recall</button><button class="btn" id="bOnsite">+ On-site service</button><span style="flex:1"></span>`:""}
    <span>รวม ${fmtM(t.sub)}</span>${q.special?`<span>ส่วนลดพิเศษ −${fmtM(q.special)}</span>`:""}<span>Grand Total <b>${fmtM(t.net)}</b> .-${q.curr}</span></div>
  ${edit?`<div class="cat"><div><label>Model</label><input type="text" id="kModel"></div><div><label>Manufacturer</label><input type="text" id="kManuf"></div><div><label>Description</label><input type="text" id="kDesc" placeholder="พิมพ์บางส่วน เช่น Multimeter"></div><button class="btn" id="kAll">ล้าง</button></div>
    <div class="catbox"><table class="t"><thead><tr><th>Description</th><th>Manufacturer</th><th>Model</th><th class="r">ราคาล่าสุด</th><th class="r">ใช้มาแล้ว</th><th></th></tr></thead><tbody id="kList"></tbody></table></div>`:""}`;
  if (!edit) return;
  const tb = document.querySelector("#view .t tbody");
  tb.addEventListener("change", e=>{ const tr=e.target.closest("tr[data-i]"), f=e.target.dataset.f; if(!tr||!f) return; const l=Q.lines[+tr.dataset.i]; l[f] = ["disc","qty","up"].includes(f) ? (+e.target.value||0) : e.target.value; render(); });
  tb.addEventListener("click", e=>{ const tr=e.target.closest("tr[data-i]"); if(!tr) return; const i=+tr.dataset.i;
    if (e.target.closest("[data-del]")) { Q.lines.splice(i,1); if(!Q.lines.some(l=>l.k!=null)) Q.recall=false; render(); }
    const mv=e.target.closest("[data-mv]"); if (mv){ const j=i+(+mv.dataset.mv); if(j<0||j>=Q.lines.length) return; [Q.lines[i],Q.lines[j]]=[Q.lines[j],Q.lines[i]]; render(); } });
  $("bBlank").onclick = ()=>{ Q.lines.push(blankLine({})); render(); };
  $("bOnsite").onclick = ()=>{ Q.lines.push(blankLine({desc:"On-site service",up:2000})); render(); };
  $("bRc").onclick = ()=>{ if(!Q.cid){ toast("เลือกลูกค้าในแท็บ Cover Letter ก่อน"); return; } openRecall(); };
  let seq = 0, tmr;
  const drawCat = async ()=>{ const my = ++seq;
    const qs = new URLSearchParams({model:$("kModel").value.trim(), manuf:$("kManuf").value.trim(), desc:$("kDesc").value.trim()});
    let r; try { r = await api("catalog?"+qs); } catch(e) { $("kList").innerHTML = `<tr><td colspan="6" class="empty">${esc(e.message)}</td></tr>`; return; }
    if (my !== seq || !$("kList")) return;
    CATX = r;
    $("kList").innerHTML = r.map((c,i)=>`<tr><td>${esc(c.desc)}</td><td>${esc(c.manuf)}</td><td>${esc(c.model)}</td><td class="r">${fmtM(c.price)}</td><td class="r">${fmtN(c.n)}</td><td><button class="btn phb" data-phc="${i}" title="ประวัติราคา">📈</button> <button class="btn" data-c="${i}">Insert →</button></td></tr>`).join("") || `<tr><td colspan="6" class="empty">ไม่พบ</td></tr>`; };
  ["kModel","kManuf","kDesc"].forEach(id=>$(id).addEventListener("input", ()=>{ clearTimeout(tmr); tmr=setTimeout(drawCat,250); }));
  $("kAll").onclick = ()=>{ ["kModel","kManuf","kDesc"].forEach(id=>$(id).value=""); drawCat(); };
  $("kList").addEventListener("click", e=>{ const b=e.target.closest("[data-c]"); if(!b) return; const c=CATX[+b.dataset.c]; Q.lines.push(blankLine({desc:c.desc,manuf:c.manuf,model:c.model,up:c.price,last:c.price})); toast("เพิ่ม "+c.desc); render(); });
  drawCat();
}

/* ---------- Status (per line) ---------- */
function renderStatus(){
  const q=Q, invTotal = q.lines.filter(l=>l.st==="INV").reduce((s,l)=>s+lineTotal(l),0);
  const lock = edit || q.isNew;
  $("view").innerHTML = `<div class="hint">${lock?`<b style="color:var(--over)">${q.isNew?"บันทึกใบเสนอราคาก่อน":"กด Save หรือ Undo ก่อน"} แล้วจึงอัปเดตสถานะรายบรรทัด</b> · `:""}ติ๊กเลือกบรรทัด แล้วกด <b>Update</b> เพื่อบันทึกสถานะ / PO / Forecast / Invoice ทีละหลายบรรทัด (รับ PO บางรายการได้) · สถานะของใบคำนวณจากทุกบรรทัดให้อัตโนมัติ</div>
  <div class="upd">
    <div><label>Status</label><select id="uSt">${Object.entries(LST).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></div>
    <div><label>PO No.</label><input type="text" id="uPo"></div>
    <div><label>ไฟล์ PO ${q.poFile ? `(มีแล้ว: ${esc(q.poFile)})` : ""}</label><input type="file" id="uPoFile" accept="${FILE_ACCEPT}"></div>
    <div><label>PO Date</label><input type="date" id="uPoD" value="${ASOF}"></div>
    <div><label>เหตุผลทำงานก่อน PO</label><input type="text" id="uAdv"></div>
    <div><label>ผู้อนุมัติ</label><input type="text" id="uAdvBy"></div>
    <div><label>Forecast (คาดว่าจะได้ PO)</label><input type="date" id="uFc"></div>
    <div><label>Inv. No. / RN</label><input type="text" id="uInv" placeholder="Inv. No. หรือ RN"></div>
    <div><label>เหตุผล (ไม่ได้งาน)</label><select id="uLost"><option value="">—</option>${Object.entries(REASON).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join("")}</select></div>
    <div><label>&nbsp;</label><button class="btn primary" id="uGo" ${lock?"disabled":""}>Update (<span id="uN">${selRows.size}</span>)</button></div>
  </div>
  <div class="tw"><table class="t"><thead><tr><th><input type="checkbox" id="sAll"></th><th>Item</th><th>Description</th><th>Model</th><th class="r">Qty</th><th class="r">TPrice</th><th>Status</th><th>PO No.</th><th>PO Date</th><th>Forecast</th><th>RN</th><th>Inv. No.</th><th>Inv. Date</th><th>เหตุผล</th></tr></thead><tbody>
  ${q.lines.map((l,i)=>`<tr data-i="${i}" class="${selRows.has(i)?"sel":""}"><td><input type="checkbox" data-s="${i}" ${selRows.has(i)?"checked":""}></td><td>${i+1}</td><td>${esc(l.desc)}</td><td>${esc(l.model)}</td><td class="r">${l.qty}</td><td class="r">${fmtM(lineTotal(l))}</td>
    <td><span class="badge s-${l.st}">${LST[l.st]}</span></td><td>${esc(l.po)}</td><td>${fmtD(l.poDate)}</td><td>${fmtD(l.fc)}</td><td>${esc(l.rn)}</td><td>${esc(l.inv)}</td><td>${fmtD(l.invDate)}</td><td>${esc(REASON[l.lost]||l.lost||"")}</td></tr>`).join("")}
  </tbody></table></div>
  <div class="tot"><span>ได้ PO ${fmtM(q.lines.filter(l=>["PO","JOB","INV"].includes(l.st)).reduce((s,l)=>s+lineTotal(l),0))}</span><span>รอ PO ${fmtM(q.lines.filter(l=>l.st==="SUBMIT").reduce((s,l)=>s+lineTotal(l),0))}</span><span>Total Summary Invoice <b>${fmtM(invTotal)}</b></span></div>
  <div class="err" id="uErr"></div>`;
  $("view").querySelector("tbody").addEventListener("change", e=>{ const s=e.target.dataset.s; if(s==null) return; e.target.checked?selRows.add(+s):selRows.delete(+s); renderStatus(); });
  $("sAll").onchange = e=>{ selRows = e.target.checked ? new Set(Q.lines.map((_,i)=>i)) : new Set(); renderStatus(); };
  $("uGo").onclick = async ()=>{
    $("uErr").textContent = "";
    if (!selRows.size) { $("uErr").textContent="เลือกบรรทัดก่อน"; return; }
    const st=$("uSt").value, po=$("uPo").value.trim(), inv=$("uInv").value.trim(), lost=$("uLost").value;
    if (st==="PO" && !po) { $("uErr").textContent="สถานะ ได้ PO ต้องใส่ PO No."; return; }
    const pf = $("uPoFile").files[0];
    if (st==="PO" && !pf && !q.poFile) { $("uErr").textContent="สถานะ ได้ PO ต้องแนบไฟล์ PO (PDF / รูป)"; return; }
    if (st==="PO" && pf) { busy(true); try { await upload(Q.no, "PO", pf); } catch(err){ $("uErr").textContent = err.message; return; } finally { busy(false); } }
    if (st==="LOST" && !lost) { $("uErr").textContent="กรุณาเลือกเหตุผลที่ไม่ได้งาน (ชุดเดียวกับ Recall)"; return; }
    if ((st==="JOB"||st==="INV") && !inv) { $("uErr").textContent= st==="JOB"?"ใส่เลข RN":"ใส่ Inv. No."; return; }
    const r = await call("lines", {no:Q.no, lines:[...selRows].map(i=>Q.lines[i].ln), st, po, poDate:$("uPoD").value, fc:$("uFc").value,
      advanceReason:$("uAdv").value.trim(), advanceBy:$("uAdvBy").value.trim(),
      inv: st==="INV"?inv:"", invDate: ASOF, rn: st==="JOB"?inv:"", reason: st==="LOST"?lost:""});
    if (!r) return;
    const n = selRows.size; await open(Q.no, {keepTab:true}); toast(`อัปเดต ${n} บรรทัด → ${LST[st]}`);
  };
}

/* ---------- Follow-up ---------- */
function renderFu(){
  const q=Q, st=qStatus(q), age = (st==="SUBMIT"||st==="PARTIAL") && q.date ? days(q.date, ASOF) : null;
  const lv = age==null?0:[7,14,30].filter(d=>age>=d).pop()||0, last=q.logs[q.logs.length-1];
  const due = lv && (!last || last.date < addDays(q.date,lv)) || (last && last.next && last.next<=ASOF && age!=null);
  $("view").innerHTML = `${age!=null?`<div class="hint">${due?`<b style="color:var(--over)">⏰ ต้องติดตามวันนี้</b> · `:""}ส่ง QN มาแล้ว ${age} วัน (แจ้งเตือน Sale ที่ 7 / 14 / 30 วัน)</div>`:`<div class="hint">ใบนี้สถานะ ${QST[st]||st} ไม่ต้องติดตาม PO</div>`}
  ${q.isNew?`<div class="empty">บันทึกใบเสนอราคาก่อน</div>`:`<fieldset><legend>บันทึกการติดตาม (แบบเดียวกับ Recall)</legend><div class="upd" style="border:none;padding:0;grid-template-columns:repeat(6,1fr) auto">
    <div><label>วันที่ติดต่อ</label><input type="date" id="lD" value="${ASOF}"></div>
    <div><label>ช่องทาง</label><select id="lCh">${Object.entries(CHANNEL).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></div>
    <div><label>ผล</label><select id="lRes">${Object.entries(FRESULT).filter(([k])=>k!=="PO_RECEIVED"&&k!=="LOST").map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></div>
    <div><label>นัดครั้งถัดไป</label><input type="date" id="lNext" value="${addDays(ASOF,7)}"></div>
    <div><label>ผู้ติดต่อฝั่งลูกค้า</label><input type="text" id="lWho"></div>
    <div><label>บันทึก</label><input type="text" id="lNote"></div>
    <div><label>&nbsp;</label><button class="btn primary" id="lGo">บันทึก</button></div></div></fieldset>`}
  ${q.logs.length?`<div class="tw"><table class="t"><thead><tr><th>วันที่</th><th>ช่องทาง</th><th>ผล</th><th>ผู้ติดต่อ</th><th>บันทึก</th><th>นัดครั้งถัดไป</th><th>โดย</th></tr></thead><tbody>${q.logs.slice().reverse().map(x=>`<tr><td>${fmtD(x.date)}</td><td>${esc(CHANNEL[x.ch]||x.ch)}</td><td>${esc(FRESULT[x.res]||x.res)}</td><td>${esc(x.who)}</td><td style="white-space:normal">${esc(x.note)}</td><td>${fmtD(x.next)}</td><td>${esc(x.by)}</td></tr>`).join("")}</tbody></table></div>`:`<div class="empty">ยังไม่มีบันทึกการติดตาม</div>`}
  <div class="note">ได้ PO หรือไม่ได้งาน ให้บันทึกที่แท็บ Status (เลือกบรรทัด) เพื่อให้สถานะรายบรรทัดถูกต้อง</div>`;
  if (q.isNew) return;
  $("lGo").onclick = async ()=>{ if(!$("lD").value){ toast("กรุณาใส่วันที่"); return; }
    const r = await call("followup", {no:Q.no, date:$("lD").value, ch:$("lCh").value, res:$("lRes").value, next:$("lNext").value, who:$("lWho").value.trim(), note:$("lNote").value.trim()});
    if (!r) return; const keepEdit = edit; if (keepEdit) { toast("บันทึกการติดตามแล้ว (การแก้ไขอื่นยังไม่ได้ Save)"); return; }
    await open(Q.no, {keepTab:true}); toast("บันทึกแล้ว"); };
}

/* ---------- Cost Details + GP ---------- */
function renderCost(){
  const t=totals(Q), c=Q.cost, v=costCalc(c, t.net), totalCost=r2(v.cal+v.prod), gp=r2(t.net-totalCost), gpp = t.net? gp*100/t.net : 0;
  const num = (k,st) => `<input type="number" step="0.01" data-c="${k}" value="${c[k]||0}" ${D()} ${st?`style="${st}"`:""}>`;
  const txt = k => `<input type="text" data-c="${k}" value="${esc(c[k]||"")}" ${D()}>`;
  const kv = (lab,a,u,b,res) => `<div class="kv"><label>${lab}</label>${num(a)}<span>${u}</span>${num(b)}<span class="eq">=</span><input type="text" value="${fmtM(res)}" disabled></div>`;
  $("view").innerHTML = `<div class="gp">
    <div><div class="l">ยอดขาย (ไม่รวม VAT)</div><div class="v">${fmtM(t.net)}</div></div>
    <div style="border-left-color:var(--warn)"><div class="l">ต้นทุนรวม</div><div class="v">${fmtM(totalCost)}</div></div>
    <div style="border-left-color:${gpp>=GP_TARGET?"var(--ok)":"var(--over)"}"><div class="l">กำไรขั้นต้น (GP)</div><div class="v" style="color:${gpp>=GP_TARGET?"var(--ok)":"var(--over)"}">${fmtM(gp)}</div></div>
    <div style="border-left-color:${gpp>=GP_TARGET?"var(--ok)":"var(--over)"}"><div class="l">GP % (เป้า ${GP_TARGET}%)</div><div class="v" style="color:${gpp>=GP_TARGET?"var(--ok)":"var(--over)"}">${totalCost?gpp.toFixed(1)+"%":"-"}</div></div></div>
  ${totalCost && gpp<GP_TARGET ? `<div class="hint danger">GP ต่ำกว่าเป้า ${GP_TARGET}% ควรให้ Appr. By อนุมัติก่อนส่งลูกค้า</div>`:""}
  <div class="grid2"><fieldset><legend>Cost Detail (Calibration Section)</legend>
    <div class="f" style="margin-bottom:8px"><label>On-Site Date</label><div class="row"><input type="date" data-c="onDate" value="${c.onDate||""}" ${D()}><label style="flex:0;white-space:nowrap">Area</label>${txt("area")}</div></div>
    ${kv("Eng. Cost","eng","/วัน × Staff","engN",v.eng)}${kv("Lead Cost","lead","/วัน × Staff","leadN",v.lead)}${kv("Oil","oil","/Km × Km","km",v.oil)}
    <div class="f" style="margin:6px 0"><label>Transport</label>${txt("trans")}</div>${kv("Trans. Cost","transC","/เที่ยว × จำนวน","transN",v.trans)}
    <div class="f" style="margin:6px 0"><label>Hotel</label>${txt("hotel")}</div>${kv("Hotel Cost","hotelC","/คืน × ห้อง","hotelN",v.hotel)}
    <div class="kv"><label>COM (%)</label>${num("com")}<span></span><label>Sub Contract</label><span></span>${num("sub")}</div>
    <div class="kv"><label>Others</label>${num("others")}<span></span><label><b>Total Cost</b></label><span></span><input type="text" value="${fmtM(v.cal)}" disabled></div>
    <label style="font-size:12px">Remark</label><textarea data-c="remark" ${D()}>${esc(c.remark)}</textarea></fieldset>
   <fieldset><legend>Cost Detail (Product Section)</legend>
    <div class="f"><label>Cost</label>${num("pCost")}<label>COM (%)</label>${num("pCom")}<label>Tax &amp; Vat</label>${num("pTax")}<label>Others</label>${num("pOthers")}
    <label><b>Total Cost</b></label><input type="text" value="${fmtM(v.prod)}" disabled><label>Remark</label><textarea data-c="pRemark" ${D()}>${esc(c.pRemark)}</textarea></div></fieldset></div>
  <div class="note">COM (%) คิดจากยอดขาย: ค่าคอมฯ = ยอดสุทธิ × COM% (รวมในต้นทุน) · Staff / Km / จำนวนเที่ยว / ห้อง เป็นจำนวนเต็ม · ${edit?"แก้ตัวเลขแล้วกดที่ว่างเพื่อคำนวณใหม่":"กด Edit เพื่อกรอกต้นทุน"}</div>`;
}
$("view").addEventListener("change", e=>{ if(tab!=="cost"||!edit||!e.target.dataset.c) return;
  setTimeout(()=>{ const f=document.activeElement&&document.activeElement.dataset?document.activeElement.dataset.c:null; readForm(); renderCost(); renderBar();
    if(f){ const el=document.querySelector(`[data-c="${f}"]`); if(el) el.focus(); } }, 0); });
/* ---------- history ---------- */
function renderHist(){
  const q=Q;
  $("view").innerHTML = `<div class="grid2"><fieldset><legend>ประวัติการเปลี่ยนแปลง</legend>${q.hist.length?`<ul class="tl">${q.hist.slice().reverse().map(h=>`<li><div class="d">${fmtD(h.d)} ${esc(h.by||"")}</div>${esc(h.t)}</li>`).join("")}</ul>`:`<div class="empty">ยังไม่มีประวัติ</div>`}</fieldset>
   <fieldset><legend>Revision ก่อนหน้า</legend>${(q.revs||[]).length?(q.revs.slice().reverse().map(r=>`<div style="margin-bottom:10px"><b>Rev. ${r.rev}</b> · ${fmtD(r.d)} · ยอด ${fmtM(r.total)}<table class="t" style="margin-top:4px"><tbody>${r.lines.map(l=>`<tr><td>${esc(l[0])}</td><td class="r">${l[1]}</td><td class="r">${fmtM(l[2])}</td><td class="r">${l[3]}%</td></tr>`).join("")}</tbody></table></div>`).join("")):'<div class="empty">ยังไม่มี Revision ก่อนหน้า<br>กด New Revision เมื่อลูกค้าขอแก้ราคา ฉบับเดิมจะถูกเก็บไว้ที่นี่</div>'}</fieldset></div>`;
}

/* ---------- modal ---------- */
function showModal(h,b){ $("mHead").innerHTML=h+`<button class="btn x" data-close>ปิด</button>`; $("mBody").innerHTML=b; $("mBody").onchange=null; $("modal").classList.add("show"); }
function closeModal(){ $("modal").classList.remove("show"); }
$("modal").addEventListener("click", e=>{ if(e.target.id==="modal"||e.target.closest("[data-close]")) closeModal(); });

/* ---------- ประวัติราคาตามรุ่น (แทนหน้า Instrument Detail) ---------- */
const RES = ["ได้งาน","รอ PO","ไม่ได้งาน"];
async function priceHistory(line, li){
  let H;
  busy(true);
  try { H = await api("price-history?"+new URLSearchParams({model:line.model&&line.model!=="-"?line.model:"", desc:String(line.desc||"").replace(/\s{2,}\S+$/,"")})); }
  catch(e) { toast(e.message); return; } finally { busy(false); }
  const rows = H.rows, by = H.by==="model" ? "รุ่น "+line.model : "ชื่อเครื่อง "+line.desc;
  const from12 = addDays(ASOF,-365), r12 = rows.filter(r=>r.date>=from12), base = r12.length?r12:rows;
  const ps = base.map(r=>r.price), mn=Math.min(...ps), mx=Math.max(...ps), avg=ps.reduce((s,x)=>s+x,0)/(ps.length||1);
  const won = base.filter(r=>r.res===0).map(r=>r.price), wavg = won.length?won.reduce((s,x)=>s+x,0)/won.length:null;
  const mine = rows.filter(r=>Q.cid && r.cid===Q.cid), others = rows.filter(r=>!(Q.cid && r.cid===Q.cid));
  const canUse = edit && li!=null;
  const tbl = (L, lim) => `<table class="t"><thead><tr><th>วันที่</th><th>Quo. No.</th><th>ลูกค้า</th><th>Manuf.</th><th>Model</th><th>Description</th><th class="r">ราคา</th><th>ผล</th>${canUse?"<th></th>":""}</tr></thead><tbody>
    ${L.slice(0,lim).map(r=>`<tr><td>${fmtD(r.date)}</td><td>${esc(r.qn)}</td><td>${esc(r.cust)}</td><td>${esc(r.manuf)}</td><td>${esc(r.model)}</td><td>${esc(r.desc)}</td><td class="r"><b>${fmtM(r.price)}</b></td><td class="res-${r.res}">${RES[r.res]}</td>${canUse?`<td><button class="btn" data-use="${r.price}">ใช้ราคานี้</button></td>`:""}</tr>`).join("") || `<tr><td colspan="9" class="empty">ไม่มี</td></tr>`}</tbody></table>${L.length>lim?`<div class="age">แสดง ${lim} จาก ${L.length} รายการ</div>`:""}`;
  const pos = v => mx>mn ? (v-mn)/(mx-mn)*100 : 50;
  showModal(`<h3>ประวัติราคา · ${esc(by)}</h3>`, `<div class="mcont">
   ${rows.length?`<div class="phs"><div><span>ราคาล่าสุด (${fmtD(rows[0].date)})</span><b>${fmtM(rows[0].price)}</b></div><div><span>ต่ำสุด</span><b>${fmtM(mn)}</b></div><div><span>เฉลี่ย</span><b>${fmtM(avg)}</b></div><div><span>สูงสุด</span><b>${fmtM(mx)}</b></div>
     <div><span>เฉลี่ยเฉพาะที่ได้งาน</span><b style="color:var(--ok)">${wavg==null?"-":fmtM(wavg)}</b></div><div><span>${r12.length?"จำนวนใน 12 เดือน":"จำนวน (ทุกปี)"}</span><b>${base.length}</b></div></div>
    <div class="age">ช่วงราคา ${r12.length?"12 เดือนล่าสุด":"ทั้งหมด"}: จุดเขียว = ได้งาน · จุดแดง = ไม่ได้งาน · เส้นน้ำเงิน = ราคาในบรรทัดนี้ (${fmtM(line.up)})</div>
    <div class="phbar">${base.map(r=>`<i style="left:${pos(r.price)}%;background:${r.res===2?"var(--over)":r.res===1?"var(--warning)":"var(--ok)"};opacity:.6" title="${fmtM(r.price)} ${esc(r.qn)}"></i>`).join("")}<i style="left:${Math.max(0,Math.min(100,pos(line.up)))}%;background:var(--brand);width:4px;top:0;bottom:0"></i></div>
    <h4 style="margin:6px 0">ลูกค้ารายนี้ (${esc(Q.cust)||"-"}) · ${mine.length} ครั้ง</h4>${tbl(mine,20)}
    <h4 style="margin:12px 0 6px">ลูกค้ารายอื่น · ${others.length} ครั้ง</h4>${tbl(others,100)}`
   : `<div class="empty">ยังไม่มีประวัติราคาของรุ่นนี้</div>`}
   <div class="age" style="margin-top:8px">ข้อมูลจากใบเสนอราคาที่ส่งแล้วในระบบ (500 รายการล่าสุด ไม่รวมรายการที่ยกเลิก) · ยี่ห้อที่สะกดต่างกันรวมกันตามตาราง Qt_ManufacturerAlias</div></div>`);
  $("mBody").querySelectorAll("[data-use]").forEach(b=>b.onclick=()=>{ Q.lines[li].up = +b.dataset.use; closeModal(); toast("ใช้ราคา "+fmtM(+b.dataset.use)); render(); });
}
document.addEventListener("click", e=>{
  const b = e.target.closest("[data-ph]"); if(b){ e.stopPropagation(); priceHistory(Q.lines[+b.dataset.ph], +b.dataset.ph); return; }
  const c = e.target.closest("[data-phc]"); if(c){ const x=CATX[+c.dataset.phc]; priceHistory({model:x.model, desc:x.desc, up:x.price}, null); }
});

window.addEventListener("beforeunload", e=>{ if(edit){ e.preventDefault(); e.returnValue=""; } });

/* ---------- start ---------- */
try { await Promise.all([loadLookups(), PCal.load()]); }
catch(e) { $("view").innerHTML = `<div class="empty" style="color:var(--danger)">โหลดข้อมูลไม่ได้: ${esc(e.message)}<br>ตรวจว่า Sales API ทำงานอยู่และเชื่อมต่อฐานได้ (/api/health)</div>`; return; }
$("dbName").textContent = "ฐาน "+DB;
const hashNo = () => new URLSearchParams(location.hash.slice(1)).get("qn");
const h = hashNo();
if (location.hash === "#new") newQuote();
else if (!(h && await open(h))) { if (NUMS.length) await open(NUMS[0]); else newQuote(); }
window.addEventListener("hashchange", ()=>{ const n=hashNo(); if(n && (!Q||n!==Q.no) && leaveOk()) open(n); });
})();
