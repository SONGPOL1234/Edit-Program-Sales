/* หน้าเขียนใบเสนอราคา : อ่าน/บันทึกผ่าน /api/quotation
   โครงหน้า : หัวเอกสาร (เลขใบ ยอด ปุ่มตามขั้นงาน ลำดับขั้น 7 ขั้น) · เนื้อหา (ลูกค้าและเงื่อนไข รายการ ต้นทุน ข้อความบนใบ)
              · แถบขวา (ตรวจก่อนส่ง สรุปยอดและ GP ไฟล์แนบ ติดต่อและประวัติ) · แถบบันทึกติดล่างระหว่างแก้
   ดูอย่างเดียว = ข้อความ  กด "แก้ไข" หรือ "แก้" ของส่วนใด = เข้าโหมดแก้ทั้งใบ แก้รายการทีละบรรทัด (คลิกแถว)
   หลังส่งลูกค้า : ติ๊กเลือกบรรทัด แล้วกดปุ่มสถานะบนแถบที่ขึ้นมา หน้าต่างถามเฉพาะช่องที่สถานะนั้นต้องใช้ */
(async function(){
"use strict";
const $ = id => document.getElementById(id);
let ASOF = "", DB = "";
const DAY = 86400000;
const fmtM = n => (+n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fmtN = n => (+n||0).toLocaleString("en-US");
const fmtD = s => window.fmtDate(s);
const esc = s => String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const iso = d => d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
const addDays = (s,n) => { const d=new Date(s+"T00:00:00"); d.setDate(d.getDate()+n); return iso(d); };
const days = (a,b) => Math.round((new Date(b+"T00:00:00")-new Date(a+"T00:00:00"))/DAY);
const r2 = n => Math.round((+n||0)*100)/100;
const toast = t => { const e=$("toast"); e.textContent=t; e.style.display="block"; clearTimeout(e._t); e._t=setTimeout(()=>e.style.display="none",3200); };

const FEES = ["Calibration Fee","Repair Fee","Repair + Calibration","Training Fee","Product Sale","Sale + Calibration","Rental Fee"];
function quoteKind(fee){
  if (fee==="Repair Fee") return "repair";
  if (fee==="Repair + Calibration") return "repairCal";
  if (fee==="Training Fee") return "train";
  if (fee==="Product Sale") return "product";
  if (fee==="Sale + Calibration") return "saleCal";
  if (fee==="Rental Fee") return "rental";
  return "cal";
}
const FEE_TH = {"Calibration Fee":"ค่าสอบเทียบ","Repair Fee":"ค่าซ่อม","Repair + Calibration":"ซ่อม + สอบเทียบ","Training Fee":"ค่าอบรม","Product Sale":"ขายสินค้า","Sale + Calibration":"ขาย + สอบเทียบ","Rental Fee":"ค่าเช่า"};
const DELIV = {
  "Product Sale": "ส่งสินค้า",
  "Training Fee": "วันอบรม",
  "Repair Fee": "ซ่อมเสร็จ",
  "Repair + Calibration": "ซ่อมและสอบเทียบ",
  "Sale + Calibration": "ส่งสินค้าและเข้าสอบเทียบ",
};
const BRANCH = ["Main Office","Branch 1"];
const SENDER = ["Professional Calibration & Services"];
const APPR = ["Sales Manager","General Manager","Managing Director"];
const TERMS = ["Cash","Credit 15 Days","Credit 30 Days","Credit 45 Days","Credit 60 Days"];
let NOTES = {};
const LST = {SUBMIT:"รอ PO", PO:"ได้ PO", JOB:"รับงาน / RN", INV:"ออก Invoice แล้ว", LOST:"ไม่ได้งาน", CANCEL:"ยกเลิก"};
let REASON = {};
const CHANNEL = {PHONE:"โทรศัพท์",EMAIL:"อีเมล",LINE:"LINE",VISIT:"เข้าพบ",OTHER:"อื่น ๆ"};
const FRESULT = {CONSIDER:"ลูกค้ากำลังพิจารณา",BUDGET_WAIT:"รออนุมัติงบ",PO_SOON:"จะออก PO เร็ว ๆ นี้",REVISE:"ขอแก้ไข / ต่อราคา",NO_ANSWER:"ติดต่อไม่ได้",PO_RECEIVED:"ได้รับ PO",LOST:"ไม่ได้งาน"};
/* แสดงผลเท่านั้น : บันทึกติดตามที่ซิงก์จาก QuotationRemark ของโปรแกรมเดิม (ไม่ใช่ตัวเลือก) */
const resText = r => FRESULT[r] || (r === "CALLAB" ? "บันทึกจากโปรแกรมเดิม" : r);
const QST = {DRAFT:"ร่าง",SUBMIT:"ส่งแล้ว รอ PO",PARTIAL:"ได้ PO บางรายการ",PO:"ได้ PO แล้ว",JOB:"รับงานแล้ว",INV:"ออก Invoice ครบ",LOST:"ไม่ได้งาน",CANCEL:"ยกเลิก"};
const GP_TARGET = 30;
const APPR_AMT = 500000;

/* ---------- API (public/shared/api.js) ---------- */
const api = window.quotationApi;
/* แนบไฟล์ (PO / คำขอลูกค้า) : ส่งตัวไฟล์ไปเก็บที่ server  รับ PDF / PNG / JPG ไม่เกิน 10 MB */
const FILE_ACCEPT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";
const upload = window.quotationUpload;
const fileHref = kind => `/api/quotation/file?no=${encodeURIComponent(Q.no)}&kind=${kind}`;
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
const LINE_TYPES = ["In-Lab","On-site","SUB","-"];
const TYPE_TONE = {"In-Lab":"t-indigo","On-site":"t-info","SUB":"t-warning"};
const blankLine = o => Object.assign({ln:null,k:null,rc:null,desc:"",manuf:"-",model:"-",sn:"",disc:0,qty:1,up:0,last:null,tisi:"Not",anab:"ANAB",type:"-",cert:"Not",st:"SUBMIT",po:"",poDate:"",fc:"",inv:"",invDate:"",rn:"",lost:"",custId:""}, o);
function newItem(o){ const kind = quoteKind(Q && Q.fee); const cal = kind==="cal"||kind==="repairCal"||kind==="saleCal"; return blankLine(Object.assign({type: cal ? "In-Lab" : "-"}, o)); }
function blankQuote(){
  return { no:"", isNew:true, rev:0, st:"DRAFT", legacy:false, date:ASOF, cn:"", branch:BRANCH[0], sender:SENDER[0], quoteBy:(window.AUTH&&AUTH.name)||"", appr:APPR[0],
    recall:false, ref:false, refNo:"", fee:FEES[0], project:FEES[0], referSale:"", validity:"30 Days", delivery:"7 - 14 Days", deliverTo:"",
    cust:"", cid:"", contact:"", addr:"", telC:"", email:"", reference:"", credit:"Credit", due:addDays(ASOF,30), term:"Credit 30 Days", discPerItem:true,
    special:0, specialMode:"baht", specialPct:0, curr:"THB", cnFile:"", poFile:"", remark:"", noteItem:"", lines:[], hasCost:false,
    cost:{onDate:"",area:"",eng:0,engN:0,lead:0,leadN:0,oil:0,km:0,trans:"",transC:0,transN:0,hotel:"",hotelC:0,hotelN:0,com:0,others:0,sub:0,remark:"",pCost:0,pCom:0,pTax:0,pOthers:0,pRemark:""},
    logs:[], hist:[], revs:[] };
}

/* ---------- state ---------- */
let Q = null, edit = false, editRow = -1, selRows = new Set(), lastNo = "";
const fold = { cost:false, notes:false };
function lineTotal(l){ return r2(l.up*l.qty*(1-(+l.disc||0)/100)); }
function lineSub(q){ return r2((q.lines||[]).reduce((s,l)=>s+lineTotal(l),0)); }
function docDisc(q){
  const sub = lineSub(q);
  if (q && q.specialMode==="pct") {
    let pct = r2(+q.specialPct || 0);
    if (pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    return { sub, mode:"pct", pct, baht:r2(sub * pct / 100) };
  }
  let baht = r2(q && q.special || 0);
  if (baht < 0) baht = 0;
  if (baht > sub) baht = sub;
  return { sub, mode:"baht", pct:0, baht };
}
function totals(q){ const d = docDisc(q); const net = r2(d.sub-d.baht); const vat = r2(net*(PCal.form().vat||0)/100); return {sub:d.sub, net, vat, grand:r2(net+vat), special:d.baht, mode:d.mode, pct:d.pct}; }
function applySpecial(raw, mode){
  mode = mode==="pct" ? "pct" : "baht";
  let n = r2(+raw || 0);
  if (n < 0) n = 0;
  if (mode==="pct") {
    if (n > 100) { toast("ส่วนลดทั้งใบได้ไม่เกิน 100%"); n = 100; }
    Q.specialMode = "pct"; Q.specialPct = n;
  } else {
    const sub = lineSub(Q);
    if (n > sub) { toast("ส่วนลดทั้งใบมากกว่ายอดหลังส่วนลดรายการ"); n = sub; }
    Q.specialMode = "baht"; Q.specialPct = 0; Q.special = n;
  }
  Q.discPerItem = true;
  Q.special = docDisc(Q).baht;
}
function discText(t){ return t.mode==="pct" ? `${t.pct}% (${fmtM(t.special)})` : fmtM(t.special); }
function qStatus(q){ return q.isNew ? "DRAFT" : q.st; }
function costCalc(c, net){ net=+net||0; const v = { eng:r2(c.eng*c.engN), lead:r2(c.lead*c.leadN), oil:r2(c.oil*c.km), trans:r2(c.transC*c.transN), hotel:r2(c.hotelC*c.hotelN) };
  v.com = r2(net*(+c.com||0)/100); v.pcom = r2(net*(+c.pCom||0)/100);
  v.cal = r2(v.eng+v.lead+v.oil+v.trans+v.hotel+v.com+(+c.others||0)+(+c.sub||0)); v.prod = r2((+c.pCost||0)+v.pcom+(+c.pTax||0)+(+c.pOthers||0)); return v; }
function gpOf(q){ const t = totals(q), v = costCalc(q.cost, t.net), cost = r2(v.cal+v.prod), gp = r2(t.net-cost); return { cost, gp, pct: t.net && cost ? gp*100/t.net : null }; }
const isCal = q => (q.type || "Calibration") === "Calibration";
function needAppr(q){ const amt = Math.max(Number(q.amount) || 0, totals(q).net); return { high: q.high || amt >= APPR_AMT, below: q.below, any: q.high || amt >= APPR_AMT || q.below }; }
/* ราคาต่ำกว่าครั้งก่อนเกิน 10% */
const cheap = l => +l.last > 0 && l.up < +l.last * 0.9;

/* ---------- open / nav ---------- */
async function open(no, opts){
  opts = opts || {};
  busy(true);
  try { const q = await getDoc(no); Q = q; lastNo = q.no; }
  catch(e) { toast(e.message); return false; }
  finally { busy(false); }
  edit = !!opts.edit; editRow = -1; maybeRestore(); selRows.clear();
  if (location.hash !== "#qn="+encodeURIComponent(Q.no)) history.replaceState(null, "", "#qn="+encodeURIComponent(Q.no));
  render(); return true;
}
const leaveOk = () => !edit || confirm("ยังไม่ได้บันทึกการแก้ไข ต้องการออกจากใบนี้หรือไม่?");
$("bOpen").onclick = ()=>{ const n=$("openNo").value.trim().toUpperCase(); if(n && leaveOk()) open(n); };
$("openNo").addEventListener("keydown", e=>{ if(e.key==="Enter") $("bOpen").click(); });
const step = d => { if(!Q||Q.isNew||!leaveOk()) return; const i=NUMS.indexOf(Q.no); if(i<0) return; const j=i+d; if(j>=0&&j<NUMS.length) open(NUMS[j]); };
$("bPrev").onclick = ()=>step(1); $("bNext").onclick = ()=>step(-1);
$("bNew").onclick = ()=>newQuote();
function startEdit(o){ o = o || {}; readForm(); edit = true; if (o.row != null) editRow = o.row; if (o.fold) fold[o.fold] = true; selRows.clear(); render(); }

/* ---------- ตรวจก่อนส่ง ---------- */
function sendWhy(q){
  if (!q.cust) return "กรุณาเลือกลูกค้า";
  if (!q.lines.length) return "ยังไม่มีรายการ";
  if (!q.quoteBy) return "กรุณาเลือกผู้เสนอ";
  const cal = isCal(q), need = needAppr(q);
  if (cal && q.review !== "PASS") return "ทบทวนสัญญายังไม่ผ่าน";
  if (need.any && q.approval === "STALE") return "ยอดหรือกำไรเปลี่ยนหลังอนุมัติ ต้องขออนุมัติใหม่";
  if (need.any && q.approval === "PENDING") return "ยังรออนุมัติไม่ครบทุกระดับ";
  if (need.high && q.approval !== "APPROVED") return "ยอดตั้งแต่ 500,000 ยังไม่อนุมัติ";
  if (need.below && q.approval !== "APPROVED") return "กำไรต่ำกว่า 30% ยังไม่อนุมัติ";
  if (cal && q.revStale) return "ทบทวนสัญญาหลัง Revision ก่อนส่งฉบับนี้";
  return "";
}
const reviewHref = () => `../quotation/review.html?no=${encodeURIComponent(Q.no)}`;
const apprHref = () => `../quotation/approve.html?no=${encodeURIComponent(Q.no)}`;
function checks(q){
  const out = [], ok = t => out.push(["", t]), warn = t => out.push(["warn", t]), bad = t => out.push(["bad", t]);
  const saved = !q.isNew && q.no;
  q.cust ? ok("ลูกค้า " + (q.cid || q.cust)) : warn("ยังไม่เลือกลูกค้า");
  q.quoteBy ? ok("ผู้เสนอ " + q.quoteBy) : warn("ยังไม่เลือกผู้เสนอ");
  if (!q.lines.length) warn("ยังไม่มีรายการ");
  else {
    const zero = q.lines.map((l,i)=>!(+l.up) ? i+1 : 0).filter(Boolean);
    zero.length ? bad("บรรทัด " + zero.join(", ") + " ยังไม่ใส่ราคา") : ok(`มีรายการ ${q.lines.length} บรรทัด ราคาครบ`);
  }
  if (isCal(q)) {
    if (q.review === "PASS" && !q.revStale) ok("ทบทวนสัญญาผ่านแล้ว");
    else warn((q.revStale && q.review === "PASS" ? "Revision ใหม่ยังไม่ทบทวนสัญญา" : "ทบทวนสัญญายังไม่ผ่าน") + (saved ? ` <a href="${reviewHref()}">ทบทวนเลย →</a>` : " (บันทึกใบก่อน)"));
  }
  const need = needAppr(q);
  if (!need.any) ok("ไม่ต้องขออนุมัติ (ยอดต่ำกว่า 500,000 · กำไรไม่ต่ำกว่าเป้า)");
  else if (q.approval === "APPROVED") ok("อนุมัติแล้ว");
  else warn((q.approval === "STALE" ? "ยอดเปลี่ยนหลังอนุมัติ ต้องขอใหม่" : need.high ? "ยอดตั้งแต่ 500,000 ต้องขออนุมัติ" : "กำไรต่ำกว่า 30% ต้องขออนุมัติ") + (saved ? ` <a href="${apprHref()}">ขออนุมัติ →</a>` : ""));
  if (q.openDisc) warn(`ไม่ตรงกับสัญญา ${q.openDisc} เรื่อง <a href="${reviewHref()}#disc">ดู →</a>`);
  q.lines.forEach((l,i)=>{ if (cheap(l)) bad(`บรรทัด ${i+1} ราคาต่ำกว่าครั้งก่อน ${Math.round((1-l.up/l.last)*100)}%`); });
  return out;
}

/* ---------- ลำดับขั้นของใบ ---------- */
function stepsOf(q){
  const st = qStatus(q), L = q.lines, out = [];
  out.push(!q.isNew && L.length ? ["done","✓ เขียนใบ"] : ["cur","1 เขียนใบ"]);
  if (!isCal(q)) out.push(["done","✓ ไม่ต้องทบทวนสัญญา"]);
  else if (q.review === "PASS" && !q.revStale) out.push(["done","✓ ทบทวนสัญญา"]);
  else out.push([st==="DRAFT"||st==="SUBMIT" ? "warn" : "", "2 ทบทวนสัญญา · " + (q.revStale && q.review==="PASS" ? "ทบทวน Revision ใหม่" : "ค้าง")]);
  const need = needAppr(q);
  if (!need.any) out.push(["done","✓ ไม่ต้องอนุมัติ"]);
  else if (q.approval === "APPROVED") out.push(["done","✓ อนุมัติแล้ว"]);
  else out.push(["warn","3 อนุมัติ · " + (q.approval==="STALE" ? "ต้องขอใหม่" : "รออนุมัติ")]);
  out.push(st !== "DRAFT" ? ["done","✓ ส่งลูกค้า" + (q.unsentRev ? " · Rev. ใหม่ยังไม่ส่ง" : "")] : ["","4 ส่งลูกค้า"]);
  if (st === "LOST" || st === "CANCEL") { out.push(["bad", QST[st]]); return out; }
  const live = L.filter(l=>l.st!=="LOST"&&l.st!=="CANCEL").length, cnt = f => L.filter(l=>f.includes(l.st)).length;
  const one = (k, label, c) => c && c >= live ? ["done","✓ "+label] : c ? ["part",`${k} ${label} · ${c}/${live}`] : ["",`${k} ${label}`];
  out.push(one(5,"ได้ PO",cnt(["PO","JOB","INV"])), one(6,"รับงาน / RN",cnt(["JOB","INV"])), one(7,"ออก Invoice",cnt(["INV"])));
  return out;
}

/* ---------- หัวเอกสาร ---------- */
function renderHead(){
  const q = Q, st = qStatus(q), t = totals(q), why = sendWhy(q), saved = !q.isNew && q.no;
  const badges = [`<span class="badge s-${st}">${esc(QST[st]||st)}</span>`, `<span class="badge t-info">${esc(FEE_TH[q.fee]||q.fee)}</span>`];
  if (q.recall) badges.push(`<span class="badge src-R">จาก Recall</span>`);
  if (q.legacy) badges.push(`<span class="badge s-DRAFT" title="หัวใบและสถานะรายการดึงจากโปรแกรมเดิมทุกคืน">จากโปรแกรมเดิม</span>`);
  if (saved && q.openDisc) badges.push(`<a class="badge s-LOST" href="${reviewHref()}#disc" style="text-decoration:none" title="ต้องตกลงกับลูกค้าก่อนรับงาน">ไม่ตรงกับสัญญา ${q.openDisc} เรื่อง</a>`);
  let acts = "";
  if (!edit && saved) {
    const send = label => `<button class="btn primary" data-a="send" ${why ? `disabled title="${esc(why)}"` : ""}>${label}</button>`;
    const primary = st === "DRAFT" ? `<button class="btn" data-a="edit">แก้ไข</button>${send("ส่งให้ลูกค้า")}`
      : st === "SUBMIT" && q.unsentRev ? `<button class="btn" data-a="edit">แก้ไข</button>${send("ส่งฉบับแก้ไข")}`
      : `<button class="btn primary" data-a="edit">แก้ไข</button>`;
    acts = `<button class="btn" data-a="print">พิมพ์</button>
      <a class="btn" href="../quotation/jobcard.html#qn=${encodeURIComponent(q.no)}" target="_blank" title="ใบงานสำหรับช่าง ไม่มีราคา">Job Card</a>
      <details class="dd"><summary class="btn">อื่น ๆ ▾</summary><div class="ddm">
        <button data-a="mail">ส่งอีเมล</button>
        <button data-a="copy">คัดลอกเป็นใบใหม่</button>
        <button data-a="revise" title="เก็บฉบับเดิมไว้ในประวัติแล้วเพิ่มเลข Revision">ออก Revision</button>
        <hr>
        ${isCal(q) ? `<a href="${reviewHref()}">ทบทวนสัญญา</a>` : ""}
        <a href="${apprHref()}">ขออนุมัติ / ดูการอนุมัติ</a>
        ${st==="DRAFT" && !q.legacy ? `<hr><button data-a="delete" class="danger">ลบใบร่าง</button>` : ""}
      </div></details>${primary}`;
  }
  const meta = [
    q.cid || q.cust ? `<span>${q.cid ? `<span class="cid">${esc(q.cid)}</span> ` : ""}${esc(q.cust)}</span>` : `<span>ยังไม่เลือกลูกค้า</span>`,
    q.quoteBy && `<span>ผู้เสนอ ${esc(q.quoteBy)}</span>`,
    q.date && `<span>ลงวันที่ ${esc(fmtD(q.date))}${q.validity ? " · ยืนราคา " + esc(q.validity) : ""}</span>`,
  ].filter(Boolean).join("");
  $("head").innerHTML = `<div class="dwrap">
    <div class="did"><div class="dline"><h2 class="dno">${esc(q.no || "ใบใหม่")}</h2>${q.no ? `<span>Rev. ${q.rev}</span>` : `<span class="lmeta">ได้เลขเมื่อบันทึก</span>`}${badges.join("")}</div>
      <div class="dmeta">${meta}</div></div>
    <div class="dacts"><div class="dtotal"><div class="l">รวมทั้งสิ้น (รวม VAT ${PCal.form().vat}%)</div><div class="v">${fmtM(t.grand)} <small class="lmeta">${esc(q.curr)}</small></div></div>${acts}</div>
  </div><ol class="steps">${stepsOf(q).map(([c,t])=>`<li class="${c}">${esc(t)}</li>`).join("")}</ol>`;
}
$("head").addEventListener("click", async e=>{ const b=e.target.closest("[data-a]"); if(!b || b.disabled) return; const a=b.dataset.a;
  const dd = b.closest("details"); if (dd) dd.open = false;
  if (a==="edit") startEdit();
  else if (a==="send"){ const err=validate(); if(err){ toast(err); return; }
    const again = !!Q.unsentRev;
    if (!(await call("status", {no:Q.no, st:"SUBMIT"}))) return;
    await open(Q.no); toast(again ? "ส่งฉบับแก้ไขแล้ว" : "สถานะ: ส่งแล้ว รอ PO · เริ่มนับวันแจ้งเตือนติดตาม 7/14/30 วัน"); }
  else if (a==="copy"){ const r = await call("copy", {no:Q.no}); if(!r) return; await loadLookups(); await open(r.no, {edit:true}); toast("คัดลอกเป็น "+r.no+" แล้ว (ไม่คัดลอกเครื่องจาก Recall / สถานะ / PO) แก้ไขแล้วกดบันทึก"); }
  else if (a==="revise"){ if(!confirm(`เก็บ Rev. ${Q.rev} ไว้ในประวัติ แล้วออก Rev. ${Q.rev+1} ?`)) return;
    if (!(await call("revision", {no:Q.no}))) return; await open(Q.no, {edit:true}); toast("Revision "+Q.rev+" แก้ไขแล้วกดบันทึก"); }
  else if (a==="delete"){ if(!confirm("ลบใบร่าง "+Q.no+" ทั้งใบ?")) return;
    if (!(await call("delete", {no:Q.no}))) return; const no = Q.no; await loadLookups(); toast("ลบ "+no+" แล้ว"); lastNo = ""; if (NUMS.length) open(NUMS[0]); else newQuote(); }
  else if (a==="print"){ PCal.print(Q, $("printArea")); }
  else if (a==="mail"){ mailDlg(); }
});
document.addEventListener("click", e=>{ document.querySelectorAll("details.dd[open]").forEach(d=>{ if(!d.contains(e.target)) d.open=false; }); });

/* ---------- แถบบันทึก ---------- */
function renderSaveBar(){
  const bar = $("saveBar");
  bar.hidden = !edit;
  if (!edit) return;
  bar.innerHTML = `<div><span class="badge t-warning">${Q.isNew ? "ใบใหม่ ยังไม่บันทึก" : "กำลังแก้ไข ยังไม่บันทึก"}</span>
    <span class="lmeta" style="flex:1">ร่างเก็บไว้ในเครื่องนี้อัตโนมัติ ถ้าปิดหน้าไปจะกู้คืนได้ภายใน 7 วัน</span>
    <button class="btn" data-a="undo">ยกเลิกการแก้</button><button class="btn primary" data-a="save">บันทึก</button></div>`;
}
$("saveBar").addEventListener("click", async e=>{ const b=e.target.closest("[data-a]"); if(!b) return;
  if (b.dataset.a==="undo"){ if (Q.isNew) { clearDraft(""); if (lastNo) await open(lastNo); else { Q = blankQuote(); edit = true; render(); } } else { clearDraft(Q.no); await open(Q.no); } }
  else if (b.dataset.a==="save"){ readForm(); const err=validate(); if(err){ toast(err); return; }
    const wasNew = Q.isNew;
    const r = await call("doc", payload()); if(!r) return;
    if (wasNew) await loadLookups();
    if (await open(r.no)) { clearDraft(r.no); clearDraft(""); toast(wasNew ? "สร้าง "+r.no+" แล้ว" : "บันทึกแล้ว"); } }
});
function newQuote(){ if(!leaveOk()) return; Q = blankQuote(); maybeRestore(); edit=true; editRow=-1; selRows.clear(); history.replaceState(null, "", "#new"); render(); }
function validate(){ if(!Q.cust) return "กรุณาเลือกลูกค้า"; if(!Q.lines.length) return "ยังไม่มีรายการ"; if(!Q.quoteBy) return "กรุณาเลือกผู้เสนอ"; return ""; }
function payload(){
  const d = docDisc(Q); Q.special = d.baht; Q.specialMode = d.mode; Q.specialPct = d.mode==="pct" ? d.pct : 0;
  const h = {}; ["date","cn","branch","sender","quoteBy","appr","recall","ref","refNo","fee","project","referSale","validity","delivery","deliverTo","cid","cust","contact",
    "addr","telC","email","reference","credit","due","term","discPerItem","special","specialMode","specialPct","curr","cnFile","poFile","remark","noteItem"].forEach(k=>h[k]=Q[k]);
  return { no:Q.isNew?null:Q.no, h, cost:Q.cost, costNew:!Q.hasCost,
    lines:Q.lines.map(l=>({ln:l.ln, k:l.k, desc:l.desc, manuf:l.manuf, model:l.model, sn:l.sn, disc:l.disc, qty:l.qty, up:l.up, last:l.last, tisi:l.tisi, anab:l.anab, type:l.type, cert:l.cert, custId:l.custId && l.custId!==Q.cid ? l.custId : ""})) };
}

/* ---------- ร่างในเครื่อง ---------- */
function draftKey(no){ return "qt-draft:" + (no || "new"); }
function clearDraft(no){ try { localStorage.removeItem(draftKey(no)); } catch (e) { /* ไม่เป็นไร */ } }
function stashDraft(){
  if (!edit || !Q) return;
  clearTimeout(stashDraft.t);
  stashDraft.t = setTimeout(() => {
    try { localStorage.setItem(draftKey(Q.isNew ? "" : Q.no), JSON.stringify({ at: Date.now(), q: Q })); } catch (e) { /* ที่เก็บของเบราว์เซอร์เต็ม */ }
  }, 700);
}
const offered = new Set();
function maybeRestore(){
  const key = Q && Q.no && !Q.isNew ? Q.no : "new";
  if (offered.has(key)) return;
  offered.add(key);
  let raw; try { raw = localStorage.getItem(draftKey(key === "new" ? "" : key)); } catch (e) { return; }
  if (!raw) return;
  let d; try { d = JSON.parse(raw); } catch (e) { return; }
  if (!d || !d.q || Date.now() - d.at > 7 * 86400000) return;
  if (!confirm("มีร่างที่ยังไม่ได้บันทึก ต้องการกู้คืนหรือไม่?")) return;
  Q = d.q; edit = true;
}

/* ---------- render ---------- */
function render(){
  renderHead(); renderMain(); renderSide(); renderSaveBar(); stashDraft();
  if (edit && editRow >= 0) { const el = document.querySelector(`tr[data-i="${editRow}"] input[data-f="desc"]`); if (el && !el.value) el.focus(); }
}
const sel = (id, arr, v) => `<select id="${id}">${(v&&!arr.includes(v)?[v]:[]).concat(arr).map(a=>`<option ${a===v?"selected":""}>${esc(a)}</option>`).join("")}</select>`;
const saleOpts = (v, filter) => (v&&!SALE.includes(v)?[v]:[]).concat(SALE).filter(filter||(()=>true)).map(s=>`<option ${s===v?"selected":""}>${esc(s)}</option>`).join("");
const lineMode = () => !edit && !Q.isNew && qStatus(Q) !== "DRAFT";

function renderMain(){
  const q = Q;
  $("docMain").innerHTML = `${q.legacy && edit ? `<div class="hint">ใบนี้มาจากโปรแกรมเดิม (CalLAB) · ระบบดึงหัวใบและสถานะรายการจากโปรแกรมเดิมทุกคืน ถ้าแก้ที่นี่ ค่าที่โปรแกรมเดิมมีจะเขียนทับในคืนนั้น ให้แก้ที่โปรแกรมเดิมด้วย</div>` : ""}
    ${q.recall ? recallBox() : ""}
    <section class="sect" id="sCust">${edit ? custForm() : custView()}</section>
    ${lineMode() ? statusKpis() : ""}
    <section class="sect" id="sItems">${itemsHtml()}</section>
    <section class="sect${fold.cost ? "" : " fold"}" id="sCost">${costHtml()}</section>
    <section class="sect${fold.notes ? "" : " fold"}" id="sNotes">${notesHtml()}</section>`;
  bindCust(); bindItems(); bindCost(); bindNotes();
}

/* ---------- ลูกค้าและเงื่อนไข ---------- */
function custView(){
  const q = Q;
  const line = (...xs) => xs.filter(Boolean).map(esc).join(" · ");
  return `<div class="shead"><h2>ลูกค้าและเงื่อนไข</h2>${!q.isNew ? `<button class="btn sm" data-edit>แก้</button>` : ""}</div>
    <div class="sbody facts">
      <div><div class="l">ผู้ติดต่อ</div><div>${esc(q.contact) || `<span class="lmeta">ยังไม่ระบุ</span>`}</div>
        <div class="lmeta">${line(q.telC, q.email)}</div><div class="lmeta">${esc(q.addr)}</div>
        <div class="lmeta" id="custReqs">${q.cid ? "คำขอลูกค้า: กำลังโหลด…" : ""}</div></div>
      <div><div class="l">การส่งมอบ</div><div>${esc(DELIV[q.fee] || "เข้าสอบเทียบ")} ${esc(q.delivery)}</div>
        <div class="lmeta">${line(q.deliverTo && "ส่งที่ " + q.deliverTo, q.branch)}</div>
        <div class="lmeta">${line(q.cn && "เลขคำขอลูกค้า " + q.cn, q.reference && "อ้างอิง " + q.reference, q.ref && q.refNo && "QN อ้างอิง " + q.refNo)}</div></div>
      <div><div class="l">การชำระเงิน</div><div>${esc(q.term || q.credit)}${q.due ? " · ครบ " + esc(fmtD(q.due)) : ""}</div>
        <div class="lmeta">${line("ผู้แนะนำ " + (q.referSale || "ไม่มี"), "อนุมัติโดย " + q.appr)}</div>
        <div class="lmeta">${line(q.project && q.project !== q.fee && "โครงการ " + q.project, q.curr !== "THB" && "สกุลเงิน " + q.curr)}</div></div>
    </div>`;
}
function custForm(){
  const q = Q, cons = contactsFor(q.cid);
  return `<div class="shead"><h2>ลูกค้าและเงื่อนไข</h2><span class="lmeta">พิมพ์รหัสหรือชื่อลูกค้า ระบบเติมผู้ติดต่อ ที่อยู่ และผู้เสนอให้</span></div>
    <div class="sbody form">
      <div><label for="cCid">รหัสลูกค้า *</label><input type="text" id="cCid" list="cidListG" value="${esc(q.cid)}" placeholder="พิมพ์รหัส"></div>
      <div class="w3"><label for="cCust">ชื่อลูกค้า *</label><input type="text" id="cCust" list="custListG" value="${esc(q.cust)}"></div>
      <div class="w2"><label for="cContact">ผู้ติดต่อ</label><input type="text" id="cContact" list="conList" value="${esc(q.contact)}" placeholder="ชื่อ (เบอร์โทร)"><datalist id="conList">${cons.map(c=>`<option value="${esc(c)}">`).join("")}</datalist></div>
      <div><label for="cTelC">โทรศัพท์</label><input type="text" id="cTelC" value="${esc(q.telC||"")}"></div>
      <div><label for="cEmail">อีเมล</label><input type="text" id="cEmail" value="${esc(q.email||"")}"></div>
      <div class="w4"><label for="cAddr">ที่อยู่ออกใบ</label><textarea id="cAddr" style="min-height:44px">${esc(q.addr||"")}</textarea><div class="lmeta" id="custReqs"></div></div>
      <div><label for="cDate">ลงวันที่</label><input type="date" id="cDate" value="${q.date||""}"></div>
      <div><label for="cQuoteBy">ผู้เสนอ *</label><select id="cQuoteBy"><option></option>${saleOpts(q.quoteBy)}</select></div>
      <div><label for="cRefer" title="Sale ที่แนะนำงานนี้ (เครดิตขายข้ามกลุ่ม ใช้ใน KPI XREFER) ต้องไม่ใช่ผู้เสนอ">ผู้แนะนำ</label><select id="cRefer"><option value="">— ไม่มี —</option>${saleOpts(q.referSale, s=>!s.includes(",")&&s!==q.quoteBy)}</select></div>
      <div><label for="cAppr">อนุมัติโดย</label>${sel("cAppr",APPR,q.appr)}</div>
      <div><label for="cFee">ประเภทใบ</label>${sel("cFee",FEES,q.fee)}</div>
      <div><label for="cProject">โครงการ</label><input type="text" id="cProject" value="${esc(q.project)}"></div>
      <div><label for="cValid">ยืนราคา</label><input type="text" id="cValid" value="${esc(q.validity)}"></div>
      <div><label for="cDeliv">${esc(DELIV[q.fee] || "เข้าสอบเทียบ")}</label><input type="text" id="cDeliv" value="${esc(q.delivery)}"></div>
      <div class="w2"><label for="cDelivTo">ส่งที่</label><input type="text" id="cDelivTo" value="${esc(q.deliverTo)}"></div>
      <div><label for="cBranch">สาขา</label>${sel("cBranch",BRANCH,q.branch)}</div>
      <div><label for="cSender">ผู้ส่ง</label>${sel("cSender",SENDER,q.sender)}</div>
      <div><label for="cCn" title="Customer Request No.">เลขคำขอลูกค้า</label><input type="text" id="cCn" value="${esc(q.cn)}"></div>
      <div><label for="cReference">อ้างอิง</label><input type="text" id="cReference" value="${esc(q.reference)}"></div>
      <div class="w2"><label>ชนิดใบ</label><div class="chk"><label><input type="checkbox" id="cRecall" ${q.recall?"checked":""}> จาก Recall</label><label><input type="checkbox" id="cRef" ${q.ref?"checked":""}> อ้างอิง QN เดิม</label>
        <input type="text" id="cRefNo" value="${esc(q.refNo)}" placeholder="QN อ้างอิง (คัดลอกรายการมาให้)" style="width:200px;${q.ref?"":"display:none"}"></div></div>
      <div class="w2"><label>เงื่อนไขชำระ</label><div class="chk">${["Cash","Credit","Post Cheque"].map(c=>`<label><input type="radio" name="cCredit" value="${c}" ${q.credit===c?"checked":""}> ${c}</label>`).join("")}</div></div>
      <div><label for="cTerm">ระยะเครดิต</label>${sel("cTerm",TERMS,q.term)}</div>
      <div><label for="cDue">ครบกำหนด</label><input type="date" id="cDue" value="${q.due||""}"></div>
      <div><label for="cCurr">สกุลเงิน</label>${sel("cCurr",["THB","USD","EUR","JPY"],q.curr)}</div>
    </div>`;
}
function bindCust(){
  loadCustReqs();
  const s = $("sCust");
  const eb = s.querySelector("[data-edit]"); if (eb) eb.onclick = ()=>startEdit();
  if (!edit) return;
  fillLists();
  $("cCid").onchange = ()=>pickCustomer(custIdx.get($("cCid").value.trim().toUpperCase()));
  $("cCust").onchange = ()=>pickCustomer(CUST.indexOf($("cCust").value.trim()));
  $("cFee").onchange = ()=>{ readForm(); render(); };
  $("cRecall").onchange = e=>{ readForm(); if(e.target.checked){ if(!Q.cid){ e.target.checked=false; Q.recall=false; toast("เลือกลูกค้าก่อน แล้วติ๊ก Recall"); return; } openRecall(); } else { Q.recall=false; render(); } };
  $("cRef").onchange = e=>{ $("cRefNo").style.display = e.target.checked?"":"none"; };
  $("cRefNo").onchange = async ()=>{ const no=$("cRefNo").value.trim().toUpperCase(); if(!no) return; readForm();
    let r; try { busy(true); r = await getDoc(no); } catch(e) { toast("ไม่พบ QN อ้างอิง "+no); return; } finally { busy(false); }
    Q.lines = Q.lines.concat(r.lines.map(l=>blankLine({desc:l.desc,manuf:l.manuf,model:l.model,sn:l.sn,disc:l.disc,qty:l.qty,up:l.up,last:l.up,tisi:l.tisi,anab:l.anab,type:l.type,cert:l.cert,custId:l.custId||""})));
    toast(`คัดลอก ${r.lines.length} รายการจาก ${r.no}`); render(); };
}
function loadCustReqs(){
  const box = $("custReqs"), cid = Q.cid;
  if (!box || !cid) return;
  custInfo(cid).then(i=>{
    const b = $("custReqs"); if (!b || !i || !Q || Q.cid !== cid) return;
    b.innerHTML = (i.requests||[]).length ? "คำขอลูกค้า: " + i.requests.map(x=>`<span class="badge t-teal">${esc(x.label)}</span>`).join(" ") : "คำขอลูกค้า: ยังไม่ได้ติ๊กในทะเบียนลูกค้า";
    const dl = $("conList"); if (dl) dl.innerHTML = i.contacts.map(c=>`<option value="${esc(c)}">`).join("");
  });
}
let listsFilled=false;
function fillLists(){ if(listsFilled) return; listsFilled=true;
  document.body.insertAdjacentHTML("beforeend", `<datalist id="cidListG">${CID.map((c,i)=>`<option value="${esc(c)}">${esc(CUST[i])}</option>`).join("")}</datalist><datalist id="custListG">${[...new Set(CUST)].sort().map(v=>`<option value="${esc(v)}">`).join("")}</datalist>`); }
/* ผู้ติดต่อของลูกค้า : ทะเบียนลูกค้า + ใบเสนอราคาเดิม (โหลดครั้งแรกที่ใช้) */
function contactsFor(cid){
  if (!cid) return [];
  if (CUSTINFO.has(cid)) return (CUSTINFO.get(cid)||{contacts:[]}).contacts;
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
  render(); toast("เติมผู้เสนอ ผู้ติดต่อ และที่อยู่ จากทะเบียนลูกค้าและใบล่าสุดแล้ว");
}
/* อ่านค่าจากฟอร์มที่เปิดอยู่ (ส่วนที่ไม่ได้เปิดไม่แตะ) */
function readForm(){
  if (!edit) return; const g=id=>$(id)?$(id).value:undefined, set=(k,v)=>{ if(v!==undefined) Q[k]=v; };
  if ($("qSpecial")) applySpecial($("qSpecial").value, $("qSpecialMode").value);
  if ($("cDate")){
    set("date",g("cDate")); set("cn",g("cCn")); set("branch",g("cBranch")); set("sender",g("cSender")); set("quoteBy",g("cQuoteBy")); set("appr",g("cAppr"));
    Q.ref=$("cRef").checked; set("refNo",g("cRefNo")); set("fee",g("cFee")); set("project", FEES.includes(g("cProject")) ? g("cFee") : g("cProject")); set("referSale",g("cRefer")); if(Q.referSale&&Q.referSale===Q.quoteBy) Q.referSale=""; set("validity",g("cValid")); set("delivery",g("cDeliv")); set("deliverTo",g("cDelivTo"));
    set("contact",g("cContact")); set("reference",g("cReference")); const cr=document.querySelector('input[name=cCredit]:checked'); if(cr) Q.credit=cr.value;
    set("due",g("cDue")); Q.discPerItem=true; set("term",g("cTerm")); set("curr",g("cCurr")); set("addr",g("cAddr")); set("telC",g("cTelC")); set("email",g("cEmail"));
    const ci = custIdx.get((g("cCid")||"").trim().toUpperCase()); if (ci!=null) { Q.cid=CID[ci]; Q.cust=CUST[ci]; } else if (g("cCust")) { Q.cust=g("cCust"); Q.cid=(g("cCid")||"").trim(); }
  }
  if ($("cRemark")) { set("remark",g("cRemark")); set("noteItem",g("cNote")); }
  document.querySelectorAll("#sCost [data-c]").forEach(el=>{ const k=el.dataset.c; Q.cost[k] = el.type==="number" ? (+el.value||0) : el.value; });
}

/* ---------- Recall ---------- */
let rcLeft = { cid:"", xs:null, loading:false };
function freeRecall(xs){
  const inQ = new Set(Q.lines.filter(l=>l.k!=null).map(l=>+l.k));
  return xs.filter(x => !inQ.has(+x.id) && !(x.inQn && x.inQn !== Q.no));
}
function ensureRecallLeft(){
  if (!Q || !Q.cid || !ASOF) return;
  if (rcLeft.cid === Q.cid && (rcLeft.xs || rcLeft.loading)) return;
  const cid = Q.cid;
  rcLeft = { cid, xs:null, loading:true };
  api(`recall-candidates?cid=${encodeURIComponent(cid)}&from=${addDays(ASOF,-180)}&to=${addDays(ASOF,120)}`)
    .then(xs => { if (!Q || Q.cid !== cid) return; rcLeft = { cid, xs, loading:false }; paintRecallLeft(); })
    .catch(() => { if (!Q || Q.cid !== cid) return; rcLeft = { cid, xs:[], loading:false }; });
}
const leftText = n => n ? `อีก ${fmtN(n)} เครื่องของลูกค้านี้ครบกำหนดสอบเทียบ (-180 ถึง +120 วัน) ยังไม่อยู่ในใบนี้` : "";
function leftRecallHtml(){
  ensureRecallLeft();
  const n = rcLeft.xs && rcLeft.cid === Q.cid ? freeRecall(rcLeft.xs).length : 0;
  return `<span class="lmeta" data-rc-left style="color:var(--violet)">${leftText(n)}</span>`;
}
function paintRecallLeft(){
  if (!Q || rcLeft.cid !== Q.cid || !rcLeft.xs) return;
  document.querySelectorAll("[data-rc-left]").forEach(s=>{ s.textContent = leftText(freeRecall(rcLeft.xs).length); });
}
function recallBox(){
  const its = Q.lines.filter(l=>l.k!=null&&l.rc).map(l=>l.rc);
  if(!its.length) return `<div class="linkbox"><b>ใบจาก Recall</b> ยังไม่ได้เลือกเครื่อง ${edit?`<button class="btn sm vio" data-rc-open>+ เพิ่มเครื่องจาก Recall</button>`:""}</div>`;
  const dues = its.map(x=>x.due).filter(Boolean).sort();
  return `<div class="linkbox"><b>เชื่อมกับ Recall</b><span>เครื่อง ${its.length}</span><span>RN เดิม: ${esc([...new Set(its.map(x=>x.rn).filter(Boolean))].join(", "))}</span>
    <span>QN เดิม: ${esc([...new Set(its.map(x=>x.oldqn).filter(Boolean))].join(", "))}</span>${dues.length?`<span>ครบกำหนดสอบเทียบ ${fmtD(dues[0])} – ${fmtD(dues[dues.length-1])}</span>`:""}</div>`;
}
document.addEventListener("click", e=>{ if(e.target.closest("[data-rc-open]")){ readForm(); if(!Q.cid){ toast("เลือกลูกค้าก่อน"); return; } openRecall(); } });
async function openRecall(){
  let xs;
  busy(true);
  try { xs = await api(`recall-candidates?cid=${encodeURIComponent(Q.cid)}&from=${addDays(ASOF,-180)}&to=${addDays(ASOF,120)}`); }
  catch(e) { toast(e.message); return; } finally { busy(false); }
  const inQ = new Set(Q.lines.filter(l=>l.k!=null).map(l=>+l.k));
  showModal(`<h3>เลือกเครื่องที่ครบกำหนดจาก Recall · ${esc(Q.cust)}</h3>`, `<div class="mcont"><div class="hint info">ระบบจะเติม <b>ชื่อเครื่อง + Cal. ID, ยี่ห้อ, รุ่น, S/N, ราคาครั้งก่อน</b> และตั้งผู้เสนอตาม Sale ที่ดูแลเครื่อง</div>
    ${xs.length?`<div class="gridwrap" style="max-height:420px"><table><thead><tr><th><input type="checkbox" id="rAll" ${edit?"":"disabled"} aria-label="เลือกทั้งหมด"></th><th>Cal. ID</th><th>ชื่อเครื่อง</th><th>ยี่ห้อ</th><th>รุ่น</th><th>S/N</th><th>ครบกำหนด</th><th>สถานะ</th><th>RN เดิม</th><th>QN เดิม</th><th class="r">ราคาครั้งก่อน</th></tr></thead><tbody>
    ${xs.map((x,i)=>{ const u = x.inQn && x.inQn!==Q.no ? x.inQn : "", mine = inQ.has(+x.id), d=days(ASOF,x.due), dis=u||mine||!edit;
      return `<tr><td><input type="checkbox" data-k="${i}" ${dis?"disabled":""} ${mine?"checked":""} aria-label="เลือก ${esc(x.calid)}"></td><td><b>${esc(x.calid)}</b></td><td>${esc(x.desc)}</td><td>${esc(x.manuf)}</td><td>${esc(x.model)}</td><td>${esc(x.sn)}</td><td>${fmtD(x.due)}</td>
      <td>${u?`<span class="badge src-R">อยู่ใน ${esc(u)}</span>`:mine?'<span class="badge s-PO">อยู่ในใบนี้</span>':d<0?`<span class="badge s-LOST">เกิน ${-d} วัน</span>`:`<span class="badge s-WAIT">อีก ${d} วัน</span>`}</td><td>${esc(x.rn)}</td><td>${esc(x.oldqn)}</td><td class="r">${fmtM(x.price)}</td></tr>`; }).join("")}</tbody></table></div>`
      : `<div class="empty">ลูกค้ารายนี้ไม่มีเครื่องที่ครบกำหนดในช่วง -180 ถึง +120 วัน</div>`}</div>
    <div class="mfoot"><span id="rSum" class="lmeta"></span><span class="sp"></span>${edit?"":`<span class="lmeta">กดแก้ไขก่อน จึงจะเพิ่มเครื่องลงใบนี้ได้</span>`}<button class="btn" data-close>ปิด</button>${edit?`<button class="btn primary" id="rOk">เพิ่มรายการ</button>`:""}</div>`);
  const picked = ()=>[...document.querySelectorAll("#mBody input[data-k]:checked:not(:disabled)")].map(e=>xs[+e.dataset.k]);
  const sum=()=>{ const c=picked(); $("rSum").textContent=c.length?`เลือก ${c.length} เครื่อง · ${fmtM(c.reduce((s,x)=>s+x.price,0))} บาท`:""; };
  $("mBody").onchange = e=>{ if(e.target.id==="rAll") document.querySelectorAll("#mBody input[data-k]:not(:disabled)").forEach(c=>c.checked=e.target.checked); sum(); };
  if ($("rOk")) $("rOk").onclick = ()=>{ const c=picked();
    if(!c.length){ closeModal(); if(!Q.lines.some(l=>l.k!=null)){ Q.recall=false; render(); } return; }
    Q.recall=true; Q.lines = Q.lines.concat(c.map(x=>newItem({k:x.id, rc:{calid:x.calid, due:x.due, rn:x.rn, oldqn:x.oldqn}, desc:(x.desc+"  "+x.calid).trim(), manuf:x.manuf, model:x.model, sn:x.sn, up:r2(x.price), last:r2(x.price)})));
    const cnt={}; c.forEach(x=>{ if(x.sale) cnt[x.sale]=(cnt[x.sale]||0)+1; }); const top=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0]; if(top) Q.quoteBy=top;
    if (Q.fee==="Calibration Fee" && (!Q.project||Q.project==="Calibration Fee")) Q.project = "Calibration Fee - Recall "+c.length+" เครื่อง";
    closeModal(); toast(`เพิ่ม ${c.length} เครื่องจาก Recall แล้ว`); render(); };
  sum();
}

/* ---------- รายการ ---------- */
let CATX = [];
function priceGap(l){
  const last = +l.last;
  if (!last) return "";
  const diff = Math.round((l.up - last) / last * 100);
  if (!diff) return `<span class="age">ครั้งก่อน ${fmtM(last)}</span>`;
  return `<span class="age${cheap(l) ? " late" : ""}">ครั้งก่อน ${fmtM(last)} · ${diff > 0 ? "+" : ""}${diff}%</span>`;
}
function kindFlags(){ const kind = quoteKind(Q.fee); return { cal: kind==="cal"||kind==="repairCal"||kind==="saleCal", gear: kind==="cal"||kind==="repair"||kind==="repairCal"||kind==="saleCal", modelCol: kind==="product"||kind==="rental" }; }
function calChips(l){
  const out = [];
  if (l.type && l.type !== "-") out.push(`<span class="badge ${TYPE_TONE[l.type]||"t-neutral"}">${esc(l.type==="SUB"?"SUB ส่งภายนอก":l.type)}</span>`);
  const extra = [l.anab==="ANAB"?"ANAB":"", l.tisi==="TISI"?"TISI":"", l.cert!=="Not"?l.cert:""].filter(Boolean);
  if (extra.length) out.push(`<span class="badge t-neutral">${esc(extra.join(" · "))}</span>`);
  return out.join(" ");
}
function statusKpis(){
  const L = Q.lines, sumOf = sts => L.filter(l=>sts.includes(l.st)).reduce((s,l)=>s+lineTotal(l),0), n = sts => L.filter(l=>sts.includes(l.st)).length;
  const pos = [...new Set(L.filter(l=>l.po).map(l=>l.po))].join(", ");
  const nextFc = L.filter(l=>l.st==="SUBMIT"&&l.fc).map(l=>l.fc).sort()[0];
  return `<div class="kpis" style="margin:0">
    <div class="kpi" style="--k:var(--success)"><div class="l">ได้ PO / รับงาน</div><div class="v">${fmtM(sumOf(["PO","JOB"]))}</div><div class="s">${n(["PO","JOB"])} บรรทัด${pos ? " · " + esc(pos) : ""}</div></div>
    <div class="kpi" style="--k:var(--warning)"><div class="l">รอ PO</div><div class="v">${fmtM(sumOf(["SUBMIT"]))}</div><div class="s">${n(["SUBMIT"])} บรรทัด${nextFc ? " · คาดว่าได้ " + esc(fmtD(nextFc)) : ""}</div></div>
    <div class="kpi" style="--k:var(--teal)"><div class="l">ออก Invoice แล้ว</div><div class="v">${fmtM(sumOf(["INV"]))}</div><div class="s">${n(["INV"])} บรรทัด</div></div>
    <div class="kpi" style="--k:var(--danger)"><div class="l">ไม่ได้งาน / ยกเลิก</div><div class="v">${fmtM(sumOf(["LOST","CANCEL"]))}</div><div class="s">${n(["LOST","CANCEL"])} บรรทัด</div></div>
  </div>`;
}
function lineView(l, i, f, stat){
  const q = Q;
  const dev = f.gear ? [l.manuf, l.model, l.sn && "S/N " + l.sn].filter(v=>v && v!=="-") : f.modelCol ? [l.model].filter(v=>v && v!=="-") : [];
  const cust = l.custId && l.custId !== q.cid ? ` <span class="cid">${esc(l.custId)}</span>` : "";
  const calid = l.rc && l.rc.calid ? ` <span class="badge src-R">${esc(l.rc.calid)}</span>` : "";
  return `<tr class="row${selRows.has(i)?" sel":""}" data-i="${i}">
    ${stat ? `<td><input type="checkbox" data-s="${i}" ${selRows.has(i)?"checked":""} aria-label="เลือกบรรทัด ${i+1}"></td>` : ""}
    <td>${i+1}</td>
    <td class="wrap"><b>${esc(l.desc) || `<span class="lmeta">(ยังไม่ใส่ชื่อ)</span>`}</b>${calid}${cust}${dev.length?`<div class="lmeta">${esc(dev.join(" · "))}</div>`:""}</td>
    ${f.cal ? `<td>${calChips(l)}</td>` : ""}
    <td class="r">${fmtN(l.qty)}</td>
    <td class="r">${fmtM(l.up)}${priceGap(l)}</td>
    <td class="r">${+l.disc ? l.disc + "%" : ""}</td>
    <td class="r"><b>${fmtM(lineTotal(l))}</b></td>
    ${stat ? `<td><span class="badge s-${l.st}">${esc(LST[l.st]||l.st)}</span>${l.lost?`<span class="age">${esc(REASON[l.lost]||l.lost)}</span>`:""}</td>
      <td>${esc(l.po)}${l.poDate?`<span class="age">${fmtD(l.poDate)}</span>`:""}</td>
      <td>${esc(l.rn)}${l.inv?`<div>${esc(l.inv)}<span class="age">${fmtD(l.invDate)}</span></div>`:""}</td>
      <td>${l.st==="SUBMIT" && l.fc ? fmtD(l.fc) : ""}</td>` : ""}
    <td>${edit ? `<div class="ln-acts"><button class="btn sm" data-row="${i}">แก้</button></div>` : `<button class="btn sm ghost" data-ph="${i}" title="ประวัติราคาของรุ่นนี้">ราคาเดิม</button>`}</td></tr>`;
}
function lineEdit(l, i, f){
  const q = Q;
  const locked = l.ln!=null && l.st!=="SUBMIT";
  const dev = f.gear ? `<div class="dev"><input type="text" data-f="manuf" value="${esc(l.manuf)}" placeholder="ยี่ห้อ" aria-label="ยี่ห้อ"><input type="text" data-f="model" value="${esc(l.model)}" placeholder="รุ่น" aria-label="รุ่น"><input type="text" data-f="sn" value="${esc(l.sn)}" placeholder="S/N" aria-label="หมายเลขเครื่อง"></div>`
    : f.modelCol ? `<div class="dev"><input type="text" data-f="model" value="${esc(l.model)}" placeholder="รุ่น" aria-label="รุ่น"></div>` : "";
  const opt = (k, arr) => `<select data-f="${k}" aria-label="${k}">${(arr.includes(l[k])?arr:[l[k]].concat(arr)).map(o=>`<option ${o===l[k]?"selected":""}>${esc(o)}</option>`).join("")}</select>`;
  return `<tr class="editing" data-i="${i}">
    <td>${i+1}</td>
    <td class="wrap"><input type="text" data-f="desc" value="${esc(l.desc)}" placeholder="ชื่อเครื่อง / รายการ" aria-label="รายการ">${dev}
      <div class="dev"><input type="text" data-f="custId" list="cidListG" value="${esc(l.custId||"")}" placeholder="รหัสลูกค้าของบรรทัดนี้ (ว่าง = ${esc(q.cid||"ตามหัวใบ")})" aria-label="รหัสลูกค้าของบรรทัดนี้" style="grid-column:span 3"></div></td>
    ${f.cal ? `<td><div style="display:grid;gap:4px;min-width:150px">${opt("type", LINE_TYPES)}<div class="inline">${opt("anab",["ANAB","Not"])}${opt("tisi",["Not","TISI"])}</div>${opt("cert",["Not","Cert.","Report"])}</div></td>` : ""}
    <td class="r"><input type="number" class="num" data-f="qty" value="${l.qty}" aria-label="จำนวน"></td>
    <td class="r"><input type="number" class="num2" step="0.01" data-f="up" value="${l.up}" aria-label="ราคาต่อหน่วย">${priceGap(l)}<button class="btn sm ghost" data-ph="${i}">ประวัติราคา</button></td>
    <td class="r"><input type="number" class="num" min="0" max="100" data-f="disc" value="${l.disc}" aria-label="ส่วนลด %"></td>
    <td class="r"><b>${fmtM(lineTotal(l))}</b></td>
    <td><div class="ln-acts"><button class="btn sm" data-mv="-1" title="เลื่อนขึ้น" aria-label="เลื่อนขึ้น">↑</button><button class="btn sm" data-mv="1" title="เลื่อนลง" aria-label="เลื่อนลง">↓</button><button class="btn sm danger" data-del ${locked?'disabled title="ได้ PO / รับงาน / ไม่ได้งานแล้ว ลบไม่ได้"':""}>ลบ</button><button class="btn sm" data-row="-1">เสร็จ</button></div></td></tr>`;
}
function itemsHtml(){
  const q = Q, t = totals(q), f = kindFlags(), stat = lineMode();
  const head = `<tr>${stat?`<th><input type="checkbox" id="sAll" aria-label="เลือกทั้งหมด"></th>`:""}<th>#</th><th>รายการ</th>${f.cal?"<th>สอบเทียบ</th>":""}<th class="r">จำนวน</th><th class="r">ราคา/หน่วย</th><th class="r">ส่วนลด</th><th class="r">รวม</th>${stat?"<th>สถานะ</th><th>PO</th><th>RN / Invoice</th><th>คาดว่าได้ PO</th>":""}<th></th></tr>`;
  const body = q.lines.map((l,i)=> edit && i===editRow ? lineEdit(l,i,f) : lineView(l,i,f,stat)).join("")
    || `<tr><td colspan="13" class="empty">ยังไม่มีรายการ${edit ? " · พิมพ์ในช่องค้นหาด้านบน" + (f.cal ? " หรือเพิ่มจาก Recall" : "") : ""}</td></tr>`;
  const selTotal = [...selRows].reduce((s,i)=>s+(Q.lines[i]?lineTotal(Q.lines[i]):0),0);
  const selbar = stat && selRows.size ? `<div class="selbar"><b>เลือก ${selRows.size} บรรทัด · ${fmtM(selTotal)}</b><span class="sp" style="flex:1"></span><span class="lmeta">เปลี่ยนเป็น</span>
    <button class="btn sm primary" data-bulk="PO">ได้ PO</button><button class="btn sm" data-bulk="JOB">รับงาน / เปิด RN</button><button class="btn sm" data-bulk="INV">ออก Invoice</button>
    <button class="btn sm" data-bulk="FC">ตั้งวันคาดว่าได้ PO</button><button class="btn sm" data-bulk="SUBMIT">กลับเป็นรอ PO</button>
    <button class="btn sm danger" data-bulk="LOST">ไม่ได้งาน</button><button class="btn sm danger" data-bulk="CANCEL">ยกเลิก</button></div>` : "";
  const special = edit
    ? `<label class="inline" style="align-items:center;margin:0;font-size:var(--fs);color:var(--text)">ส่วนลดทั้งใบ <input type="number" min="0" step="0.01" id="qSpecial" value="${t.mode==="pct"?t.pct:t.special}" style="width:7rem;text-align:right"><select id="qSpecialMode" style="width:4.6rem"><option value="baht"${t.mode==="pct"?"":" selected"}>บาท</option><option value="pct"${t.mode==="pct"?" selected":""}>%</option></select></label>`
    : `<span>ส่วนลดทั้งใบ ${discText(t)}</span>`;
  return `<div class="shead"><h2>รายการ <small>${q.lines.length} รายการ</small></h2>
      ${edit && f.cal && q.cid ? leftRecallHtml() : ""}
      ${edit ? `${f.cal?`<button class="btn sm vio" data-rc-open>+ จาก Recall</button>`:""}${f.gear?`<button class="btn sm" id="bOnsite">+ On-site</button>`:""}`
        : stat ? `<span class="lmeta">ติ๊กเลือกบรรทัดเพื่ออัปเดตสถานะ</span>` : !q.isNew ? `<button class="btn sm" data-row="0">แก้รายการ</button>` : ""}</div>
    ${edit ? `<div class="addbar"><input type="search" id="kQ" placeholder="เพิ่มรายการ : พิมพ์ชื่อเครื่อง รุ่น หรือยี่ห้อ แล้วกดเพิ่มจากรายการเดิม (มีราคาล่าสุดให้)" aria-label="ค้นหาเพื่อเพิ่มรายการ"><button class="btn" id="bBlank">+ บรรทัดว่าง</button></div><div class="catbox" id="kList"></div>` : ""}
    ${selbar}
    <div style="overflow-x:auto"><table class="it"><thead>${head}</thead><tbody>${body}</tbody></table></div>
    <div class="sfoot"><span>หลังส่วนลดรายการ ${fmtM(t.sub)}</span>${special}<span>ก่อน VAT <b>${fmtM(t.net)}</b></span><span>VAT ${fmtM(t.vat)}</span><span>รวมทั้งสิ้น <b>${fmtM(t.grand)}</b> ${esc(q.curr)}</span></div>`;
}
function bindItems(){
  const s = $("sItems");
  s.addEventListener("change", e=>{
    const sk = e.target.dataset.s;
    if (sk != null) { e.target.checked ? selRows.add(+sk) : selRows.delete(+sk); renderMainKeep(); return; }
    if (e.target.id === "sAll") { selRows = e.target.checked ? new Set(Q.lines.map((_,i)=>i)) : new Set(); renderMainKeep(); return; }
    if (e.target.id === "qSpecial" || e.target.id === "qSpecialMode") { onSpecial(e.target.id); return; }
    const tr = e.target.closest("tr[data-i]"), fk = e.target.dataset.f; if (!tr || !fk) return;
    const l = Q.lines[+tr.dataset.i];
    l[fk] = ["disc","qty","up"].includes(fk) ? (+e.target.value||0) : e.target.value;
    if (fk==="disc") { if (l.disc<0) l.disc=0; if (l.disc>100) l.disc=100; Q.discPerItem=true; }
    if (fk==="custId") l.custId = String(l.custId||"").trim()===Q.cid ? "" : String(l.custId||"").trim();
    if (["disc","qty","up"].includes(fk)) render(); else stashDraft();
  });
  s.addEventListener("click", e=>{
    const b = e.target.closest("[data-row]");
    if (b) { const r = +b.dataset.row; if (!edit) { startEdit({row: Q.lines.length ? r : -1}); return; } readForm(); editRow = r; render(); return; }
    const bulk = e.target.closest("[data-bulk]"); if (bulk) { bulkDlg(bulk.dataset.bulk); return; }
    const tr = e.target.closest("tr[data-i]"); if (!tr) return; const i = +tr.dataset.i;
    if (e.target.closest("[data-del]")) { if (!confirm(`ลบบรรทัด ${i+1}?`)) return; Q.lines.splice(i,1); editRow = -1; if(!Q.lines.some(l=>l.k!=null)) Q.recall=false; render(); return; }
    const mv = e.target.closest("[data-mv]");
    if (mv) { const j=i+(+mv.dataset.mv); if(j<0||j>=Q.lines.length) return; [Q.lines[i],Q.lines[j]]=[Q.lines[j],Q.lines[i]]; editRow = j; render(); return; }
    if (e.target.closest("button,input,select,a,label")) return;
    if (edit && i !== editRow) { editRow = i; render(); }
    else if (lineMode()) { selRows.has(i) ? selRows.delete(i) : selRows.add(i); renderMainKeep(); }
  });
  if (!edit) return;
  fillLists();
  $("bBlank").onclick = ()=>{ Q.lines.push(newItem({})); editRow = Q.lines.length-1; render(); };
  if ($("bOnsite")) $("bOnsite").onclick = ()=>{ Q.lines.push(newItem({desc:"On-site service",up:2000,type:"On-site"})); editRow = Q.lines.length-1; render(); };
  const kl = $("kList"); if (!kl) return;
  let seq = 0, tmr;
  const drawCat = async ()=>{ const my = ++seq, qv = $("kQ").value.trim();
    if (!qv) { kl.innerHTML = ""; return; }
    let r; try { r = await api("catalog?"+new URLSearchParams({q:qv})); } catch(e) { kl.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    if (my !== seq || !$("kList")) return;
    CATX = r;
    kl.innerHTML = r.length ? `<table><thead><tr><th>ชื่อเครื่อง</th><th>ยี่ห้อ</th><th>รุ่น</th><th class="r">ราคาล่าสุด</th><th class="r">ใช้มาแล้ว</th><th></th></tr></thead><tbody>${r.map((c,i)=>`<tr><td>${esc(c.desc)}</td><td>${esc(c.manuf)}</td><td>${esc(c.model)}</td><td class="r">${fmtM(c.price)}</td><td class="r">${fmtN(c.n)}</td><td><button class="btn sm ghost" data-phc="${i}">ประวัติราคา</button> <button class="btn sm primary" data-ins="${i}">เพิ่ม</button></td></tr>`).join("")}</tbody></table>`
      : `<div class="empty">ไม่พบ "${esc(qv)}" ในรายการเดิม · กด "+ บรรทัดว่าง" แล้วพิมพ์เอง</div>`; };
  $("kQ").addEventListener("input", ()=>{ clearTimeout(tmr); tmr=setTimeout(drawCat,250); });
  kl.addEventListener("click", e=>{ const b=e.target.closest("[data-ins]"); if(!b) return; const c=CATX[+b.dataset.ins];
    readForm(); Q.lines.push(newItem({desc:c.desc,manuf:c.manuf,model:c.model,up:c.price,last:c.price})); toast("เพิ่ม "+c.desc); render(); $("kQ") && $("kQ").focus(); });
}
/* วาดใหม่โดยไม่เสียตำแหน่งเลื่อนจอ (ติ๊กเลือกบรรทัด) */
function renderMainKeep(){ const y = window.scrollY; renderMain(); window.scrollTo(0, y); }
function onSpecial(id){
  const input = $("qSpecial"), mode = $("qSpecialMode");
  if (id === "qSpecialMode") {
    if (mode.value==="pct") { const sub = lineSub(Q), baht = docDisc(Q).baht; applySpecial(sub>0 ? r2(baht/sub*100) : 0, "pct"); }
    else applySpecial(docDisc(Q).baht, "baht");
  } else applySpecial(input.value, mode.value);
  render();
}

/* ---------- อัปเดตสถานะหลายบรรทัด ---------- */
function bulkDlg(st){
  const q = Q, idx = [...selRows].sort((a,b)=>a-b), total = idx.reduce((s,i)=>s+lineTotal(q.lines[i]),0);
  const T = {PO:"ได้ PO", JOB:"รับงาน / เปิด RN", INV:"ออก Invoice", FC:"ตั้งวันคาดว่าได้ PO", SUBMIT:"กลับเป็นรอ PO", LOST:"ไม่ได้งาน", CANCEL:"ยกเลิกบรรทัด"};
  const fields = {
    PO: `<div class="w2"><label for="bPo">เลข PO ของลูกค้า *</label><input type="text" id="bPo"></div><div class="w2"><label for="bPoD">วันที่ PO</label><input type="date" id="bPoD" value="${ASOF}"></div>
      <div class="w4"><label for="bPoF">ไฟล์ PO ${q.poFile ? `(มีแล้ว: ${esc(q.poFile)} · เลือกใหม่ถ้าเป็น PO คนละฉบับ)` : "*"}</label><input type="file" id="bPoF" accept="${FILE_ACCEPT}"><div class="lmeta">PDF หรือรูป ไม่เกิน 10 MB</div></div>
      <div class="w2"><label for="bAmt">ยอดตาม PO (ไม่บังคับ ใช้เทียบ ไม่บันทึก)</label><input type="number" step="0.01" id="bAmt"></div><div class="w2" id="bAmtMsg"></div>`,
    JOB: `<div class="w2"><label for="bRn">เลข RN *</label><input type="text" id="bRn"></div>
      <div class="w4"><label for="bAdv">เหตุผลทำงานก่อน PO (เฉพาะบรรทัดที่ยังไม่ได้ PO · ผู้จัดการบันทึก)</label><input type="text" id="bAdv"></div>`,
    INV: `<div class="w2"><label for="bInv">เลข Invoice *</label><input type="text" id="bInv"></div><div class="w2 lmeta" style="align-self:end">วันที่ Invoice = วันนี้ (${esc(fmtD(ASOF))})</div>`,
    FC: `<div class="w2"><label for="bFc">คาดว่าจะได้ PO วันที่ *</label><input type="date" id="bFc" value="${addDays(ASOF,7)}"></div>`,
    SUBMIT: `<div class="w4 lmeta">บรรทัดที่เลือกจะกลับเป็น "รอ PO"</div>`,
    LOST: `<div class="w4"><label for="bLost">เหตุผลที่ไม่ได้งาน *</label><select id="bLost"><option value="">— เลือก —</option>${Object.entries(REASON).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join("")}</select></div>`,
    CANCEL: `<div class="w4 lmeta">บรรทัดที่เลือกจะเป็น "ยกเลิก" ไม่นับในยอด PO และ Invoice</div>`,
  };
  showModal(`<h3>${T[st]} · ${idx.length} บรรทัด (${fmtM(total)})</h3>`, `<div class="mcont"><p class="lmeta" style="margin:0 0 10px">บรรทัด ${idx.map(i=>i+1).join(", ")}</p><div class="form">${fields[st]}</div><div class="err" id="bErr"></div></div>
    <div class="mfoot"><span class="sp"></span><button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="bGo">บันทึก${T[st]}</button></div>`, 640);
  if ($("bAmt")) $("bAmt").oninput = ()=>{ const a = +$("bAmt").value, d = r2(a - total);
    $("bAmtMsg").innerHTML = a && d ? `<div class="hint" style="margin:0">ยอดตาม PO ${d>0?"มากกว่า":"น้อยกว่า"}ยอดที่เลือก ${fmtM(Math.abs(d))} · ตรวจว่าลูกค้าตัดหรือเพิ่มบรรทัดไหน หรือให้ส่วนลด</div>` : a ? `<div class="okmsg">ยอดตรงกับบรรทัดที่เลือก</div>` : ""; };
  $("bGo").onclick = async ()=>{
    const err = m => { $("bErr").textContent = m; };
    const v = id => $(id) ? $(id).value.trim() : "";
    const body = {no:q.no, lines:idx.map(i=>q.lines[i].ln), st: st==="FC" ? "SUBMIT" : st, po:"", poDate:ASOF, fc:"", advanceReason:"", inv:"", invDate:ASOF, rn:"", reason:""};
    if (st==="PO") {
      body.po = v("bPo"); body.poDate = v("bPoD") || ASOF;
      if (!body.po) return err("ใส่เลข PO");
      const pf = $("bPoF").files[0];
      if (!pf && !q.poFile) return err("แนบไฟล์ PO (PDF / รูป)");
      if (pf) { busy(true); try { await upload(q.no, "PO", pf); } catch(e2){ return err(e2.message); } finally { busy(false); } }
    }
    if (st==="JOB") { body.rn = v("bRn"); body.advanceReason = v("bAdv"); if (!body.rn) return err("ใส่เลข RN"); }
    if (st==="INV") { body.inv = v("bInv"); if (!body.inv) return err("ใส่เลข Invoice"); }
    if (st==="FC") { body.fc = v("bFc"); if (!body.fc) return err("ใส่วันที่คาดว่าจะได้ PO"); }
    if (st==="LOST") { body.reason = v("bLost"); if (!body.reason) return err("เลือกเหตุผลที่ไม่ได้งาน"); }
    const r = await call("lines", body); if (!r) return;
    closeModal(); selRows.clear(); await open(q.no); toast(`อัปเดต ${idx.length} บรรทัด → ${T[st]}`);
  };
}

/* ---------- ต้นทุนและกำไร ---------- */
function costHtml(){
  const t = totals(Q), c = Q.cost, v = costCalc(c, t.net), g = gpOf(Q);
  const sum = g.pct == null ? `<span class="lmeta">ยังไม่กรอกต้นทุน</span>` : `<span class="lmeta">ต้นทุน ${fmtM(g.cost)} · GP <b style="color:var(${g.pct>=GP_TARGET?"--success":"--danger"})">${g.pct.toFixed(1)}%</b></span>`;
  const head = `<div class="shead"><h2>ต้นทุนและกำไร</h2>${sum}<button class="btn sm" data-fold="cost">${fold.cost ? "ซ่อน ▴" : "แสดงรายละเอียด ▾"}</button></div>`;
  if (!fold.cost) return head;
  const dis = edit ? "" : "disabled";
  const num = k => `<input type="number" step="0.01" data-c="${k}" value="${c[k]||0}" ${dis} aria-label="${k}">`;
  const txt = k => `<input type="text" data-c="${k}" value="${esc(c[k]||"")}" ${dis} aria-label="${k}">`;
  const kv = (lab,a,u,b,res) => `<div class="kv"><label>${lab}</label>${num(a)}<span class="lmeta">${u}</span>${num(b)}<span class="eq">=</span><input type="text" value="${fmtM(res)}" disabled aria-label="${lab} รวม"></div>`;
  const kind = quoteKind(Q.fee);
  const filled = keys => keys.some(k => +c[k] || (typeof c[k]==="string" && String(c[k]).trim()));
  const showCal = kind==="cal" || kind==="repair" || kind==="repairCal" || kind==="saleCal" || filled(["eng","engN","lead","leadN","oil","km","transC","transN","hotelC","hotelN","com","others","sub"]) || c.onDate || c.area || c.trans || c.hotel || c.remark;
  const showProd = kind==="product" || kind==="rental" || kind==="repair" || kind==="repairCal" || kind==="saleCal" || kind==="train" || filled(["pCost","pCom","pTax","pOthers"]) || c.pRemark;
  const calTitle = kind==="repair" || kind==="repairCal" ? "ต้นทุนแรงงาน / ออกหน้างาน" : "ต้นทุนงานสอบเทียบ";
  const prodTitle = kind==="train" ? "ต้นทุนอบรม" : kind==="repair" || kind==="repairCal" ? "ต้นทุนอะไหล่" : "ต้นทุนสินค้า";
  return head + `<div class="sbody">
    ${g.pct != null && g.pct < GP_TARGET ? `<div class="hint danger">GP ต่ำกว่าเป้า ${GP_TARGET}% ต้องขออนุมัติก่อนส่งลูกค้า</div>` : ""}
    <div class="costs">${showCal?`<div><h4 style="margin-top:0">${calTitle}</h4>
      <div class="form" style="margin-bottom:8px"><div class="w2"><label>วันออกหน้างาน</label><input type="date" data-c="onDate" value="${c.onDate||""}" ${dis}></div><div class="w2"><label>พื้นที่</label>${txt("area")}</div></div>
      ${kv("ค่าช่าง","eng","/วัน × คน","engN",v.eng)}${kv("ค่าหัวหน้างาน","lead","/วัน × คน","leadN",v.lead)}${kv("น้ำมัน","oil","/กม. × กม.","km",v.oil)}
      <div class="form" style="margin:6px 0"><div class="w4"><label>การเดินทาง</label>${txt("trans")}</div></div>${kv("ค่าเดินทาง","transC","/เที่ยว × เที่ยว","transN",v.trans)}
      <div class="form" style="margin:6px 0"><div class="w4"><label>ที่พัก</label>${txt("hotel")}</div></div>${kv("ค่าที่พัก","hotelC","/คืน × ห้อง","hotelN",v.hotel)}
      <div class="form"><div><label>คอมมิชชั่น %</label>${num("com")}</div><div><label>จ้างภายนอก</label>${num("sub")}</div><div><label>อื่น ๆ</label>${num("others")}</div><div><label>รวมต้นทุน</label><input type="text" value="${fmtM(v.cal)}" disabled></div>
      <div class="w4"><label>หมายเหตุ</label><textarea data-c="remark" ${dis}>${esc(c.remark)}</textarea></div></div></div>`:""}
    ${showProd?`<div><h4 style="margin-top:0">${prodTitle}</h4><div class="form">
      <div class="w2"><label>ต้นทุน</label>${num("pCost")}</div><div class="w2"><label>คอมมิชชั่น %</label>${num("pCom")}</div>
      <div class="w2"><label>ภาษี / VAT</label>${num("pTax")}</div><div class="w2"><label>อื่น ๆ</label>${num("pOthers")}</div>
      <div class="w2"><label>รวมต้นทุน</label><input type="text" value="${fmtM(v.prod)}" disabled></div>
      <div class="w4"><label>หมายเหตุ</label><textarea data-c="pRemark" ${dis}>${esc(c.pRemark)}</textarea></div></div></div>`:""}</div>
    <div class="note">คอมมิชชั่น % คิดจากยอดก่อน VAT และรวมในต้นทุน · ${edit ? "แก้ตัวเลขแล้วกดที่อื่นเพื่อคำนวณใหม่" : `<button class="btn sm" data-edit-cost>แก้ต้นทุน</button>`}</div></div>`;
}
function bindCost(){
  const s = $("sCost");
  s.addEventListener("click", e=>{
    if (e.target.closest('[data-fold="cost"]')) { readForm(); fold.cost = !fold.cost; render(); }
    else if (e.target.closest("[data-edit-cost]")) startEdit({fold:"cost"});
  });
  s.addEventListener("change", e=>{ if(!edit || !e.target.dataset.c) return;
    setTimeout(()=>{ const fk=document.activeElement&&document.activeElement.dataset?document.activeElement.dataset.c:null; readForm(); render();
      if(fk){ const el=document.querySelector(`#sCost [data-c="${fk}"]`); if(el) el.focus(); } }, 0); });
}

/* ---------- ข้อความบนใบ ---------- */
function notesHtml(){
  const q = Q, lines = s => String(s||"").split("\n").filter(x=>x.trim()).length;
  const sum = `หมายเหตุท้ายใบ ${lines(q.remark) ? lines(q.remark) + " บรรทัด" : "ว่าง"} · หมายเหตุในรายการ ${lines(q.noteItem) ? lines(q.noteItem) + " บรรทัด" : "ว่าง"}`;
  const head = `<div class="shead"><h2>ข้อความบนใบ</h2><span class="lmeta">${sum}</span><button class="btn sm" data-fold="notes">${fold.notes ? "ซ่อน ▴" : "แสดง ▾"}</button></div>`;
  if (!fold.notes) return head;
  const dis = edit ? "" : "disabled";
  return head + `<div class="sbody form">
    <div class="w2"><label for="cRemark">หมายเหตุท้ายใบ (Remark)</label><textarea id="cRemark" ${dis}>${esc(q.remark)}</textarea></div>
    <div class="w2"><label for="cNote">หมายเหตุในรายการ (Note)</label><textarea id="cNote" ${dis}>${esc(q.noteItem)}</textarea>
      ${edit ? `<select id="cNoteT" style="margin-top:6px" aria-label="ข้อความสำเร็จรูป"><option value="">— เพิ่มข้อความสำเร็จรูป —</option>${Object.keys(NOTES).map(k=>`<option>${esc(k)}</option>`).join("")}</select>` : ""}</div>
    ${edit ? "" : `<div class="acts"><button class="btn sm" data-edit-notes>แก้ข้อความ</button></div>`}</div>`;
}
function bindNotes(){
  const s = $("sNotes");
  s.addEventListener("click", e=>{
    if (e.target.closest('[data-fold="notes"]')) { readForm(); fold.notes = !fold.notes; render(); }
    else if (e.target.closest("[data-edit-notes]")) startEdit({fold:"notes"});
  });
  if ($("cNoteT")) $("cNoteT").onchange = e=>{ if(e.target.value){ const t=$("cNote"); t.value = (t.value?t.value+"\n":"")+NOTES[e.target.value]; e.target.value=""; readForm(); stashDraft(); } };
}

/* ---------- แถบขวา ---------- */
function renderSide(){
  const q = Q, st = qStatus(q), t = totals(q), g = gpOf(q), saved = !q.isNew && q.no;
  const showChecks = st === "DRAFT" || (st === "SUBMIT" && q.unsentRev) || edit;
  const ck = showChecks ? `<div class="sect sbody"><div class="side-h"><h2>ก่อนส่งให้ลูกค้า</h2></div>
    <ul class="checks">${checks(q).map(([c,h])=>`<li class="${c}">${h}</li>`).join("")}</ul></div>` : "";
  const gp = g.pct == null
    ? `<div class="lmeta" style="margin-top:8px">ยังไม่กรอกต้นทุน · <a href="#" data-gocost>กรอกต้นทุน</a> เพื่อดูกำไร</div>`
    : `<div style="margin-top:10px"><div class="sumrow" style="font-size:var(--fs-sm)"><span>กำไรขั้นต้น ${fmtM(g.gp)}</span><b style="color:var(${g.pct>=GP_TARGET?"--success":"--danger"})">${g.pct.toFixed(1)}%</b></div>
        <div class="meter wide" style="--k:var(${g.pct>=GP_TARGET?"--success":"--danger"})"><i style="width:${Math.max(0,Math.min(100,g.pct*2))}%"></i><b style="left:${GP_TARGET*2}%"></b></div>
        <div class="lmeta">เส้นดำ = เป้า ${GP_TARGET}% · ต่ำกว่าเป้าต้องขออนุมัติ</div></div>`;
  const sum = `<div class="sect sbody"><div class="side-h"><h2>สรุปยอด</h2></div>
    <div class="sumrow"><span>หลังส่วนลดรายการ</span><span>${fmtM(t.sub)}</span></div>
    <div class="sumrow"><span>ส่วนลดทั้งใบ</span><span>${discText(t)}</span></div>
    <div class="sumrow"><span>ก่อน VAT</span><b>${fmtM(t.net)}</b></div>
    <div class="sumrow"><span>VAT ${PCal.form().vat}%</span><span>${fmtM(t.vat)}</span></div>
    <div class="sumrow big"><span>รวมทั้งสิ้น</span><span>${fmtM(t.grand)} <small class="lmeta">${esc(q.curr)}</small></span></div>${gp}</div>`;
  const fileRow = (kind, label, name, hint) => `<div class="filerow"><span>${name && saved ? `<a href="${fileHref(kind)}" target="_blank">${esc(name)}</a>` : `<span class="lmeta">${esc(label)} ${hint}</span>`}</span>
    ${saved ? `<label class="btn sm">${name ? "เปลี่ยน" : "แนบ"}<input type="file" data-up="${kind}" accept="${FILE_ACCEPT}" hidden></label>` : ""}</div>`;
  const files = `<div class="sect sbody"><div class="side-h"><h2>ไฟล์แนบ</h2></div>
    <div class="lmeta">คำขอลูกค้า</div>${fileRow("CN", "คำขอลูกค้า", q.cnFile, "ยังไม่มี")}
    <div class="lmeta" style="margin-top:6px">PO ลูกค้า</div>${fileRow("PO", "PO", q.poFile, "ยังไม่มี · แนบตอนบันทึกได้ PO ก็ได้")}
    ${saved ? "" : `<div class="lmeta">บันทึกใบก่อน แล้วจึงแนบไฟล์</div>`}</div>`;
  $("side").innerHTML = ck + sum + files + historyCard();
  bindSide();
}
/* ติดตาม 7/14/30 วันหลังส่ง */
function followDue(q){
  const st = qStatus(q), age = (st==="SUBMIT"||st==="PARTIAL") && q.date ? days(q.date, ASOF) : null;
  if (age == null) return null;
  const lv = [7,14,30].filter(d=>age>=d).pop()||0, last = q.logs[q.logs.length-1];
  const due = lv && (!last || last.date < addDays(q.date,lv)) || (last && last.next && last.next<=ASOF);
  return { age, due, next: last && last.next };
}
function historyItems(q){
  const a = q.logs.map(x=>({d:x.date, h:`<span class="d">${esc(fmtD(x.date))} · ${esc(CHANNEL[x.ch]||x.ch)}${x.by?" · "+esc(x.by):""}</span><br><b>${esc(resText(x.res))}</b>${x.who?" · "+esc(x.who):""}${x.note?`<br>${esc(x.note)}`:""}${x.next?`<br><span class="d">นัดครั้งถัดไป ${esc(fmtD(x.next))}</span>`:""}`}));
  const b = q.hist.map(h=>({d:h.d, h:`<span class="d">${esc(fmtD(h.d))}${h.by?" · "+esc(h.by):""}</span><br>${esc(h.t)}`}));
  return a.concat(b).sort((x,y)=>String(y.d).localeCompare(String(x.d)));
}
function historyCard(){
  const q = Q, saved = !q.isNew && q.no;
  if (!saved) return "";
  const fu = followDue(q), items = historyItems(q);
  return `<div class="sect sbody"><div class="side-h"><h2>ติดต่อและประวัติ</h2></div>
    ${fu ? `<div class="hint${fu.due ? " danger" : " info"}">${fu.due ? "<b>ต้องติดตามวันนี้</b> · " : ""}ส่งมาแล้ว ${fu.age} วัน (เตือนที่ 7 / 14 / 30 วัน)${fu.next ? " · นัดไว้ " + esc(fmtD(fu.next)) : ""}</div>` : ""}
    <div class="inline" style="flex-wrap:wrap;margin-bottom:8px">${fu ? `<button class="btn sm primary" data-fu>+ บันทึกการติดตาม PO</button>` : ""}${q.cid ? `<button class="btn sm" data-act-log>+ บันทึกการติดต่อลูกค้า</button>` : ""}</div>
    ${items.length ? `<ul class="tl">${items.slice(0,5).map(x=>`<li>${x.h}</li>`).join("")}</ul>` : `<div class="lmeta">ยังไม่มีประวัติ</div>`}
    ${items.length > 5 || (q.revs||[]).length ? `<button class="btn sm ghost" data-allhist>ดูทั้งหมด${items.length > 5 ? " " + items.length + " รายการ" : ""}${(q.revs||[]).length ? " · Revision ก่อนหน้า " + q.revs.length + " ฉบับ" : ""}</button>` : ""}</div>`;
}
function bindSide(){
  const s = $("side");
  s.onclick = e=>{
    if (e.target.closest("[data-gocost]")) { e.preventDefault(); readForm(); fold.cost = true; render(); $("sCost").scrollIntoView({behavior:"smooth"}); }
    else if (e.target.closest("[data-fu]")) fuDlg();
    else if (e.target.closest("[data-act-log]")) { if (window.ActivityLog) ActivityLog.open(Q.cid, { qn: Q.no }); }
    else if (e.target.closest("[data-allhist]")) histDlg();
  };
  s.onchange = async e=>{ const k = e.target.dataset.up; if (!k) return;
    const f = e.target.files[0]; if (!f) return;
    busy(true);
    try { const r = await upload(Q.no, k, f); Q[k==="PO"?"poFile":"cnFile"] = r.name; toast("แนบไฟล์ " + r.name + " แล้ว"); renderSide(); }
    catch(err){ toast(err.message); e.target.value = ""; }
    finally { busy(false); }
  };
}
function fuDlg(){
  showModal(`<h3>บันทึกการติดตาม PO · ${esc(Q.no)}</h3>`, `<div class="mcont"><div class="form">
    <div><label for="lD">วันที่ติดต่อ *</label><input type="date" id="lD" value="${ASOF}"></div>
    <div><label for="lCh">ช่องทาง</label><select id="lCh">${Object.entries(CHANNEL).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></div>
    <div class="w2"><label for="lRes">ผล</label><select id="lRes">${Object.entries(FRESULT).filter(([k])=>k!=="PO_RECEIVED"&&k!=="LOST").map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></div>
    <div class="w2"><label for="lWho">ผู้ติดต่อฝั่งลูกค้า</label><input type="text" id="lWho" value="${esc(Q.contact)}"></div>
    <div class="w2"><label for="lNext">นัดครั้งถัดไป</label><input type="date" id="lNext" value="${addDays(ASOF,7)}"></div>
    <div class="w4"><label for="lNote">บันทึก</label><input type="text" id="lNote"></div></div>
    <p class="note">ได้ PO หรือไม่ได้งาน ให้ติ๊กบรรทัดในส่วนรายการแล้วกดปุ่มสถานะ เพื่อให้สถานะรายบรรทัดถูกต้อง</p></div>
    <div class="mfoot"><span class="sp"></span><button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="lGo">บันทึก</button></div>`, 640);
  $("lGo").onclick = async ()=>{ if(!$("lD").value){ toast("กรุณาใส่วันที่"); return; }
    const r = await call("followup", {no:Q.no, date:$("lD").value, ch:$("lCh").value, res:$("lRes").value, next:$("lNext").value, who:$("lWho").value.trim(), note:$("lNote").value.trim()});
    if (!r) return; closeModal();
    if (edit) { toast("บันทึกการติดตามแล้ว (การแก้ไขอื่นยังไม่ได้บันทึก)"); return; }
    await open(Q.no); toast("บันทึกการติดตามแล้ว"); };
}
function histDlg(){
  const q = Q, items = historyItems(q);
  showModal(`<h3>ประวัติ · ${esc(q.no)}</h3>`, `<div class="mcont"><div class="cols2" style="margin:0">
    <div><h3 style="margin-top:0">ติดต่อและการเปลี่ยนแปลง</h3>${items.length?`<ul class="tl">${items.map(x=>`<li>${x.h}</li>`).join("")}</ul>`:`<div class="empty">ยังไม่มีประวัติ</div>`}</div>
    <div><h3 style="margin-top:0">Revision ก่อนหน้า</h3>${(q.revs||[]).length?(q.revs.slice().reverse().map(r=>`<div style="margin-bottom:10px"><b>Rev. ${r.rev}</b> · ${fmtD(r.d)} · ยอด ${fmtM(r.total)}<table class="sub" style="margin-top:4px"><tbody>${r.lines.map(l=>`<tr><td>${esc(l[0])}</td><td class="r">${l[1]}</td><td class="r">${fmtM(l[2])}</td><td class="r">${l[3]}%</td></tr>`).join("")}</tbody></table></div>`).join("")):'<div class="empty">ยังไม่มี Revision ก่อนหน้า<br>กด "อื่น ๆ › ออก Revision" เมื่อลูกค้าขอแก้ราคา ฉบับเดิมจะถูกเก็บไว้ที่นี่</div>'}</div>
  </div></div><div class="mfoot"><span class="sp"></span><button class="btn" data-close>ปิด</button></div>`);
}

/* ---------- หน้าต่าง ---------- */
function mailDlg(){
  showModal(`<h3>ส่งอีเมล · ${esc(Q.no)}</h3>`, `<div class="mcont"><div class="form">
    <div class="w4"><label for="mTo">ถึง</label><input type="email" id="mTo" value="${esc(Q.email||"")}"></div>
    <div class="w4 chk"><label><input type="checkbox" id="mClock" checked> ใช้วันนี้เป็นวันส่งของรอบติดตาม</label></div>
  </div><p class="note">อีเมลเป็นสรุปรายการในใบ ระบบบันทึกผู้รับและเวลาเมื่อส่งสำเร็จ</p><div class="err" id="mErr"></div></div>
  <div class="mfoot"><span class="sp"></span><button class="btn" data-close>ปิด</button><button class="btn primary" id="mOk">ส่ง</button></div>`, 560);
  $("mOk").onclick = async ()=>{
    const r = await call("send", { no:Q.no, to:$("mTo").value.trim(), startClock:$("mClock").checked });
    if (!r) { $("mErr").textContent = "ส่งไม่ได้"; return; }
    closeModal(); clearDraft(Q.no); toast("ส่งแล้ว และบันทึกผู้รับกับเวลาไว้ในใบ");
  };
}
function showModal(h,b,w){ $("modal").querySelector(".mbox").style.maxWidth = w ? w+"px" : ""; $("mHead").innerHTML=h+`<button class="btn x" data-close>ปิด</button>`; $("mBody").innerHTML=b; $("mBody").onchange=null; $("modal").classList.add("show"); }
function closeModal(){ $("modal").classList.remove("show"); }
$("modal").addEventListener("click", e=>{ if(e.target.id==="modal"||e.target.closest("[data-close]")) closeModal(); });
document.addEventListener("keydown", e=>{ if (e.key==="Escape" && $("modal").classList.contains("show")) closeModal(); });

/* ---------- ประวัติราคาตามรุ่น ---------- */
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
  const yLast = String((+String(ASOF||"").slice(0,4) || new Date().getFullYear()) - 1);
  const yRows = rows.filter(r=>String(r.date||"").slice(0,4)===yLast);
  const yDisc = (() => {
    if (!yRows.length) return { v: "—", s: "ไม่มีใบปี " + yLast };
    const ds = yRows.map(r => +r.disc || 0), lo = Math.min(...ds), hi = Math.max(...ds);
    const docs = yRows.filter(r => (r.docPct != null && +r.docPct > 0) || +r.doc > 0);
    const docTxt = docs.length ? " · ทั้งใบ " + [...new Set(docs.map(r => r.docPct != null ? r.docPct + "%" : fmtM(r.doc)))].slice(0, 3).join(", ") : "";
    return { v: lo === hi ? lo + "%" : lo + "–" + hi + "%", s: yRows.length + " รายการ" + docTxt };
  })();
  const discCell = r => {
    const line = +r.disc ? esc(r.disc) + "%" : "";
    const doc = r.docPct != null && +r.docPct ? "ทั้งใบ " + esc(r.docPct) + "%" : (+r.doc ? "ทั้งใบ " + fmtM(r.doc) : "");
    if (!line && !doc) return "";
    return line + (doc ? `<div class="age">${doc}</div>` : "");
  };
  const canUse = edit && li!=null;
  const cols = canUse ? 10 : 9;
  const tbl = (L, lim) => `<table class="sub"><thead><tr><th>วันที่</th><th>QN</th><th>ลูกค้า</th><th>ยี่ห้อ</th><th>รุ่น</th><th>ชื่อเครื่อง</th><th class="r">ราคาสุทธิ</th><th class="r">ส่วนลด</th><th>ผล</th>${canUse?"<th></th>":""}</tr></thead><tbody>
    ${L.slice(0,lim).map(r=>`<tr><td>${fmtD(r.date)}</td><td>${esc(r.qn)}</td><td>${esc(r.cust)}</td><td>${esc(r.manuf)}</td><td>${esc(r.model)}</td><td>${esc(r.desc)}</td><td class="r"><b>${fmtM(r.price)}</b></td><td class="r">${discCell(r)}</td><td class="res-${r.res}">${RES[r.res]}</td>${canUse?`<td><button class="btn sm" data-use-up="${r.up==null?0:r.up}" data-use-disc="${+r.disc||0}">ใช้ราคานี้</button></td>`:""}</tr>`).join("") || `<tr><td colspan="${cols}" class="empty">ไม่มี</td></tr>`}</tbody></table>${L.length>lim?`<div class="age">แสดง ${lim} จาก ${L.length} รายการ</div>`:""}`;
  const pos = v => mx>mn ? (v-mn)/(mx-mn)*100 : 50;
  showModal(`<h3>ประวัติราคา · ${esc(by)}</h3>`, `<div class="mcont">
   ${rows.length?`<div class="phs"><div><span>ราคาล่าสุด (${fmtD(rows[0].date)})</span><b>${fmtM(rows[0].price)}</b></div><div><span>ต่ำสุด</span><b>${fmtM(mn)}</b></div><div><span>เฉลี่ย</span><b>${fmtM(avg)}</b></div><div><span>สูงสุด</span><b>${fmtM(mx)}</b></div>
     <div><span>เฉลี่ยเฉพาะที่ได้งาน</span><b style="color:var(--ok)">${wavg==null?"-":fmtM(wavg)}</b></div><div><span>ส่วนลดปี ${yLast}</span><b>${esc(yDisc.v)}</b><span>${esc(yDisc.s)}</span></div><div><span>${r12.length?"จำนวนใน 12 เดือน":"จำนวน (ทุกปี)"}</span><b>${base.length}</b></div></div>
    <div class="age">ช่วงราคา ${r12.length?"12 เดือนล่าสุด":"ทั้งหมด"}: จุดเขียว = ได้งาน · จุดแดง = ไม่ได้งาน · เส้นน้ำเงิน = ราคาในบรรทัดนี้ (${fmtM(line.up)})</div>
    <div class="phbar">${base.map(r=>`<i style="left:${pos(r.price)}%;background:${r.res===2?"var(--over)":r.res===1?"var(--warning)":"var(--ok)"};opacity:.6" title="${fmtM(r.price)} ${esc(r.qn)}"></i>`).join("")}<i style="left:${Math.max(0,Math.min(100,pos(line.up)))}%;background:var(--brand);width:4px;top:0;bottom:0"></i></div>
    <h4 style="margin:6px 0">ลูกค้ารายนี้ (${esc(Q.cust)||"-"}) · ${mine.length} ครั้ง</h4>${tbl(mine,20)}
    <h4 style="margin:12px 0 6px">ลูกค้ารายอื่น · ${others.length} ครั้ง</h4>${tbl(others,100)}`
   : `<div class="empty">ยังไม่มีประวัติราคาของรุ่นนี้</div>`}
   <div class="age" style="margin-top:8px">ราคาสุทธิหักส่วนลดรายการแล้ว ส่วนลดทั้งใบของใบนั้นแสดงใต้ % ถ้ามี การ์ดส่วนลดปี ${yLast} สรุปจากใบของปีนั้น · ใช้ราคานี้ใส่ราคาต่อหน่วยและส่วนลดรายการ ไม่คัดลอกส่วนลดทั้งใบ · 500 รายการล่าสุด ไม่รวมรายการที่ยกเลิก</div></div>`);
  $("mBody").querySelectorAll("[data-use-up]").forEach(b=>b.onclick=()=>{
    const row = Q.lines[li];
    row.up = +b.dataset.useUp;
    row.disc = +b.dataset.useDisc || 0;
    closeModal();
    toast("ใช้ราคา "+fmtM(row.up)+(row.disc?" ส่วนลด "+row.disc+"%":""));
    render();
  });
}
document.addEventListener("click", e=>{
  const b = e.target.closest("[data-ph]"); if(b){ e.stopPropagation(); readForm(); priceHistory(Q.lines[+b.dataset.ph], +b.dataset.ph); return; }
  const c = e.target.closest("[data-phc]"); if(c){ const x=CATX[+c.dataset.phc]; priceHistory({model:x.model, desc:x.desc, up:x.price}, null); }
});

window.addEventListener("beforeunload", e=>{ if(edit){ e.preventDefault(); e.returnValue=""; } });

/* ---------- start ---------- */
try { await Promise.all([loadLookups(), PCal.load(), window.authReady]); }
catch(e) { $("docMain").innerHTML = `<div class="empty" style="color:var(--danger)">โหลดข้อมูลไม่ได้: ${esc(e.message)}<br>ตรวจว่า Sales API ทำงานอยู่และเชื่อมต่อฐานได้ (/api/health)</div>`; return; }
$("dbName").textContent = "ฐาน "+DB;
const hashNo = () => new URLSearchParams(location.hash.slice(1)).get("qn");
const h = hashNo();
if (location.hash === "#new") newQuote();
else if (!(h && await open(h))) { if (NUMS.length) await open(NUMS[0]); else newQuote(); }
window.addEventListener("hashchange", ()=>{
  if (location.hash === "#new") { if (!Q || !Q.isNew) newQuote(); return; }
  const n=hashNo(); if(n && (!Q||n!==Q.no) && leaveOk()) open(n);
});
})();
