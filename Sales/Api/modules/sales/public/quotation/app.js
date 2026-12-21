/* Quotation List : อ่าน/บันทึกฐานผ่าน /api/quotation (โค้ดหน้าจอมาจากต้นแบบ Quatation List/Quotation_List.html) */
(async function(){
"use strict";
let ASOF = "", DB = "";
const DAY = 86400000;
const $ = id => document.getElementById(id);
const fmtN = n => (+n||0).toLocaleString("en-US");
const fmtM = n => (+n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fmtD = s => window.fmtDate(s);
const isoLocal = d => d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
const addDays = (s,n) => { const d=new Date(s+"T00:00:00"); d.setDate(d.getDate()+n); return isoLocal(d); };
const daysBetween = (a,b) => Math.round((new Date(b+"T00:00:00")-new Date(a+"T00:00:00"))/DAY);
const esc = s => String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

const ST = {
  DRAFT:{t:"ร่าง (ยังไม่ส่ง)"}, WAIT:{t:"รอ PO"}, PARTIAL:{t:"ได้ PO บางรายการ"}, PO:{t:"ได้ PO แล้ว"},
  JOB:{t:"รับงานแล้ว (มี RN)"}, INV:{t:"ออก Invoice ครบ"}, LOST:{t:"ไม่ได้งาน"}, CANCEL:{t:"ยกเลิก"}
};
const ST_ORDER = ["DRAFT","WAIT","PARTIAL","PO","JOB","INV","LOST","CANCEL"];
const SETTABLE = ["DRAFT","WAIT","PO","JOB","LOST","CANCEL"];   // PARTIAL / INV คำนวณจากสถานะรายบรรทัด (หน้า Quotation Calibration)
const FLOW = ["DRAFT","WAIT","PO","JOB","INV"];
const FLOW_AT = {PARTIAL:"PO"};
const ST_GROUP = {PO:["PO","PARTIAL"], JOB:["JOB","INV"]};      // KPI / ตัวกรองด่วน
const SRC = {R:"จาก Recall", M:"สร้างเอง"};
const CURR = ["THB","USD","EUR","JPY"];
const QTYPE = ["Calibration","Repair","Training","Product","Rental"];
const WAIT_LATE = 14;   // รอ PO เกินกี่วันให้เตือน
const FU_LEVELS = [3,7,14,30];
const VALID_DAYS = 30;   // ใบที่ไม่มี Due Date (ใบเก่าจาก CalLAB) ถือว่ายืนราคา 30 วันนับจากวันส่ง เท่ากับค่าเริ่มต้นของใบใหม่
const EXP_SOON = 7;      // เตือนเมื่อราคาจะหมดอายุภายในกี่วัน   // แจ้งเตือน Sale เมื่อส่ง QN ไปแล้วกี่วันแต่ยังไม่ได้ PO
/* ชุดเดียวกับหน้า Recall */
const CHANNEL = {PHONE:"โทรศัพท์",EMAIL:"อีเมล",LINE:"LINE",VISIT:"เข้าพบ",OTHER:"อื่น ๆ"};
let REASON = {};
const FRESULT = {CONSIDER:"ลูกค้ากำลังพิจารณา",BUDGET_WAIT:"รออนุมัติงบ",PO_SOON:"จะออก PO เร็ว ๆ นี้",REVISE:"ขอแก้ไข / ต่อราคา",NO_ANSWER:"ติดต่อไม่ได้",PO_RECEIVED:"ได้รับ PO",LOST:"ไม่ได้งาน"};
/* แสดงผลเท่านั้น : บันทึกติดตามที่ซิงก์จาก QuotationRemark ของโปรแกรมเดิม (ไม่ใช่ตัวเลือก) */
const resText = r => FRESULT[r] || (r === "CALLAB" ? "บันทึกจากโปรแกรมเดิม" : r);

/* ---------- API (public/shared/api.js ชื่อผู้บันทึกมาจาก session) ---------- */
const api = window.quotationApi;
const busy = on => document.body.classList.toggle("busy", on);
/* แนบไฟล์ (PO / ใบขอลูกค้า) : ส่งตัวไฟล์ไปเก็บที่ server  รับ PDF / PNG / JPG ไม่เกิน 10 MB */
const FILE_ACCEPT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";
const upload = window.quotationUpload;
/* บันทึกแล้วโหลดข้อมูลใหม่ทั้งหมด (ข้อมูลในหน้าจอตรงกับฐานเสมอ) */
async function save(path, body){
  busy(true);
  try { const r = await api(path, body); await reload(); return r; }
  finally { busy(false); }
}

/* ---------- data ---------- */
let CUST = [], CID = [], SALE = [], custByCid = new Map(), IT = [], BASE_Q = [], DRAFTS = 0;
const normM = m => String(m||"").toUpperCase().replace(/[\s\-_.\/()]/g,"");
function loadLookups(L){
  ASOF = L.asof; DB = L.db; SALE = L.sale; REASON = L.reasons; DRAFTS = L.drafts;
  CID = L.cust.map(c=>c[0]); CUST = L.cust.map(c=>c[1]);
  custByCid = new Map(); CID.forEach((c,i)=>{ if(!custByCid.has(c.toUpperCase())) custByCid.set(c.toUpperCase(),i); });
}
function loadData(D){
  BASE_Q = D.q.map(r=>({ no:r[0], cid:r[1], cust:r[2], inq:r[3]||"", sub:r[4]||"", due:r[5]||"", amount:r[6]||0, st:r[7], src:r[8],
    po:r[9], poDate:r[10]||"", order:r[11]||0, rnList:r[12], remark:r[13], orderNo:r[14], lostReason:r[15], contact:r[16], tel:r[17],
    invNo:r[18], invDate:r[19]||"", type:r[20], subject:r[21], curr:(r[22]||"THB").trim(), sale:r[23], legacy:!!r[24], lostNote:r[25],
    review:r[26]||"", below:!!r[27], approved:!!r[28], revStale:!!r[29], unsentRev:!!r[30], hasPo:!!r[31], lock:r[32]||"",
    version:r[33], ct:r[34]||"", opened:r[35]||"", opens:r[36]||0, mailed:r[37]||"", items:[], hist:null }));
  IT = D.it.map((r,i)=>({ i, qi:r[0], calid:r[1], desc:D.desc[r[2]]||"", sn:r[3], cert:r[4], rn:r[5], due:r[6]||"", price:r[7]||0,
    newrn:r[8], model:r[9], manuf:D.manuf[r[10]]||"", cal:r[11]||"", recallId:r[12], lst:r[13], oldqn:r[14]||"" }));
  IT.forEach(x=>{ x.mkey = normM(x.model); BASE_Q[x.qi].items.push(x.i); });
  LOGS = D.logs;
}
let LOGS = [];
async function reload(){
  const [L, D] = await Promise.all([api("lookups"), api("data")]);
  loadLookups(L); loadData(D); rebuild();
  if (typeof render === "function" && started) render();
}
let started = false;

let LOGMAP = new Map();
function buildLogs(){ LOGMAP = new Map(); LOGS.forEach(L=>{ if(!LOGMAP.has(L.no)) LOGMAP.set(L.no,[]); LOGMAP.get(L.no).push(L); });
  LOGMAP.forEach(a=>a.sort((x,y)=>(x.date+x.created).localeCompare(y.date+y.created))); }
const logsOf = no => LOGMAP.get(no)||[];
/* สถานะการติดตาม (กติกาเดียวกับ v_Qt_FollowState) : QN รอ PO ที่ส่งไปแล้วครบ 3 / 7 / 14 / 30 วัน และยังไม่มีการติดต่อหลังครบรอบนั้น
   หรือถึงวันนัดของบันทึกล่าสุดแล้วยังไม่ได้ติดต่อ · การติดต่อ = บันทึกติดตาม + บันทึกการติดต่อลูกค้าที่อ้าง QN (q.ct) */
function followInfo(q){
  if ((q.st!=="WAIT" && q.st!=="PARTIAL") || !q.sub) return null;
  const age = daysBetween(q.sub, ASOF), lv = FU_LEVELS.filter(d=>age>=d).pop()||0;
  const L = logsOf(q.no), last = L[L.length-1], next = last && last.next || "";
  const lastC = [last && last.date, q.ct].filter(Boolean).sort().pop() || "";
  const lvDate = lv ? addDays(q.sub, lv) : null;
  const nextDue = !!next && next <= ASOF && (!lastC || lastC < next);
  const missed = !nextDue && !(next && next > ASOF) && !!lv && (!lastC || lastC < lvDate);
  /* ลูกค้าเปิดดูใบทางพอร์ทัลแล้ว แต่ยังไม่มีการติดต่อตั้งแต่วันที่เปิด */
  const hot = !!q.opened && (!lastC || lastC < q.opened.slice(0,10));
  return { age, lv, last, lastC, next, hot, due: nextDue || missed,
           why: nextDue ? `ถึงวันนัด ${fmtD(next)}` : missed ? `ครบ ${lv} วัน ยังไม่ติดตาม` : "" };
}
let Q = [];
function rebuild(){
  buildLogs();
  Q = BASE_Q;
  Q.forEach(q=>{
    q.year = (q.no.match(/\/(\d\d)$/)||[])[1] || "";
    const its = q.items.map(i=>IT[i]);
    q.nItems = its.length;
    q.newRns = [...new Set(its.map(x=>x.newrn).filter(Boolean))];
    q.reqNo = q.rnList || q.newRns.join(", ");
    q.oldRns = [...new Set(its.map(x=>x.rn).filter(Boolean))];
    q.waitDays = ((q.st==="WAIT"||q.st==="PARTIAL") && q.sub) ? daysBetween(q.sub, ASOF) : null;
    /* วันยืนราคา : นับเฉพาะใบที่ส่งแล้วและยังรอ PO */
    const openQ = q.st==="WAIT" || q.st==="PARTIAL";
    q.validTo = openQ ? (q.due || (q.sub ? addDays(q.sub, VALID_DAYS) : "")) : "";
    q.validEst = !!q.validTo && !q.due;
    q.validLeft = q.validTo ? daysBetween(ASOF, q.validTo) : null;
    q.exp = q.validLeft == null ? "" : q.validLeft < 0 ? "X" : q.validLeft <= EXP_SOON ? "S" : "";
    q.fu = followInfo(q); q.nLogs = logsOf(q.no).length;
    q.remarkShow = (q.st==="LOST" && q.lostReason ? "["+(REASON[q.lostReason]||q.lostReason)+"] " : "") + (q.st==="LOST"&&q.lostNote ? q.lostNote+" · " : "") + (q.remark||"");
    q.search = (q.no+" "+q.po+" "+(q.invNo||"")+" "+q.rnList+" "+its.map(x=>x.calid+" "+x.sn+" "+x.rn+" "+x.cert+" "+x.newrn).join(" ")).toUpperCase();
  });
}
try { await reload(); }
catch(e) { document.querySelector("main").innerHTML = `<div class="panel" style="color:var(--danger)">โหลดข้อมูลไม่ได้: ${esc(e.message)}<br>ตรวจว่า Sales API ทำงานอยู่และเชื่อมต่อฐานได้ (/api/health)</div>`; return; }
await PCal.load();

/* ---------- filters ---------- */
$("asof").textContent = "ข้อมูล ณ วันที่ "+fmtD(ASOF)+" · ฐาน "+DB;
const years = [...new Set(Q.map(q=>q.year))].filter(Boolean).sort().reverse();
$("fYear").innerHTML = `<option value="">ทุกปี</option>` + years.map(y=>`<option value="${y}">20${y}</option>`).join("");
$("fYear").value = years.includes(ASOF.slice(2,4)) ? ASOF.slice(2,4) : "";
$("fSale").insertAdjacentHTML("beforeend", SALE.map(s=>`<option>${esc(s)}</option>`).join(""));
function fillLists(){
  $("cidList").innerHTML = CID.map((c,i)=>`<option value="${esc(c)}">${esc(CUST[i])}</option>`).join("");
  $("custList").innerHTML = [...new Set(CUST)].sort().map(c=>`<option value="${esc(c)}">`).join("");
}
fillLists();
$("fType").insertAdjacentHTML("beforeend", QTYPE.map(t=>`<option>${t}</option>`).join(""));
/* ผู้ใช้งาน : มาจากการเข้าระบบ (shared/auth.js)  Sale เห็นเฉพาะ QN ของตัวเอง / ผู้จัดการ บัญชี เห็นทั้งหมด */
const AU = await window.authReady;
const ME = AU.canSeeAll || !AU.saleName ? {n:"ทุกคน", sale:""} : {n:AU.saleName, sale:AU.saleName};
/* ผู้จัดการฝ่ายขาย / GM / MD : ย้อนสถานะ เปิดใบที่ปิดแล้ว และแก้บันทึกการติดตามของคนอื่น */
const MGR = AU.can("SALES_MGR","GM","MD");
const applyUser = ()=>{ $("fSale").value = ME.sale; $("fSale").disabled = !!ME.sale; };
applyUser();
const ST_DEFAULT = new Set(["DRAFT","WAIT","PARTIAL","PO","JOB","INV"]);
$("fStatus").innerHTML = ST_ORDER.map(s=>`<label><input type="checkbox" value="${s}" ${ST_DEFAULT.has(s)?"checked":""}> <span class="badge s-${s}">${ST[s].t}</span></label>`).join("");

let extra = null;   // quick filter function
const QUICK = [
  ["รอ PO ทั้งหมด", ()=>{ setSt(["WAIT","PARTIAL"]); $("fYear").value=""; }],
  ["⏰ ต้องติดตามวันนี้", ()=>{ setSt(["WAIT","PARTIAL"]); $("fYear").value=""; extra=q=>q.fu&&q.fu.due; }],
  ["ลูกค้าเปิดดูแล้ว ยังไม่ติดต่อ", ()=>{ setSt(["WAIT","PARTIAL"]); $("fYear").value=""; extra=q=>q.fu&&q.fu.hot; }],
  [`รอ PO เกิน ${WAIT_LATE} วัน`, ()=>{ setSt(["WAIT","PARTIAL"]); $("fYear").value=""; extra=q=>q.waitDays>WAIT_LATE; }],
  ["ได้ PO แต่ยังไม่รับเครื่อง", ()=>{ setSt(["PO","PARTIAL"]); $("fYear").value=""; }],
  [`ราคาใกล้หมดอายุ (${EXP_SOON} วัน)`, ()=>{ setSt(["WAIT","PARTIAL"]); $("fYear").value=""; extra=q=>q.exp==="S"; }],
  ["ราคาหมดอายุ ยังไม่ได้ PO", ()=>{ setSt(["WAIT","PARTIAL"]); $("fYear").value=""; extra=q=>q.exp==="X"; }],
  ["ร่างที่ยังไม่ส่ง", ()=>{ setSt(["DRAFT"]); $("fYear").value=""; }],
  ["ออกจาก Recall", ()=>{ $("fSrc").value="R"; $("fYear").value=""; setSt(ST_ORDER); }],
  ["ล้างตัวกรอง", ()=>{ ["fFind","fCid","fCust","fQn","fPo","fText","fModel","fManuf","fFrom","fTo","fInv"].forEach(id=>$(id).value=""); $("fType").value=""; $("fSale").value=""; $("fSrc").value=""; $("fYear").value=years.includes(ASOF.slice(2,4))?ASOF.slice(2,4):""; applyUser(); setSt([...ST_DEFAULT]); }],
];
function setSt(arr){ document.querySelectorAll("#fStatus input").forEach(c=>c.checked=arr.includes(c.value)); }
$("quick").innerHTML = QUICK.map((q,i)=>`<button class="btn" data-q="${i}">${q[0]}</button>`).join("");
$("quick").addEventListener("click", e=>{ const b=e.target.closest("[data-q]"); if(!b) return; extra=null; QUICK[+b.dataset.q][1](); page=1; render(); });

function filtered(ignoreStatus){
  const find = $("fFind").value.trim().toUpperCase();
  const cids = $("fCid").value.split(/[,\s]+/).map(s=>s.trim().toUpperCase()).filter(Boolean);
  const cust = $("fCust").value.trim().toLowerCase();
  const yr = $("fYear").value, qn = $("fQn").value.trim().toUpperCase(), po = $("fPo").value.trim().toUpperCase();
  const txt = $("fText").value.trim().toUpperCase(), sale = $("fSale").value, src = $("fSrc").value;
  const mdl = normM($("fModel").value), mfr = $("fManuf").value.trim().toUpperCase();
  const from = $("fFrom").value, to = $("fTo").value, typ = $("fType").value, inv = $("fInv").value;
  const sts = new Set([...document.querySelectorAll("#fStatus input:checked")].map(c=>c.value));
  return Q.filter(q=>{
    if (find && !(q.search.includes(find) || q.cust.toUpperCase().includes(find) || q.cid.toUpperCase().includes(find))) return false;
    if (cids.length && !cids.some(c=>q.cid.toUpperCase().includes(c))) return false;
    if (cust && !q.cust.toLowerCase().includes(cust)) return false;
    if (yr && !inv && q.year!==yr) return false;
    if (qn && !q.no.toUpperCase().includes(qn)) return false;
    if (po && !(q.po||"").toUpperCase().includes(po)) return false;
    if (txt && !q.search.includes(txt)) return false;
    if ((mdl || mfr) && !q.items.some(i=>{ const x=IT[i]; return (!mdl || x.mkey.includes(mdl)) && (!mfr || x.manuf.toUpperCase().includes(mfr)); })) return false;
    /* ขอบเขต Sale กรองที่ /api/quotation/data แล้ว · ตัวกรอง Sale ใช้เมื่อผู้จัดการเลือกดูคนใดคนหนึ่ง */
    if (sale && !sameSale(q.sale, sale)) return false;
    if (src && q.src!==src) return false;
    if (typ && q.type!==typ) return false;
    if (inv && !(q.invDate||"").startsWith(inv)) return false;
    if (from && (!q.sub || q.sub<from)) return false;
    if (to && (!q.sub || q.sub>to)) return false;
    if (!ignoreStatus && !sts.has(q.st)) return false;
    if (extra && !extra(q)) return false;
    return true;
  });
}

/* ---------- grid ---------- */
const COLS = [
  ["no","เลขที่",q=>`<b>${esc(q.no)}</b>`, q=>q.year+q.no],
  ["src","ที่มา",q=>`<span class="badge src-${q.src}">${SRC[q.src]}</span>`],
  ["st","สถานะ",q=>`<span class="badge s-${q.st}">${ST[q.st].t}</span>`+waitAge(q)+blockMark(q), q=>ST_ORDER.indexOf(q.st)],
  ["fu","ติดตาม",q=>fuBadge(q), q=>q.fu?(q.fu.due?2:1)*1000+q.fu.age:-1],
  ["cid","รหัสลูกค้า",q=>`<span class="cid">${esc(q.cid)}</span>`],
  ["cust","ชื่อลูกค้า",q=>esc(q.cust),null,"cn"],
  ["type","ประเภท",q=>esc(q.type)],
  ["sub","วันที่ส่ง",q=>fmtD(q.sub)],
  ["validTo","ยืนราคาถึง",q=>validCell(q), q=>q.validTo||""],
  ["reqNo","Request No. (RN)",q=>esc(q.reqNo)||(q.src==="R"?`<span class="age">RN เดิม ${esc(q.oldRns.slice(0,2).join(", "))}${q.oldRns.length>2?" …":""}</span>`:"")],
  ["nItems","เครื่อง",q=>q.nItems?fmtN(q.nItems):"-",null,"r"],
  ["po","เลข PO",q=>esc(q.po)+(q.poDate?`<span class="age">${fmtD(q.poDate)}</span>`:"")],
  ["amount","ยอดเสนอ",q=>fmtM(q.amount)+(q.curr!=="THB"?" "+q.curr:""),null,"r"],
  ["order","ยอดที่ได้ (฿)",q=>q.order?fmtM(q.order):"-",null,"r"],
  ["inv","ใบแจ้งหนี้",q=>q.invNo?esc(q.invNo)+`<span class="age">${fmtD(q.invDate)}</span>`:"", q=>q.invDate||""],
  ["sale","Sale",q=>esc(q.sale)],
  ["remark","Remarks",q=>esc(q.remarkShow),null,"rm"],
];
const saleKey = s => String(s || "").toLowerCase().replace(/[\s.]+/g, "");
function sameSale(a, b){ const y = saleKey(b); return !!y && saleKey(a) === y; }
function sendWhy(q){
  if (q.st !== "DRAFT" && !(q.st === "WAIT" && q.unsentRev)) return "";
  if (!q.cust) return "กรุณาเลือกลูกค้า";
  if (!q.nItems) return "ยังไม่มีรายการในใบ";
  if (!q.sale) return "กรุณาเลือก Control By";
  const cal = !q.type || q.type === "Calibration";
  if (cal && q.review !== "PASS") return "ทบทวนสัญญายังไม่ผ่าน";
  if ((+q.amount || 0) >= 500000 && !q.approved) return "ยอดตั้งแต่ 500,000 ยังไม่อนุมัติ";
  if (q.below && !q.approved) return "กำไรต่ำกว่า 30% ยังไม่อนุมัติ";
  if (cal && q.revStale) return "ทบทวนสัญญาหลัง Revision ก่อนส่งฉบับนี้";
  return "";
}
function blockMark(q){
  const why = sendWhy(q); if (!why) return "";
  if (why.indexOf("ทบทวนสัญญา") === 0) return `<a class="age late" href="review.html?no=${encodeURIComponent(q.no)}">${esc(why)}</a>`;
  return `<span class="age late">${esc(why)}</span>`;
}
function validCell(q){
  if (!q.validTo) return "";
  const d = q.validLeft;
  const tag = d < 0 ? `<span class="age late">หมดอายุแล้ว ${-d} วัน</span>` : d <= EXP_SOON ? `<span class="badge t-amber">อีก ${d} วัน</span>` : "";
  const renew = d < 0 && q.st === "WAIT" ? ` <button class="btn sm" data-renew="${esc(q.no)}">ต่ออายุ</button>` : "";
  return fmtD(q.validTo) + tag + renew + (q.validEst ? `<span class="age" title="ใบนี้ไม่มี Due Date : ประมาณจากวันส่ง + ${VALID_DAYS} วัน">ประมาณ</span>` : "");
}
function waitAge(q){
  if (q.waitDays == null) return "";
  if (q.waitDays < 0) return `<span class="age">ยังไม่ถึงวันส่ง</span>`;
  return `<span class="age ${q.waitDays>WAIT_LATE?"late":""}">รอมา ${q.waitDays} วัน</span>`;
}
function openBadge(q){
  if (!q.opened) return "";
  return q.fu && q.fu.hot
    ? ` <span class="badge t-amber" title="ลูกค้าเปิดดู ${q.opens} ครั้ง ยังไม่ได้ติดต่อหลังจากนั้น">ลูกค้าเปิดดู ${fmtD(q.opened.slice(0,10))}</span>`
    : ` <span class="badge t-teal" title="ลูกค้าเปิดดู ${q.opens} ครั้ง">เปิดดูแล้ว</span>`;
}
function fuBadge(q){ return fuBadge0(q) + openBadge(q); }
function fuBadge0(q){
  if (!q.fu) return "";
  if (q.fu.due) return `<span class="fu fu-due" title="แจ้งเตือน Sale">${esc(q.fu.why)}</span> <button class="btn sm" data-fu="${esc(q.no)}">ติดตามแล้ว</button>`;
  if (q.fu.next) return `<span class="fu fu-next">นัด ${fmtD(q.fu.next)}</span>`;
  return q.nLogs ? `<span class="fu fu-ok">ติดตามแล้ว ${q.nLogs} ครั้ง</span>` : `<span class="fu fu-ok">ยังไม่ถึงรอบ</span>`;
}
let sortK="no", sortDesc=true, page=1, PAGE=200, cur=[];
$("ghead").innerHTML = COLS.map(c=>`<th data-k="${c[0]}" class="${c[4]==="r"?"r":""}">${c[1]}</th>`).join("");
$("ghead").addEventListener("click", e=>{ const th=e.target.closest("th"); if(!th) return; const k=th.dataset.k;
  if (sortK===k) sortDesc=!sortDesc; else { sortK=k; sortDesc=["no","sub","amount","order","nItems"].includes(k); } render(); });

function render(){
  cur = filtered(false);
  const col = COLS.find(c=>c[0]===sortK), key = col[3] || (q=>q[sortK]);
  cur.sort((a,b)=>{ let x=key(a), y=key(b); if(x==null) x=""; if(y==null) y="";
    const r = (typeof x==="number"&&typeof y==="number") ? x-y : String(x).localeCompare(String(y));
    return sortDesc ? -r : r; });
  document.querySelectorAll("#ghead th").forEach(th=>{ th.classList.toggle("sorted", th.dataset.k===sortK); th.classList.toggle("desc", sortDesc); });
  const show = cur.slice(0, page*PAGE);
  $("gbody").innerHTML = show.length ? show.map(q=>`<tr data-no="${esc(q.no)}">`+COLS.map(c=>`<td class="${c[4]||""}">${c[2](q)}</td>`).join("")+`</tr>`).join("")
    : `<tr><td colspan="${COLS.length}" class="empty">ไม่พบใบเสนอราคาตามเงื่อนไข</td></tr>`;
  $("moreBtn").style.display = cur.length>show.length ? "" : "none";
  $("moreBtn").textContent = `แสดงเพิ่ม (${fmtN(cur.length-show.length)} รายการ)`;
  $("count").textContent = `${fmtN(cur.length)} ใบ · มูลค่า ${fmtM(cur.reduce((s,q)=>s+q.amount,0))} บาท`;
  renderKpi();
  $("impN").textContent = DRAFTS; $("bImport").disabled = !DRAFTS;
  const ex = expiredNow(); $("expN").textContent = ex.length; $("bExpire").disabled = !ex.length;
}
/* ใบรอ PO (ไม่รวมได้ PO บางรายการ) ที่หมดอายุยืนราคาแล้ว ตามตัวกรองปัจจุบัน */
function expiredNow(){ return filtered(true).filter(q=>q.st==="WAIT" && q.exp==="X"); }
function renderKpi(){
  const base = filtered(true);
  const by = s => base.filter(q=>(ST_GROUP[s]||[s]).includes(q.st));
  const sum = (a,f) => a.reduce((s,q)=>s+(f(q)||0),0);
  const w = by("WAIT"), p = by("PO"), j = by("JOB"), l = by("LOST");
  const sent = base.filter(q=>q.st!=="DRAFT" && q.st!=="CANCEL");
  const won = p.length + j.length, closed = won + l.length;
  const late = w.filter(q=>q.waitDays>WAIT_LATE).length;
  const rc = base.filter(q=>q.src==="R");
  const openW = base.filter(q=>q.st==="WAIT"||q.st==="PARTIAL");
  const expS = openW.filter(q=>q.exp==="S"), expX = openW.filter(q=>q.exp==="X");
  $("kpis").innerHTML = [
    `<div class="kpi" data-k="ALL"><div class="l">ใบเสนอราคาทั้งหมด</div><div class="v">${fmtN(cur.length)}</div><div class="s">ร่าง ${fmtN(cur.filter(q=>q.st==="DRAFT").length)} ใบ</div></div>`,
    `<div class="kpi k-wait" data-k="WAIT"><div class="l">รอ PO</div><div class="v">${fmtN(w.length)}</div><div class="s">${fmtM(sum(w,q=>q.amount))} ฿ · <b style="color:var(--over)">เกิน ${WAIT_LATE} วัน ${late}</b></div></div>`,
    `<div class="kpi k-lost" data-k="FU"><div class="l">⏰ ต้องติดตามวันนี้</div><div class="v">${fmtN(w.filter(q=>q.fu&&q.fu.due).length)}</div><div class="s">ครบ 3 / 7 / 14 / 30 วันหลังส่ง QN</div></div>`,
    `<div class="kpi" style="--k:var(--amber)" data-k="EXPS"><div class="l">ราคาใกล้หมดอายุ (${EXP_SOON} วัน)</div><div class="v">${fmtN(expS.length)}</div><div class="s">${fmtM(sum(expS,q=>q.amount))} ฿ · ยังไม่ได้ PO</div></div>`,
    `<div class="kpi" style="--k:var(--danger)" data-k="EXPX"><div class="l">ราคาหมดอายุแล้ว ยังไม่ได้ PO</div><div class="v">${fmtN(expX.length)}</div><div class="s">${fmtM(sum(expX,q=>q.amount))} ฿ · ออก Revision หรือปิดใบ</div></div>`,
    `<div class="kpi k-po" data-k="PO"><div class="l">ได้ PO แล้ว / บางรายการ (รอรับเครื่อง)</div><div class="v">${fmtN(p.length)}</div><div class="s">${fmtM(sum(p,q=>q.order))} ฿</div></div>`,
    `<div class="kpi k-job" data-k="JOB"><div class="l">รับงานแล้ว / ออก Invoice</div><div class="v">${fmtN(j.length)}</div><div class="s">${fmtM(sum(j,q=>q.order))} ฿</div></div>`,
    `<div class="kpi k-lost" data-k="LOST"><div class="l">ไม่ได้งาน</div><div class="v">${fmtN(l.length)}</div><div class="s">${fmtM(sum(l,q=>q.amount))} ฿</div></div>`,
    `<div class="kpi k-rc" data-k="RC"><div class="l">ออกจาก Recall</div><div class="v">${fmtN(rc.length)}</div><div class="s">${fmtN(sum(rc,q=>q.nItems))} เครื่อง</div></div>`,
    `<div class="kpi k-amt"><div class="l">มูลค่าเสนอ / ได้รับ (฿)</div><div class="v" style="font-size:17px">${fmtM(sum(sent,q=>q.amount))}</div><div class="s">ได้รับ ${fmtM(sum(base,q=>q.order))} · อัตราได้งาน ${closed?Math.round(won*100/closed):0}%</div></div>`,
  ].join("");
}
$("kpis").addEventListener("click", e=>{ const k=e.target.closest("[data-k]"); if(!k) return; extra=null;
  const v=k.dataset.k; if(v==="FU"){ setSt(["WAIT","PARTIAL"]); $("fYear").value=""; extra=q=>q.fu&&q.fu.due; }
  else if(v==="EXPS"||v==="EXPX"){ const c=v==="EXPS"?"S":"X"; setSt(["WAIT","PARTIAL"]); $("fYear").value=""; extra=q=>q.exp===c; } else if(v==="ALL") setSt(ST_ORDER); else if(v==="RC"){ $("fSrc").value="R"; setSt(ST_ORDER); } else setSt(ST_GROUP[v]||[v]); page=1; render(); });
["fFind","fCid","fCust","fQn","fPo","fText","fModel","fManuf"].forEach(id=>$(id).addEventListener("input", debounce(()=>{page=1;render();},250)));
["fYear","fSale","fSrc","fFrom","fTo","fType","fInv"].forEach(id=>$(id).addEventListener("change", ()=>{page=1;render();}));
$("fStatus").addEventListener("change", ()=>{page=1;render();});
$("moreBtn").onclick = ()=>{ page++; render(); };
$("gbody").addEventListener("click", e=>{
  if (e.target.closest("a")) return;
  const fu = e.target.closest("[data-fu]"); if (fu) { e.stopPropagation(); followNow(fu.dataset.fu); return; }
  const rn = e.target.closest("[data-renew]"); if (rn) { e.stopPropagation(); renewNow(rn.dataset.renew); return; }
  const tr=e.target.closest("tr[data-no]"); if(tr) openQ(tr.dataset.no);
});
function debounce(f,ms){ let t; return ()=>{ clearTimeout(t); t=setTimeout(f,ms); }; }

/* ---------- modal helpers ---------- */
function showModal(head, body){ $("mHead").innerHTML = head + `<button class="btn x" data-close>ปิด</button>`; $("mBody").innerHTML = body; $("modal").classList.add("show"); }
function closeModal(){ $("modal").classList.remove("show"); }
$("modal").addEventListener("click", e=>{ if(e.target.id==="modal" || e.target.closest("[data-close]")) closeModal(); });
document.addEventListener("keydown", e=>{ if(e.key==="Escape") closeModal(); });
function alertBox(msg){ showModal(`<h3>แจ้งเตือน</h3>`, `<div class="mcont">${esc(msg)}</div>`); }
function followNow(no){
  const q = findQ(no); if (!q) return;
  showModal(`<h3>ติดตามแล้ว · ${esc(q.no)}</h3>`, `<div class="mcont"><div class="form">
    <div><label>วันที่ติดต่อ</label><input type="date" id="fuDate" value="${ASOF}"></div>
    <div><label>ช่องทาง</label><select id="fuCh">${Object.entries(CHANNEL).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></div>
    <div><label>ผล</label><select id="fuRes">${Object.entries(FRESULT).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></div>
    <div><label>นัดครั้งถัดไป</label><input type="date" id="fuNext" value="${addDays(ASOF,7)}"></div>
    <div class="w2"><label>ผู้ติดต่อฝั่งลูกค้า</label><input type="text" id="fuWho"></div>
    <div class="w2"><label>บันทึก</label><input type="text" id="fuNote"></div>
  </div><div class="err" id="fuErr"></div></div>
  <div class="mfoot"><button class="btn" data-close>ปิด</button><button class="btn primary" id="fuOk">บันทึก</button></div>`);
  $("fuOk").onclick = async ()=>{
    try {
      await save("followup", { no:q.no, date:$("fuDate").value, ch:$("fuCh").value, res:$("fuRes").value, next:$("fuNext").value, who:$("fuWho").value.trim(), note:$("fuNote").value.trim() });
      closeModal();
    } catch (e) { $("fuErr").textContent = e.message; }
  };
}
async function renewNow(no){
  const q = findQ(no); if (!q) return;
  showModal(`<h3>ต่ออายุ ${esc(q.no)}</h3>`, `<div class="mcont"><p>เก็บฉบับเดิมเป็น revision แล้วเลื่อนวันยืนราคาอีก ${VALID_DAYS} วัน ใบนี้ยังไม่ถูกปิดเป็นไม่ได้งาน</p><div class="err" id="rnErr"></div></div>
    <div class="mfoot"><button class="btn" data-close>ปิด</button><button class="btn primary" id="rnOk">ต่ออายุ</button></div>`);
  $("rnOk").onclick = async ()=>{
    try { await save("renew", { no:q.no }); closeModal(); openQ(q.no); }
    catch (e) { $("rnErr").textContent = e.message; }
  };
}
function mailDlg(q){
  showModal(`<h3>ส่งอีเมล · ${esc(q.no)}</h3>`, `<div class="mcont"><div class="form">
    <div class="w2"><label>ถึง</label><input type="email" id="mTo" placeholder="customer@example.com"></div>
    <div class="w2"><label><input type="checkbox" id="mClock" checked> ใช้วันนี้เป็นวันส่งของรอบติดตาม</label></div>
  </div><p class="note">อีเมลมีสรุปรายการและลิงก์ให้ลูกค้าเปิดดู อนุมัติ หรือแนบ PO ทางพอร์ทัล (ลิงก์ใช้ได้ 14 วัน) · ระบบบันทึกผู้รับ เวลา และเมื่อลูกค้าเปิดดูใบจากลิงก์</p><div class="err" id="mErr"></div></div>
  <div class="mfoot"><button class="btn" data-close>ปิด</button><button class="btn primary" id="mOk">ส่ง</button></div>`);
  $("mOk").onclick = async ()=>{
    try {
      await api("send", { no:q.no, to:$("mTo").value.trim(), startClock:$("mClock").checked });
      closeModal(); await reload(); alertBox("ส่งแล้ว และบันทึกผู้รับกับเวลาไว้ในใบ");
    } catch (e) { $("mErr").textContent = e.message; }
  };
}

/* ---------- detail / edit ---------- */
let NEWQ = null;                     // ใบใหม่ที่ยังไม่บันทึก (ได้เลขจากฐานตอน Save)
const findQ = no => no ? Q.find(q=>q.no===no) : NEWQ;
let editing = null, tab = "info";

function flowHtml(st){
  if (st==="LOST"||st==="CANCEL") return `<div class="flow">${FLOW.map(s=>`<span>${ST[s].t}</span>`).join("")}<span class="bad">${ST[st].t}</span></div>`;
  const k = FLOW.indexOf(FLOW_AT[st]||st);
  return `<div class="flow">${FLOW.map((s,i)=>`<span class="${i<k?"done":i===k?"cur":""}">${ST[s].t}${s===FLOW_AT[st]?" (บางรายการ)":""}</span>`).join("")}</div>`;
}
async function openQ(no, edit){
  const q = findQ(no); if(!q) return;
  editing = edit ? JSON.parse(JSON.stringify(q)) : null;
  tab = "info"; drawQ(q);
  if (q.no && !q.hist) { try { q.hist = await api("hist?no="+encodeURIComponent(q.no)); } catch(e) { q.hist = []; } }
}
function drawQ(q){
  const e = editing, v = e || q, dis = e ? "" : "disabled";
  /* ใบที่ล็อก (ได้ PO ขึ้นไป / ปิดแล้ว / จากโปรแกรมเดิม / ส่งแล้ว) : ลูกค้า ยอด และวันที่ของใบแก้ไม่ได้ */
  const cdis = e && !(q.no && q.lock) ? "" : "disabled";
  const its = q.items.map(i=>IT[i]);
  const reviewHref = q.no ? `review.html?no=${encodeURIComponent(q.no)}` : "";
  const revBadge = q.type === "Calibration" && (v.st === "DRAFT" || v.st === "WAIT") && q.revStale && q.review === "PASS"
    ? `<a class="badge s-DRAFT" href="${reviewHref}" style="text-decoration:none">Revision ใหม่ยังไม่ทบทวนสัญญา</a>` : "";
  const gate = q.type === "Calibration" && v.st === "DRAFT"
    ? `${q.review === "PASS" ? "" : `<a class="badge s-DRAFT" href="${reviewHref}" style="text-decoration:none">ทบทวนสัญญายังไม่ผ่าน</a>`}${q.amount >= 500000 && !q.approved ? `<span class="badge s-LOST">ยอดตั้งแต่ 500,000 ยังไม่อนุมัติ</span>` : ""}${q.below && !q.approved ? `<span class="badge s-LOST">กำไรต่ำกว่า 30% ยังไม่อนุมัติ</span>` : ""}`
    : `${q.amount >= 500000 && v.st === "DRAFT" && !q.approved ? `<span class="badge s-LOST">ยอดตั้งแต่ 500,000 ยังไม่อนุมัติ</span>` : ""}`;
  const head = q.no ? `<h3>${esc(q.no)}</h3><span class="badge s-${v.st}">${ST[v.st].t}</span><span class="badge src-${q.src}">${SRC[q.src]}</span>${revBadge}${gate}`
                    : `<h3>ใบเสนอราคาใหม่</h3><span class="badge s-DRAFT">เลขที่ออกให้เมื่อกด Save</span>`;
  const LOCK_T = {
    STATUS: "ใบนี้ได้ PO / รับงาน / ปิดแล้ว · ลูกค้า ยอด และวันที่ของใบแก้ไม่ได้ (บันทึก PO, Invoice, RN, ผู้ติดต่อ และหมายเหตุได้)",
    LEGACY: "ใบนี้มาจากโปรแกรมเดิม (CalLAB) · หัวใบและรายการดึงจากโปรแกรมเดิมทุกคืน ให้แก้ที่โปรแกรมเดิม ที่นี่บันทึกได้เฉพาะสถานะ ต้นทุน และการติดตาม",
    REV: "ใบนี้ส่งลูกค้าแล้ว · ถ้าจะแก้ยอดหรือรายการ ให้ออก Revision ในหน้าเขียนใบก่อน",
  };
  const legacy = q.no && q.lock ? `<div class="hint">${LOCK_T[q.lock] || ""}</div>` : "";
  const linkbox = q.src==="R" && its.length ? `<div class="linkbox"><span><b>เชื่อมกับ Recall</b></span>
      <span>เครื่อง <b>${fmtN(its.length)}</b></span>
      <span>RN เดิม: ${esc(q.oldRns.join(", "))}</span>
      <span>QN เดิม: ${esc([...new Set(its.map(x=>x.oldqn).filter(Boolean))].join(", "))}</span>
      <span>Due: ${fmtD(its.reduce((m,x)=>x.due&&(!m||x.due<m)?x.due:m,""))} – ${fmtD(its.reduce((m,x)=>x.due>m?x.due:m,""))}</span>
      <span>กลับมาสอบเทียบแล้ว ${its.filter(x=>x.newrn).length}/${its.length}</span></div>` : "";
  const sel = (id, arr, val, d) => `<select id="${id}" ${d == null ? dis : d}>${(val&&!arr.includes(val)?[val]:[]).concat(arr).map(a=>`<option ${a===val?"selected":""}>${esc(a)}</option>`).join("")}</select>`;
  const stOpts = SETTABLE.includes(v.st) ? SETTABLE : [v.st].concat(SETTABLE);
  const info = `${legacy}${flowHtml(v.st)}${linkbox}
    <div class="form">
      <div><label>Quotation No.</label><input type="text" value="${esc(q.no||"(ใหม่)")}" disabled></div>
      <div><label>Customer ID</label><input type="text" id="eCid" list="cidList" value="${esc(v.cid)}" ${cdis}></div>
      <div class="w2"><label>Customer Name</label><input type="text" id="eCust" list="custList" value="${esc(v.cust)}" ${cdis}></div>
      <div><label>Received Inquiry Date</label><input type="date" id="eInq" value="${v.inq||""}" ${cdis}></div>
      <div><label>Quotation Submit Date</label><input type="date" id="eSub" value="${v.sub||""}" ${cdis}></div>
      <div><label>Due Date (ยืนราคาถึง)</label><input type="date" id="eDue" value="${v.due||""}" ${cdis}></div>
      <div><label>Quotation Type</label>${sel("eType", QTYPE, v.type, cdis)}</div>
      <div class="w2"><label>Subject</label><input type="text" id="eSubj" value="${esc(v.subject)}" ${cdis}></div>
      <div><label>Quotation Price</label><div class="inline"><input type="number" step="0.01" id="eAmt" value="${v.amount}" ${cdis}>${sel("eCurr", CURR, v.curr, cdis).replace("<select","<select style=\"width:80px\"")}</div></div>
      <div><label>Control By</label><select id="eSale" ${cdis}><option value=""></option>${(v.sale&&!SALE.includes(v.sale)?[v.sale]:[]).concat(SALE).map(s=>`<option ${s===v.sale?"selected":""}>${esc(s)}</option>`).join("")}</select></div>
      <div><label>PO No.</label><input type="text" id="ePo" value="${esc(v.po)}" ${dis}></div>
      <div><label>PO Date</label><input type="date" id="ePoDate" value="${v.poDate||""}" ${dis}></div>
      <div><label>ไฟล์ PO (PDF / รูป)</label><input type="file" id="ePoFile" accept="${FILE_ACCEPT}" ${dis||!v.no?"disabled":""} title="${v.no?"":"บันทึกใบก่อนแล้วจึงแนบไฟล์"}"></div>
      <div><label>เหตุผลทำงานก่อน PO</label><input type="text" id="eAdv" value="" ${dis} placeholder="จำเป็นเมื่อรับงานก่อนมี PO · ลูกค้าประจำ"></div>
      <div><label>Order Received (Baht)</label><input type="number" step="0.01" id="eOrder" value="${v.order||""}" ${dis}></div>
      <div><label>Contact (ผู้ติดต่อ)</label><input type="text" id="eCon" value="${esc(v.contact)}" ${dis}></div>
      <div><label>Tel.</label><input type="text" id="eTel" value="${esc(v.tel)}" ${dis}></div>
      <div><label>Invoice No.</label><input type="text" id="eInvNo" value="${esc(v.invNo)}" ${dis}></div>
      <div><label>Invoice Date</label><input type="date" id="eInvD" value="${v.invDate||""}" ${dis}></div>
      <div><label>Order No.</label><input type="text" id="eOrderNo" value="${esc(v.orderNo)}" ${dis}></div>
      <div class="w2"><label>Request No. (RN)</label><input type="text" id="eReq" value="${esc(v.reqNo)}" ${dis} placeholder="เลข RN เมื่อรับเครื่องเข้าแล็บ (คั่นด้วย ,)"></div>
      <div class="w2"><label>Status</label><select id="eSt" ${q.st==="INV" ? "disabled" : dis}>${stOpts.map(s=>`<option value="${s}" ${s===v.st?"selected":""} ${SETTABLE.includes(s) && !(s==="DRAFT" && q.no && q.st!=="DRAFT")?"":"disabled"}>${ST[s].t}</option>`).join("")}</select></div>
      <div class="w2" id="eLostBox" style="${v.st==="LOST"?"":"display:none"}"><label>เหตุผลที่ไม่ได้งาน</label><select id="eLost" ${dis}><option value=""></option>${Object.entries(REASON).map(([k,t])=>`<option value="${k}" ${k===v.lostReason?"selected":""}>${esc(t)}</option>`).join("")}</select></div><div class="w2"></div>
      ${e && q.no && MGR ? `<div class="w4"><label>เหตุผลย้อนสถานะ / เปิดใบที่ปิดแล้ว (ผู้จัดการ · กรอกเมื่อถอยสถานะ)</label><input type="text" id="eReopen"></div>` : ""}
      <div class="w4"><label>Remarks (Internal)</label><textarea id="eRem" ${dis}>${esc(v.remark)}</textarea></div>
    </div><div class="err" id="eErr"></div>`;
  const items = its.length ? `<div class="subwrap"><table class="sub"><thead><tr><th>#</th><th>Cal. ID</th><th>Description</th><th>Model</th><th>Serial No.</th><th>Cal Date</th><th>Due Date</th><th>RN</th><th>Cert No.</th><th>RN รอบใหม่</th><th>สถานะ</th><th class="r">ราคา</th></tr></thead><tbody>
      ${its.map((x,k)=>`<tr><td>${k+1}</td><td><b>${esc(x.calid)}</b></td><td class="desc">${esc(x.desc)}</td><td>${esc(x.model)}</td><td>${esc(x.sn)}</td><td>${fmtD(x.cal)}</td><td>${fmtD(x.due)}</td><td>${esc(x.rn)}</td><td>${esc(x.cert)}</td><td>${x.newrn?`<span class="badge s-JOB">${esc(x.newrn)}</span>`:"-"}</td><td>${esc(LST[x.lst]||x.lst)}</td><td class="r">${fmtM(x.price)}</td></tr>`).join("")}
      <tr><td colspan="11" class="r"><b>รวม</b></td><td class="r"><b>${fmtM(its.reduce((s,x)=>s+x.price,0))}</b></td></tr></tbody></table></div>`
    : `<div class="empty">ใบเสนอราคานี้ยังไม่มีรายการ · เพิ่มรายการได้ในหน้าเขียนใบเสนอราคา</div>`;
  const hist = !q.no ? `<div class="empty">ยังไม่ได้บันทึก</div>` : q.hist==null ? `<div class="empty">กำลังโหลด…</div>`
    : q.hist.length ? `<ul class="tl">${q.hist.slice().reverse().map(h=>`<li><div class="d">${fmtD(h.d)} ${esc(h.by||"")}</div>${esc(h.t)}</li>`).join("")}</ul>`
    : `<div class="empty">ยังไม่มีประวัติการเปลี่ยนสถานะ</div>`;
  const other = Q.filter(x=>q.cid && x.cid===q.cid && x.no!==q.no).sort((a,b)=>(b.sub||"").localeCompare(a.sub||"")).slice(0,15);
  const cust = `<div class="subwrap"><table class="sub"><thead><tr><th>Quo. No.</th><th>สถานะ</th><th>Submit</th><th>RN</th><th>PO</th><th class="r">ราคา</th></tr></thead><tbody>
      ${other.map(x=>`<tr data-open="${esc(x.no)}" style="cursor:pointer"><td><b>${esc(x.no)}</b></td><td><span class="badge s-${x.st}">${ST[x.st].t}</span></td><td>${fmtD(x.sub)}</td><td>${esc(x.reqNo)}</td><td>${esc(x.po)}</td><td class="r">${fmtM(x.amount)}</td></tr>`).join("")||`<tr><td colspan="6" class="empty">ไม่มี</td></tr>`}</tbody></table></div>`;
  const L = logsOf(q.no);
  const fuHtml = `${q.fu?`<div class="hint">${q.fu.due?`<b style="color:var(--over)">⏰ ${esc(q.fu.why)}</b> · `:""}ส่ง QN มาแล้ว ${q.fu.age} วัน (แจ้งเตือน Sale ที่ ${FU_LEVELS.join(" / ")} วัน)</div>`:""}
    ${q.mailed||q.opened?`<div class="hint">${q.mailed?`ส่งอีเมล ${esc(q.mailed)}`:"ยังไม่ได้ส่งอีเมลจากระบบ"} · ${q.opened?`ลูกค้าเปิดดูทางพอร์ทัล ${q.opens} ครั้ง ล่าสุด ${esc(q.opened)}${q.fu&&q.fu.hot?` · <b>ยังไม่ได้ติดต่อหลังลูกค้าเปิดดู</b>`:""}`:"ลูกค้ายังไม่เปิดดู"}</div>`:""}
    ${q.no && ["DRAFT","WAIT","PARTIAL","PO"].includes(q.st) ? `<div class="logform">
      <div><label>วันที่ติดต่อ</label><input type="date" id="lDate" value="${ASOF}"></div>
      <div><label>ช่องทาง</label><select id="lCh">${Object.entries(CHANNEL).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></div>
      <div><label>ผลการติดตาม</label><select id="lRes">${Object.entries(FRESULT).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select></div>
      <div><label>นัดติดตามครั้งถัดไป</label><input type="date" id="lNext" value="${addDays(ASOF,7)}"></div>
      <div class="w2"><label>ผู้ติดต่อฝั่งลูกค้า</label><input type="text" id="lWho" placeholder="ชื่อ / แผนก"></div>
      <div class="w2"><label>บันทึก</label><input type="text" id="lNote"></div>
      <div class="w4" style="text-align:right"><span class="err" id="lErr"></span> <button class="btn primary" data-a="addLog">บันทึกการติดตาม</button></div></div>` : ""}
    ${L.length ? `<table class="sub"><thead><tr><th>วันที่</th><th>ช่องทาง</th><th>ผล</th><th>ผู้ติดต่อ</th><th>บันทึก</th><th>นัดครั้งถัดไป</th><th>โดย</th><th></th></tr></thead><tbody>
      ${L.slice().reverse().map(x=>`<tr><td>${fmtD(x.date)}</td><td>${esc(CHANNEL[x.ch]||x.ch)}</td><td>${esc(resText(x.res))}</td><td>${esc(x.who||"")}</td><td style="white-space:normal">${esc(x.note)}</td><td>${fmtD(x.next)}</td><td>${esc(x.by)}</td>
        <td>${x.res!=="CALLAB" && (MGR || x.by===AU.name) ? `<button class="btn sm" data-a="logEdit" data-id="${x.id}">แก้</button> <button class="btn sm" data-a="logVoid" data-id="${x.id}">ยกเลิก</button>` : ""}</td></tr>`).join("")}</tbody></table>`
      : `<div class="empty">ยังไม่มีบันทึกการติดตาม</div>`}`;
  const body = {info, items, hist, cust, fu:fuHtml}[tab];
  const acts = e ? `<span class="sp"></span><button class="btn" data-a="cancelEdit">ยกเลิก</button><button class="btn primary" data-a="save">บันทึก</button>`
    : `       ${q.st==="DRAFT"?`<button class="btn" data-a="go" data-s="WAIT" ${sendWhy(q)?`disabled title="${esc(sendWhy(q))}"`:""}>ส่งลูกค้าแล้ว → รอ PO</button>`:""}
       ${q.st==="WAIT" && q.unsentRev ? `<button class="btn" data-a="go" ${sendWhy(q)?`disabled title="${esc(sendWhy(q))}"`:""}>ส่งฉบับแก้ไข</button>` : ""}
       ${q.st==="WAIT"||q.st==="PARTIAL"?`<button class="btn ok" data-a="poDlg">บันทึกได้รับ PO</button><button class="btn danger" data-a="lostDlg">ไม่ได้งาน</button>`:""}
       ${q.st==="PO"||q.st==="PARTIAL"?`<button class="btn" data-a="rnDlg">รับเครื่องแล้ว (ใส่ RN)</button>`:""}
       <span class="sp"></span><button class="btn" data-a="portal">ลิงก์ลูกค้า</button><a class="btn" href="../quotation/jobcard.html#qn=${encodeURIComponent(q.no)}" target="_blank" style="text-decoration:none;color:inherit" title="ใบงานสำหรับช่าง ไม่มีราคา">Job Card ↗</a>${q.hasPo?`<a class="btn" href="/api/quotation/file?no=${encodeURIComponent(q.no)}&kind=PO" target="_blank" style="text-decoration:none;color:inherit">ไฟล์ PO ↗</a>`:""}<a class="btn" href="../quotation-calibration/#qn=${encodeURIComponent(q.no)}" target="_blank" style="text-decoration:none;color:inherit">เปิดในหน้าเขียนใบ</a><button class="btn" data-a="mail">ส่งอีเมล</button><button class="btn" data-a="print">พิมพ์</button><button class="btn primary" data-a="edit">แก้ไข</button>`;
  showModal(head, `<div class="mcont"><div class="mtabs">
      <button data-tab="info" class="${tab==="info"?"on":""}">รายละเอียด</button>
      <button data-tab="items" class="${tab==="items"?"on":""}">เครื่องในใบเสนอราคา (${its.length})</button>
      <button data-tab="fu" class="${tab==="fu"?"on":""}">บันทึกการติดตาม (${L.length})${q.fu&&q.fu.due?" ⏰":""}</button>
      <button data-tab="cust" class="${tab==="cust"?"on":""}">QN อื่นของลูกค้านี้</button>
      <button data-tab="hist" class="${tab==="hist"?"on":""}">ประวัติ</button></div>${body}</div>
    <div class="mfoot">${acts}</div>`);
  $("mBody").dataset.no = q.no;
  if (e && tab==="info") {
    $("eCid").addEventListener("change", ()=>fillCustomer("cid"));
    $("eCust").addEventListener("change", ()=>fillCustomer("name"));
    $("eSt").addEventListener("change", ()=>{ $("eLostBox").style.display = $("eSt").value==="LOST" ? "" : "none"; });
  }
}
const LST = {SUBMIT:"รอ PO", PO:"ได้ PO", JOB:"รับเครื่อง", INV:"ออก Invoice", LOST:"ไม่ได้งาน", CANCEL:"ยกเลิก"};
function fillCustomer(by){
  const v = by==="cid" ? $("eCid").value.trim().toUpperCase() : $("eCust").value.trim();
  const ci = by==="cid" ? custByCid.get(v) : CUST.indexOf(v);
  if (ci==null || ci<0) return;
  $("eCid").value = CID[ci]; $("eCust").value = CUST[ci];
  if (!$("eSale").value) { const s = lastSaleFor(CID[ci]); if (s) $("eSale").value = s; }
  const last = Q.filter(q=>q.cid===CID[ci] && q.contact).sort((a,b)=>(b.sub||"").localeCompare(a.sub||""))[0];
  if (last && !$("eCon").value) { $("eCon").value = last.contact; $("eTel").value = last.tel; }
}
function lastSaleFor(cid){
  const qs = Q.filter(q=>q.cid===cid && q.sale).sort((a,b)=>(b.sub||"").localeCompare(a.sub||""));
  return qs.length ? qs[0].sale : "";
}
function readForm(){
  const g = id => $(id).value;
  return { custId:g("eCid").trim(), custName:g("eCust").trim(), inq:g("eInq"), sub:g("eSub"), due:g("eDue"), type:g("eType"), subject:g("eSubj"),
    amount:+g("eAmt")||0, curr:g("eCurr"), sale:g("eSale"), po:g("ePo").trim(), poDate:g("ePoDate"), order:+g("eOrder")||0, orderNo:g("eOrderNo").trim(),
    advanceReason:g("eAdv").trim(),
    reqNo:g("eReq").trim(), st:g("eSt"), contact:g("eCon").trim(), tel:g("eTel").trim(), invNo:g("eInvNo").trim(), invDate:g("eInvD"), remark:g("eRem"), lostReason:g("eLost"), reopenReason:$("eReopen") ? g("eReopen").trim() : "" };
}
/* เรียก API แล้วเปิดใบเดิม (หรือใบใหม่) อีกครั้ง  ข้อผิดพลาดแสดงในช่อง errId */
async function act(path, body, openNo, errId){
  try { await save(path, body); }
  catch(err){ const el = errId && $(errId); if (el) el.textContent = err.message; else alertBox(err.message); return false; }
  if (openNo) { const t = tab; await openQ(openNo); if (t !== "info") { tab = t; drawQ(findQ(openNo)); } }
  return true;
}
$("mBody").addEventListener("click", async ev=>{
  const t = ev.target.closest("[data-tab]"); const no = $("mBody").dataset.no;
  if (t) { if (editing && tab==="info") Object.assign(editing, readForm()); tab = t.dataset.tab; drawQ(findQ(no)); return; }
  const o = ev.target.closest("[data-open]"); if (o) { ev.preventDefault(); openQ(o.dataset.open); return; }
  const a = ev.target.closest("[data-a]"); if (!a) return;
  const q = findQ(no);
  switch (a.dataset.a) {
    case "edit": editing = JSON.parse(JSON.stringify(q)); tab="info"; drawQ(q); break;
    case "cancelEdit": editing = null; if (!q.no) { NEWQ = null; closeModal(); } else drawQ(q); break;
    case "save": {
      if (tab!=="info") { tab="info"; drawQ(q); return; }
      const f = readForm();
      if (!f.custName) { $("eErr").textContent = "กรุณาระบุลูกค้า"; return; }
      if (f.st==="PO" && !f.po) { $("eErr").textContent = "สถานะ 'ได้ PO แล้ว' ต้องใส่ PO No."; return; }
      if (f.st==="JOB" && !f.reqNo) { $("eErr").textContent = "สถานะ 'รับงานแล้ว' ต้องใส่ Request No. (RN)"; return; }
      if (f.st==="LOST" && !f.lostReason) { $("eErr").textContent = "กรุณาเลือกเหตุผลที่ไม่ได้งาน"; return; }
      if (!SETTABLE.includes(f.st)) f.st = q.st;
      busy(true);
      try {
        const pf = $("ePoFile") && $("ePoFile").files[0];
        if (pf && q.no) {
          editing.version = (await upload(q.no, "PO", pf, editing.version)).version;
          $("ePoFile").value = "";
        }
        const r = await api("save", Object.assign({no:q.no||null, version:editing.version}, f));
        editing = null; NEWQ = null; await reload(); await openQ(r.no);
      } catch(err) { $("eErr").textContent = err.message; }
      finally { busy(false); }
      break; }
    case "go": if (await act("status", {no:q.no, st:"WAIT"})) { await reload(); await openQ(q.no); } break;
    case "poDlg": promptDlg(q, "บันทึกได้รับ PO", [["po","PO No.","text",""],["poDate","PO Date","date",ASOF],["poFile","ไฟล์ PO (PDF / รูป)","file",""],["order","Order Received (Baht)","number",q.amount]],
        async v=>{ if(!v.po) return "กรุณาใส่ PO No.";
          if (v.poFile) { try { await upload(q.no, "PO", v.poFile); } catch(e){ return e.message; } }
          return act("status", {no:q.no, st:"PO", po:v.po, poDate:v.poDate, order:+v.order||null}, null, "pErr"); }); break;
    case "rnDlg": promptDlg(q, "รับเครื่องเข้าแล็บ", [["rn","Request No. (RN)","text",""],["advanceReason","เหตุผล ถ้ายังไม่มี PO (ลูกค้าประจำ)","text",""]],
        v=>{ if(!v.rn) return "กรุณาใส่ RN"; return act("status", {no:q.no, st:"JOB", rn:v.rn, advanceReason:v.advanceReason}, null, "pErr"); }); break;
    case "lostDlg": promptDlg(q, "บันทึกไม่ได้งาน", [["why","เหตุผล (ชุดเดียวกับ Recall)","select",Object.entries(REASON)],["note","รายละเอียด","text",""]],
        v=>act("status", {no:q.no, st:"LOST", reason:v.why, note:v.note, log:true}, null, "pErr")); break;
    case "addLog": {
      const d=$("lDate").value, nx=$("lNext").value, res=$("lRes").value;
      if(!d){ $("lErr").textContent="กรุณาใส่วันที่"; return; }
      tab = "fu";
      const ok = await act("followup", {no:q.no, date:d, ch:$("lCh").value, res, next:(res==="PO_RECEIVED"||res==="LOST")?"":nx, who:$("lWho").value.trim(), note:$("lNote").value.trim()}, q.no, "lErr");
      if (!ok) return;
      if(res==="PO_RECEIVED") $("mBody").querySelector('[data-a="poDlg"]')?.click();
      if(res==="LOST") $("mBody").querySelector('[data-a="lostDlg"]')?.click();
      break; }
    case "logEdit": {
      const x = LOGS.find(l => String(l.id) === a.dataset.id); if (!x) return;
      tab = "fu";
      promptDlg(q, "แก้บันทึกการติดตาม", [["date","วันที่ติดต่อ","date",x.date],["ch","ช่องทาง","select",Object.entries(CHANNEL)],["res","ผลการติดตาม","select",Object.entries(FRESULT)],
          ["next","นัดครั้งถัดไป","date",x.next||""],["who","ผู้ติดต่อฝั่งลูกค้า","text",x.who||""],["note","บันทึก","text",x.note||""],["reason","เหตุผลที่แก้","text",""]],
        async v=>{ if(!v.date) return "กรุณาใส่วันที่";
          const ok = await act("followup-edit", {id:x.id, date:v.date, ch:v.ch, res:v.res, next:v.next, who:v.who, note:v.note, reason:v.reason}, null, "pErr");
          if (ok) await reload(); return ok; });
      $("p_ch").value = x.ch; $("p_res").value = x.res;
      break; }
    case "logVoid": {
      const x = LOGS.find(l => String(l.id) === a.dataset.id); if (!x) return;
      const why = prompt(`ยกเลิกบันทึกการติดตามวันที่ ${fmtD(x.date)}\nเหตุผล (จำเป็น)`, ""); if (why === null) return;
      if (!why.trim()) { alertBox("กรุณาใส่เหตุผล"); return; }
      tab = "fu";
      if (await act("followup-void", {id:x.id, reason:why.trim()})) { await reload(); await openQ(q.no); tab = "fu"; drawQ(findQ(q.no)); }
      break; }
    case "print": printQ(q); break;
    case "mail": mailDlg(q); break;
    case "portal": portalDlg(q); break;
  }
});
async function portalDlg(q) {
  const PURPOSE = { QUOTE: "ดูใบ / อนุมัติ / แนบ PO", TRACK: "ติดตามงาน", CSAT: "แบบประเมิน CSAT" };
  const load = async () => {
    const r = await fetch("/api/crm/portal-links?qn=" + encodeURIComponent(q.no));
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.status);
    return d.rows || [];
  };
  let rows = [];
  try { rows = await load(); } catch (e) { alertBox(e.message); return; }
  const paint = list => {
    const body = list.length
      ? `<div class="gridwrap"><table class="grid"><thead><tr><th>ชนิด</th><th>หมดอายุ</th><th>สร้าง</th><th>ลิงก์</th><th></th></tr></thead><tbody>
        ${list.map(x => `<tr class="${x.revoked ? "void" : ""}"><td>${esc(PURPOSE[x.purpose] || x.purpose)}</td><td>${esc(x.expires)}</td>
          <td>${esc(x.at)}${x.by ? " · " + esc(x.by) : ""}</td>
          <td>${x.revoked ? "<span class=\"lmeta\">ยกเลิกแล้ว</span>" : `<a href="${esc(x.href)}" target="_blank">เปิด</a> · <a href="${esc(x.qr)}" target="_blank">QR</a>`}</td>
          <td>${x.revoked ? "" : `<button class="btn sm ghost" data-rev="${x.id}">ยกเลิก</button>`}</td></tr>`).join("")}
        </tbody></table></div>`
      : `<p class="note">ยังไม่มีลิงก์</p>`;
    showModal(`<h3>ลิงก์ลูกค้า · ${esc(q.no)}</h3>`, `<div class="mcont">
      <p class="note">สร้างลิงก์ magic-link ให้ลูกค้าดูใบ อนุมัติ แนบ PO หรือติดตามงาน โดยไม่ต้องเข้าระบบ</p>
      <div class="form">
        <div><label>ชนิด</label><select id="pPur"><option value="QUOTE">ดูใบ / อนุมัติ / แนบ PO</option><option value="TRACK">ติดตามงาน</option><option value="CSAT">แบบประเมิน CSAT</option></select></div>
        <div><label>อายุ (วัน)</label><input type="number" id="pDays" min="1" max="90" value="14"></div>
        <div class="w4"><button class="btn primary" id="pMk">สร้างลิงก์</button> <span class="err" id="pErr"></span></div>
      </div>
      <h3 style="margin-top:12px">ลิงก์ที่มี</h3>${body}
      <div id="pNew"></div></div>
      <div class="mfoot"><button class="btn" data-close>ปิด</button></div>`);
    $("pMk").onclick = async () => {
      $("pErr").textContent = "";
      try {
        const r = await fetch("/api/crm/portal-link", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ qn: q.no, purpose: $("pPur").value, days: +$("pDays").value || 14 }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || r.status);
        $("pNew").innerHTML = `<div class="hint info" style="margin-top:10px">สร้างแล้ว · <a href="${esc(d.href)}" target="_blank">เปิดลิงก์</a> · <a href="${esc(d.qr)}" target="_blank">QR</a>
          <div class="lmeta" style="margin-top:4px;word-break:break-all">${esc(d.href)}</div></div>`;
        rows = await load();
        paint(rows);
      } catch (e) { $("pErr").textContent = e.message; }
    };
    $("mBody").onclick = async ev => {
      const b = ev.target.closest("[data-rev]");
      if (!b) return;
      if (!confirm("ยกเลิกลิงก์นี้?")) return;
      try {
        const r = await fetch("/api/crm/portal-revoke", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: +b.dataset.rev }) });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || r.status);
        rows = await load();
        paint(rows);
      } catch (e) { alertBox(e.message); }
    };
  };
  paint(rows);
}
function promptDlg(q, title, fields, ok){
  showModal(`<h3>${esc(title)} · ${esc(q.no)}</h3>`, `<div class="mcont"><div class="form" style="grid-template-columns:1fr 1fr">${fields.map(f=>`<div><label>${f[1]}</label>${
      f[2]==="select" ? `<select id="p_${f[0]}">${f[3].map(o=>Array.isArray(o)?`<option value="${esc(o[0])}">${esc(o[1])}</option>`:`<option>${esc(o)}</option>`).join("")}</select>`
      : f[2]==="file" ? `<input type="file" id="p_${f[0]}" accept="${FILE_ACCEPT}">` : `<input type="${f[2]}" id="p_${f[0]}" value="${esc(f[3])}" ${f[2]==="number"?'step="0.01"':""}>`}</div>`).join("")}</div><div class="err" id="pErr"></div></div>
    <div class="mfoot"><button class="btn" id="pBack">กลับ</button><button class="btn primary" id="pOk">บันทึก</button></div>`);
  $("pBack").onclick = ()=>openQ(q.no);
  $("pOk").onclick = async ()=>{ const v={}; fields.forEach(f=>v[f[0]]=f[2]==="file" ? $("p_"+f[0]).files[0] : $("p_"+f[0]).value.trim());
    const r = await ok(v); if (typeof r === "string") { $("pErr").textContent = r; return; } if (r === false) return; openQ(q.no); };
}

/* ---------- new quotation ---------- */
$("bAdd").onclick = ()=>{
  NEWQ = { no:"", cid:"", cust:"", sale:ME.sale||"", inq:ASOF, sub:"", due:addDays(ASOF,30), amount:0, st:"DRAFT", src:"M", po:"", poDate:"", order:0,
    rnList:"", reqNo:"", remark:"", orderNo:"", type:"Calibration", subject:"Calibration Fee", curr:"THB", contact:"", tel:"", invNo:"", invDate:"",
    lostReason:"", items:[], oldRns:[], hist:[], fu:null };
  openQ("", true);
};

/* ---------- create from Recall ---------- */
let RCX = [];                         // เครื่องที่แสดงในหน้าต่างล่าสุด
$("bRecall").onclick = ()=>openRecall($("fCid").value.split(",")[0].trim());
function openRecall(cid){
  showModal(`<h3>สร้างใบเสนอราคาจากงาน Recall</h3>`, `<div class="mcont">
    <div class="hint">เลือกลูกค้า แล้วติ๊กเครื่องที่ใกล้ครบกำหนด ระบบจะเติม <b>ลูกค้า / Customer ID / Control By / ราคา</b> ให้อัตโนมัติจากข้อมูลครั้งก่อน และผูกเลข RN / เครื่อง ไว้ในใบเสนอราคา</div>
    <div class="rcbar">
      <div><label class="flabel">Customer ID หรือชื่อลูกค้า</label><input type="text" id="rCust" list="cidList" value="${esc(cid||"")}" placeholder="เช่น CUS00966"></div>
      <div><label class="flabel">Due ตั้งแต่</label><input type="date" id="rFrom" value="${addDays(ASOF,-90)}"></div>
      <div><label class="flabel">ถึง</label><input type="date" id="rTo" value="${addDays(ASOF,90)}"></div>
      <div><label class="flabel">แยกใบเสนอราคา</label><select id="rMode"><option value="qn">รวม 1 ใบต่อ QN เดิม</option><option value="all">รวมเป็น 1 ใบ</option><option value="rn">แยกใบละ RN เดิม</option><option value="item">แยกใบละเครื่อง</option></select></div>
      <div><label class="flabel">&nbsp;</label><label style="font-size:12px"><input type="checkbox" id="rHide" checked> ซ่อนเครื่องที่มี QN รอบใหม่แล้ว</label></div>
    </div>
    <div id="rList"><div class="empty">พิมพ์ Customer ID หรือชื่อลูกค้า</div></div></div>
    <div class="mfoot"><span id="rSum" class="count"></span><span class="err" id="rErr"></span><span class="sp"></span><button class="btn primary" id="rOk" disabled>สร้างใบเสนอราคา</button></div>`);
  ["rCust","rFrom","rTo","rHide"].forEach(id=>$(id).addEventListener(id==="rCust"?"input":"change", debounce(drawRecall,300)));
  $("rList").addEventListener("change", ev=>{ if(ev.target.id==="rAll") document.querySelectorAll("#rList input[data-i]:not(:disabled)").forEach(c=>c.checked=ev.target.checked); sumRecall(); });
  $("rOk").onclick = createFromRecall;
  drawRecall();
}
function rcCustIdx(){
  const v = $("rCust").value.trim(); if (!v) return null;
  if (custByCid.has(v.toUpperCase())) return CID[custByCid.get(v.toUpperCase())];
  const i = CUST.findIndex(c=>c.toLowerCase()===v.toLowerCase()); if (i>=0) return CID[i];
  const m = [...new Set(CID.filter((c,k)=>CUST[k].toLowerCase().includes(v.toLowerCase())))];
  return m.length===1 ? m[0] : m.length ? m : null;
}
let rcSeq = 0;
async function drawRecall(){
  const c = rcCustIdx(), seq = ++rcSeq;
  RCX = [];
  if (!c) { $("rList").innerHTML = `<div class="empty">ไม่พบลูกค้า</div>`; sumRecall(); return; }
  if (Array.isArray(c)) { $("rList").innerHTML = `<div class="empty">พบหลายลูกค้า ${c.length} ราย กรุณาเลือกจากรายการ: ${c.slice(0,8).map(x=>`<a href="#" data-pick="${esc(x)}">${esc(x)} ${esc(CUST[custByCid.get(x.toUpperCase())])}</a>`).join(" · ")}</div>`;
    $("rList").querySelectorAll("[data-pick]").forEach(a=>a.onclick=e=>{e.preventDefault(); e.stopPropagation(); $("rCust").value=a.dataset.pick; drawRecall();}); sumRecall(); return; }
  $("rList").innerHTML = `<div class="empty">กำลังโหลด…</div>`;
  let xs;
  try { xs = await api(`recall-candidates?cid=${encodeURIComponent(c)}&from=${$("rFrom").value}&to=${$("rTo").value}`); }
  catch(e) { if (seq===rcSeq) $("rList").innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (seq !== rcSeq) return;
  const hide = $("rHide").checked;
  RCX = xs.filter(x=>!(hide && x.inQn));
  $("rList").innerHTML = `<div style="margin-bottom:6px"><span class="cid">${esc(c)}</span> <b>${esc(CUST[custByCid.get(c.toUpperCase())]||"")}</b> · Control By: ${esc(lastSaleFor(c)||"-")}</div>` + (RCX.length ? `<div class="subwrap"><table class="sub pick"><thead><tr><th><input type="checkbox" id="rAll"></th><th>Cal. ID</th><th>Description</th><th>Serial</th><th>Due Date</th><th>สถานะ</th><th>RN เดิม</th><th>QN เดิม</th><th>Sale</th><th class="r">ราคาครั้งก่อน</th></tr></thead><tbody>
    ${RCX.map((x,i)=>{ const d=daysBetween(ASOF,x.due);
      return `<tr><td><input type="checkbox" data-i="${i}" ${x.inQn?"disabled":""}></td><td><b>${esc(x.calid)}</b></td><td class="desc">${esc(x.desc)}</td><td>${esc(x.sn)}</td><td>${fmtD(x.due)}</td>
      <td>${x.inQn?`<span class="badge src-R">มี ${esc(x.inQn)} แล้ว</span>`:d<0?`<span class="badge s-LOST">เกิน ${-d} วัน</span>`:`<span class="badge s-WAIT">อีก ${d} วัน</span>`}</td>
      <td>${esc(x.rn)}</td><td>${esc(x.oldqn)}</td><td>${esc(x.sale)}</td><td class="r">${fmtM(x.price)}</td></tr>`; }).join("")}</tbody></table></div>`
    : `<div class="empty">ไม่มีเครื่องที่ครบกำหนดในช่วงนี้</div>`);
  sumRecall();
}
function sumRecall(){
  const ch = [...document.querySelectorAll("#rList input[data-i]:checked")].map(c=>RCX[+c.dataset.i]);
  $("rSum").textContent = ch.length ? `เลือก ${ch.length} เครื่อง · ราคาประมาณ ${fmtM(ch.reduce((s,x)=>s+x.price,0))} บาท` : "";
  $("rOk").disabled = !ch.length;
}
async function createFromRecall(){
  const ch = [...document.querySelectorAll("#rList input[data-i]:checked")].map(c=>RCX[+c.dataset.i]);
  let r;
  try { r = await save("from-recall", {ids:ch.map(x=>x.id), mode:$("rMode").value}); }
  catch(e) { $("rErr").textContent = e.message; return; }
  showMade(`สร้างใบเสนอราคาแล้ว ${r.created.length} ใบ`, r.created);
}
function showMade(title, nos, extraHtml){
  if (nos.length===1 && !extraHtml) { openQ(nos[0]); return; }
  showModal(`<h3>${esc(title)}</h3>`, `<div class="mcont">${nos.length?`<table class="sub"><tbody>${nos.map(no=>{const q=findQ(no)||{cust:"",nItems:0,amount:0};return `<tr data-open="${esc(no)}" style="cursor:pointer"><td><b>${esc(no)}</b></td><td>${esc(q.cust)}</td><td>${q.nItems} เครื่อง</td><td class="r">${fmtM(q.amount)}</td></tr>`;}).join("")}</tbody></table>`:""}${extraHtml||""}</div>`);
}

/* ---------- ปิดใบหมดอายุยืนราคา เป็นไม่ได้งาน (เหตุผล EXPIRED) ---------- */
if (!AU.can("SALE","SALES_MGR","GM","MD","ADMIN")) $("bExpire").style.display = "none";
$("bExpire").onclick = ()=>{
  const rows = expiredNow();
  if (!rows.length) return;
  showModal(`<h3>ปิดใบหมดอายุ ${rows.length} ใบ</h3>`, `<div class="mcont">
    <p>ใบด้านล่างจะถูกปิดเป็นไม่ได้งาน เหตุผลหมดอายุยืนราคา ถ้าลูกค้ายังสนใจ ให้กดต่ออายุในแถวของใบนั้นก่อน</p>
    <div class="subwrap"><table class="sub"><thead><tr><th>เลขที่</th><th>ลูกค้า</th><th class="r">ยอด</th></tr></thead><tbody>
      ${rows.map(q=>`<tr><td><b>${esc(q.no)}</b></td><td>${esc(q.cust)}</td><td class="r">${fmtM(q.amount)}</td></tr>`).join("")}
    </tbody></table></div><div class="err" id="exErr"></div></div>
    <div class="mfoot"><button class="btn" data-close>ไม่ปิด</button><button class="btn danger" id="exOk">ปิดใบเหล่านี้</button></div>`);
  $("exOk").onclick = async ()=>{
    try {
      const r = await save("expire", { nos: rows.map(q=>q.no) });
      showMade(`ปิดใบหมดอายุแล้ว ${r.closed.length} ใบ`, r.closed,
        (r.skipped.length ? `<div class="hint" style="margin-top:8px">ข้าม ${r.skipped.length} ใบ: ${r.skipped.map(s=>`${esc(s.no)} (${esc(s.why)})`).join(" · ")}</div>` : "") || " ");
    } catch (e) { $("exErr").textContent = e.message; }
  };
};

/* ---------- import drafts made on the Recall screen (Rc_NewQuotation) ---------- */
$("bImport").onclick = async ()=>{
  let r;
  try { r = await save("import-recall-drafts", {}); } catch(e) { alertBox(e.message); return; }
  showMade("นำเข้าร่างจากหน้า Recall", r.created,
    (!r.created.length ? `<div class="empty">ไม่พบร่างที่นำเข้าได้</div>` : "") +
    (r.skipped.length ? `<div class="hint" style="margin-top:8px">ข้าม ${r.skipped.length} ใบ: ${r.skipped.map(s=>`${esc(s.draft)} (${esc(s.why)})`).join(" · ")}</div>` : ""));
};


/* ---------- รายการเครื่องตามรุ่น (แทนหน้า Instrument Detail) ---------- */
$("bInst").onclick = ()=>{
  const mdl = normM($("fModel").value), mfr = $("fManuf").value.trim().toUpperCase();
  if (!mdl && !mfr) { alertBox("ใส่ Model หรือ Manuf. ในช่องค้นหาก่อน แล้วกดปุ่มนี้อีกครั้ง"); return; }
  const qs = filtered(true), RES = {INV:"ได้งาน (Invoice)",JOB:"ได้งาน",PO:"ได้ PO",PARTIAL:"ได้ PO บางรายการ",WAIT:"รอ PO",LOST:"ไม่ได้งาน",DRAFT:"ร่าง",CANCEL:"ยกเลิก"};
  const L = []; qs.forEach(q=>q.items.forEach(i=>{ const x=IT[i]; if((!mdl||x.mkey.includes(mdl)) && (!mfr||x.manuf.toUpperCase().includes(mfr))) L.push({q,x}); }));
  L.sort((a,b)=>(b.q.sub||"").localeCompare(a.q.sub||""));
  const ps = L.map(r=>r.x.price).filter(v=>v>0), won = L.filter(r=>["PO","PARTIAL","JOB","INV"].includes(r.q.st)).map(r=>r.x.price).filter(v=>v>0);
  const avg = a => a.length ? a.reduce((s,v)=>s+v,0)/a.length : 0;
  const byMfr = {}; L.forEach(r=>{ const m=r.x.manuf||"-"; byMfr[m]=(byMfr[m]||0)+1; });
  const tiles = [["รายการ",fmtN(L.length)],["ลูกค้า",fmtN(new Set(L.map(r=>r.q.cid)).size)],["ราคาล่าสุด",L.length?fmtM(L[0].x.price):"-"],["ต่ำสุด",ps.length?fmtM(Math.min(...ps)):"-"],["เฉลี่ย",fmtM(avg(ps))],["สูงสุด",ps.length?fmtM(Math.max(...ps)):"-"],["เฉลี่ยเฉพาะที่ได้งาน",fmtM(avg(won))]];
  showModal(`<h3>รายการเครื่องตามรุ่น · ${esc($("fModel").value||"")} ${esc($("fManuf").value||"")}</h3>`, `<div class="mcont">
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:8px;margin-bottom:8px">${tiles.map(t=>`<div style="border:1px solid var(--line);border-radius:6px;padding:6px 8px"><div style="font-size:11px;color:var(--muted)">${t[0]}</div><b style="font-size:16px">${t[1]}</b></div>`).join("")}</div>
    <div class="hint">ยี่ห้อที่พบ: ${Object.entries(byMfr).sort((a,b)=>b[1]-a[1]).map(([m,n])=>`${esc(m)} (${n})`).join(" · ")} · ใช้ตัวกรองปี ลูกค้า Sale ด้านบนร่วมได้ (ทุกสถานะ)</div>
    <div style="max-height:56vh;overflow:auto"><table class="sub"><thead><tr><th>Quo. Date</th><th>Quo. No.</th><th>Customer Name</th><th>Manuf.</th><th>Model</th><th>Description</th><th>Serial No.</th><th>Cal. ID</th><th class="r">Price</th><th>ผล</th></tr></thead><tbody>
    ${L.slice(0,1000).map(r=>`<tr data-open="${esc(r.q.no)}" style="cursor:pointer"><td>${fmtD(r.q.sub)}</td><td><b>${esc(r.q.no)}</b></td><td>${esc(r.q.cust)}</td><td>${esc(r.x.manuf)}</td><td>${esc(r.x.model)}</td><td>${esc(r.x.desc)}</td><td>${esc(r.x.sn)}</td><td>${esc(r.x.calid)}</td><td class="r">${fmtM(r.x.price)}</td><td>${RES[r.q.st]||r.q.st}</td></tr>`).join("") || `<tr><td colspan="10" class="empty">ไม่พบ</td></tr>`}
    </tbody></table>${L.length>1000?`<div class="count">แสดง 1,000 จาก ${fmtN(L.length)} รายการ (Export ได้ครบ)</div>`:""}</div></div>
    <div class="mfoot"><span class="sp"></span><button class="btn" id="iCsv">Export Excel (CSV)</button></div>`);
  $("mBody").querySelectorAll("[data-open]").forEach(tr=>tr.onclick=()=>openQ(tr.dataset.open));
  $("iCsv").onclick = ()=>{
    const H=["Quo. Date","Quo. No.","Customer ID","Customer Name","Sale","Manuf.","Model","Description","Serial No.","Cal. ID","Price","Status"];
    const qv = v => `"${String(v??"").replace(/"/g,'""')}"`;
    const csv = "﻿"+[H.join(",")].concat(L.map(r=>[r.q.sub,r.q.no,r.q.cid,r.q.cust,r.q.sale,r.x.manuf,r.x.model,r.x.desc,r.x.sn,r.x.calid,r.x.price,RES[r.q.st]||r.q.st].map(qv).join(","))).join("\r\n");
    const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"})); a.download=`Instrument_${($("fModel").value||$("fManuf").value).replace(/[^\w-]+/g,"_")}.csv`; a.click(); };
};

/* ---------- company quotation form (print / Save as PDF) : public/shared/pcal.js ---------- */
$("bForm").onclick = async ()=>{
  let FORM;
  try { FORM = await PCal.load(); } catch(e) { alertBox(e.message); return; }
  let logo;                                   // undefined = ไม่เปลี่ยน · "" = กลับไปใช้โลโก้มาตรฐาน · data URL = รูปใหม่
  const f=(id,lab,v,ta)=>`<div><label>${lab}</label>${ta?`<textarea id="${id}" style="min-height:60px">${esc(v)}</textarea>`:`<input type="text" id="${id}" value="${esc(v)}">`}</div>`;
  showModal(`<h3>ตั้งค่าแบบฟอร์มใบเสนอราคา (FORM 404-05)</h3>`, `<div class="mcont">
    <div class="hint">ใช้ร่วมกันทั้งหน้า Quotation List และ Quotation Calibration · เก็บในฐาน (ตาราง Qt_FormSetting และเบอร์มือถือ Sale ใน Qt_SaleProfile / Kpi_SalesPerson)</div>
    <div class="form" style="grid-template-columns:1fr 1fr">
      ${f("fCoTh","ชื่อบริษัท (ไทย)",FORM.coTh)}${f("fCoEn","ชื่อบริษัท (อังกฤษ)",FORM.coEn)}
      ${f("fAddr","ที่อยู่",FORM.addr)}${f("fTel","โทรศัพท์",FORM.tel)}
      ${f("fTax","เลขประจำตัวผู้เสียภาษี",FORM.tax)}<div><label>VAT (%)</label><input type="number" id="fVat" value="${FORM.vat}"></div>
      ${f("fPoMail","ข้อความส่ง PO",FORM.poMail,1)}${f("fCheque","ข้อ 5 การสั่งจ่ายเช็ค",FORM.cheque,1)}
      ${f("fApprName","ผู้ตรวจสอบ (Approved By)",FORM.apprName)}${f("fApprTitle","ตำแหน่ง",FORM.apprTitle)}
      ${f("fSaleMobile","เบอร์มือถือ Sale (บรรทัดละ ชื่อ=เบอร์)",FORM.saleMobile,1)}${f("fFormNo","เลขที่แบบฟอร์ม",FORM.formNo)}
      <div><label>โลโก้ (ไม่เลือก = ใช้โลโก้ PCal)</label><input type="file" id="fLogo" accept="image/*"> ${FORM.logo?`<button class="btn" id="fLogoX">ใช้โลโก้ PCal</button>`:""}</div>
    </div><div class="err" id="fErr"></div></div>
    <div class="mfoot"><button class="btn" id="fReset">คืนค่าเริ่มต้น</button><span class="sp"></span><button class="btn primary" id="fSave">บันทึก</button></div>`);
  $("fLogo").onchange = e=>{ const x=e.target.files[0]; if(!x) return; if(x.size>2*1024*1024){ $("fErr").textContent="โลโก้ใหญ่เกิน 2 MB"; return; }
    const r=new FileReader(); r.onload=()=>{ logo=r.result; }; r.readAsDataURL(x); };
  if ($("fLogoX")) $("fLogoX").onclick = ()=>{ logo=""; $("fLogoX").textContent="จะใช้โลโก้ PCal เมื่อกดบันทึก"; $("fLogoX").disabled=true; };
  $("fReset").onclick = ()=>{ const D=PCal.DEF;
    [["fCoTh","coTh"],["fCoEn","coEn"],["fAddr","addr"],["fTel","tel"],["fTax","tax"],["fVat","vat"],["fPoMail","poMail"],["fCheque","cheque"],["fApprName","apprName"],["fApprTitle","apprTitle"],["fFormNo","formNo"]]
      .forEach(([id,k])=>$(id).value=D[k]); logo=""; $("fErr").textContent="คืนค่าในช่องแล้ว (โลโก้ PCal) กดบันทึกเพื่อใช้ค่านี้"; };
  $("fSave").onclick = async ()=>{ const g=id=>$(id).value;
    const F = {coTh:g("fCoTh"),coEn:g("fCoEn"),addr:g("fAddr"),tel:g("fTel"),tax:g("fTax"),vat:g("fVat"),intro:FORM.intro,
      poMail:g("fPoMail"),cheque:g("fCheque"),apprName:g("fApprName"),apprTitle:g("fApprTitle"),saleMobile:g("fSaleMobile"),formNo:g("fFormNo")};
    if (logo !== undefined) F.logo = logo;
    busy(true);
    try { await PCal.save(F); closeModal(); } catch(e) { $("fErr").textContent = e.message; } finally { busy(false); } };
};

/* พิมพ์ตามแบบฟอร์มจากข้อมูลทั้งใบ (เหมือนปุ่ม Print ในหน้า Quotation Calibration) */
async function printQ(q){
  let d;
  busy(true);
  try { d = await api("doc?no="+encodeURIComponent(q.no)); } catch(e) { alertBox(e.message); return; } finally { busy(false); }
  try { PCal.print(d, $("printArea")); } catch(e) { alertBox(e.message); }
}

/* ---------- email reminder preview for each Sale ---------- */
$("bMail").onclick = ()=>{
  const due = Q.filter(q=>q.fu && q.fu.due);
  const bySale = new Map(); due.forEach(q=>{ const k=q.sale||"(ไม่ระบุ)"; if(!bySale.has(k)) bySale.set(k,[]); bySale.get(k).push(q); });
  const names = [...bySale.keys()].sort();
  const draw = s => {
    const qs = (bySale.get(s)||[]).sort((a,b)=>b.fu.age-a.fu.age);
    return `<div class="mailbox"><div class="mailmeta">ถึง: ${esc(s)} &nbsp;·&nbsp; สำเนา: Sales Manager<br>เรื่อง: [แจ้งเตือน] ใบเสนอราคารอ PO ที่ต้องติดตามวันนี้ ${qs.length} ใบ (${fmtD(ASOF)})</div>
      <p>เรียน คุณ${esc(s)}</p><p>ใบเสนอราคาต่อไปนี้ส่งให้ลูกค้าแล้วครบ ${FU_LEVELS.join(" / ")} วัน แต่ยังไม่ได้รับ PO กรุณาติดตามและบันทึกผลในหน้า Quotation List</p>
      <table class="sub"><thead><tr><th>Quo. No.</th><th>ลูกค้า</th><th>ส่งเมื่อ</th><th>รอมา</th><th>สาเหตุแจ้งเตือน</th><th>ติดตามล่าสุด</th><th class="r">มูลค่า</th></tr></thead><tbody>
      ${qs.map(q=>`<tr><td><b>${esc(q.no)}</b></td><td style="white-space:normal">${esc(q.cust)}</td><td>${fmtD(q.sub)}</td><td>${q.fu.age} วัน</td><td>${esc(q.fu.why)}</td><td>${q.fu.last?fmtD(q.fu.last.date)+" "+esc(resText(q.fu.last.res)||""):"-"}</td><td class="r">${fmtM(q.amount)}</td></tr>`).join("")}
      <tr><td colspan="6" class="r"><b>รวม</b></td><td class="r"><b>${fmtM(qs.reduce((t,q)=>t+q.amount,0))}</b></td></tr></tbody></table>
      <p style="font-size:11px;color:var(--muted)">ระบบส่งอัตโนมัติทุกเช้า (SQL Agent → sp_Qt_SendFollowUpMail)</p></div>`;
  };
  showModal(`<h3>ตัวอย่างอีเมลแจ้งเตือน Sale</h3>`, `<div class="mcont">${names.length?`<div style="margin-bottom:10px"><label class="flabel">Sale</label><select id="mSale" style="width:auto">${names.map(n=>`<option>${esc(n)}</option>`).join("")}</select> <span class="count">ทั้งหมด ${due.length} ใบ ${names.length} คน</span></div><div id="mMail">${draw(names[0])}</div>`:`<div class="empty">วันนี้ไม่มี QN ที่ต้องแจ้งเตือน</div>`}</div>`);
  if (names.length) $("mSale").onchange = e=>{ $("mMail").innerHTML = draw(e.target.value); };
};

/* ---------- export ---------- */
$("bExport").onclick = ()=>{
  const H = ["Quo. No.","Source","Status","Customer ID","Customer Name","Contact","Tel.","Invoice No.","Invoice Date","Inquiry Date","Submit Date","Due Date","Type","Subject","Quo. Price","Currency","Request No.","Old RN (Recall)","Machines","PO No.","PO Date","Order Received","Control By","Waiting Days","Follow-up Due","Follow-up Count","Lost Reason","Remarks"];
  const rows = cur.map(q=>[q.no,SRC[q.src],ST[q.st].t,q.cid,q.cust,q.contact,q.tel,q.invNo,q.invDate,q.inq,q.sub,q.due,q.type,q.subject,q.amount,q.curr,q.reqNo,q.oldRns.join(" "),q.nItems,q.po,q.poDate,q.order,q.sale,q.waitDays==null?"":q.waitDays<0?"ยังไม่ถึงวันส่ง":q.waitDays,q.fu&&q.fu.due?q.fu.why:"",q.nLogs,q.st==="LOST"?(REASON[q.lostReason]||""):"",q.remark]);
  const csv = "﻿"+[H].concat(rows).map(r=>r.map(v=>{ v=String(v==null?"":v); return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; }).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv],{type:"text/csv"})); a.download = `Quotation_List_${ASOF}.csv`; a.click();
};
$("bPdf").onclick = () => {
  const w = window.open("", "_blank"); if (!w) return;
  const rows = cur.map(q => `<tr><td>${esc(q.no)}</td><td>${esc(q.cid || "")}</td><td>${esc(q.cust || "")}</td><td>${esc((ST[q.st] || {}).t || q.st)}</td><td class="r">${esc(fmtM(q.amount))}</td><td>${esc(q.sale || "")}</td></tr>`).join("");
  w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>ใบเสนอราคา</title><link rel="stylesheet" href="/shared/sales.css"><style>@media print{.noprint{display:none}}</style></head><body><main><h1>ใบเสนอราคา</h1><p class="noprint"><button class="btn primary" onclick="print()">พิมพ์หรือบันทึกเป็น PDF</button></p><table class="grid"><thead><tr><th>เลขที่</th><th>ลูกค้า</th><th>ชื่อ</th><th>สถานะ</th><th class="r">ยอด</th><th>Sale</th></tr></thead><tbody>${rows}</tbody></table></main></body></html>`);
  w.document.close();
};

/* ---------- deep link: #cid= / #qn= / #calid= / #rn= / #f= (ตัวกรองด่วน จากหน้าแดชบอร์ด) / #sale= ---------- */
const HASH_F = {
  WAIT: ()=>{ setSt(["WAIT","PARTIAL"]); },
  FU:   ()=>{ setSt(["WAIT","PARTIAL"]); extra=q=>q.fu&&q.fu.due; },
  LATE: ()=>{ setSt(["WAIT","PARTIAL"]); extra=q=>q.waitDays>WAIT_LATE; },
  EXPS: ()=>{ setSt(["WAIT","PARTIAL"]); extra=q=>q.exp==="S"; },
  HOT:  ()=>{ setSt(["WAIT","PARTIAL"]); extra=q=>q.fu&&q.fu.hot; },
  EXPX: ()=>{ setSt(["WAIT","PARTIAL"]); extra=q=>q.exp==="X"; },
  DRAFT:()=>{ setSt(["DRAFT"]); },
  LOST: ()=>{ setSt(["LOST"]); },
};
function applyHash(){
  const h = new URLSearchParams(location.hash.slice(1)); if (![...h.keys()].length) return;
  if (HASH_F[h.get("f")]) { extra=null; $("fYear").value=""; HASH_F[h.get("f")](); }
  if (h.get("sale") && !$("fSale").disabled) $("fSale").value = h.get("sale");
  if (h.get("cid")) $("fCid").value = h.get("cid");
  if (h.get("calid")||h.get("rn")) { $("fText").value = h.get("calid")||h.get("rn"); $("fYear").value=""; setSt(ST_ORDER); }
  if (h.get("qn")) { $("fQn").value = h.get("qn"); $("fYear").value=""; setSt(ST_ORDER); }
  if (h.get("cid")) { $("fYear").value=""; }
  page=1; render();
  if (h.get("qn") && cur.length===1) openQ(cur[0].no);
}
window.addEventListener("hashchange", applyHash);
started = true;
render(); applyHash();
if (location.hash === "#form" || location.hash.indexOf("#form&") === 0) $("bForm").click();
})();
