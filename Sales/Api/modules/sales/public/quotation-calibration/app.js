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

const FEES = ["Calibration Fee","Repair Fee","Training Fee","Product","Repair + Calibration","Product + Calibration"];
const FEE_ALIAS = {"Product Sale":"Product","Sale + Calibration":"Product + Calibration"};
const normFee = f => FEE_ALIAS[f] || f;
function quoteKind(fee){
  fee = normFee(fee);
  if (fee==="Repair Fee") return "repair";
  if (fee==="Repair + Calibration") return "repairCal";
  if (fee==="Training Fee") return "train";
  if (fee==="Product") return "product";
  if (fee==="Product + Calibration") return "saleCal";
  if (fee==="Rental Fee") return "rental";
  return "cal";
}
const FEE_TH = {"Calibration Fee":"ค่าสอบเทียบ","Repair Fee":"ค่าซ่อม","Training Fee":"ค่าอบรม","Product":"สินค้า","Repair + Calibration":"ซ่อม + สอบเทียบ","Product + Calibration":"สินค้า + สอบเทียบ","Product Sale":"สินค้า","Sale + Calibration":"สินค้า + สอบเทียบ","Rental Fee":"ค่าเช่า"};
const DELIV = {
  "Product": "ส่งสินค้า",
  "Product Sale": "ส่งสินค้า",
  "Training Fee": "วันอบรม",
  "Repair Fee": "ซ่อมเสร็จ",
  "Repair + Calibration": "ซ่อมและสอบเทียบ",
  "Product + Calibration": "ส่งสินค้าและเข้าสอบเทียบ",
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
async function getDoc(no){
  const d = await api("doc?no="+encodeURIComponent(no));
  d.st = UIST(d.st);
  if (d.fee) d.fee = normFee(d.fee);
  const fee = normFee(d.fee);
  if (fee === "Repair + Calibration") d.lines = expandPairLines(d.lines, "repairCal");
  else if (fee === "Product + Calibration") d.lines = expandPairLines(d.lines, "saleCal");
  else (d.lines || []).forEach(l => { unpackLineMeta(l); });
  return d;
}
const CUSTINFO = new Map();
async function custInfo(cid){
  if (!cid) return null;
  if (!CUSTINFO.has(cid)) { try { CUSTINFO.set(cid, await api("customer?cid="+encodeURIComponent(cid))); } catch(e) { return null; } }
  return CUSTINFO.get(cid);
}
const LINE_TYPES = ["In-Lab","On-site","SUB","-"];
const TYPE_TONE = {"In-Lab":"t-indigo","On-site":"t-info","SUB":"t-warning"};
const FAULT_SEP = "\nอาการเสีย: ";
const FEE_MARK = "\n§RC:";
function splitFault(desc){
  const s = String(desc == null ? "" : desc);
  const i = s.indexOf(FAULT_SEP);
  if (i < 0) return { desc: s, fault: "" };
  return { desc: s.slice(0, i), fault: s.slice(i + FAULT_SEP.length) };
}
function unpackLineMeta(l){
  if (l.svc || l.fault) return {};
  const feeAt = String(l.desc || "").indexOf(FEE_MARK);
  let raw = String(l.desc || ""), upCal = null, upRep = null;
  if (feeAt >= 0) {
    const [a, b] = raw.slice(feeAt + FEE_MARK.length).split("|");
    raw = raw.slice(0, feeAt);
    upCal = r2(+a || 0); upRep = r2(+b || 0);
  }
  const p = splitFault(raw);
  l.desc = p.desc;
  l.fault = p.fault;
  return { upCal, upRep };
}
function newPairId(){ return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
const SVC_LABEL = { cal: "ค่าสอบเทียบ", rep: "ค่าซ่อม", prod: "สินค้า" };
const isSvc = s => s === "cal" || s === "rep" || s === "prod";
const pairKindOf = fee => { const k = quoteKind(fee); return (k === "repairCal" || k === "saleCal") ? k : ""; };
function pairMateSvc(svc, kind){
  if (svc === "cal") return kind === "saleCal" ? "prod" : "rep";
  if (svc === "rep" || svc === "prod") return "cal";
  return "";
}
function baseName(desc){
  let s = String(desc || "")
    .replace(/\s*·\s*ค่าสอบเทียบ\s*$/,"")
    .replace(/\s*·\s*ค่าซ่อม\s*$/,"")
    .replace(/\s*·\s*สินค้า\s*$/,"")
    .trim();
  if (s === "ค่าสอบเทียบ" || s === "ค่าซ่อม" || s === "สินค้า") return "";
  return s;
}
function withSvcLabel(name, svc){
  const b = baseName(name);
  const tag = SVC_LABEL[svc] || "";
  if (!tag) return b;
  return b ? b + " · " + tag : tag;
}
const blankLine = o => Object.assign({ln:null,k:null,rc:null,calid:"",desc:"",fault:"",svc:"",pair:"",manuf:"",model:"",sn:"",disc:0,qty:1,up:0,last:null,tisi:"Not",anab:"ANAB",type:"-",cert:"Not",st:"SUBMIT",po:"",poDate:"",fc:"",inv:"",invDate:"",rn:"",lost:"",custId:""}, o);
function lineId(l){ return String(l.calid || (l.rc && l.rc.calid) || "").trim(); }
function newItem(o){
  const kind = quoteKind(Q && Q.fee);
  const cal = kind==="cal"||kind==="repairCal"||kind==="saleCal";
  const svc = o && o.svc;
  const type = o && o.type != null ? o.type : (svc === "rep" || svc === "prod" ? "-" : (cal ? "In-Lab" : "-"));
  return blankLine(Object.assign({type}, o));
}
/* คู่บรรทัด: Repair+Cal = ค่าซ่อมแล้วค่าสอบเทียบ · Product+Cal = สินค้า+ค่าสอบเทียบ */
function addPairItem(base){
  base = base || {};
  const kind = quoteKind(Q.fee);
  const pair = newPairId();
  const name = baseName(base.desc || "");
  const shared = {
    pair, manuf: base.manuf && base.manuf !== "-" ? base.manuf : "", model: base.model && base.model !== "-" ? base.model : "", sn: base.sn || "",
    k: base.k != null ? base.k : null, rc: base.rc || null, calid: base.calid || (base.rc && base.rc.calid) || "",
    qty: base.qty || 1, disc: base.disc || 0,
  };
  if (kind === "saleCal") {
    const upProd = base.upProd != null ? r2(+base.upProd || 0) : r2(+base.up || 0);
    const upCal = base.upCal != null ? r2(+base.upCal || 0) : 0;
    Q.lines.push(newItem(Object.assign({}, shared, {
      k: null, svc: "prod", desc: withSvcLabel(name, "prod"), up: upProd, last: base.last != null ? base.last : upProd || null,
      type: "-", anab: "Not", tisi: "Not", cert: "Not", fault: "",
    })));
    Q.lines.push(newItem(Object.assign({}, shared, {
      svc: "cal", desc: withSvcLabel(name, "cal"), up: upCal, last: null,
      type: base.type || "In-Lab", anab: base.anab || "ANAB", tisi: base.tisi || "Not", cert: base.cert || "Not", fault: "",
    })));
  } else {
    const upCal = base.upCal != null ? r2(+base.upCal || 0) : r2(+base.up || 0);
    const upRep = base.upRep != null ? r2(+base.upRep || 0) : 0;
    Q.lines.push(newItem(Object.assign({}, shared, {
      k: null, svc: "rep", desc: withSvcLabel(name, "rep"), up: upRep, last: null,
      type: "-", anab: "Not", tisi: "Not", cert: "Not", fault: base.fault || "",
    })));
    Q.lines.push(newItem(Object.assign({}, shared, {
      svc: "cal", desc: withSvcLabel(name, "cal"), up: upCal, last: base.last != null ? base.last : upCal || null,
      type: base.type || "In-Lab", anab: base.anab || "ANAB", tisi: base.tisi || "Not", cert: base.cert || "Not", fault: "",
    })));
  }
  return Q.lines.length - 1;
}
function inferSvcFromDesc(desc){
  const s = String(desc || "");
  if (/·\s*ค่าซ่อม\s*$/.test(s) || /^ค่าซ่อม$/.test(s.trim())) return "rep";
  if (/·\s*สินค้า\s*$/.test(s) || /^สินค้า$/.test(s.trim())) return "prod";
  if (/·\s*ค่าสอบเทียบ\s*$/.test(s) || /^ค่าสอบเทียบ$/.test(s.trim())) return "cal";
  return "";
}
function syncGear(a, b){
  if (!b.manuf && a.manuf) b.manuf = a.manuf;
  if (!b.model && a.model) b.model = a.model;
  if (!b.sn && a.sn) b.sn = a.sn;
  if (!b.calid && a.calid) b.calid = a.calid;
}
/* คืนแท็ก svc/pair + ข้อความ · แท็กบริการ (ช่องรายการโชว์แค่ชื่อ → อ่านฟอร์มแล้วแท็กหายได้) */
function ensurePairMeta(lines, kind){
  kind = kind || pairKindOf(Q && Q.fee);
  if (!kind || !lines || !lines.length) return lines || [];
  const sameGear = (a,b) => baseName(a.desc) === baseName(b.desc)
    && ["calid","sn","model","manuf","custId"].every(k=>!a[k] || !b[k] || a[k]===b[k]);
  lines.forEach(l => {
    if (!l.svc) l.svc = inferSvcFromDesc(l.desc);
    if (l.svc && l.svc !== "cal") l.svc = kind === "saleCal" ? "prod" : "rep";
    if (isSvc(l.svc)) l.desc = withSvcLabel(baseName(l.desc), l.svc);
  });
  lines.forEach((l, i) => {
    if (!l.svc || l.pair) return;
    const want = pairMateSvc(l.svc, kind);
    if (!want) return;
    const mate = lines.find((x, j) => j !== i && !x.pair && x.svc === want && sameGear(l,x));
    const pair = newPairId();
    l.pair = pair;
    if (mate) mate.pair = pair;
  });
  /* บรรทัดกำพร้า — จับเป็นคู่ติดกัน */
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    if (a.svc) continue;
    const b = lines[i + 1];
    const pair = newPairId();
    const nameA = baseName(a.desc);
    if (b && !b.svc && sameGear(a,b)) {
      const nameB = baseName(b.desc) || nameA;
      if (kind === "saleCal") {
        a.svc = "prod"; a.pair = pair; a.desc = withSvcLabel(nameA, "prod");
        a.type = "-"; a.anab = "Not"; a.tisi = "Not"; a.cert = "Not";
        b.svc = "cal"; b.pair = pair; b.desc = withSvcLabel(nameB, "cal");
        if (!b.type || b.type === "-") { b.type = "In-Lab"; if (b.anab === "Not") b.anab = "ANAB"; }
      } else {
        a.svc = "rep"; a.pair = pair; a.desc = withSvcLabel(nameA, "rep");
        a.type = "-"; a.anab = "Not"; a.tisi = "Not"; a.cert = "Not";
        b.svc = "cal"; b.pair = pair; b.desc = withSvcLabel(nameB, "cal");
        if (!b.type || b.type === "-") { b.type = "In-Lab"; if (b.anab === "Not") b.anab = "ANAB"; }
      }
      syncGear(a, b);
      i++;
    } else {
      a.svc = kind === "saleCal" ? "prod" : "rep";
      a.pair = pair;
      a.desc = withSvcLabel(nameA, a.svc);
      if (a.svc === "cal" && (!a.type || a.type === "-")) { a.type = "In-Lab"; if (a.anab === "Not") a.anab = "ANAB"; }
      if (a.svc === "prod" || a.svc === "rep") { a.type = "-"; a.anab = "Not"; a.tisi = "Not"; a.cert = "Not"; }
    }
  }
  return lines;
}
/* Repair+Cal: เรียงในแต่ละคู่ให้ค่าซ่อมอยู่ก่อน ค่าสอบเทียบ */
function sortRepairCalPairOrder(lines){
  const used = new Set(), out = [];
  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) continue;
    const l = lines[i];
    if (!l.pair) { out.push(l); used.add(i); continue; }
    const idxs = [];
    lines.forEach((x, j) => { if (x.pair === l.pair) idxs.push(j); });
    idxs.forEach(j => used.add(j));
    const members = idxs.map(j => lines[j]);
    out.push(...members.filter(x => x.svc === "rep"), ...members.filter(x => x.svc === "cal"), ...members.filter(x => x.svc !== "rep" && x.svc !== "cal"));
  }
  lines.length = 0;
  lines.push(...out);
  return lines;
}
function expandPairLines(lines, kind){
  const out = [];
  for (const raw of lines || []) {
    const l = blankLine(raw);
    const fees = unpackLineMeta(l);
    if (!l.svc) l.svc = inferSvcFromDesc(l.desc);
    if (kind === "repairCal" && fees.upCal != null && !l.svc) {
      const pair = newPairId();
      const name = baseName(l.desc);
      out.push(blankLine(Object.assign({}, l, {
        ln: null, k: null, pair, svc: "rep", desc: withSvcLabel(name, "rep"), up: fees.upRep, fault: l.fault || "",
        type: "-", anab: "Not", tisi: "Not", cert: "Not",
      })));
      out.push(blankLine(Object.assign({}, l, {
        pair, svc: "cal", desc: withSvcLabel(name, "cal"), up: fees.upCal, fault: "",
      })));
      continue;
    }
    out.push(l);
  }
  ensurePairMeta(out, kind);
  if (kind === "repairCal") sortRepairCalPairOrder(out);
  return out;
}
function lineNeedsFault(l, f){
  return !!f.fault && (!f.pairLines || l.svc === "rep");
}
function pairIndexes(i){
  const l = Q.lines[i];
  if (!l || !l.pair) return [i];
  return Q.lines.map((x, j) => x.pair === l.pair ? j : -1).filter(j => j >= 0);
}
function blankQuote(){
  return { no:"", isNew:true, rev:0, st:"DRAFT", legacy:false, date:ASOF, cn:"", branch:BRANCH[0], sender:SENDER[0], quoteBy:(window.AUTH&&AUTH.name)||"", appr:APPR[0],
    recall:false, ref:false, refNo:"", fee:FEES[0], project:FEES[0], referSale:"", validity:"30 Days", delivery:"7 - 14 Days", deliverTo:"",
    cust:"", cid:"", contact:"", addr:"", telC:"", email:"", reference:"", credit:"Credit", due:addDays(ASOF,30), term:"Credit 30 Days", discPerItem:true,
    special:0, specialMode:"baht", specialPct:0, curr:"THB", cnFile:"", poFile:"", remark:"", noteItem:"", lines:[], hasCost:false,
    cost:{onDate:"",area:"",eng:0,engN:0,lead:0,leadN:0,oil:0,km:0,trans:"",transC:0,transN:0,hotel:"",hotelC:0,hotelN:0,com:0,others:0,sub:0,remark:"",pCost:0,pCom:0,pTax:0,pOthers:0,pRemark:""},
    logs:[], hist:[], revs:[] };
}

/* ---------- state ---------- */
let Q = null, edit = false, costEdit = false, editRow = -1, selRows = new Set(), lastNo = "";
const fold = { cost:false, notes:false };
const lineTotal = QuoteMoney.line;
const lineSub = q => QuoteMoney.totals(q).sub;
function docDisc(q){ const d=QuoteMoney.totals(q); return {...d, baht:d.special}; }
function totals(q){ return QuoteMoney.totals(q, PCal.form().vat); }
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
  try {
    const q = await getDoc(no);
    flushDraft();
    Q = q; lastNo = q.no;
    edit = !!opts.edit; costEdit = false; editRow = -1; selRows.clear();
    await maybeRestore(opts.skipRestore);
    if (Q !== q) return false;
  }
  catch(e) { toast(e.message); return false; }
  finally { busy(false); }
  if (location.hash !== "#qn="+encodeURIComponent(Q.no)) history.replaceState(null, "", "#qn="+encodeURIComponent(Q.no));
  render(); return true;
}
const leaveOk = () => !(edit || costEdit) || confirm("ยังไม่ได้บันทึกการแก้ไข ต้องการออกจากใบนี้หรือไม่?");
$("bOpen").onclick = ()=>{ const n=$("openNo").value.trim().toUpperCase(); if(n && leaveOk()) open(n); };
$("openNo").addEventListener("keydown", e=>{ if(e.key==="Enter") $("bOpen").click(); });
const step = d => { if(!Q||Q.isNew||!leaveOk()) return; const i=NUMS.indexOf(Q.no); if(i<0) return; const j=i+d; if(j>=0&&j<NUMS.length) open(NUMS[j]); };
$("bPrev").onclick = ()=>step(1); $("bNext").onclick = ()=>step(-1);
$("bNew").onclick = ()=>newQuote();
/* กติกาแก้ใบ (lock จาก server) : STATUS = ได้ PO ขึ้นไป / ปิดแล้ว  LEGACY = ใบจากโปรแกรมเดิม  REV = ส่งแล้ว ต้องออก Revision ก่อน */
const LOCK_MSG = {
  STATUS: "ใบนี้ได้ PO / รับงาน / ปิดแล้ว แก้หัวใบ ราคา รายการ และต้นทุนไม่ได้ (บันทึกสถานะ การติดตาม และไฟล์ได้)",
  LEGACY: "ใบจากโปรแกรมเดิม หัวใบและรายการแก้ที่โปรแกรมเดิม ที่นี่แก้ได้เฉพาะต้นทุน สถานะ และการติดตาม",
  REV: "ใบนี้ส่งลูกค้าแล้ว ถ้าจะแก้ราคาหรือรายการ ให้ออก Revision ก่อน (ต้นทุนแก้ได้เลย)",
};
const docLock = () => (Q && !Q.isNew && Q.lock) || "";
function startCost(){ readForm(); costEdit = true; fold.cost = true; render(); const c = $("sCost"); if (c) c.scrollIntoView({behavior:"smooth"}); }
function startEdit(o){ o = o || {};
  const lk = docLock();
  if (lk) { if (o.fold === "cost" && lk !== "STATUS") startCost(); else toast(LOCK_MSG[lk]); return; }
  readForm(); edit = true; if (o.row != null) editRow = o.row; if (o.fold) fold[o.fold] = true; selRows.clear(); render(); }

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
  const low = q.lines.map((l, i) => cheap(l) ? i + 1 : 0).filter(Boolean);
  if (low.length) return "บรรทัด " + low.join(", ") + " ราคาต่ำกว่าครั้งก่อนเกิน 10%";
  if (q.lines.some(l => l.type === "SUB") && !(+q.cost.sub > 0)) return "มีบรรทัดจ้างช่วง ต้องใส่ต้นทุนจ้างภายนอกก่อนส่ง";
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
  if (q.lines.some(l => l.type === "SUB") && !(+q.cost.sub > 0)) bad("มีบรรทัดจ้างช่วง ต้องใส่ต้นทุนจ้างภายนอกในส่วนต้นทุน");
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
  if (saved && q.lock) badges.push(`<span class="badge s-DRAFT" title="${esc(LOCK_MSG[q.lock])}">${q.lock === "REV" ? "ส่งแล้ว · แก้ผ่าน Revision" : q.lock === "LEGACY" ? "แก้ได้เฉพาะต้นทุน" : "ล็อกการแก้ไข"}</span>`);
  if (saved && q.openDisc) badges.push(`<a class="badge s-LOST" href="${reviewHref()}#disc" style="text-decoration:none" title="ต้องตกลงกับลูกค้าก่อนรับงาน">ไม่ตรงกับสัญญา ${q.openDisc} เรื่อง</a>`);
  let acts = "";
  if (!edit && !costEdit && saved) {
    const send = label => `<button class="btn primary" data-a="send" ${why ? `disabled title="${esc(why)}"` : ""}>${label}</button>`;
    const lk = q.lock, canRev = !q.legacy && lk !== "STATUS";
    const primary = lk === "STATUS" ? ""
      : lk === "LEGACY" ? `<button class="btn" data-a="cost">แก้ต้นทุน</button>`
      : lk === "REV" ? `<button class="btn" data-a="cost">แก้ต้นทุน</button><button class="btn primary" data-a="revise" title="เก็บฉบับที่ส่งไว้ในประวัติ แล้วเปิดฉบับใหม่ให้แก้">ออก Revision เพื่อแก้</button>`
      : st === "DRAFT" ? `<button class="btn" data-a="edit">แก้ไข</button>${send("ส่งให้ลูกค้า")}`
      : st === "SUBMIT" && q.unsentRev ? `<button class="btn" data-a="edit">แก้ไข</button>${send("ส่งฉบับแก้ไข")}`
      : `<button class="btn primary" data-a="edit">แก้ไข</button>`;
    acts = `<button class="btn" data-a="print">พิมพ์</button>
      <a class="btn" href="../quotation/jobcard.html#qn=${encodeURIComponent(q.no)}" target="_blank" title="ใบงานสำหรับช่าง ไม่มีราคา">Job Card</a>
      <details class="dd"><summary class="btn">อื่น ๆ ▾</summary><div class="ddm">
        <button data-a="mail">ส่งอีเมล</button>
        <button data-a="copy">คัดลอกเป็นใบใหม่</button>
        ${canRev ? `<button data-a="revise" title="เก็บฉบับเดิมไว้ในประวัติแล้วเพิ่มเลข Revision">ออก Revision</button>` : ""}
        <hr>
        ${isCal(q) ? `<a href="${reviewHref()}">ทบทวนสัญญา</a>` : ""}
        <a href="${apprHref()}">ขออนุมัติ / ดูการอนุมัติ</a>
        ${q.canWithdraw ? `<button data-a="withdraw" title="เช่น จะแก้ราคาก่อนแล้วค่อยขอใหม่">ถอนคำขออนุมัติ</button>` : ""}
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
  </div>${saved && q.lock && !edit ? `<div class="hint info" style="margin:8px 0 0">${esc(LOCK_MSG[q.lock])}</div>` : ""}<ol class="steps">${stepsOf(q).map(([c,t])=>`<li class="${c}">${esc(t)}</li>`).join("")}</ol>`;
}
$("head").addEventListener("click", async e=>{ const b=e.target.closest("[data-a]"); if(!b || b.disabled) return; const a=b.dataset.a;
  const dd = b.closest("details"); if (dd) dd.open = false;
  if (a==="edit") startEdit();
  else if (a==="cost") startCost();
  else if (a==="withdraw"){ const why = prompt("ถอนคำขออนุมัติของ " + Q.no + "\nเหตุผล (ไม่บังคับ)", ""); if (why === null) return;
    if (!(await call("approve-withdraw", {no:Q.no, reason:why.trim()}))) return; await open(Q.no); toast("ถอนคำขออนุมัติแล้ว แก้ใบแล้วขอใหม่ได้"); }
  else if (a==="send"){ const err=validate(); if(err){ toast(err); return; }
    const again = !!Q.unsentRev;
    if (!(await call("status", {no:Q.no, st:"SUBMIT"}))) return;
    await open(Q.no); toast(again ? "ส่งฉบับแก้ไขแล้ว" : "สถานะ: ส่งแล้ว รอ PO · เริ่มนับวันแจ้งเตือนติดตาม 3/7/14/30 วัน"); }
  else if (a==="copy"){ const r = await call("copy", {no:Q.no}); if(!r) return; await loadLookups(); await open(r.no, {edit:true}); toast("คัดลอกเป็น "+r.no+" แล้ว (ไม่คัดลอกเครื่องจาก Recall / สถานะ / PO) แก้ไขแล้วกดบันทึก"); }
  else if (a==="revise"){ if(!confirm(`เก็บ Rev. ${Q.rev} ไว้ในประวัติ แล้วออก Rev. ${Q.rev+1} ?`)) return;
    if (!(await call("revision", {no:Q.no}))) return; await open(Q.no, {edit:true}); toast("Revision "+Q.rev+" แก้ไขแล้วกดบันทึก"); }
  else if (a==="delete"){ if(!confirm("ลบใบร่าง "+Q.no+" ทั้งใบ?")) return;
    if (!(await call("delete", {no:Q.no}))) return; const no = Q.no; await loadLookups(); toast("ลบ "+no+" แล้ว"); lastNo = ""; if (NUMS.length) open(NUMS[0]); else newQuote(); }
  else if (a==="print"){ await printQuote(); }
  else if (a==="mail"){ mailDlg(); }
});
document.addEventListener("click", e=>{ document.querySelectorAll("details.dd[open]").forEach(d=>{ if(!d.contains(e.target)) d.open=false; }); });

/* ---------- แถบบันทึก ---------- */
function renderSaveBar(){
  const bar = $("saveBar");
  bar.hidden = !(edit || costEdit);
  if (bar.hidden) return;
  bar.innerHTML = `<div><span class="badge t-warning">${Q.isNew ? "ใบใหม่ ยังไม่บันทึก" : costEdit ? "กำลังแก้ต้นทุน ยังไม่บันทึก" : "กำลังแก้ไข ยังไม่บันทึก"}</span>
    <span class="lmeta" id="draftStatus" role="status" style="flex:1">${esc(draft?.status || "เก็บร่างอัตโนมัติ 7 วัน")}</span>
    <button class="btn" data-a="undo">ยกเลิกการแก้</button><button class="btn primary" data-a="save">บันทึก</button></div>`;
}
$("saveBar").addEventListener("click", async e=>{ const b=e.target.closest("[data-a]"); if(!b) return;
  if (b.dataset.a==="undo"){
    const no = Q.no || lastNo;
    await clearDraft();
    edit = costEdit = false;
    if (no) await open(no, {skipRestore:no===Q.no}); else await newQuote();
  }
  else if (b.dataset.a==="save" && costEdit){ if (await saveCost()) toast("บันทึกต้นทุนแล้ว"); }
  else if (b.dataset.a==="save"){ const wasNew = Q.isNew; if (await saveDoc()) toast(wasNew ? "สร้าง "+Q.no+" แล้ว" : "บันทึกแล้ว"); }
});
async function newQuote(){
  if(!leaveOk()) return;
  flushDraft();
  const q = Q = blankQuote();
  edit=true; costEdit=false; editRow=-1; selRows.clear();
  busy(true);
  try { await maybeRestore(); } finally { busy(false); }
  if (Q !== q) return;
  history.replaceState(null, "", "#new"); render();
}
function validate(){ if(!Q.cust) return "กรุณาเลือกลูกค้า"; if(!Q.lines.length) return "ยังไม่มีรายการ"; if(!Q.quoteBy) return "กรุณาเลือกผู้เสนอ"; return ""; }
/* บันทึกหัวใบ+รายการ · คืน true เมื่อสำเร็จ (เปิดใบล่าสุดแล้ว) */
async function saveDoc(){
  readForm();
  const err = validate(); if (err) { toast(err); return false; }
  const wasNew = Q.isNew;
  const r = await call("doc", payload()); if (!r) return false;
  await clearDraft();
  edit = false; Q.no = r.no; Q.isNew = false; Q.version = r.version;
  if (wasNew) await loadLookups().catch(e=>toast(e.message));
  return !!(await open(r.no, {skipRestore:true}));
}
async function saveCost(){
  readForm();
  const r = await call("cost", { no: Q.no, version:Q.version, cost: Q.cost, costNew: !Q.hasCost });
  if (!r) return false;
  await clearDraft();
  costEdit = false;
  return !!(await open(Q.no, {skipRestore:true}));
}
/* พิมพ์: บันทึก/โหลดข้อมูลล่าสุดจากฐานก่อน แล้วค่อยเปิดหน้าพิมพ์ */
async function printQuote(){
  if (costEdit) {
    if (!(await saveCost())) return;
  } else if (edit || Q.isNew) {
    if (!(await saveDoc())) return;
  } else if (Q.no) {
    if (!(await open(Q.no, {skipRestore:true}))) return;
  } else {
    toast("บันทึกใบก่อนจึงจะพิมพ์ได้"); return;
  }
  try { PCal.print(Q, $("printArea")); } catch(e) { toast(e.message); }
}
const headerKeys = ["date","cn","branch","sender","quoteBy","appr","recall","ref","refNo","fee","project","referSale","validity","delivery","deliverTo","cid","cust","contact",
  "addr","telC","email","reference","credit","due","term","discPerItem","special","specialMode","specialPct","curr","cnFile","poFile","remark","noteItem"];
function payload(){
  if (pairKindOf(Q.fee)) ensurePairMeta(Q.lines);
  const d = docDisc(Q); Q.special = d.baht; Q.specialMode = d.mode; Q.specialPct = d.mode==="pct" ? d.pct : 0;
  const h = Object.fromEntries(headerKeys.map(k=>[k,Q[k]]));
  return { no:Q.isNew?null:Q.no, version:Q.version, h, cost:Q.cost, costNew:!Q.hasCost,
    lines:Q.lines.map(l=>{
      const f = kindFlags();
      return {ln:l.ln, k:l.k, calid:lineId(l), desc:l.svc ? baseName(l.desc) : l.desc,
        svc:f.pairLines ? l.svc : "", pair:f.pairLines ? l.pair : "", fault:lineNeedsFault(l,f) ? l.fault : "",
        manuf:l.manuf, model:l.model, sn:l.sn, disc:l.disc, qty:l.qty, up:l.up, last:l.last, tisi:l.tisi, anab:l.anab, type:l.type, cert:l.cert, custId:l.custId && l.custId!==Q.cid ? l.custId : ""};
    }) };
}

/* ---------- ร่าง 7 วัน แยกฐาน / ผู้ใช้ / ใบ ---------- */
let draft = null;
function draftState(d, text){
  d.status = text;
  if (d === draft && $("draftStatus")) $("draftStatus").textContent = text;
}
function draftBody(){
  const fields = Object.fromEntries(headerKeys.map(k=>[k,Q[k]]));
  return JSON.stringify({q:{...fields, no:Q.no, version:Q.version, cost:Q.cost, lines:Q.lines}, costOnly:costEdit});
}
function stashDraft(){
  const d = draft;
  if (!d || d.closed || d.owner !== Q || (!edit && !costEdit) || !d.ready) return;
  clearTimeout(d.timer);
  d.timer = setTimeout(flushDraft, 700);
}
function flushDraft(){
  const d = draft;
  if (!d?.timer || d.owner !== Q) return;
  clearTimeout(d.timer); d.timer = null;
  if (!edit && !costEdit) return;
  readForm();
  const body = draftBody();
  if (body === d.last) return;
  d.last = body;
  const data = {...JSON.parse(body), at:Date.now(), draftVersion:d.version};
  let local = false;
  try { localStorage.setItem(d.key, JSON.stringify(data)); local = true; } catch(e) { /* storage unavailable */ }
  draftState(d, "กำลังเก็บร่าง…");
  // Queue snapshots, not mutable Q: a slow response must not touch a different quotation.
  d.pending = d.pending.then(async ()=>{
    if (d.closed) return;
    try {
      const r = await api("editor-draft", {...data, no:d.no, draftVersion:d.version});
      d.version = r.draftVersion;
      if (d.last !== body) return;
      try { localStorage.removeItem(d.key); } catch(e) { /* optional fallback */ }
      draftState(d, "เก็บร่างบนเซิร์ฟเวอร์แล้ว · กู้คืนได้ 7 วัน");
    } catch(e) {
      if (d.last !== body) return;
      d.last = null;
      draftState(d, (local ? "เก็บร่างในเครื่องเท่านั้น" : "เก็บร่างไม่ได้") +
        (e.status === 409 ? " · "+e.message : " · เชื่อมต่อใหม่เพื่อลองอีกครั้ง"));
    }
  });
}
async function clearDraft(){
  const d = draft;
  if (!d) return;
  d.closed = true; clearTimeout(d.timer); d.timer = null;
  try { localStorage.removeItem(d.key); } catch(e) { /* optional fallback */ }
  await d.pending;
  if (d.version) {
    try { await api("editor-draft", {no:d.no, clear:true, draftVersion:d.version}); }
    catch(e) { toast("ลบร่างบนเซิร์ฟเวอร์ไม่ได้ · "+e.message); }
  }
}
async function maybeRestore(skip){
  const no = Q.no || "", key = `qt-draft:${DB}:${window.AUTH.login}:${no || "new"}`;
  const prior = draft;
  const d = draft = {no, key, owner:Q, last:draftBody(), pending:Promise.resolve(), ready:false};
  if (prior?.key === key) await prior.pending;
  let remote, local;
  try { remote = await api("editor-draft?no="+encodeURIComponent(no)); }
  catch(e) { d.status = "ยังโหลดร่างจากเซิร์ฟเวอร์ไม่ได้"; }
  if (d !== draft) return;
  d.ready = true;
  try {
    local = JSON.parse(localStorage.getItem(key));
    if (local && Date.now()-local.at > 7*86400000) { localStorage.removeItem(key); local = null; }
  } catch(e) { /* optional fallback */ }
  d.version = remote?.draftVersion || null;
  const saved = local?.q && (!remote || local.at > remote.at) ? local : remote;
  if (!saved || skip) return;
  const q = saved.q;
  if (q.no !== no || q.version !== Q.version || (saved.costOnly ? docLock()==="STATUS" : docLock())) {
    toast("พบร่างเก่า แต่ใบถูกเปลี่ยนหรือถูกล็อกแล้ว จึงเปิดฉบับล่าสุด");
    return;
  }
  if (!confirm("พบร่างเมื่อ "+new Date(saved.at).toLocaleString("th-TH")+" ต้องการกู้คืนหรือไม่?")) return;
  if (saved.costOnly) { Q.cost = q.cost; costEdit = true; edit = false; fold.cost = true; }
  else {
    for (const k of headerKeys) if (k in q) Q[k] = q[k];
    Q.cost = q.cost;
    const pk = pairKindOf(Q.fee);
    Q.lines = pk ? expandPairLines(q.lines, pk) : q.lines;
    edit = true;
  }
  d.status = "กู้คืนร่างแล้ว · ยังไม่ได้บันทึกใบ";
  if (saved === remote) d.last = draftBody();
}
document.addEventListener("input", stashDraft);
document.addEventListener("change", stashDraft);
window.addEventListener("online", stashDraft);
window.addEventListener("pagehide", flushDraft);
document.addEventListener("visibilitychange", ()=>{ if (document.hidden) flushDraft(); });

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
  if (pairKindOf(q.fee)) {
    ensurePairMeta(q.lines);
    if (quoteKind(q.fee) === "repairCal" && editRow < 0) sortRepairCalPairOrder(q.lines);
  }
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
      <div class="w2"><label for="cSender">ผู้ส่ง</label>${sel("cSender",SENDER,q.sender)}</div>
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
  $("cFee").onchange = ()=>{
    readForm();
    if (pairKindOf(Q.fee)) ensurePairMeta(Q.lines);
    else Q.lines.forEach(l=>{ if(l.svc) { l.desc=baseName(l.desc); l.pair=l.svc=""; } });
    render();
  };
  $("cRecall").onchange = e=>{ readForm(); if(e.target.checked){ if(!Q.cid){ e.target.checked=false; Q.recall=false; toast("เลือกลูกค้าก่อน แล้วติ๊ก Recall"); return; } openRecall(); } else { Q.recall=false; render(); } };
  $("cRef").onchange = e=>{ $("cRefNo").style.display = e.target.checked?"":"none"; };
  $("cRefNo").onchange = async ()=>{ const no=$("cRefNo").value.trim().toUpperCase(); if(!no) return; readForm();
    let r; try { busy(true); r = await getDoc(no); } catch(e) { toast("ไม่พบ QN อ้างอิง "+no); return; } finally { busy(false); }
    const pairs = new Map();
    Q.lines = Q.lines.concat(r.lines.map(l=>{
      const paired = l.pair && pairKindOf(Q.fee);
      if (paired && !pairs.has(l.pair)) pairs.set(l.pair,newPairId());
      return blankLine({calid:l.calid||"",desc:l.svc && !paired ? baseName(l.desc) : l.desc,
        svc:paired ? l.svc : "", pair:paired ? pairs.get(l.pair) : "", fault:l.fault||"",
        manuf:l.manuf,model:l.model,sn:l.sn,disc:l.disc,qty:l.qty,up:l.up,last:l.up,tisi:l.tisi,anab:l.anab,type:l.type,cert:l.cert,custId:l.custId||""});
    }));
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
  if (!edit && !costEdit) return; const g=id=>$(id)?$(id).value:undefined, set=(k,v)=>{ if(v!==undefined) Q[k]=v; };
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
  /* ดึงค่าจากช่องรายการที่กำลังแก้ (เช่น ID) ก่อนบันทึก — ไม่รอแค่ change/blur */
  if (edit) {
    document.querySelectorAll("#sItems tr[data-i] [data-f]").forEach(el=>{
      const tr = el.closest("tr[data-i]"); if (!tr) return;
      const l = Q.lines[+tr.dataset.i]; if (!l) return;
      const fk = el.dataset.f;
      if (fk === "ab") { setAb(l, el.value); return; }
      l[fk] = ["disc","qty","up"].includes(fk) ? (+el.value||0) : el.value;
      if (fk==="disc") { if (l.disc<0) l.disc=0; if (l.disc>100) l.disc=100; Q.discPerItem=true; }
      if (fk==="custId") l.custId = String(l.custId||"").trim()===Q.cid ? "" : String(l.custId||"").trim();
      if (fk==="calid") l.calid = String(l.calid||"").trim();
    });
    if (editRow >= 0) {
      const l = Q.lines[editRow];
      if (l && l.pair) {
        ["manuf","model","sn","qty","calid"].forEach(fk=>{
          Q.lines.forEach(x=>{ if (x.pair===l.pair && x!==l) x[fk]=l[fk]; });
        });
        /* ช่องรายการมีแค่ชื่อเครื่อง — ใส่แท็กกลับ + ซิงก์ชื่อให้คู่ */
        if (isSvc(l.svc)) {
          const name = baseName(l.desc);
          Q.lines.forEach(x => { if (x.pair === l.pair && isSvc(x.svc)) x.desc = withSvcLabel(name, x.svc); });
        }
      }
    }
    if (pairKindOf(Q.fee)) ensurePairMeta(Q.lines);
  }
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
  const checked = new Set([...inQ].filter(id => xs.some(x => +x.id === id)));
  const matchRc = (x, q) => {
    if (!q) return true;
    const hay = [x.calid, x.desc, x.manuf, x.model, x.sn, x.rn, x.oldqn, x.sale, x.inQn, x.due, x.st].join("\u0001").toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(t => hay.includes(t));
  };
  const rowHtml = (x, i) => {
    const u = x.inQn && x.inQn !== Q.no ? x.inQn : "", mine = inQ.has(+x.id), d = days(ASOF, x.due), dis = u || mine || !edit;
    return `<tr><td><input type="checkbox" data-k="${i}" ${dis?"disabled":""} ${checked.has(+x.id)||mine?"checked":""} aria-label="เลือก ${esc(x.calid)}"></td><td><b>${esc(x.calid)}</b></td><td>${esc(x.desc)}</td><td>${esc(x.manuf)}</td><td>${esc(x.model)}</td><td>${esc(x.sn)}</td><td>${fmtD(x.due)}</td>
      <td>${u?`<span class="badge src-R">อยู่ใน ${esc(u)}</span>`:mine?'<span class="badge s-PO">อยู่ในใบนี้</span>':d<0?`<span class="badge s-LOST">เกิน ${-d} วัน</span>`:`<span class="badge s-WAIT">อีก ${d} วัน</span>`}</td><td>${esc(x.rn)}</td><td>${esc(x.oldqn)}</td><td class="r">${fmtM(x.price)}</td></tr>`;
  };
  showModal(`<h3>เลือกเครื่องที่ครบกำหนดจาก Recall · ${esc(Q.cust)}</h3>`, `<div class="mcont"><div class="hint info">ระบบจะเติม <b>ชื่อเครื่อง + Cal. ID, ยี่ห้อ, รุ่น, SN, ราคาครั้งก่อน</b> และตั้งผู้เสนอตาม Sale ที่ดูแลเครื่อง</div>
    ${xs.length?`<div class="addbar" style="padding:8px 0;border:0"><input type="search" id="rQ" placeholder="ค้นหา QN, RN, Cal. ID, ชื่อเครื่อง, ยี่ห้อ, รุ่น, SN …" aria-label="ค้นหาเครื่องจาก Recall"><span id="rHit" class="lmeta"></span></div>
    <div class="gridwrap" style="max-height:420px"><table><thead><tr><th><input type="checkbox" id="rAll" ${edit?"":"disabled"} aria-label="เลือกทั้งหมดที่เห็น"></th><th>Cal. ID</th><th>ชื่อเครื่อง</th><th>ยี่ห้อ</th><th>รุ่น</th><th>SN</th><th>ครบกำหนด</th><th>สถานะ</th><th>RN เดิม</th><th>QN เดิม</th><th class="r">ราคาครั้งก่อน</th></tr></thead><tbody id="rBody"></tbody></table></div>`
      : `<div class="empty">ลูกค้ารายนี้ไม่มีเครื่องที่ครบกำหนดในช่วง -180 ถึง +120 วัน</div>`}</div>
    <div class="mfoot"><span id="rSum" class="lmeta"></span><span class="sp"></span>${edit?"":`<span class="lmeta">กดแก้ไขก่อน จึงจะเพิ่มเครื่องลงใบนี้ได้</span>`}<button class="btn" data-close>ปิด</button>${edit?`<button class="btn primary" id="rOk">เพิ่มรายการ</button>`:""}</div>`);
  if (!xs.length) return;
  const paint = () => {
    const q = ($("rQ").value || "").trim();
    const rows = xs.map((x, i) => ({ x, i })).filter(({ x }) => matchRc(x, q));
    $("rBody").innerHTML = rows.length
      ? rows.map(({ x, i }) => rowHtml(x, i)).join("")
      : `<tr><td colspan="11" class="empty">ไม่พบเครื่องที่ตรงกับ “${esc(q)}”</td></tr>`;
    $("rHit").textContent = q ? `แสดง ${fmtN(rows.length)} / ${fmtN(xs.length)}` : `ทั้งหมด ${fmtN(xs.length)} เครื่อง`;
    const all = $("rAll");
    if (all) {
      const boxes = [...document.querySelectorAll("#rBody input[data-k]:not(:disabled)")];
      all.checked = boxes.length > 0 && boxes.every(c => c.checked);
      all.indeterminate = boxes.some(c => c.checked) && !all.checked;
    }
    sum();
  };
  const picked = () => [...checked].map(id => xs.find(x => +x.id === id)).filter(x => x && !inQ.has(+x.id) && !(x.inQn && x.inQn !== Q.no));
  const sum = () => { const c = picked(); $("rSum").textContent = c.length ? `เลือก ${c.length} เครื่อง · ${fmtM(c.reduce((s, x) => s + x.price, 0))} บาท` : ""; };
  $("mBody").onchange = e => {
    if (e.target.id === "rAll") {
      document.querySelectorAll("#rBody input[data-k]:not(:disabled)").forEach(c => {
        c.checked = e.target.checked;
        const id = +xs[+c.dataset.k].id;
        if (e.target.checked) checked.add(id); else checked.delete(id);
      });
      sum();
      return;
    }
    if (e.target.matches("input[data-k]")) {
      const id = +xs[+e.target.dataset.k].id;
      if (e.target.checked) checked.add(id); else checked.delete(id);
      paint();
    }
  };
  $("rQ").oninput = paint;
  if ($("rOk")) $("rOk").onclick = ()=>{ const c=picked();
    if(!c.length){ closeModal(); if(!Q.lines.some(l=>l.k!=null)){ Q.recall=false; render(); } return; }
    Q.recall=true;
    c.forEach(x=>{
      const base = {k:x.id, rc:{calid:x.calid, due:x.due, rn:x.rn, oldqn:x.oldqn}, calid:x.calid || "", desc:x.desc || "", manuf:x.manuf, model:x.model, sn:x.sn, up:r2(x.price), last:r2(x.price)};
      if (kindFlags().pairLines) addPairItem(base);
      else Q.lines.push(newItem(base));
    });
    const cnt={}; c.forEach(x=>{ if(x.sale) cnt[x.sale]=(cnt[x.sale]||0)+1; }); const top=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0]; if(top) Q.quoteBy=top;
    if (Q.fee==="Calibration Fee" && (!Q.project||Q.project==="Calibration Fee")) Q.project = "Calibration Fee - Recall "+c.length+" เครื่อง";
    closeModal(); toast(`เพิ่ม ${c.length} เครื่องจาก Recall แล้ว`); render(); };
  paint();
  $("rQ").focus();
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
function kindFlags(){
  const kind = quoteKind(Q.fee);
  const pairLines = kind==="repairCal"||kind==="saleCal";
  const cal = kind==="cal"||kind==="repairCal"||kind==="saleCal";
  return {
    cal,
    /* ID (CalID) เฉพาะใบสอบเทียบ · ไม่ใช้กับ Product / Training Fee / Repair Fee */
    idCol: cal,
    gear: kind==="cal"||kind==="repair"||kind==="repairCal"||kind==="saleCal",
    modelCol: kind==="product"||kind==="rental",
    fault: kind==="repair"||kind==="repairCal",
    pairLines,
    /* คอลัมน์แท็กบริการ อยู่ระหว่าง # กับ รายการ */
    svcCol: pairLines,
  };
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
const AB_OPTS = ["ANAB", "TISI", "Not"];
function abOf(l){
  if (l.anab === "ANAB") return "ANAB";
  if (l.tisi === "TISI") return "TISI";
  return "Not";
}
function setAb(l, v){
  if (v === "ANAB") { l.anab = "ANAB"; l.tisi = "Not"; }
  else if (v === "TISI") { l.anab = "Not"; l.tisi = "TISI"; }
  else { l.anab = "Not"; l.tisi = "Not"; }
}
function lineCols(f){
  let n = 7; /* # รายการ จำนวน ราคา ส่วนลด รวม ปุ่ม */
  if (f.idCol) n += 1; /* คอลัมน์ ID */
  if (f.svcCol) n += 1; /* คอลัมน์แท็กบริการ */
  if (f.gear) n += 3; else if (f.modelCol) n += 1;
  if (f.cal) n += 3; /* ประเภท AB เอกสาร */
  return n;
}
function svcBadge(l){
  if (l.svc === "cal") return `<span class="svc-tag badge t-info">ค่าสอบเทียบ</span>`;
  if (l.svc === "rep") return `<span class="svc-tag badge t-warning">ค่าซ่อม</span>`;
  if (l.svc === "prod") return `<span class="svc-tag badge t-teal">สินค้า</span>`;
  return "";
}
function faultSpan(f){ return 1 + (f.gear ? 3 : f.modelCol ? 1 : 0); } /* รายการ → S/N */
function faultRow(i, f, inner, stat, skipNum){
  const span = faultSpan(f); /* รายการ → S/N */
  const total = lineCols(f) + (stat ? 5 : 0);
  const svcPad = f.svcCol ? "<td class=\"svc-cell\"></td>" : "";
  const idPad = f.idCol ? "<td class=\"id-cell\"></td>" : "";
  if (skipNum) {
    /* # (และ checkbox ถ้ามี) ถูก rowspan จากแถว tag แล้ว — เว้นแท็ก(+ID) แล้วเริ่มที่รายการ */
    const skipped = 1 + (stat ? 1 : 0) + (f.svcCol ? 1 : 0) + (f.idCol ? 1 : 0);
    const after = total - skipped - span;
    return `<tr class="fault-row" data-i="${i}">${svcPad}${idPad}<td class="wrap" colspan="${span}">${inner}</td>${after > 0 ? `<td colspan="${after}"></td>` : ""}</tr>`;
  }
  const after = total - (stat ? 1 : 0) - 1 - (f.svcCol ? 1 : 0) - (f.idCol ? 1 : 0) - span;
  return `<tr class="fault-row" data-i="${i}">${stat ? "<td></td>" : ""}<td></td>${svcPad}${idPad}<td class="wrap" colspan="${span}">${inner}</td>${after > 0 ? `<td colspan="${after}"></td>` : ""}</tr>`;
}
function lineView(l, i, f, stat){
  const dash = v => (v && v !== "-") ? esc(v) : `<span class="lmeta">—</span>`;
  const badge = svcBadge(l);
  const name = badge ? baseName(l.desc) : l.desc;
  const hasFault = lineNeedsFault(l, f) && l.fault;
  const after = lineCols(f) + (stat ? 5 : 0) - 2; /* ที่เหลือหลัง # + เซลล์แรกของแถวแท็ก */
  const idCell = f.idCol ? `<td class="id-cell">${lineId(l) ? esc(lineId(l)) : `<span class="lmeta">—</span>`}</td>` : "";
  const gearVal = v => (v && v !== "-") ? esc(v) : "";
  const gear = f.gear ? `<td>${gearVal(l.manuf)}</td><td>${gearVal(l.model)}</td><td>${dash(l.sn)}</td>` : f.modelCol ? `<td>${gearVal(l.model)}</td>` : "";
  const cal = f.cal ? `<td>${l.type && l.type !== "-" ? `<span class="badge ${TYPE_TONE[l.type]||"t-neutral"}">${esc(l.type==="SUB"?"SUB":l.type)}</span>` : `<span class="lmeta">—</span>`}</td>
      <td>${abOf(l)==="Not" ? "—" : esc(abOf(l))}</td><td>${l.cert && l.cert!=="Not"?esc(l.cert):"—"}</td>` : "";
  const rest = `<td class="r">${fmtN(l.qty)}</td>
    <td class="r">${fmtM(l.up)}${priceGap(l)}</td>
    <td class="r">${+l.disc ? l.disc + "%" : ""}</td>
    <td class="r"><b>${fmtM(lineTotal(l))}</b></td>
    ${stat ? `<td><span class="badge s-${l.st}">${esc(LST[l.st]||l.st)}</span>${l.lost?`<span class="age">${esc(REASON[l.lost]||l.lost)}</span>`:""}</td>
      <td>${esc(l.po)}${l.poDate?`<span class="age">${fmtD(l.poDate)}</span>`:""}</td>
      <td>${esc(l.rn)}${l.inv?`<div>${esc(l.inv)}<span class="age">${fmtD(l.invDate)}</span></div>`:""}</td>
      <td>${l.st==="SUBMIT" && l.fc ? fmtD(l.fc) : ""}</td>` : ""}
    <td>${edit ? `<div class="ln-acts"><button class="btn sm" data-row="${i}">แก้</button></div>` : `<button class="btn sm ghost" data-ph="${i}" title="ประวัติราคาของรุ่นนี้">ราคาเดิม</button>`}</td>`;
  const svcEmpty = f.svcCol ? `<td class="svc-cell"></td>` : "";
  let main;
  if (badge && f.svcCol) {
    const rs = hasFault ? 3 : 2;
    main = `<tr class="tag-row row${selRows.has(i)?" sel":""}" data-i="${i}">${stat ? `<td rowspan="${rs}"><input type="checkbox" data-s="${i}" ${selRows.has(i)?"checked":""} aria-label="เลือกบรรทัด ${i+1}"></td>` : ""}
      <td rowspan="${rs}">${i+1}</td><td class="svc-cell">${badge}</td>${after ? `<td colspan="${after}"></td>` : ""}</tr>
      <tr class="row${selRows.has(i)?" sel":""}" data-i="${i}">${svcEmpty}${idCell}<td class="wrap"><b>${esc(name) || `<span class="lmeta">ชื่อเครื่อง / รายการ</span>`}</b></td>${gear}${cal}${rest}</tr>`;
  } else {
    main = `<tr class="row${selRows.has(i)?" sel":""}" data-i="${i}">
      ${stat ? `<td><input type="checkbox" data-s="${i}" ${selRows.has(i)?"checked":""} aria-label="เลือกบรรทัด ${i+1}"></td>` : ""}
      <td>${i+1}</td>${svcEmpty}${idCell}
      <td class="wrap"><b>${esc(name) || `<span class="lmeta">(ยังไม่ใส่ชื่อ)</span>`}</b></td>${gear}${cal}${rest}</tr>`;
  }
  if (!hasFault) return main;
  return main + faultRow(i, f, `<div class="lmeta" style="white-space:pre-line">อาการเสีย: ${esc(l.fault)}</div>`, stat, !!(badge && f.svcCol));
}
function lineEdit(l, i, f){
  const locked = l.ln!=null && l.st!=="SUBMIT";
  const opt = (k, arr, label) => `<select data-f="${k}" aria-label="${label||k}">${(arr.includes(l[k])?arr:[l[k]].concat(arr)).map(o=>`<option ${o===l[k]?"selected":""}>${esc(o)}</option>`).join("")}</select>`;
  const showCal = f.cal && l.svc !== "rep" && l.svc !== "prod";
  const badge = svcBadge(l);
  const name = badge ? baseName(l.desc) : l.desc;
  const hasFault = lineNeedsFault(l, f);
  const after = lineCols(f) - 2;
  const svcEmpty = f.svcCol ? `<td class="svc-cell"></td>` : "";
  const idCell = f.idCol ? `<td class="id-cell"><input type="text" data-f="calid" value="${esc(lineId(l))}" placeholder="ID" aria-label="ID"></td>` : "";
  const gearIn = v => esc(v && v !== "-" ? v : "");
  const gearCells = f.gear ? `<td><input type="text" data-f="manuf" value="${gearIn(l.manuf)}" placeholder="ยี่ห้อ" aria-label="ยี่ห้อ"></td>
      <td><input type="text" data-f="model" value="${gearIn(l.model)}" placeholder="รุ่น" aria-label="รุ่น"></td>
      <td><input type="text" data-f="sn" value="${esc(l.sn)}" placeholder="SN" aria-label="หมายเลขเครื่อง"></td>`
    : f.modelCol ? `<td><input type="text" data-f="model" value="${gearIn(l.model)}" placeholder="รุ่น" aria-label="รุ่น"></td>` : "";
  const nonCalHint = l.svc === "prod" ? "บรรทัดสินค้า · ไม่ใช้ตัวเลือกสอบเทียบ" : "บรรทัดค่าซ่อม · ไม่ใช้ตัวเลือกสอบเทียบ";
  const calCells = f.cal ? (showCal
    ? `<td>${opt("type", LINE_TYPES, "ประเภทสอบเทียบ")}</td>
      <td><select data-f="ab" aria-label="AB">${AB_OPTS.map(o=>`<option ${o===abOf(l)?"selected":""}>${esc(o)}</option>`).join("")}</select></td>
      <td>${opt("cert",["Not","Cert.","Report"], "เอกสาร")}</td>`
    : `<td colspan="3"><span class="lmeta">${nonCalHint}</span></td>`) : "";
  const priceLbl = l.svc==="rep"?"ค่าบริการซ่อม":l.svc==="cal"?"ค่าบริการสอบเทียบ":l.svc==="prod"?"ราคาสินค้า":"ราคาต่อหน่วย";
  const priceActs = `<td class="r"><input type="number" class="num" data-f="qty" value="${l.qty}" aria-label="จำนวน"></td>
    <td class="r"><input type="number" class="num2" step="0.01" data-f="up" value="${l.up}" aria-label="${priceLbl}">${priceGap(l)}<button class="btn sm ghost" data-ph="${i}">ประวัติราคา</button></td>
    <td class="r"><input type="number" class="num" min="0" max="100" data-f="disc" value="${l.disc}" aria-label="ส่วนลด %"></td>
    <td class="r"><b>${fmtM(lineTotal(l))}</b></td>
    <td><div class="ln-acts"><button class="btn sm" data-mv="-1" title="เลื่อนขึ้น" aria-label="เลื่อนขึ้น">↑</button><button class="btn sm" data-mv="1" title="เลื่อนลง" aria-label="เลื่อนลง">↓</button><button class="btn sm danger" data-del ${locked?'disabled title="ได้ PO / รับงาน / ไม่ได้งานแล้ว ลบไม่ได้"':""}>ลบ</button><button class="btn sm" data-row="-1">เสร็จ</button></div></td>`;
  let main;
  if (badge && f.svcCol) {
    const rs = hasFault ? 3 : 2;
    main = `<tr class="tag-row editing" data-i="${i}"><td rowspan="${rs}">${i+1}</td><td class="svc-cell">${badge}</td>${after ? `<td colspan="${after}"></td>` : ""}</tr>
      <tr class="editing" data-i="${i}">${svcEmpty}${idCell}<td class="wrap"><input type="text" data-f="desc" value="${esc(name)}" placeholder="ชื่อเครื่อง / รายการ" aria-label="รายการ"></td>${gearCells}${calCells}${priceActs}</tr>`;
  } else {
    main = `<tr class="editing" data-i="${i}"><td>${i+1}</td>${svcEmpty}${idCell}
      <td class="wrap"><input type="text" data-f="desc" value="${esc(name)}" placeholder="ชื่อเครื่อง / รายการ" aria-label="รายการ"></td>${gearCells}${calCells}${priceActs}</tr>`;
  }
  if (!hasFault) return main;
  return main + faultRow(i, f, `<textarea class="fault-in" data-f="fault" rows="2" placeholder="อาการเสีย" aria-label="อาการเสีย">${esc(l.fault||"")}</textarea>`, false, !!(badge && f.svcCol));
}
function itemsHtml(){
  const q = Q, t = totals(q), f = kindFlags(), stat = lineMode();
  const head = `<tr>${stat?`<th><input type="checkbox" id="sAll" aria-label="เลือกทั้งหมด"></th>`:""}<th>#</th>${f.svcCol?`<th class="svc-col" aria-label="ประเภทบริการ"></th>`:""}${f.idCol?"<th>ID</th>":""}<th>รายการ</th>${f.gear?"<th>ยี่ห้อ</th><th>รุ่น</th><th>SN</th>":f.modelCol?"<th>รุ่น</th>":""}${f.cal?"<th>ประเภท</th><th>AB</th><th>เอกสาร</th>":""}<th class="r">จำนวน</th><th class="r">ราคา/หน่วย</th><th class="r">ส่วนลด</th><th class="r">รวม</th>${stat?"<th>สถานะ</th><th>PO</th><th>RN / Invoice</th><th>คาดว่าได้ PO</th>":""}<th></th></tr>`;
  const cols = lineCols(f) + (stat ? 5 : 0);
  const body = q.lines.map((l,i)=> edit && i===editRow ? lineEdit(l,i,f) : lineView(l,i,f,stat)).join("")
    || `<tr><td colspan="${cols}" class="empty">ยังไม่มีรายการ${edit ? " · พิมพ์ในช่องค้นหาด้านบน" + (f.cal ? " หรือเพิ่มจาก Recall" : "") : ""}</td></tr>`;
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
      ${edit ? `${f.cal?`<button class="btn sm vio" data-rc-open>+ จาก Recall</button>`:""}${f.gear?`<button class="btn sm" id="bOnsite">+ On-site</button>`:""}<button class="btn sm" data-kit-open title="เพิ่มรายการจากชุดที่บันทึกไว้">+ ชุดรายการ</button><button class="btn sm ghost" data-csv-imp title="ไฟล์ CSV คอลัมน์ desc,manuf,model,sn,qty,up,disc,calid,fault,svc">นำเข้า CSV</button><input type="file" id="csvImp" accept=".csv,text/csv" hidden>${q.lines.length ? `<button class="btn sm ghost" data-kit-save>บันทึกเป็นชุด</button>` : ""}`
        : stat ? `<span class="lmeta">ติ๊กเลือกบรรทัดเพื่ออัปเดตสถานะ</span>` : !q.isNew ? `<button class="btn sm" data-row="0">แก้รายการ</button>${q.lines.length ? `<button class="btn sm ghost" data-kit-save>บันทึกเป็นชุด</button>` : ""}` : ""}</div>
    ${edit ? `<div class="addbar"><input type="search" id="kQ" placeholder="เพิ่มรายการ : พิมพ์ชื่อเครื่อง รุ่น หรือยี่ห้อ แล้วกดเพิ่มจากรายการเดิม (มีราคาล่าสุดให้)" aria-label="ค้นหาเพื่อเพิ่มรายการ"><button class="btn" id="bBlank">${f.pairLines?(quoteKind(q.fee)==="saleCal"?"+ เครื่อง (สินค้า + สอบเทียบ)":"+ เครื่อง (ซ่อม + สอบเทียบ)"):"+ บรรทัดว่าง"}</button></div><div class="catbox" id="kList"></div>` : ""}
    ${selbar}
    <div style="overflow-x:auto"><table class="it"><thead>${head}</thead><tbody>${body}</tbody></table></div>
    <div class="sfoot"><span>หลังส่วนลดรายการ ${fmtM(t.sub)}</span>${special}<span>ก่อน VAT <b>${fmtM(t.net)}</b></span><span>VAT ${fmtM(t.vat)}</span><span>รวมทั้งสิ้น <b>${fmtM(t.grand)}</b> ${esc(q.curr)}</span></div>`;
}
function bindItems(){
  const s = $("sItems");
  const applyLineField = (el, renderNums)=>{
    const tr = el.closest("tr[data-i]"), fk = el.dataset.f; if (!tr || !fk) return;
    const l = Q.lines[+tr.dataset.i]; if (!l) return;
    if (fk === "ab") { setAb(l, el.value); stashDraft(); return; }
    l[fk] = ["disc","qty","up"].includes(fk) ? (+el.value||0) : el.value;
    if (fk==="disc") { if (l.disc<0) l.disc=0; if (l.disc>100) l.disc=100; Q.discPerItem=true; }
    if (fk==="custId") l.custId = String(l.custId||"").trim()===Q.cid ? "" : String(l.custId||"").trim();
    if (fk==="calid") l.calid = String(l.calid||"").trim();
    if (l.pair && ["manuf","model","sn","qty","calid"].includes(fk)) {
      Q.lines.forEach(x => { if (x.pair === l.pair && x !== l) x[fk] = l[fk]; });
    }
    if (fk === "desc" && l.svc) {
      const name = baseName(l.desc);
      const i = +tr.dataset.i;
      Q.lines.forEach(x => { if (x.pair === l.pair) x.desc = withSvcLabel(name, x.svc); });
      /* อย่า render ทั้งตารางตอนพิมพ์ — input หายโฟกัสหลังตัวอักษรแรก · อัปเดตชื่อแถวคู่ใน DOM แทน */
      Q.lines.forEach((x, j) => {
        if (x.pair !== l.pair || j === i) return;
        const cell = document.querySelector(`#sItems tr[data-i="${j}"] td.wrap b`);
        if (cell) cell.textContent = name;
      });
      stashDraft(); return;
    }
    if (renderNums && ["disc","qty","up"].includes(fk)) render(); else stashDraft();
  };
  s.addEventListener("input", e=>{
    if (!e.target.dataset.f) return;
    if (["disc","qty","up"].includes(e.target.dataset.f)) return; /* number รอ change เพื่อไม่กระตุกตอนพิมพ์ */
    applyLineField(e.target, false);
  });
  s.addEventListener("change", e=>{
    const sk = e.target.dataset.s;
    if (sk != null) { e.target.checked ? selRows.add(+sk) : selRows.delete(+sk); renderMainKeep(); return; }
    if (e.target.id === "sAll") { selRows = e.target.checked ? new Set(Q.lines.map((_,i)=>i)) : new Set(); renderMainKeep(); return; }
    if (e.target.id === "qSpecial" || e.target.id === "qSpecialMode") { onSpecial(e.target.id); return; }
    if (!e.target.dataset.f) return;
    applyLineField(e.target, true);
  });
  s.addEventListener("click", e=>{
    const b = e.target.closest("[data-row]");
    if (b) { const r = +b.dataset.row; if (!edit) { startEdit({row: Q.lines.length ? r : -1}); return; } readForm(); editRow = r; render(); return; }
    const bulk = e.target.closest("[data-bulk]"); if (bulk) { bulkDlg(bulk.dataset.bulk); return; }
    const tr = e.target.closest("tr[data-i]"); if (!tr) return; const i = +tr.dataset.i;
    if (e.target.closest("[data-del]")) {
      const idxs = pairIndexes(i).sort((a,b)=>b-a);
      const pairLabel = quoteKind(Q.fee)==="saleCal" ? "สินค้า + ค่าสอบเทียบ" : "ค่าซ่อม + ค่าสอบเทียบ";
      const msg = idxs.length > 1 ? `ลบคู่บรรทัด${pairLabel} (${idxs.map(x=>x+1).reverse().join(", ")})?` : `ลบบรรทัด ${i+1}?`;
      if (!confirm(msg)) return;
      idxs.forEach(j => Q.lines.splice(j, 1));
      editRow = -1; if(!Q.lines.some(l=>l.k!=null)) Q.recall=false; render(); return;
    }
    const mv = e.target.closest("[data-mv]");
    if (mv) {
      const dir = +mv.dataset.mv;
      const idxs = pairIndexes(i).sort((a,b)=>a-b);
      if (idxs.length > 1) {
        const first = idxs[0], last = idxs[idxs.length - 1];
        if (dir < 0) {
          if (first <= 0) return;
          const block = Q.lines.splice(first, idxs.length);
          Q.lines.splice(first - 1, 0, ...block);
          editRow = first - 1 + (i - first);
        } else {
          if (last >= Q.lines.length - 1) return;
          const block = Q.lines.splice(first, idxs.length);
          Q.lines.splice(first + 1, 0, ...block);
          editRow = first + 1 + (i - first);
        }
      } else {
        const j = i + dir; if (j < 0 || j >= Q.lines.length) return;
        [Q.lines[i], Q.lines[j]] = [Q.lines[j], Q.lines[i]]; editRow = j;
      }
      render(); return;
    }
    if (e.target.closest("button,input,select,a,label,textarea")) return;
    if (edit && i !== editRow) { editRow = i; render(); }
    else if (lineMode()) { selRows.has(i) ? selRows.delete(i) : selRows.add(i); renderMainKeep(); }
  });
  if (!edit) return;
  fillLists();
  $("bBlank").onclick = ()=>{
    if (kindFlags().pairLines) {
      editRow = addPairItem({});
      toast(quoteKind(Q.fee)==="saleCal" ? "เพิ่มสินค้า + ค่าสอบเทียบ" : "เพิ่มค่าซ่อม + ค่าสอบเทียบ");
    } else { Q.lines.push(newItem({})); editRow = Q.lines.length - 1; }
    render();
  };
  if ($("bOnsite")) $("bOnsite").onclick = ()=>{
    if (kindFlags().pairLines) { editRow = addPairItem({desc:"On-site service", type:"On-site", up:2000}); }
    else { Q.lines.push(newItem({desc:"On-site service",up:2000,type:"On-site"})); editRow = Q.lines.length-1; }
    render();
  };
  const kl = $("kList"); if (!kl) return;
  let seq = 0, tmr;
  const drawCat = async ()=>{ const my = ++seq, qv = $("kQ").value.trim();
    if (!qv) { kl.innerHTML = ""; return; }
    let r; try { r = await api("catalog?"+new URLSearchParams({q:qv})); } catch(e) { kl.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    if (my !== seq || !$("kList")) return;
    CATX = r;
    kl.innerHTML = r.length ? `<table><thead><tr><th>ชื่อเครื่อง</th><th>ยี่ห้อ</th><th>รุ่น</th><th class="r">ราคากลาง</th><th class="r">ราคาล่าสุด</th><th class="r">ใช้มาแล้ว</th><th></th></tr></thead><tbody>${r.map((c,i)=>`<tr><td>${esc(c.desc)}</td><td>${esc(c.manuf)}</td><td>${esc(c.model)}</td><td class="r">${+c.std ? fmtM(c.std) : "—"}</td><td class="r">${fmtM(c.price)}</td><td class="r">${fmtN(c.n)}</td><td><button class="btn sm ghost" data-phc="${i}">ประวัติราคา</button> <button class="btn sm primary" data-ins="${i}">เพิ่ม</button></td></tr>`).join("")}</tbody></table>`
      : `<div class="empty">ไม่พบ "${esc(qv)}" ในรายการเดิม · กด "+ บรรทัดว่าง" แล้วพิมพ์เอง</div>`; };
  $("kQ").addEventListener("input", ()=>{ clearTimeout(tmr); tmr=setTimeout(drawCat,250); });
  kl.addEventListener("click", e=>{ const b=e.target.closest("[data-ins]"); if(!b) return; const c=CATX[+b.dataset.ins];
    readForm();
    const ask = +c.std > 0 ? c.std : c.price;
    if (kindFlags().pairLines) {
      editRow = addPairItem({desc:c.desc, manuf:c.manuf, model:c.model, up:ask, last:c.price});
      toast("เพิ่ม "+c.desc+(quoteKind(Q.fee)==="saleCal"?" (สินค้า + สอบเทียบ)":" (ซ่อม + สอบเทียบ)"));
    }
    else { Q.lines.push(newItem({desc:c.desc,manuf:c.manuf,model:c.model,up:ask,last:c.price})); toast("เพิ่ม "+c.desc); editRow = Q.lines.length-1; }
    render(); $("kQ") && $("kQ").focus(); });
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
      <div class="w4"><label for="bAdv">เหตุผลทำงานก่อน PO (เฉพาะบรรทัดที่ยังไม่ได้ PO · ลูกค้าประจำ)</label><input type="text" id="bAdv"></div>`,
    INV: `<div class="w2"><label for="bInv">เลข Invoice *</label><input type="text" id="bInv"></div><div class="w2 lmeta" style="align-self:end">วันที่ Invoice = วันนี้ (${esc(fmtD(ASOF))})</div>`,
    FC: `<div class="w2"><label for="bFc">คาดว่าจะได้ PO วันที่ *</label><input type="date" id="bFc" value="${addDays(ASOF,7)}"></div>`,
    SUBMIT: `<div class="w4 lmeta">บรรทัดที่เลือกจะกลับเป็น "รอ PO"</div>`,
    LOST: `<div class="w4"><label for="bLost">เหตุผลที่ไม่ได้งาน *</label><select id="bLost"><option value="">— เลือก —</option>${Object.entries(REASON).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join("")}</select></div>`,
    CANCEL: `<div class="w4 lmeta">บรรทัดที่เลือกจะเป็น "ยกเลิก" ไม่นับในยอด PO และ Invoice</div>`,
  };
  showModal(`<h3>${T[st]} · ${idx.length} บรรทัด (${fmtM(total)})</h3>`, `<div class="mcont"><p class="lmeta" style="margin:0 0 10px">บรรทัด ${idx.map(i=>i+1).join(", ")}</p><div class="form">${fields[st]}${q.mgr ? `<div class="w4"><label for="bReopen">เหตุผลย้อนสถานะ (ผู้จัดการ · กรอกเมื่อย้อนหรือเปิดบรรทัดที่ปิดแล้ว)</label><input type="text" id="bReopen"></div>` : ""}</div><div class="err" id="bErr"></div></div>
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
    body.reopenReason = v("bReopen");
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
  const dis = edit || costEdit ? "" : "disabled";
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
    <div class="note">คอมมิชชั่น % คิดจากยอดก่อน VAT และรวมในต้นทุน · ${edit || costEdit ? "แก้ตัวเลขแล้วกดที่อื่นเพื่อคำนวณใหม่" : docLock() === "STATUS" ? "ล็อกแล้ว" : `<button class="btn sm" data-edit-cost>แก้ต้นทุน</button>`}</div></div>`;
}
function bindCost(){
  const s = $("sCost");
  s.addEventListener("click", e=>{
    if (e.target.closest('[data-fold="cost"]')) { readForm(); fold.cost = !fold.cost; render(); }
    else if (e.target.closest("[data-edit-cost]")) startEdit({fold:"cost"});
  });
  s.addEventListener("change", e=>{ if((!edit && !costEdit) || !e.target.dataset.c) return;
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
    ${saved ? `<button class="btn sm ghost" data-files style="margin-top:6px">ไฟล์ทั้งหมด / เอาไฟล์ที่แนบผิดออก</button>` : `<div class="lmeta">บันทึกใบก่อน แล้วจึงแนบไฟล์</div>`}</div>`;
  const portal = saved
    ? `<div class="sect sbody"><div class="side-h"><h2>ลิงก์ลูกค้า</h2></div>
        <p class="lmeta">ให้ลูกค้าดูใบ อนุมัติ แนบ PO หรือติดตามงานด้วย QR โดยไม่ต้องเข้าระบบ</p>
        <button class="btn sm" data-portal>สร้าง / จัดการลิงก์</button></div>`
    : "";
  $("side").innerHTML = ck + sum + files + portal + historyCard();
  bindSide();
}
/* ติดตาม 3/7/14/30 วันหลังส่ง (ตรงกับ v_Qt_FollowState) */
function followDue(q){
  const st = qStatus(q), age = (st==="SUBMIT"||st==="PARTIAL") && q.date ? days(q.date, ASOF) : null;
  if (age == null) return null;
  const lv = [3,7,14,30].filter(d=>age>=d).pop()||0, last = q.logs[q.logs.length-1], next = last && last.next || "";
  const lastC = [last && last.date, q.ct].filter(Boolean).sort().pop() || "";  /* รวมการติดต่อลูกค้าที่อ้าง QN */
  const nextDue = !!next && next <= ASOF && (!lastC || lastC < next);
  const due = nextDue || (!(next && next > ASOF) && !!lv && (!lastC || lastC < addDays(q.date,lv)));
  const hot = !!q.opened && (!lastC || lastC < q.opened.slice(0,10));  /* ลูกค้าเปิดดูแล้วยังไม่ได้ติดต่อ */
  return { age, due, next, hot };
}
function historyItems(q){
  const a = q.logs.map(x=>({d:x.date, h:`<span class="d">${esc(fmtD(x.date))} · ${esc(CHANNEL[x.ch]||x.ch)}${x.by?" · "+esc(x.by):""}</span><br><b>${esc(resText(x.res))}</b>${x.who?" · "+esc(x.who):""}${x.note?`<br>${esc(x.note)}`:""}${x.next?`<br><span class="d">นัดครั้งถัดไป ${esc(fmtD(x.next))}</span>`:""}${x.canEdit?`<br><button class="btn sm ghost" data-fe="${x.id}">แก้</button> <button class="btn sm ghost" data-fv="${x.id}">ยกเลิกบันทึกนี้</button>`:""}`}));
  const b = q.hist.map(h=>({d:h.d, h:`<span class="d">${esc(fmtD(h.d))}${h.by?" · "+esc(h.by):""}</span><br>${esc(h.t)}`}));
  return a.concat(b).sort((x,y)=>String(y.d).localeCompare(String(x.d)));
}
function historyCard(){
  const q = Q, saved = !q.isNew && q.no;
  if (!saved) return "";
  const fu = followDue(q), items = historyItems(q);
  return `<div class="sect sbody"><div class="side-h"><h2>ติดต่อและประวัติ</h2></div>
    ${fu ? `<div class="hint${fu.due ? " danger" : " info"}">${fu.due ? "<b>ต้องติดตามวันนี้</b> · " : ""}ส่งมาแล้ว ${fu.age} วัน (เตือนที่ 3 / 7 / 14 / 30 วัน)${fu.next ? " · นัดไว้ " + esc(fmtD(fu.next)) : ""}</div>` : ""}
    ${q.mailed || q.opened ? `<div class="hint${fu && fu.hot ? "" : " info"}">${q.mailed ? "ส่งอีเมล " + esc(q.mailed) : "ยังไม่ได้ส่งอีเมลจากระบบ"} · ${q.opened ? `ลูกค้าเปิดดูทางพอร์ทัล ${q.opens} ครั้ง ล่าสุด ${esc(q.opened)}${fu && fu.hot ? " · <b>ยังไม่ได้ติดต่อหลังลูกค้าเปิดดู</b>" : ""}` : "ลูกค้ายังไม่เปิดดู"}</div>` : ""}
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
    else if (e.target.closest("[data-files]")) filesDlg();
    else if (e.target.closest("[data-portal]")) portalDlg();
  };
  s.onchange = async e=>{ const k = e.target.dataset.up; if (!k) return;
    const f = e.target.files[0]; if (!f) return;
    busy(true);
    try { const r = await upload(Q.no, k, f, Q.version); Q.version=r.version; Q[k==="PO"?"poFile":"cnFile"] = r.name; stashDraft(); toast("แนบไฟล์ " + r.name + " แล้ว"); renderSide(); }
    catch(err){ toast(err.message); e.target.value = ""; }
    finally { busy(false); }
  };
}
/* x = บันทึกเดิม (แก้)  ไม่ส่ง = เพิ่มใหม่ */
function fuDlg(x){
  const sel = (k, v) => k === v ? " selected" : "";
  showModal(`<h3>${x ? "แก้บันทึกการติดตาม" : "บันทึกการติดตาม PO"} · ${esc(Q.no)}</h3>`, `<div class="mcont"><div class="form">
    <div><label for="lD">วันที่ติดต่อ *</label><input type="date" id="lD" value="${x ? x.date : ASOF}"></div>
    <div><label for="lCh">ช่องทาง</label><select id="lCh">${Object.entries(CHANNEL).map(([k,v])=>`<option value="${k}"${sel(k, x && x.ch)}>${v}</option>`).join("")}</select></div>
    <div class="w2"><label for="lRes">ผล</label><select id="lRes">${Object.entries(FRESULT).filter(([k])=>(k!=="PO_RECEIVED"&&k!=="LOST"&&k!=="CALLAB")||(x&&x.res===k)).map(([k,v])=>`<option value="${k}"${sel(k, x && x.res)}>${v}</option>`).join("")}</select></div>
    <div class="w2"><label for="lWho">ผู้ติดต่อฝั่งลูกค้า</label><input type="text" id="lWho" value="${esc(x ? x.who : Q.contact)}"></div>
    <div class="w2"><label for="lNext">นัดครั้งถัดไป</label><input type="date" id="lNext" value="${x ? x.next : addDays(ASOF,7)}"></div>
    <div class="w4"><label for="lNote">บันทึก</label><input type="text" id="lNote" value="${esc(x ? x.note : "")}"></div>
    ${x ? `<div class="w4"><label for="lWhy">เหตุผลที่แก้</label><input type="text" id="lWhy"></div>` : ""}</div>
    <p class="note">${x ? "ค่าเดิมเก็บไว้ในประวัติ แก้ได้เฉพาะผู้บันทึกหรือผู้จัดการ และเดือนที่ยังไม่ปิด KPI" : "ได้ PO หรือไม่ได้งาน ให้ติ๊กบรรทัดในส่วนรายการแล้วกดปุ่มสถานะ เพื่อให้สถานะรายบรรทัดถูกต้อง"}</p></div>
    <div class="mfoot"><span class="sp"></span><button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="lGo">บันทึก</button></div>`, 640);
  $("lGo").onclick = async ()=>{ if(!$("lD").value){ toast("กรุณาใส่วันที่"); return; }
    const body = {date:$("lD").value, ch:$("lCh").value, res:$("lRes").value, next:$("lNext").value, who:$("lWho").value.trim(), note:$("lNote").value.trim()};
    const r = x ? await call("followup-edit", Object.assign(body, {id:x.id, reason:$("lWhy").value.trim()})) : await call("followup", Object.assign(body, {no:Q.no}));
    if (!r) return; closeModal();
    if (edit) { toast("บันทึกการติดตามแล้ว (การแก้ไขอื่นยังไม่ได้บันทึก)"); return; }
    await open(Q.no); toast("บันทึกการติดตามแล้ว"); };
}
/* แก้ / ยกเลิกบันทึกการติดตาม (ทั้งในแถบขวาและหน้าต่างประวัติ) */
document.addEventListener("click", async e=>{
  const fe = e.target.closest("[data-fe]"), fv = e.target.closest("[data-fv]");
  if (!Q || (!fe && !fv)) return;
  const x = Q.logs.find(l => String(l.id) === (fe || fv).dataset[fe ? "fe" : "fv"]); if (!x) return;
  if (fe) { closeModal(); fuDlg(x); return; }
  const why = prompt(`ยกเลิกบันทึกการติดตามวันที่ ${fmtD(x.date)}\nเหตุผล (จำเป็น)`, ""); if (why === null) return;
  if (!why.trim()) { toast("กรุณาใส่เหตุผล"); return; }
  if (!(await call("followup-void", {id:x.id, reason:why.trim()}))) return;
  closeModal(); if (!edit && !costEdit) await open(Q.no); toast("ยกเลิกบันทึกแล้ว (ไม่นับใน KPI)");
});
async function portalDlg(){
  const PURPOSE = { QUOTE: "ดูใบ / อนุมัติ / แนบ PO", TRACK: "ติดตามงาน", CSAT: "แบบประเมิน CSAT" };
  const load = async () => {
    const r = await fetch("/api/crm/portal-links?qn=" + encodeURIComponent(Q.no));
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.status);
    return d.rows || [];
  };
  let rows = [];
  try { rows = await load(); } catch (e) { toast(e.message); return; }
  const paint = list => {
    const body = list.length
      ? `<table class="sub"><thead><tr><th>ชนิด</th><th>หมดอายุ</th><th>ลิงก์</th><th></th></tr></thead><tbody>
        ${list.map(x => `<tr><td>${esc(PURPOSE[x.purpose] || x.purpose)}</td><td>${esc(x.expires)}</td>
          <td>${x.revoked ? "<span class=\"lmeta\">ยกเลิกแล้ว</span>" : `<a href="${esc(x.href)}" target="_blank">เปิด</a> · <a href="${esc(x.qr)}" target="_blank">QR</a>`}</td>
          <td>${x.revoked ? "" : `<button class="btn sm ghost" data-rev="${x.id}">ยกเลิก</button>`}</td></tr>`).join("")}
        </tbody></table>`
      : `<div class="empty">ยังไม่มีลิงก์</div>`;
    showModal(`<h3>ลิงก์ลูกค้า · ${esc(Q.no)}</h3>`, `<div class="mcont">
      <p class="note">สร้าง magic-link ให้ลูกค้าโดยไม่ต้องเข้าระบบ</p>
      <div class="form">
        <div><label>ชนิด</label><select id="pPur"><option value="QUOTE">ดูใบ / อนุมัติ / แนบ PO</option><option value="TRACK">ติดตามงาน</option><option value="CSAT">แบบประเมิน CSAT</option></select></div>
        <div><label>อายุ (วัน)</label><input type="number" id="pDays" min="1" max="90" value="14"></div>
        <div class="w4"><button class="btn primary" id="pMk">สร้างลิงก์</button> <span class="err" id="pErr"></span></div>
      </div>
      <div style="margin-top:12px">${body}</div><div id="pNew"></div></div>
      <div class="mfoot"><span class="sp"></span><button class="btn" data-close>ปิด</button></div>`, 720);
    $("pMk").onclick = async () => {
      $("pErr").textContent = "";
      try {
        const r = await fetch("/api/crm/portal-link", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ qn: Q.no, purpose: $("pPur").value, days: +$("pDays").value || 14 }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || r.status);
        $("pNew").innerHTML = `<div class="hint info" style="margin-top:10px">สร้างแล้ว · <a href="${esc(d.href)}" target="_blank">เปิด</a> · <a href="${esc(d.qr)}" target="_blank">QR</a></div>`;
        rows = await load(); paint(rows);
      } catch (e) { $("pErr").textContent = e.message; }
    };
    $("mBody").onclick = async e => {
      const b = e.target.closest("[data-rev]"); if (!b) return;
      if (!confirm("ยกเลิกลิงก์นี้?")) return;
      try {
        const r = await fetch("/api/crm/portal-revoke", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: +b.dataset.rev }) });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || r.status);
        rows = await load(); paint(rows);
      } catch (err) { toast(err.message); }
    };
  };
  paint(rows);
}
async function filesDlg(){
  let xs; busy(true);
  try { xs = await api(`files?no=${encodeURIComponent(Q.no)}`); } catch(e) { toast(e.message); return; } finally { busy(false); }
  const KIND = {PO:"PO ลูกค้า", CN:"คำขอลูกค้า"};
  showModal(`<h3>ไฟล์แนบ · ${esc(Q.no)}</h3>`, `<div class="mcont">${xs.length ? `<table class="sub"><thead><tr><th>ชนิด</th><th>ไฟล์</th><th>แนบโดย</th><th>เมื่อ</th><th></th></tr></thead><tbody>${xs.map(f=>`<tr>
      <td>${esc(KIND[f.kind]||f.kind)}</td><td><a href="/api/quotation/file?id=${f.id}" target="_blank">${esc(f.name)}</a></td><td>${esc(f.by)}</td><td>${esc(f.at)}</td>
      <td>${f.canRemove ? `<button class="btn sm ghost" data-rmf="${f.id}">เอาออก</button>` : ""}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">ยังไม่มีไฟล์ที่แนบในระบบนี้</div>`}
    <p class="note">เอาออกได้เฉพาะไฟล์ที่ตัวเองแนบ (ผู้จัดการเอาออกได้ทุกไฟล์) · ใบที่ได้ PO แล้วต้องเหลือไฟล์ PO อย่างน้อยหนึ่งไฟล์ · ระบบเก็บประวัติไว้</p></div>
    <div class="mfoot"><span class="sp"></span><button class="btn" data-close>ปิด</button></div>`, 720);
  $("mBody").onclick = async e=>{ const b = e.target.closest("[data-rmf]"); if (!b) return;
    if (edit || costEdit) return toast("บันทึกหรือยกเลิกการแก้ไขก่อนเอาไฟล์ออก");
    const why = prompt("เหตุผลที่เอาไฟล์นี้ออก (จำเป็น)", ""); if (why === null) return;
    if (!why.trim()) { toast("กรุณาใส่เหตุผล"); return; }
    if (!(await call("file-remove", {id:+b.dataset.rmf, reason:why.trim()}))) return;
    closeModal(); if (!edit && !costEdit) await open(Q.no); toast("เอาไฟล์ออกแล้ว"); };
}
function lineKey(desc){ return String(desc || "").replace(/\s+/g, " ").trim().toLowerCase(); }
function revDiffHtml(oldLines, newLines){
  const oldMap = new Map((oldLines || []).map(l => [lineKey(l[0]), l]));
  const newMap = new Map((newLines || []).map(l => [lineKey(l[0]), l]));
  const keys = [...new Set([...oldMap.keys(), ...newMap.keys()])];
  const rows = keys.map(k => {
    const a = oldMap.get(k), b = newMap.get(k);
    if (!a) return `<tr class="rev-diff"><td><ins>${esc(b[0])}</ins></td><td class="r"><ins>${esc(b[1])}</ins></td><td class="r"><ins>${fmtM(b[2])}</ins></td><td class="r"><ins>${esc(b[3])}%</ins></td><td><span class="badge t-success">เพิ่ม</span></td></tr>`;
    if (!b) return `<tr class="rev-diff"><td><del>${esc(a[0])}</del></td><td class="r"><del>${esc(a[1])}</del></td><td class="r"><del>${fmtM(a[2])}</del></td><td class="r"><del>${esc(a[3])}%</del></td><td><span class="badge t-danger">ลบ</span></td></tr>`;
    const chg = +a[1] !== +b[1] || +a[2] !== +b[2] || +a[3] !== +b[3] || lineKey(a[0]) !== lineKey(b[0]);
    if (!chg) return `<tr><td>${esc(b[0])}</td><td class="r">${esc(b[1])}</td><td class="r">${fmtM(b[2])}</td><td class="r">${esc(b[3])}%</td><td><span class="age">เหมือนเดิม</span></td></tr>`;
    const cell = (i, money) => {
      if (+a[i] === +b[i]) return money ? fmtM(b[i]) : esc(b[i]) + (i === 3 ? "%" : "");
      return `<span class="chg">${money ? fmtM(a[i]) : esc(a[i])+(i===3?"%":"")} → <b>${money ? fmtM(b[i]) : esc(b[i])+(i===3?"%":"")}</b></span>`;
    };
    return `<tr class="rev-diff"><td>${esc(b[0])}</td><td class="r">${cell(1,false)}</td><td class="r">${cell(2,true)}</td><td class="r">${cell(3,false)}</td><td><span class="badge t-amber">เปลี่ยน</span></td></tr>`;
  }).join("");
  return `<table class="sub rev-diff"><thead><tr><th>รายการ</th><th class="r">จำนวน</th><th class="r">ราคา</th><th class="r">ส่วนลด</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="empty">ไม่มีรายการ</td></tr>`}</tbody></table>`;
}
function histDlg(){
  const q = Q, items = historyItems(q);
  const revs = (q.revs || []).slice().sort((a, b) => a.rev - b.rev);
  const curLines = (q.lines || []).filter(l => l.st !== "CANCEL").map(l => [l.desc || "", l.qty, l.up, l.disc || 0]);
  const pick = revs.length ? revs[revs.length - 1].rev : "";
  showModal(`<h3>ประวัติ · ${esc(q.no)}</h3>`, `<div class="mcont"><div class="cols2" style="margin:0">
    <div><h3 style="margin-top:0">ติดต่อและการเปลี่ยนแปลง</h3>${items.length?`<ul class="tl">${items.map(x=>`<li>${x.h}</li>`).join("")}</ul>`:`<div class="empty">ยังไม่มีประวัติ</div>`}</div>
    <div><h3 style="margin-top:0">เปรียบเทียบ Revision</h3>
      ${revs.length ? `<div class="inline" style="gap:8px;margin-bottom:8px;flex-wrap:wrap">
        <label>ฉบับเก่า <select id="revA">${revs.map(r => `<option value="${r.rev}"${r.rev===pick?" selected":""}>Rev. ${r.rev} · ${fmtD(r.d)} · ${fmtM(r.total)}</option>`).join("")}</select></label>
        <label>เทียบกับ <select id="revB"><option value="cur" selected>ฉบับปัจจุบัน (Rev. ${q.rev})</option>${revs.map(r => `<option value="${r.rev}">Rev. ${r.rev}</option>`).join("")}</select></label>
      </div><div id="revDiff">${revDiffHtml(revs[revs.length-1].lines, curLines)}</div>
      <div class="age" style="margin-top:8px">ไฮไลต์รายการที่เพิ่ม ลบ หรือเปลี่ยนจำนวน/ราคา/ส่วนลด</div>`
      : `<div class="empty">ยังไม่มี Revision ก่อนหน้า<br>กด "อื่น ๆ › ออก Revision" เมื่อลูกค้าขอแก้ราคา</div>`}
    </div>
  </div></div><div class="mfoot"><span class="sp"></span><button class="btn" data-close>ปิด</button></div>`);
  const paint = () => {
    const a = $("revA"), b = $("revB"); if (!a || !b) return;
    const left = revs.find(r => String(r.rev) === a.value);
    const right = b.value === "cur" ? { lines: curLines } : revs.find(r => String(r.rev) === b.value);
    $("revDiff").innerHTML = revDiffHtml(left && left.lines, right && right.lines);
  };
  if ($("revA")) { $("revA").onchange = paint; $("revB").onchange = paint; }
}

/* ---------- หน้าต่าง ---------- */
function mailDlg(){
  showModal(`<h3>ส่งอีเมล · ${esc(Q.no)}</h3>`, `<div class="mcont"><div class="form">
    <div class="w4"><label for="mTo">ถึง</label><input type="email" id="mTo" value="${esc(Q.email||"")}"></div>
    <div class="w4 chk"><label><input type="checkbox" id="mClock" checked> ใช้วันนี้เป็นวันส่งของรอบติดตาม</label></div>
  </div><p class="note">อีเมลมีสรุปรายการและลิงก์ให้ลูกค้าเปิดดู อนุมัติ หรือแนบ PO ทางพอร์ทัล (ลิงก์ใช้ได้ 14 วัน) · ระบบบันทึกผู้รับ เวลา และเมื่อลูกค้าเปิดดูใบจากลิงก์</p><div class="err" id="mErr"></div></div>
  <div class="mfoot"><span class="sp"></span><button class="btn" data-close>ปิด</button><button class="btn primary" id="mOk">ส่ง</button></div>`, 560);
  $("mOk").onclick = async ()=>{
    const r = await call("send", { no:Q.no, to:$("mTo").value.trim(), startClock:$("mClock").checked });
    if (!r) { $("mErr").textContent = "ส่งไม่ได้"; return; }
    closeModal(); toast("ส่งแล้ว และบันทึกผู้รับกับเวลาไว้ในใบ"); await open(Q.no);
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
   ${rows.length?`<div class="phs"><div><span>ราคาล่าสุด (${fmtD(rows[0].date)})</span><b>${fmtM(rows[0].price)}</b>${canUse?` <button class="btn sm" data-use-up="${rows[0].up==null?0:rows[0].up}" data-use-disc="${+rows[0].disc||0}">ใช้</button>`:""}</div><div><span>ต่ำสุด</span><b>${fmtM(mn)}</b>${canUse?` <button class="btn sm ghost" data-use-net="${mn}">ใช้</button>`:""}</div><div><span>เฉลี่ย</span><b>${fmtM(avg)}</b>${canUse?` <button class="btn sm ghost" data-use-net="${Math.round(avg*100)/100}">ใช้</button>`:""}</div><div><span>สูงสุด</span><b>${fmtM(mx)}</b>${canUse?` <button class="btn sm ghost" data-use-net="${mx}">ใช้</button>`:""}</div>
     <div><span>เฉลี่ยเฉพาะที่ได้งาน</span><b style="color:var(--ok)">${wavg==null?"-":fmtM(wavg)}</b>${canUse&&wavg!=null?` <button class="btn sm primary" data-use-net="${Math.round(wavg*100)/100}">แนะนำ</button>`:""}</div><div><span>ส่วนลดปี ${yLast}</span><b>${esc(yDisc.v)}</b><span>${esc(yDisc.s)}</span></div><div><span>${r12.length?"จำนวนใน 12 เดือน":"จำนวน (ทุกปี)"}</span><b>${base.length}</b></div></div>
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
  $("mBody").querySelectorAll("[data-use-net]").forEach(b=>b.onclick=()=>{
    const row = Q.lines[li];
    row.up = +b.dataset.useNet;
    row.disc = 0;
    closeModal();
    toast("ใช้ราคาแนะนำ "+fmtM(row.up));
    render();
  });
}
/* ---------- ชุดรายการสำเร็จรูป (Qt_Kit) : ชุดของลูกค้ารายนี้ขึ้นก่อน แล้วชุดทั่วไป เรียงตามที่ใช้บ่อย ---------- */
const KIT_KEYS = ["desc","manuf","model","sn","qty","up","disc","calid","fault","svc","type","anab","tisi","cert"];
function kitLinesOf(q, shared){
  return q.lines.filter(l => l.st !== "CANCEL").map(l => {
    const x = {}; KIT_KEYS.forEach(k => { x[k] = l[k] == null ? "" : l[k]; });
    x.qty = +l.qty || 1; x.up = +l.up || 0; x.disc = +l.disc || 0;
    if (shared) { x.sn = ""; x.calid = ""; }   /* ชุดทั่วไปไม่เก็บเลขเครื่องของลูกค้า */
    return x;
  });
}
async function kitDlg(){
  if (!edit) { toast("กดแก้ไขก่อนจึงเพิ่มชุดรายการได้"); return; }
  const d = await call("kits" + (Q.cid ? "?cid=" + encodeURIComponent(Q.cid) : ""));
  if (!d) return;
  const rows = d.rows || [];
  const body = rows.length ? `<div class="gridwrap"><table class="grid"><thead><tr><th>ชุด</th><th>ใช้กับ</th><th class="r">บรรทัด</th><th class="r">ยอด</th><th class="r">ใช้แล้ว</th><th></th></tr></thead><tbody>
    ${rows.map(k => `<tr><td><b>${esc(k.name)}</b><span class="age">${esc(k.lines.slice(0,3).map(l=>baseName(l.desc)||l.model).join(" · "))}${k.lines.length>3?" …":""}</span>${k.note?`<span class="age">${esc(k.note)}</span>`:""}</td>
      <td>${k.cid ? esc(k.cust || k.cid) : `<span class="badge t-neutral">ทุกลูกค้า</span>`}</td><td class="r">${k.n}</td><td class="r">${fmtM(k.amount)}</td><td class="r">${k.used}</td>
      <td style="white-space:nowrap"><button class="btn sm primary" data-kit-use="${k.id}">ใช้ชุดนี้</button>${k.canEdit?` <button class="btn sm ghost" data-kit-void="${k.id}">เลิกใช้</button>`:""}</td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">ยังไม่มีชุดรายการ${Q.cid ? "ของลูกค้ารายนี้หรือชุดทั่วไป" : ""} · เปิดใบที่มีรายการแล้วกด "บันทึกเป็นชุด"</div>`;
  showModal("ชุดรายการสำเร็จรูป", body + `<div class="mfoot"><span class="lmeta">ราคาในชุดเป็นราคาตอนบันทึก ตรวจราคาอีกครั้งก่อนส่งใบ</span><span class="sp"></span><button class="btn" data-close>ปิด</button></div>`, 820);
  $("mBody").onclick = async e => {
    const u = e.target.closest("[data-kit-use]"), v = e.target.closest("[data-kit-void]");
    if (u) {
      const k = rows.find(x => x.id === +u.dataset.kitUse); if (!k) return;
      const kind = pairKindOf(Q.fee);
      k.lines.forEach(l => {
        const o = Object.assign({}, l, { last: l.up || null });
        if (!kind && isSvc(o.svc) && o.svc !== "cal") { o.svc = ""; o.desc = baseName(o.desc); }   /* ใบธรรมดาไม่ใช้คู่บรรทัด */
        Q.lines.push(newItem(o));
      });
      if (kind) ensurePairMeta(Q.lines, kind);
      call("kit-used", { id: k.id });
      closeModal(); stashDraft(); render();
      toast("เพิ่ม " + k.lines.length + " บรรทัดจากชุด " + k.name);
    } else if (v) {
      if (!confirm("เลิกใช้ชุดนี้? (ใบเสนอราคาที่ใช้ชุดไปแล้วไม่เปลี่ยน)")) return;
      if (await call("kit-void", { id: +v.dataset.kitVoid })) { closeModal(); kitDlg(); }
    }
  };
}
function kitSaveDlg(){
  if (edit) readForm();
  const n = Q.lines.filter(l => l.st !== "CANCEL").length;
  if (!n) { toast("ยังไม่มีรายการ"); return; }
  showModal("บันทึกรายการเป็นชุด", `<div class="form" style="grid-template-columns:1fr">
      <div><label for="kName">ชื่อชุด</label><input id="kName" maxlength="150" value="${esc((Q.cust ? Q.cust + " · " : "") + "ชุดเครื่องมือ " + n + " รายการ")}"></div>
      <div><label>ใช้กับ</label><div class="chk">
        ${Q.cid ? `<label><input type="radio" name="kScope" value="cust" checked> เฉพาะลูกค้า ${esc(Q.cust || Q.cid)} (เก็บ S/N และ ID เครื่องด้วย)</label>` : ""}
        <label><input type="radio" name="kScope" value="all"${Q.cid ? "" : " checked"}> ทุกลูกค้า (ไม่เก็บ S/N และ ID เครื่อง)</label></div></div>
      <div><label for="kNote">หมายเหตุ</label><input id="kNote" maxlength="300" placeholder="เช่น เครื่องที่ส่งสอบเทียบทุกเดือนมีนาคม"></div></div>
    <div class="mfoot"><span class="lmeta">${n} บรรทัด · ราคาตามใบนี้</span><span class="sp"></span><button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="kGo">บันทึกชุด</button></div>`, 560);
  $("kGo").onclick = async () => {
    const shared = (document.querySelector("input[name=kScope]:checked") || {}).value !== "cust";
    const r = await call("kit", { name: $("kName").value.trim(), cid: shared ? null : Q.cid, note: $("kNote").value.trim(), fromQn: Q.no || null, lines: kitLinesOf(Q, shared) });
    if (r) { closeModal(); toast("บันทึกชุดแล้ว " + r.n + " บรรทัด"); }
  };
}
function parseCsv(text){
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter(x => x.trim());
  if (!lines.length) return [];
  const split = row => {
    const out = []; let cur = "", q = false;
    for (let i = 0; i < row.length; i++) {
      const c = row[i];
      if (c === '"') { if (q && row[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if ((c === "," || c === ";") && !q) { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out.map(s => s.trim());
  };
  const head = split(lines[0]).map(h => h.toLowerCase());
  const idx = name => head.findIndex(h => h === name || h.includes(name));
  const hasHeader = ["desc", "description", "ชื่อ", "model", "รุ่น", "sn", "up", "price", "ราคา"].some(k => head.some(h => h.includes(k)));
  const rows = (hasHeader ? lines.slice(1) : lines).map(split);
  const col = (r, names, fallback) => {
    for (const n of names) { const i = hasHeader ? idx(n) : -1; if (i >= 0 && r[i] != null && String(r[i]).trim() !== "") return r[i]; }
    return fallback != null ? r[fallback] : "";
  };
  return rows.map(r => ({
    desc: col(r, ["desc", "description", "ชื่อ", "name"], 0),
    manuf: col(r, ["manuf", "brand", "ยี่ห้อ"], 1),
    model: col(r, ["model", "รุ่น"], 2),
    sn: col(r, ["sn", "serial", "serialno"], 3),
    qty: +col(r, ["qty", "จำนวน"], 4) || 1,
    up: +col(r, ["up", "price", "unitprice", "ราคา"], 5) || 0,
    disc: +col(r, ["disc", "discount", "ส่วนลด"], 6) || 0,
    calid: col(r, ["calid", "cal", "id"], 7),
    fault: col(r, ["fault", "อาการ"], 8),
    svc: col(r, ["svc", "service"], 9),
  })).filter(x => x.desc || x.model || x.sn);
}
async function importCsvFile(file){
  if (!edit) { toast("กดแก้ไขก่อนจึงนำเข้าได้"); return; }
  const text = await file.text();
  const rows = parseCsv(text);
  if (!rows.length) { toast("ไฟล์ไม่มีรายการ"); return; }
  const f = kindFlags();
  let n = 0;
  rows.forEach(r => {
    const base = {
      desc: r.desc || r.model || "รายการจาก CSV",
      manuf: r.manuf || "", model: r.model || "", sn: r.sn || "",
      qty: r.qty, up: r.up, disc: r.disc, calid: r.calid || "", fault: r.fault || "",
    };
    if (f.pairLines) {
      if (quoteKind(Q.fee) === "saleCal") addPairItem(Object.assign({}, base, { upProd: r.up, upCal: 0 }));
      else addPairItem(Object.assign({}, base, { upCal: r.up, upRep: 0, fault: r.fault || "" }));
    } else {
      const svc = r.svc || inferSvcFromDesc(r.desc) || "";
      Q.lines.push(newItem(Object.assign({}, base, { svc, desc: svc ? withSvcLabel(baseName(base.desc), svc) : base.desc })));
    }
    n++;
  });
  stashDraft();
  toast("นำเข้า " + n + " รายการจาก CSV แล้ว");
  render();
}
document.addEventListener("click", e=>{
  const b = e.target.closest("[data-ph]"); if(b){ e.stopPropagation(); readForm(); priceHistory(Q.lines[+b.dataset.ph], +b.dataset.ph); return; }
  const c = e.target.closest("[data-phc]"); if(c){ const x=CATX[+c.dataset.phc]; priceHistory({model:x.model, desc:x.desc, up:x.price}, null); return; }
  const imp = e.target.closest("[data-csv-imp]"); if(imp){ e.preventDefault(); const f=$("csvImp"); if(f){ f.value=""; f.click(); } }
  if (e.target.closest("[data-kit-open]")) { e.preventDefault(); readForm(); kitDlg(); return; }
  if (e.target.closest("[data-kit-save]")) { e.preventDefault(); kitSaveDlg(); }
});
document.addEventListener("change", e=>{
  if (e.target && e.target.id === "csvImp" && e.target.files && e.target.files[0]) {
    importCsvFile(e.target.files[0]).catch(err => toast(err.message || String(err)));
    e.target.value = "";
  }
});

window.addEventListener("beforeunload", e=>{ if(edit || costEdit){ e.preventDefault(); e.returnValue=""; } });

/* ---------- start ---------- */
try { await Promise.all([loadLookups(), PCal.load(), window.authReady]); }
catch(e) { $("docMain").innerHTML = `<div class="empty" style="color:var(--danger)">โหลดข้อมูลไม่ได้: ${esc(e.message)}<br>ตรวจว่า Sales API ทำงานอยู่และเชื่อมต่อฐานได้ (/api/health)</div>`; return; }
$("dbName").textContent = "ฐาน "+DB;
const hashNo = () => new URLSearchParams(location.hash.slice(1)).get("qn");
const h = hashNo();
/* ไม่มี #qn= → เริ่มใบใหม่ (ไม่เปิด QN เก่าโดยอัตโนมัติ) */
if (location.hash === "#new" || !h) newQuote();
else if (!(await open(h))) newQuote();
window.addEventListener("hashchange", ()=>{
  if (location.hash === "#new") { if (!Q || !Q.isNew) newQuote(); return; }
  const n=hashNo(); if(n && (!Q||n!==Q.no) && leaveOk()) open(n);
});
})();
