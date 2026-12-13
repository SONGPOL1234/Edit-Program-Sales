/* Calibration Recall : ข้อมูลจริงผ่าน Sales API (/api/recall)
   หน้าจอโหลดข้อมูลทั้งหมดครั้งเดียว กรอง/จัดกลุ่มในเบราว์เซอร์ ทุกการบันทึกเรียก API แล้วโหลดใหม่ */
(async function(){
"use strict";
/* ---- API ---- */
const API = "/api/recall/";
/* ชื่อผู้บันทึกทุกรายการมาจากผู้ที่เข้าระบบ (server ใช้ session) หน้าจอไม่ส่งชื่อเอง */
async function api(path, body){
  const opt = body===undefined ? {} : {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)};
  let r;
  try { r = await fetch(API+path, opt); } catch(e){ throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ ("+e.message+")"); }
  const j = await r.json().catch(()=>({error:"HTTP "+r.status}));
  if(!r.ok || j.ok===false) throw new Error(j.error||("HTTP "+r.status));
  return j;
}
let busyN = 0;
function busy(on){ busyN+=on?1:-1; document.body.style.cursor = busyN>0 ? "progress" : ""; document.body.classList.toggle("busy", busyN>0); }
/* เรียก API ที่บันทึกข้อมูล แล้วโหลดข้อมูลใหม่ทั้งหน้า  ผิดพลาด = แจ้งเตือนแล้วโหลดใหม่ (ให้หน้าจอตรงกับฐาน) */
async function save(path, body){
  busy(true);
  try { await api(path, body); return true; }
  catch(e){ alert("บันทึกไม่สำเร็จ: "+e.message); return false; }
  finally { try { load(await api("data")); } catch(e){ alert("โหลดข้อมูลใหม่ไม่ได้: "+e.message); } busy(false); render(); }
}
let DATA;
try { DATA = await api("data"); }
catch(e){ document.getElementById("list").innerHTML = `<div class="empty">โหลดข้อมูลไม่ได้: ${String(e.message).replace(/</g,"&lt;")}<br><button class="btn" onclick="location.reload()">ลองใหม่</button></div>`; return; }
const ASOF = DATA.asof;
const asofD = new Date(ASOF+"T00:00:00");
const DAY = 86400000;
const fmtN = n => n.toLocaleString("en-US");
const fmtM = n => n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fmtD = s => window.fmtDate(s);
const isoLocal = d => d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
const addDays = (s,n) => { const d=new Date(s+"T00:00:00"); d.setDate(d.getDate()+n); return isoLocal(d); };
const esc = s => String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const MONTH_TH = ["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
const monLabel = ym => MONTH_TH[+ym.slice(5,7)-1]+" "+((+ym.slice(0,4)+543)%100);

const STATUS = {
  OPEN:{t:"รอดำเนินการ",c:"b-info"}, NOTIFIED:{t:"แจ้งลูกค้าแล้ว",c:"b-info"},
  QUOTED:{t:"ออก QN ใหม่แล้ว",c:"b-90"}, OVERDUE:{t:"เกินกำหนด",c:"b-over"},
  RECEIVED:{t:"กลับมาแล้ว",c:"b-done"}, CANCELLED:{t:"ยกเลิก/เลิกใช้",c:"b-done"},
  ACCEPTED:{t:"ลูกค้าตอบรับ",c:"b-90"}, SCHEDULED:{t:"นัดรับเครื่องแล้ว",c:"b-90"}
};

/* ---- สถานะจากฐาน (เติมโดย load()) ----
   ACT[key]  = {s สถานะที่ Sale ตั้ง, qn QN ใหม่, d วันที่แจ้งล่าสุด, h [[วันที่,สถานะ]], reason เหตุผลยกเลิก}
   QUOTES    = ใบเสนอราคาร่างที่ยังไม่ยกเลิก (Rc_NewQuotation)
   LOGS      = บันทึกการติดตาม (Rc_ContactLog รวมเป็นครั้งที่กดบันทึก)
   CONTACTS  = ผู้ติดต่อของลูกค้า {CustomerID: [...]}                          */
const ACT = {}, QUOTES = [], LOGS = [];
let CONTACTS = {};
let AGENTS = {};
const CHANNEL = {PHONE:"โทรศัพท์",EMAIL:"อีเมล",LINE:"LINE",VISIT:"เข้าพบ",OTHER:"อื่น ๆ"};
const RESULT = {INTERESTED:"สนใจ / จะส่งเครื่อง",REQUEST_QUOTE:"ขอใบเสนอราคา",NOT_READY:"ยังไม่พร้อม / ให้ติดต่อใหม่",NO_ANSWER:"ติดต่อไม่ได้",CANCEL:"ยกเลิก (ไม่ส่งสอบเทียบ)"};
const REASON = {DISCONTINUED:"เลิกใช้เครื่อง / เครื่องเสีย",SOLD:"ขาย / โอนเครื่องไปที่อื่น",COMPETITOR:"ย้ายไปใช้บริการเจ้าอื่น",IN_HOUSE:"สอบเทียบเอง",PRICE:"ราคาสูง",NOT_DUE:"ยังไม่ถึงรอบ / ขยายรอบ",OTHER:"อื่น ๆ"};
const logsFor = k => LOGS.filter(L=>L.keys.includes(k));
const nextFollow = k => { const l=logsFor(k); if(!l.length) return null; const last=l.reduce((a,b)=>(b.date+b.created)>(a.date+a.created)?b:a); return last.next||null; };
const QMODE = { qn:"รวมเป็น 1 ใบ (ทั้ง QN)", rn:"แยกใบละ RN", item:"แยกใบละเครื่อง" };

/* ---- แปลงข้อมูลจาก API ----  key = RecallID
   base = สถานะตั้งต้นที่ระบบคำนวณ (กลับมาแล้ว / เกินกำหนด / รอดำเนินการ) ส่วนสถานะที่ Sale ตั้งอยู่ใน ACT */
const R = [], byKey = new Map(), byCid = new Map();
const SALE_SET = new Set(["NOTIFIED","QUOTED","ACCEPTED","SCHEDULED","CANCELLED"]);
function load(D){
  const F = {}; D.fields.forEach((f,i)=>F[f]=i);
  const s = v => v==null ? "" : String(v);
  R.length = 0; byKey.clear(); byCid.clear();
  Object.keys(ACT).forEach(k=>delete ACT[k]);
  D.rows.forEach((r,i)=>{
    const due=r[F.Due], days=Math.round((new Date(due+"T00:00:00")-asofD)/DAY), st=r[F.RecallStatus], key=String(r[F.RecallID]);
    const x = { i, id:r[F.RecallID], due, base: st==="RECEIVED" ? "RECEIVED" : days<0 ? "OVERDUE" : "OPEN",
      cust:s(r[F.EndUserName]), cid:s(r[F.CustomerID]), sale:s(r[F.SaleName]), calid:s(r[F.CalID]), desc:s(r[F.Description]),
      model:s(r[F.Model]), manuf:s(r[F.Manuf]), sn:s(r[F.SerialNo]), cert:s(r[F.LastCertNo]), cal:s(r[F.LastCal]),
      rn:s(r[F.LastReceiveNo]), qn:s(r[F.LastQNNo]), price:+r[F.ItemPrice]||0, weak:!!r[F.IsWeakKey],
      newrn:s(r[F.NewReceiveNo]), newcal:s(r[F.NewCal]), days, ym:due.slice(0,7), key };
    R.push(x); byKey.set(key,x);
    if(!byCid.has(x.cid)) byCid.set(x.cid,[]); byCid.get(x.cid).push(x);
    const a = {};
    if(SALE_SET.has(st)) a.s = st;
    if(r[F.NewQNNo] && st!=="RECEIVED") a.qn = r[F.NewQNNo];
    if(r[F.Notified]) a.d = r[F.Notified];
    if(a.s||a.qn||a.d) ACT[key] = a;
  });
  D.hist.forEach(([k,d,st])=>{ const a=ACT[k]||(ACT[k]={}); (a.h=a.h||[]).push([d,st]); });
  LOGS.length = 0; D.logs.forEach(L=>LOGS.push(L));
  LOGS.forEach(L=>{ if(L.res==="CANCEL") L.keys.forEach(k=>{ const a=ACT[k]; if(a && a.s==="CANCELLED") a.reason=L.reason; }); });
  QUOTES.length = 0;
  D.quotes.forEach(Q=>{ const xs=Q.keys.map(k=>byKey.get(k)).filter(Boolean);
    QUOTES.push(Object.assign(Q, { rns:[...new Set(xs.map(x=>x.rn))], oldqn:[...new Set(xs.map(x=>x.qn))] })); });
  CONTACTS = D.contacts || {};
  AGENTS = D.agents || {};
}
function agentOf(cid){
  const a = AGENTS[cid];
  return a && a.via !== "ENDUSER" ? a : null;
}
load(DATA);
function effStatus(x){
  if (x.base==="RECEIVED") return "RECEIVED";
  const a = ACT[x.key];
  if (a && a.s && a.s!=="OPEN") return a.s;
  return x.base;
}
function bucket(x, st){
  if (st==="RECEIVED"||st==="CANCELLED") return {k:"done",t:"ปิดแล้ว",c:"b-done"};
  if (x.days<0)   return {k:"over",t:"เกินกำหนด "+(-x.days)+" วัน",c:"b-over"};
  if (x.days<=30) return {k:"d30",t:"อีก "+x.days+" วัน",c:"b-30"};
  if (x.days<=60) return {k:"d60",t:"อีก "+x.days+" วัน",c:"b-60"};
  return {k:"d90",t:"อีก "+x.days+" วัน",c:"b-90"};
}
function notifyLevel(x){ return x.days<=0?"ครบกำหนด":x.days<=30?"รอบ 30 วัน":x.days<=60?"รอบ 60 วัน":"รอบ 90 วัน"; }

/* ---- filter UI ---- */
const $ = id => document.getElementById(id);
$("asof").textContent = "ข้อมูล ณ วันที่ "+fmtD(ASOF);
fetch("/api/health").then(r=>r.json()).then(h=>{ if(h.ok) $("dbName").textContent = "ฐาน "+h.Db; }).catch(()=>{});
const sales = [...new Set(R.map(x=>x.sale))].filter(Boolean).sort();
$("fSale").insertAdjacentHTML("beforeend", sales.map(s=>`<option>${esc(s)}</option>`).join(""));
{ const m=new Map(); R.forEach(x=>{ if(!m.has(x.cid)) m.set(x.cid,x.cust); });
  $("custIdList").innerHTML=[...m.entries()].sort().map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join(""); }
$("custList").innerHTML = [...new Set(R.map(x=>x.cust))].sort().map(c=>`<option value="${esc(c)}">`).join("");
const ST_ORDER = ["OVERDUE","OPEN","NOTIFIED","QUOTED","ACCEPTED","SCHEDULED","RECEIVED","CANCELLED"];
const ST_DEFAULT = new Set(["OVERDUE","OPEN","NOTIFIED","QUOTED","ACCEPTED","SCHEDULED"]);
$("fStatus").innerHTML = ST_ORDER.map(s=>`<label><input type="checkbox" value="${s}" ${ST_DEFAULT.has(s)?"checked":""}> ${STATUS[s].t}</label>`).join("");

const QUICK = [
  ["เกินกำหนดทั้งหมด", ()=>["2000-01-01", addDays(ASOF,-1)]],
  ["ภายใน 30 วัน", ()=>[ASOF, addDays(ASOF,30)]],
  ["ภายใน 60 วัน", ()=>[ASOF, addDays(ASOF,60)]],
  ["ภายใน 90 วัน", ()=>[ASOF, addDays(ASOF,90)]],
  ["เดือนนี้", ()=>[ASOF.slice(0,8)+"01", isoLocal(new Date(+ASOF.slice(0,4), +ASOF.slice(5,7), 0))]],
  ["เกินกำหนด + 90 วันข้างหน้า", ()=>["2000-01-01", addDays(ASOF,90)]],
];
$("quick").innerHTML = QUICK.map((q,i)=>`<button class="btn" data-q="${i}">${q[0]}</button>`).join("");
$("quick").addEventListener("click", e=>{
  const b = e.target.closest("[data-q]"); if(!b) return;
  const [f,t] = QUICK[+b.dataset.q][1](); $("fFrom").value=f; $("fTo").value=t;
  [...$("quick").children].forEach(x=>x.classList.toggle("on", x===b));
  bucketFilter=null; render();
});
let bucketFilter = null;
// ค่าเริ่มต้น: งานที่เกินกำหนดแล้วทั้งหมด + อีก 90 วันข้างหน้า
$("fFrom").value = "2000-01-01"; $("fTo").value = addDays(ASOF,90);
$("quick").children[5].classList.add("on");

function baseFilter(ignoreDate, stsOverride){
  const f=$("fFrom").value||"0000", t=$("fTo").value||"9999", sale=$("fSale").value,
        cust=$("fCust").value.trim().toLowerCase(), cids=$("fCustId").value.toUpperCase().split(/[,\s]+/).filter(Boolean), q=$("fText").value.trim().toLowerCase(),
        weak=$("fWeak").checked, fol=$("fFollow").checked,
        sts=stsOverride || new Set([...$("fStatus").querySelectorAll("input:checked")].map(i=>i.value));
  return R.filter(x=>{
    if(!ignoreDate && (x.due<f || x.due>t)) return false;
    if(sale && x.sale!==sale) return false;
    if(cust && !x.cust.toLowerCase().includes(cust)) return false;
    if(cids.length && !cids.some(c=>x.cid.startsWith(c))) return false;
    if(weak && !x.weak) return false;
    if(fol){ const nf=nextFollow(x.key); if(!nf || nf>ASOF) return false; }
    if(q && !(x.calid.toLowerCase().includes(q)||x.sn.toLowerCase().includes(q)||x.desc.toLowerCase().includes(q)||x.rn.toLowerCase().includes(q)||x.qn.toLowerCase().includes(q))) return false;
    x._st = effStatus(x);
    if(!sts.has(x._st)) return false;
    x._b = bucket(x,x._st);
    return true;
  });
}

/* ---- render ---- */
let groups=[], shown=0, openSet=new Set(), currentRows=[];
const PAGE=80;

function render(){
  let rows = baseFilter(false);
  // KPI from rows before bucket filter
  const k={n:0,over:0,d30:0,d60:0,d90:0,done:0,cost:0,cust:new Set()};
  rows.forEach(x=>{k.n++;k[x._b.k]++;k.cost+=x.price;k.cust.add(x.cust);});
  // ปิดแล้ว: นับเสมอในช่วงวันที่ (ไม่ขึ้นกับ checkbox สถานะ)
  const closedN = baseFilter(false, new Set(["RECEIVED","CANCELLED"])).length;
  // เกินกำหนดทั้งหมด (ไม่จำกัดช่วงวันที่)
  const overAll = baseFilter(true, new Set(["OVERDUE","NOTIFIED","QUOTED","OPEN","ACCEPTED","SCHEDULED"])).filter(x=>x.days<0).length;
  const showClosed = $("fStatus").querySelector('input[value="RECEIVED"]').checked;
  const tile=(cls,key,l,v)=>`<div class="kpi ${cls} ${bucketFilter===key?"sel":""}" data-b="${key||""}"><div class="l">${l}</div><div class="v">${v}</div></div>`;
  $("kpis").innerHTML =
    tile("", "", "เครื่องทั้งหมดตามตัวกรอง", fmtN(k.n)) +
    tile("over","over",`เกินกำหนด (ในช่วงวันที่) · ทั้งหมด ${fmtN(overAll)}`,fmtN(k.over)) +
    tile("d30","d30","ครบใน 30 วัน",fmtN(k.d30)) +
    tile("d60","d60","31 - 60 วัน",fmtN(k.d60)) +
    tile("d90","d90","61 - 90 วันขึ้นไป",fmtN(k.d90)) +
    tile("done", "done", showClosed?"ปิดแล้ว (กลับมาสอบเทียบ/ยกเลิก)":"ปิดแล้ว (คลิกเพื่อแสดงในรายการ)", fmtN(closedN)) +
    `<div class="kpi cost"><div class="l">Total Cost (ประมาณการ ไม่นับ QN ซ้ำ) · ${fmtN(k.cust.size)} ลูกค้า</div><div class="v">${fmtM(k.cost)}</div></div>`;
  if(bucketFilter) rows = rows.filter(x=>x._b.k===bucketFilter);
  currentRows = rows;
  renderMonths();

  const mode=$("fGroup").value, map=new Map();
  rows.forEach(x=>{
    const gk = x.cust+"\u0001"+(mode==="qn"?x.qn:mode==="month"?x.ym:"");
    let g=map.get(gk);
    if(!g){ g={key:gk,cust:x.cust,cid:x.cid,sub:mode==="qn"?(x.qn||"(ไม่มี QN)"):mode==="month"?x.ym:"",items:[],sales:new Set(),rns:new Set(),qns:new Set(),cost:0,first:x.due,over:0,b:{}}; map.set(gk,g); }
    g.items.push(x); g.sales.add(x.sale); g.rns.add(x.rn); g.qns.add(x.qn); g.cost+=x.price;
    if(x.due<g.first) g.first=x.due; if(x._b.k==="over") g.over++;
    g.b[x._b.k]=(g.b[x._b.k]||0)+1;
  });
  groups=[...map.values()].sort((a,b)=>a.first<b.first?-1:a.first>b.first?1:a.cust.localeCompare(b.cust));
  groups.forEach((g,gi)=>{g.gi=gi;}); groups.forEach(g=>g.items.sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:a.calid.localeCompare(b.calid)));
  $("qCount").textContent = QUOTES.length;
  $("count").textContent = `${fmtN(groups.length)} กลุ่ม · ${fmtN(rows.length)} เครื่อง`;
  shown=0; $("list").innerHTML = groups.length?"":`<div class="empty">ไม่พบรายการตามตัวกรอง</div>`;
  more(); updateBulk();
  if(typeof VIEW!=="undefined" && VIEW!=="list") rerenderView();
}

function groupHTML(g,gi){
  const isOpen=openSet.has(g.key);
  const subTxt = $("fGroup").value==="month" ? "ครบกำหนด "+monLabel(g.sub) : $("fGroup").value==="qn" ? "QN เดิม "+esc(g.sub) : "QN: "+esc([...g.qns].filter(Boolean).join(", "));
  const mini = ["over","d30","d60","d90","done"].filter(k=>g.b[k]).map(k=>{
      const c={over:"b-over",d30:"b-30",d60:"b-60",d90:"b-90",done:"b-done"}[k], t={over:"เกิน",d30:"≤30",d60:"≤60",d90:"≤90",done:"ปิด"}[k];
      return `<span class="badge ${c}">${t} ${g.b[k]}</span>`;}).join("");
  return `<div class="grp ${isOpen?"open":""}" data-g="${gi}">
    <div class="ghead">
      <input type="checkbox" class="gchk" title="เลือกทั้งกลุ่ม" onclick="event.stopPropagation()">
      <span class="caret">▶</span>
      <div style="min-width:0"><div class="cust"><span class="cid">${esc(g.cid)}</span> <a class="custlink" data-cid="${esc(g.cid)}" title="ดูรายละเอียดลูกค้า">${esc(g.cust)}</a></div><div class="sub">${subTxt} · RN เดิม ${esc([...g.rns].join(", "))}${agentOf(g.cid)?` · แจ้ง${agentOf(g.cid).via==="BOTH"?"ทั้งนายหน้าและผู้ใช้":"นายหน้า"} ${esc(agentOf(g.cid).name)}`:""}</div></div>
      <div class="sub hide-s">${esc([...g.sales].join(", "))}</div>
      <div class="minis hide-s">${mini}</div>
      <div class="num"><b>${g.items.length}</b> <span class="sub">เครื่อง</span></div>
      <div class="hide-s">${fmtD(g.first)}</div>
      <div class="num"><b>${fmtM(g.cost)}</b></div>
      <div class="hide-s">${g.over?`<span class="badge b-over">ต้องตามด่วน</span>`:""}</div>
    </div>
    <div class="gbody">${isOpen?itemsHTML(g):""}</div></div>`;
}
function itemsHTML(g){
  return `<table><thead><tr>
    <th></th><th>ระยะเวลา</th><th>Due Date</th><th>รอบแจ้งเตือน</th><th>Cal. ID</th><th>Description</th><th>Model</th><th>Manuf.</th><th>Serial No.</th>
    <th>Cert. ล่าสุด</th><th>Cal. Date</th><th>RN เดิม</th><th>QN เดิม</th><th class="r">ราคา (ประมาณ)</th><th>สถานะ</th><th>ติดตาม</th><th>QN ใหม่ / RN ใหม่</th></tr></thead><tbody>
    ${g.items.map(x=>{
      const a=ACT[x.key]||{}, st=x._st;
      const sel = st==="RECEIVED" ? `<span class="badge b-done">กลับมาแล้ว</span>` :
        `<select class="st-sel" data-k="${esc(x.key)}">${["OPEN","NOTIFIED","QUOTED","ACCEPTED","SCHEDULED","CANCELLED"].map(s=>`<option value="${s}" ${((a.s||"OPEN")===s)?"selected":""}>${s==="OPEN"?(x.base==="OVERDUE"?"เกินกำหนด (ยังไม่แจ้ง)":"รอดำเนินการ"):STATUS[s].t}</option>`).join("")}</select>`;
      const extra = st==="RECEIVED" ? `RN ${esc(x.newrn)} · ${fmtD(x.newcal)}` :
        `<input type="text" class="qn-in" data-k="${esc(x.key)}" placeholder="QN ใหม่" value="${esc(a.qn||"")}">`;
      return `<tr>
        <td><input type="checkbox" class="ichk" data-k="${esc(x.key)}" ${st==="RECEIVED"?"disabled":""}></td>
        <td><span class="badge ${x._b.c}">${x._b.t}</span></td>
        <td>${fmtD(x.due)}</td>
        <td>${st==="RECEIVED"||st==="CANCELLED"?"":notifyLevel(x)+(a.d?` <span class="sub">(แจ้ง ${fmtD(a.d)})</span>`:"")}</td>
        <td><a class="tllink" data-k="${esc(x.key)}" title="ดู Timeline เครื่องนี้">${esc(x.calid)}</a>${x.weak?` <span class="badge b-warn" title="Cal. ID ไม่ใช่ PCAL ต้องตรวจสอบว่าเป็นเครื่องเดียวกัน">ตรวจ</span>`:""}</td>
        <td class="desc">${esc(x.desc)}</td><td>${esc(x.model)}</td><td>${esc(x.manuf)}</td><td>${esc(x.sn)}</td>
        <td>${esc(x.cert)}</td><td>${fmtD(x.cal)}</td><td>${esc(x.rn)}</td><td>${esc(x.qn)}</td>
        <td class="r">${fmtM(x.price)}</td><td>${sel}</td><td>${logCell(x)}</td><td>${extra}</td></tr>`;}).join("")}
    </tbody></table>` + quoteFootHTML(g);
}
function logCell(x){
  const n=logsFor(x.key).length, nf=nextFollow(x.key);
  return `<button class="logbtn ${n?"has":""}" data-k="${esc(x.key)}">📝 ${n?n+" ครั้ง":"บันทึก"}</button>`+
    (nf?`<span class="fu ${nf<=ASOF?"due":""}">นัด ${fmtD(nf)}</span>`:"");
}
function openModal(title, html){ $("mTitle").textContent=title; $("mBody").innerHTML=html; $("modal").classList.add("show"); }
function closeModal(){ $("modal").classList.remove("show"); $("mBody").innerHTML=""; }
/* ---------- ผู้ติดต่อลูกค้า ----------
   rc:  = เคยใช้ในงาน Recall (Rc_CustomerContact) แสดง ★
   cus: = จากทะเบียนลูกค้า (Cus_Contact) เลือกแล้ว API คัดลอกเข้า Rc_CustomerContact ให้              */
function getContacts(cid){ return CONTACTS[cid]||[]; }
function contactLabel(c){ return c.name+(c.pos?" ("+c.pos+")":"")+(c.phone?" · "+c.phone:""); }
function contactOptions(cid,sel){
  return `<option value="">-- เลือกผู้ติดต่อ --</option>`+getContacts(cid).map(c=>`<option value="${esc(c.id)}" ${c.id===sel?"selected":""}>${esc(contactLabel(c))}${c.src==="rc"?" ★":""}</option>`).join("")+
    `<option value="__new">+ เพิ่มผู้ติดต่อใหม่...</option>`;
}
let LOG_TARGET=[], LOG_SEL=[];
/* เครื่องของลูกค้าที่ยังติดตามได้ (ไม่รวมที่กลับมาแล้ว/ยกเลิก) */
const openOfCust = cid => R.filter(x=>x.cid===cid && x.base!=="RECEIVED" && effStatus(x)!=="CANCELLED");
function scopeOptions(cid, kind, items){
  const f=kind==="rn"?"rn":"qn", m=new Map();
  openOfCust(cid).forEach(x=>{ const v=x[f]||"-"; m.set(v,(m.get(v)||0)+1); });
  const pre=items[0]?(items[0][f]||"-"):"";
  return [...m.entries()].sort().map(([v,n])=>`<option value="${esc(v)}" ${v===pre?"selected":""}>${esc(v)} (${n} เครื่อง)</option>`).join("");
}
function scopeKeys(){
  const sc=(document.querySelector('input[name="lScope"]:checked')||{}).value||"sel";
  if(sc==="sel") return LOG_SEL.slice();
  const cid=byKey.get(LOG_SEL[0]).cid, f=sc==="rn"?"rn":"qn", v=$(sc==="rn"?"lRN":"lQN").value;
  return openOfCust(cid).filter(x=>(x[f]||"-")===v).map(x=>x.key);
}
function updateScopeInfo(){
  const ks=scopeKeys(), xs=ks.map(k=>byKey.get(k));
  $("lScopeInfo").textContent = `จะบันทึกให้ ${ks.length} เครื่อง: `+xs.slice(0,8).map(x=>x.calid).join(", ")+(xs.length>8?" ...":"");
}
function openLogModal(keys){
  LOG_TARGET=keys; LOG_SEL=keys.slice(); const items=keys.map(k=>byKey.get(k)).filter(Boolean);
  const first=items[0]; const opt=(o,sel)=>Object.entries(o).map(([k,v])=>`<option value="${k}" ${k===sel?"selected":""}>${v}</option>`).join("");
  const hist=LOGS.filter(L=>L.keys.some(k=>keys.includes(k))).sort((a,b)=>(b.date+b.created).localeCompare(a.date+a.created));
  openModal(`บันทึกการติดตาม · ${first.cust}`, `<div class="mcont">
    <div class="scope">
      <span class="ttl">บันทึกให้</span>
      <label><input type="radio" name="lScope" value="sel" checked> ${items.length===1?"เครื่องนี้":"เครื่องที่เลือก"} (${items.length})</label>
      <label><input type="radio" name="lScope" value="rn"> ทั้ง RN</label>
      <select id="lRN" class="st-sel">${scopeOptions(first.cid,"rn",items)}</select>
      <label><input type="radio" name="lScope" value="qn"> ทั้ง QN</label>
      <select id="lQN" class="st-sel">${scopeOptions(first.cid,"qn",items)}</select>
      <div class="sub" id="lScopeInfo" style="flex-basis:100%"></div>
    </div>
    <div class="form">
      <div><label>วันที่ติดต่อ</label><input type="date" id="lDate" value="${ASOF}"></div>
      <div><label>ผู้ติดต่อ (Sale)</label><input type="text" id="lBy" value="${esc(window.AUTH?(AUTH.saleName||AUTH.name):"")}" disabled title="บันทึกเป็นชื่อผู้ที่เข้าระบบ"></div>
      <div><label>ผู้ติดต่อฝั่งลูกค้า</label><select id="lPerson">${contactOptions(first.cid)}</select></div>
      <div id="lNewBox" style="display:none;grid-column:1/-1"><div class="form" style="background:var(--panel-alt);border:1px dashed var(--line-strong);border-radius:var(--r);padding:8px">
        <div><label>ชื่อผู้ติดต่อใหม่ *</label><input type="text" id="nName" placeholder="เช่น คุณสมชาย ใจดี"></div>
        <div><label>ตำแหน่ง / แผนก</label><input type="text" id="nPos" placeholder="เช่น QA Manager"></div>
        <div><label>โทรศัพท์</label><input type="text" id="nPhone"></div>
        <div><label>อีเมล</label><input type="text" id="nEmail"></div>
        <div style="align-self:end"><label><input type="checkbox" id="nRecall" checked> รับอีเมลแจ้งเตือน Recall</label></div></div></div>
      <div><label>ช่องทาง</label><select id="lCh">${opt(CHANNEL,"PHONE")}</select></div>
      <div><label>ผลการคุย</label><select id="lRes">${opt(RESULT,"INTERESTED")}</select></div>
      <div id="lReasonBox" style="display:none"><label>เหตุผลที่ยกเลิก</label><select id="lReason"><option value="">-- เลือก --</option>${opt(REASON,"")}</select></div>
      <div id="lCompBox" style="display:none"><label>ย้ายไปเจ้าไหน</label><input type="text" id="lComp" placeholder="ชื่อบริษัทคู่แข่ง"></div>
      <div><label>นัดติดตามครั้งถัดไป</label><input type="date" id="lNext"></div>
      <div style="grid-column:1/-1"><label>บันทึกเพิ่มเติม</label><textarea id="lNote"></textarea></div>
    </div><div class="err" id="lErr"></div>
    ${hist.length?`<table class="hist"><thead><tr><th>วันที่</th><th>ผู้ติดต่อ</th><th>ลูกค้า</th><th>ช่องทาง</th><th>ผล</th><th>เหตุผล</th><th>นัดถัดไป</th><th>บันทึก</th><th>เครื่อง</th><th></th></tr></thead><tbody>
      ${hist.map(L=>`<tr><td>${fmtD(L.date)}</td><td>${esc(L.by)}</td><td>${esc(L.person)}</td><td>${CHANNEL[L.ch]}</td><td>${RESULT[L.res]}</td>
        <td>${L.reason?REASON[L.reason]+(L.comp?" : "+esc(L.comp):""):""}</td><td>${fmtD(L.next)}</td><td style="white-space:normal">${esc(L.note)}</td><td>${L.keys.length}</td><td style="white-space:nowrap">${logAct(L)}</td></tr>`).join("")}
      </tbody></table>`:`<div class="sub" style="margin-top:10px">ยังไม่มีประวัติการติดตาม</div>`}
  </div><div class="mfoot"><button class="btn" id="lCancel">ยกเลิก</button><button class="btn primary" id="lSave">บันทึก</button></div>`);
  updateScopeInfo();
}
async function saveLog(){
  const res=$("lRes").value, reason=$("lReason").value;
  LOG_TARGET=scopeKeys(); if(!LOG_TARGET.length){ $("lErr").textContent="ไม่มีเครื่องในขอบเขตที่เลือก"; return; }
  const pid=$("lPerson").value, body={ ids:LOG_TARGET.map(k=>byKey.get(k).id), date:$("lDate").value,
    ch:$("lCh").value, res, reason:res==="CANCEL"?reason:"", comp:res==="CANCEL"&&reason==="COMPETITOR"?$("lComp").value.trim():"",
    next:$("lNext").value, note:$("lNote").value.trim() };
  if(pid==="__new"){
    const nm=$("nName").value.trim(); if(!nm){ $("lErr").textContent="กรุณาใส่ชื่อผู้ติดต่อใหม่"; return; }
    body.newContact={name:nm, pos:$("nPos").value.trim(), phone:$("nPhone").value.trim(), email:$("nEmail").value.trim(), recall:$("nRecall").checked};
  } else body.contactId=pid;
  if(res==="CANCEL" && !reason){ $("lErr").textContent="กรุณาเลือกเหตุผลที่ยกเลิก"; return; }
  if(!$("lDate").value){ $("lErr").textContent="กรุณาใส่วันที่ติดต่อ"; return; }
  const btn=$("lSave"); btn.disabled=true; $("lErr").textContent="";
  busy(true);
  try { await api("logs", body); }
  catch(e){ $("lErr").textContent="บันทึกไม่สำเร็จ: "+e.message; btn.disabled=false; busy(false); return; }
  busy(false);
  closeModal(); await save0();
}
/* โหลดข้อมูลใหม่หลังบันทึกที่เรียก API เองแล้ว */
/* ปุ่มแก้/ยกเลิกบันทึกติดตาม (เจ้าของบันทึกหรือผู้จัดการ · ผล "ยกเลิกงาน" ยกเลิกไม่ได้) */
const logAct=L=>L.canEdit?`<button class="btn sm" data-ledit="${L.id}" title="แก้ไขบันทึกนี้">แก้ไข</button>${L.res==="CANCEL"?"":` <button class="btn sm danger" data-lvoid="${L.id}" title="ลบบันทึกที่ลงผิด (เก็บประวัติไว้)">ลบ</button>`}`:"";
function openLogEdit(id){
  const L=LOGS.find(x=>String(x.id)===String(id)); if(!L) return;
  const opt=(o,sel)=>Object.entries(o).map(([k,v])=>`<option value="${k}" ${k===sel?"selected":""}>${v}</option>`).join("");
  openModal(`แก้ไขบันทึกติดตาม · ${fmtD(L.date)}`, `<div class="mcont">
    <div class="sub">ผล: <b>${RESULT[L.res]}</b> (แก้ผลไม่ได้ ถ้าผิดให้ลบแล้วบันทึกใหม่) · ใช้กับ ${L.keys.length} เครื่องที่บันทึกพร้อมกัน</div>
    <div class="form">
      <div><label>ผู้ติดต่อฝั่งลูกค้า</label><input type="text" id="eP" value="${esc(L.person)}"></div>
      <div><label>ช่องทาง</label><select id="eCh">${opt(CHANNEL,L.ch)}</select></div>
      <div><label>นัดติดตามครั้งถัดไป</label><input type="date" id="eNext" value="${L.next||""}"></div>
      <div style="grid-column:1/-1"><label>บันทึกเพิ่มเติม</label><textarea id="eNote">${esc(L.note)}</textarea></div>
      <div style="grid-column:1/-1"><label>เหตุผลที่แก้ *</label><input type="text" id="eWhy" placeholder="เช่น ลงช่องทางผิด"></div>
    </div><div class="err" id="eErr"></div>
  </div><div class="mfoot"><button class="btn" id="lCancel">ยกเลิก</button><button class="btn primary" id="eSave" data-id="${L.id}">บันทึกการแก้ไข</button></div>`);
}
async function saveLogEdit(id){
  const why=$("eWhy").value.trim(); if(!why){ $("eErr").textContent="กรุณาใส่เหตุผลที่แก้"; return; }
  $("eSave").disabled=true; busy(true);
  try { await api("logs-edit",{ id, person:$("eP").value.trim(), ch:$("eCh").value, next:$("eNext").value, note:$("eNote").value.trim(), reason:why }); }
  catch(e){ $("eErr").textContent="บันทึกไม่สำเร็จ: "+e.message; $("eSave").disabled=false; busy(false); return; }
  busy(false); closeModal(); await save0();
}
async function voidLog(id){
  const L=LOGS.find(x=>String(x.id)===String(id)); if(!L) return;
  const why=prompt(`ลบบันทึกติดตามวันที่ ${fmtD(L.date)} (${L.keys.length} เครื่อง)\nเหตุผล (จำเป็น)`,""); if(why===null) return;
  if(!why.trim()){ alert("กรุณาใส่เหตุผล"); return; }
  busy(true);
  try { await api("logs-void",{ id, reason:why.trim() }); closeModal(); }
  catch(e){ alert("ลบไม่สำเร็จ: "+e.message); }
  busy(false); await save0();
}
async function save0(){ busy(true); try { load(await api("data")); } catch(e){ alert("โหลดข้อมูลใหม่ไม่ได้: "+e.message); } busy(false); render(); }
function levelOf(x){ return x.days<0?"เกินกำหนด":x.days<=30?"30":x.days<=60?"60":"90"; }
function custMailHTML(g){
  const items=g.items.filter(x=>x._st!=="RECEIVED"&&x._st!=="CANCELLED");
  if(!items.length) return `<div class="sub">ไม่มีเครื่องที่ต้องแจ้งในกลุ่มนี้</div>`;
  const groups=new Map(); items.forEach(x=>{ const l=levelOf(x); if(!groups.has(l)) groups.set(l,[]); groups.get(l).push(x); });
  const cid = g.cid || (items[0] && items[0].cid);
  const ag = agentOf(cid);
  const to = ag ? (ag.via === "BOTH" ? `นายหน้า ${ag.name} และผู้ใช้ ${g.cust}` : `นายหน้า ${ag.name}`) : `ผู้ติดต่อของ ${g.cust}`;
  const greet = ag ? (ag.via === "BOTH" ? `${ag.name} และ ${g.cust}` : ag.name) : g.cust;
  return [...groups.entries()].map(([lvl,xs])=>{
    const head = lvl==="เกินกำหนด" ? "เครื่องมือต่อไปนี้ <b>เลยกำหนดสอบเทียบแล้ว</b>" : `เครื่องมือต่อไปนี้จะครบกำหนดสอบเทียบภายใน <b>${lvl} วัน</b>`;
    return `<div class="mailbox"><div class="mailmeta"><b>ถึง:</b> ${esc(to)}${ag&&ag.email?` · ${esc(ag.email)}`:""} · <b>cc:</b> ${esc(xs[0].sale)}<br>
      <b>เรื่อง:</b> [Calibration Recall] ${lvl==="เกินกำหนด"?"เครื่องมือเลยกำหนดสอบเทียบ":"เครื่องมือครบกำหนดสอบเทียบภายใน "+lvl+" วัน"} - ${esc(g.cust)}</div>
      <div style="font-family:Tahoma;font-size:13px"><p>เรียน ${esc(greet)}</p><p>${head} เพื่อให้เครื่องมือของท่านมีผลสอบเทียบต่อเนื่อง กรุณาติดต่อกลับเพื่อนัดหมายหรือขอใบเสนอราคา</p>
      <table class="hist"><thead><tr><th>Due Date</th><th>Cal. ID</th><th>Description</th><th>Model</th><th>Manuf.</th><th>Serial No.</th><th>Last Cert.</th></tr></thead><tbody>
      ${xs.map(x=>`<tr><td>${fmtD(x.due)}</td><td>${esc(x.calid)}</td><td>${esc(x.desc)}</td><td>${esc(x.model)}</td><td>${esc(x.manuf)}</td><td>${esc(x.sn)}</td><td>${esc(x.cert)}</td></tr>`).join("")}
      </tbody></table><p>Dear Customer, the instruments above are due for calibration. Please contact us to schedule or request a quotation.</p><p>ติดต่อ: ${esc(xs[0].sale)}</p></div></div>`;
  }).join("") + `<div class="sub">ระบบจริงส่งอัตโนมัติทุกเช้าผ่าน sp_Rc_SendNotifications: ส่งครั้งเดียวต่อรอบ 90 / 60 / 30 วัน และจะไม่ส่งซ้ำรอบเดิม (บันทึกใน Rc_NotifyLog) อีเมลเลยกำหนดในตัวอย่างนี้เป็นทางเลือกเพิ่มเติม</div>`;
}
function saleSummaryHTML(sale){
  const xs=R.filter(x=>x.sale===sale && x.base!=="RECEIVED" && effStatus(x)!=="CANCELLED" && x.days<=7);
  const over=xs.filter(x=>x.days<0), soon=xs.filter(x=>x.days>=0), fol=R.filter(x=>x.sale===sale && (nextFollow(x.key)||"9")<=ASOF);
  const bc=new Map(); over.forEach(x=>{ let o=bc.get(x.cust); if(!o){o={n:0,max:0,v:0,cid:x.cid};bc.set(x.cust,o);} o.n++; o.max=Math.max(o.max,-x.days); o.v+=x.price; });
  const vOver=over.reduce((s,x)=>s+x.price,0);
  const sel=[...new Set(R.map(x=>x.sale))].filter(Boolean).sort().map(s=>`<option ${s===sale?"selected":""}>${esc(s)}</option>`).join("");
  return `<div class="mcont"><div style="margin-bottom:10px"><label class="sub">Sale </label><select id="sumSale" class="st-sel">${sel}</select></div>
   <div class="mailbox"><div class="mailmeta"><b>ถึง:</b> ${esc(sale)} (จาก Rc_SaleContact) · <b>cc:</b> หัวหน้าฝ่ายขาย<br>
   <b>เรื่อง:</b> [Recall] สรุปประจำวัน ${fmtD(ASOF)} : เกินกำหนด ${fmtN(over.length)} เครื่อง · ครบใน 7 วัน ${fmtN(soon.length)} เครื่อง</div>
   <div style="font-family:Tahoma;font-size:13px"><p>สวัสดีครับ คุณ${esc(sale)}</p><ul>
   <li>เกินกำหนดยังไม่กลับมา: <b>${fmtN(over.length)}</b> เครื่อง มูลค่าประมาณ <b>${fmtM(vOver)}</b> บาท</li>
   <li>ครบกำหนดใน 7 วัน: <b>${fmtN(soon.length)}</b> เครื่อง</li><li>นัดติดตามถึงวันนี้: <b>${fmtN(fol.length)}</b> เครื่อง</li></ul>
   <h4>เกินกำหนด (รายลูกค้า เรียงจากเกินนานสุด)</h4><table class="hist"><thead><tr><th>ลูกค้า</th><th class="r">เครื่อง</th><th class="r">เกินสูงสุด (วัน)</th><th class="r">มูลค่า</th></tr></thead><tbody>
   ${[...bc.entries()].sort((a,b)=>b[1].max-a[1].max).slice(0,50).map(([c,o])=>`<tr><td>${esc(o.cid)} ${esc(c)}</td><td class="r">${o.n}</td><td class="r">${o.max}</td><td class="r">${fmtM(o.v)}</td></tr>`).join("")}
   </tbody></table>${bc.size>50?`<div class="sub">... และอีก ${bc.size-50} ลูกค้า</div>`:""}
   <h4>ครบกำหนดใน 7 วัน</h4><table class="hist"><thead><tr><th>Due Date</th><th>ลูกค้า</th><th>Cal. ID</th><th>Description</th></tr></thead><tbody>
   ${soon.sort((a,b)=>a.due.localeCompare(b.due)).map(x=>`<tr><td>${fmtD(x.due)}</td><td>${esc(x.cust)}</td><td>${esc(x.calid)}</td><td>${esc(x.desc)}</td></tr>`).join("")}
   </tbody></table></div></div><div class="sub">ระบบจริงส่งทุกเช้า 07:30 ผ่าน SQL Agent Job → sp_Rc_DailySaleSummary</div></div>`;
}
function quotable(g){ return g.items.filter(x=>x._st!=="RECEIVED" && x._st!=="CANCELLED" && !(ACT[x.key]&&ACT[x.key].qn)); }
function planQuotes(items, mode){
  const by = new Map();
  items.forEach(x=>{
    const k = mode==="qn" ? (x.qn||"-") : mode==="rn" ? x.rn : x.key;
    let p = by.get(k); if(!p){ p={items:[]}; by.set(k,p); } p.items.push(x);
  });
  return [...by.values()].map(p=>({items:p.items, rns:[...new Set(p.items.map(x=>x.rn))], oldqn:[...new Set(p.items.map(x=>x.qn))],
    amount:p.items.reduce((s,x)=>s+x.price,0)}));
}
function quoteFootHTML(g){
  const gi=g.gi, q=quotable(g);
  const nRN=new Set(q.map(x=>x.rn)).size, nQN=new Set(q.map(x=>x.qn)).size;
  const keys=new Set(g.items.map(x=>x.key));
  const mine=QUOTES.filter(Q=>Q.keys.some(k=>keys.has(k)));
  let h = `<div class="lfoot" data-g="${gi}"><span class="ttl">ติดตามลูกค้า</span>
    <button class="btn glog">บันทึกการติดตาม (เลือกได้ทั้ง RN / QN)</button>
    <button class="btn gmail">ตัวอย่างอีเมลแจ้งลูกค้า</button>
    <button class="btn gprint">🖨 ใบแจ้ง Recall (PDF)</button>
    ${(()=>{ const n=g.items.reduce((s,x)=>s+logsFor(x.key).length,0); return n?`<span class="sub">มีบันทึกแล้ว ${n} รายการ</span>`:""; })()}</div>
  <div class="qfoot" data-g="${gi}">
    <span class="ttl">ออกใบเสนอราคาใหม่</span>
    <label><input type="radio" name="qm${gi}" value="qn" checked> รวมเป็น 1 ใบ (ทั้ง QN${nQN>1?" · "+nQN+" ใบตาม QN เดิม":""})</label>
    <label><input type="radio" name="qm${gi}" value="rn"> แยกใบละ RN (${nRN} ใบ)</label>
    <label><input type="radio" name="qm${gi}" value="item"> แยกใบละเครื่อง (${q.length} ใบ)</label>
    <span class="qsep">|</span>
    <label><input type="radio" name="qs${gi}" value="all" checked> ทุกเครื่องที่ยังไม่ออก QN (${q.length})</label>
    <label><input type="radio" name="qs${gi}" value="sel"> เฉพาะเครื่องที่ติ๊กเลือก (<span class="qseln">0</span>)</label>
    <button class="btn primary qmake" ${q.length?"":"disabled"}>สร้างใบเสนอราคา</button>
    <span class="qprev"></span></div>`;
  if(mine.length){
    h += `<div class="qlist"><table><thead><tr><th>เลขที่ใบเสนอราคา (ร่าง)</th><th>รูปแบบ</th><th>RN เดิม</th><th>QN เดิม</th><th class="r">จำนวนเครื่อง</th><th class="r">ยอด (ประมาณ)</th><th>สร้างเมื่อ</th><th></th></tr></thead><tbody>
      ${mine.map(Q=>`<tr><td class="qno">${esc(Q.no)}</td><td>${QMODE[Q.mode]}</td><td>${esc(Q.rns.join(", "))}</td><td>${esc(Q.oldqn.join(", "))}</td>
        <td class="r">${Q.keys.length}</td><td class="r">${fmtM(Q.amount)}</td><td>${fmtD(Q.created)}</td>
        <td><button class="btn qdel" data-no="${esc(Q.no)}">ยกเลิกร่าง</button></td></tr>`).join("")}
      </tbody></table></div>`;
  }
  return h;
}
function qPreview(foot){
  const g=groups[+foot.dataset.g], body=foot.closest(".gbody");
  const gi=foot.dataset.g, mode=foot.querySelector(`input[name="qm${gi}"]:checked`).value, scope=foot.querySelector(`input[name="qs${gi}"]:checked`).value;
  const nSel=body.querySelectorAll(".ichk:checked").length; foot.querySelector(".qseln").textContent=nSel;
  let items=quotable(g);
  if(scope==="sel"){ const s=new Set([...body.querySelectorAll(".ichk:checked")].map(c=>c.dataset.k)); items=items.filter(x=>s.has(x.key)); }
  const plan=planQuotes(items,mode);
  foot.querySelector(".qprev").textContent = items.length ? `จะได้ ${plan.length} ใบ · ${items.length} เครื่อง · ยอดรวม ${fmtM(plan.reduce((s,p)=>s+p.amount,0))}` : "ยังไม่มีเครื่องที่เลือก";
  return {g,mode,plan};
}
function refreshGroup(el){ const g=groups[+el.dataset.g]; el.querySelector(".gbody").innerHTML=itemsHTML(g); const f=el.querySelector(".qfoot"); if(f) qPreview(f); }
function more(){
  const end=Math.min(groups.length, shown+PAGE);
  let h=""; for(let i=shown;i<end;i++) h+=groupHTML(groups[i],i);
  $("list").insertAdjacentHTML("beforeend",h); shown=end;
  $("list").querySelectorAll(".qfoot").forEach(f=>{ if(!f.querySelector(".qprev").textContent) qPreview(f); });
  $("moreBtn").style.display = shown<groups.length?"":"none";
  $("moreBtn").textContent = `แสดงเพิ่ม (${fmtN(groups.length-shown)} กลุ่ม)`;
}
$("moreBtn").onclick=more;

$("list").addEventListener("click",e=>{
  const lb=e.target.closest(".logbtn"); if(lb){ openLogModal([lb.dataset.k]); return; }
  const gl=e.target.closest(".glog");
  if(gl){ const el=gl.closest(".grp"), g=groups[+el.dataset.g];
    let keys=[...el.querySelectorAll(".ichk:checked")].map(c=>c.dataset.k);
    if(!keys.length) keys=g.items.filter(x=>x._st!=="RECEIVED").map(x=>x.key);
    if(keys.length) openLogModal(keys); return; }
  const gm=e.target.closest(".gmail");
  if(gm){ const g=groups[+gm.closest(".grp").dataset.g]; openModal("ตัวอย่างอีเมลแจ้งลูกค้า · "+g.cust, `<div class="mcont">${custMailHTML(g)}</div>`); return; }
  const mk=e.target.closest(".qmake");
  if(mk){
    const {g,mode,plan}=qPreview(mk.closest(".qfoot"));
    if(!plan.length) return;
    mk.disabled=true;
    save("quotes", {ids:plan.flatMap(p=>p.items.map(x=>x.id)), mode}); return;
  }
  const del=e.target.closest(".qdel");
  if(del){
    if(!confirm(`ยกเลิกใบเสนอราคาร่าง ${del.dataset.no} ?\nเครื่องในใบนี้จะกลับไปเป็น "รอดำเนินการ / เกินกำหนด"`)) return;
    del.disabled=true; save("quotes/cancel", {no:del.dataset.no});
    return;
  }
  const h=e.target.closest(".ghead"); if(!h || e.target.closest("input,select")) return;
  const el=h.parentElement, g=groups[+el.dataset.g];
  if(el.classList.toggle("open")){ openSet.add(g.key); refreshGroup(el); }
  else openSet.delete(g.key);
});
$("list").addEventListener("change",e=>{
  const t=e.target;
  if(t.classList.contains("st-sel")){
    if(t.value==="CANCELLED" && !confirm("ยกเลิก recall เครื่องนี้?\nเครื่องจะถูกตั้งเป็นเลิกใช้ และไม่ถูก recall รอบถัดไป\n(ถ้าต้องการระบุเหตุผล ใช้ปุ่ม 📝 บันทึก แล้วเลือกผล \"ยกเลิก\")")){ render(); return; }
    save("status", {ids:[byKey.get(t.dataset.k).id], status:t.value});
  } else if(t.classList.contains("qn-in")){
    save("qn", {id:byKey.get(t.dataset.k).id, qn:t.value.trim()});
  } else if(t.classList.contains("gchk")){
    const el=t.closest(".grp"), g=groups[+el.dataset.g];
    if(!el.classList.contains("open")){ el.classList.add("open"); openSet.add(g.key); refreshGroup(el); }
    el.querySelectorAll(".ichk:not(:disabled)").forEach(c=>c.checked=t.checked); updateBulk(); const f=el.querySelector(".qfoot"); if(f){ f.querySelector(`input[name="qs${f.dataset.g}"][value="${t.checked?"sel":"all"}"]`).checked=true; qPreview(f); }
  } else if(t.classList.contains("ichk")){ updateBulk(); const f=t.closest(".gbody").querySelector(".qfoot");
    if(f){ const any=t.closest(".gbody").querySelectorAll(".ichk:checked").length>0; f.querySelector(`input[name="qs${f.dataset.g}"][value="${any?"sel":"all"}"]`).checked=true; qPreview(f); } }
  else if(t.closest(".qfoot")) qPreview(t.closest(".qfoot"));
});
function updateBulk(){
  const n=document.querySelectorAll(".ichk:checked").length;
  $("bulk").classList.toggle("show",n>0); $("bulkN").textContent=`เลือก ${n} เครื่อง`;
}
$("bulk").addEventListener("click",e=>{
  const b=e.target.closest("[data-bulk]"); if(!b) return;
  const ids=[...document.querySelectorAll(".ichk:checked")].map(c=>byKey.get(c.dataset.k).id);
  if(!ids.length) return;
  if(b.dataset.bulk==="CANCELLED" && !confirm(`ยกเลิก recall ${ids.length} เครื่อง?\nเครื่องเหล่านี้จะไม่ถูก recall รอบถัดไป`)) return;
  save("status", {ids, status:b.dataset.bulk});
});
$("expandAll").onclick=()=>{ document.querySelectorAll(".grp").forEach(el=>{ const g=groups[+el.dataset.g]; if(!el.classList.contains("open")){el.classList.add("open");openSet.add(g.key);refreshGroup(el);} }); };
$("collapseAll").onclick=()=>{ openSet.clear(); document.querySelectorAll(".grp.open").forEach(el=>el.classList.remove("open")); };
function showOverdueAll(){
  $("fFrom").value = "2000-01-01";
  $("fTo").value = addDays(ASOF, -1);
  [...$("quick").children].forEach((x, n) => x.classList.toggle("on", n === 0));
  bucketFilter = "over";
  render();
}
$("kpis").addEventListener("click",e=>{
  if(e.target.closest("[data-over-all]")){ showOverdueAll(); return; }
  const t=e.target.closest(".kpi[data-b]"); if(!t) return;
  const b=t.dataset.b||null;
  if(b==="done" && bucketFilter!=="done") ["RECEIVED","CANCELLED"].forEach(v=>{ $("fStatus").querySelector(`input[value="${v}"]`).checked=true; });
  bucketFilter = (bucketFilter===b)?null:b; render();
});

/* ---- monthly bars ---- */
function renderMonths(){
  const rows=baseFilter(true), m=new Map();
  rows.forEach(x=>{ let o=m.get(x.ym); if(!o){o={over:0,open:0,done:0};m.set(x.ym,o);}
    if(x._st==="RECEIVED"||x._st==="CANCELLED") o.done++; else if(x.days<0) o.over++; else o.open++; });
  const keys=[...m.keys()].sort(), max=Math.max(1,...[...m.values()].map(o=>o.over+o.open+o.done));
  const f=$("fFrom").value, t=$("fTo").value;
  $("months").innerHTML = keys.map(k=>{ const o=m.get(k), tot=o.over+o.open+o.done, inR = k>=f.slice(0,7) && k<=t.slice(0,7);
    const h=v=>Math.round(v/max*60);
    return `<div class="mon" data-m="${k}" style="${inR?"background:var(--brand-soft)":""}">
      <div class="bar"><span style="height:${h(o.done)}px;background:var(--faint)"></span><span style="height:${h(o.open)}px;background:var(--warning)"></span><span style="height:${h(o.over)}px;background:var(--over)"></span></div>
      <b>${monLabel(k)}</b><br>${fmtN(tot)}</div>`; }).join("");
}
$("months").addEventListener("click",e=>{
  const el=e.target.closest(".mon"); if(!el) return; const k=el.dataset.m;
  const last=new Date(+k.slice(0,4), +k.slice(5,7), 0);
  $("fFrom").value=k+"-01"; $("fTo").value=k+"-"+String(last.getDate()).padStart(2,"0");
  [...$("quick").children].forEach(x=>x.classList.remove("on")); bucketFilter=null; render();
});

/* ---- export ---- */
$("exportQ").onclick=()=>{
  if(!QUOTES.length) return;
  const byKey=new Map(R.map(x=>[x.key,x]));
  const q=v=>{ v=String(v==null?"":v); return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; };
  const head=["เลขที่ใบเสนอราคา (ร่าง)","รูปแบบ","Customer ID","End User Name","Sale Name","RN เดิม","QN เดิม","Cal. ID","Description","Model","Manuf.","Serial No.","Due Date","ราคา (ประมาณ)"];
  const lines=[head.map(q).join(",")];
  QUOTES.forEach(Q=>Q.keys.forEach(k=>{ const x=byKey.get(k); if(!x) return;
    lines.push([Q.no,QMODE[Q.mode],x.cid,x.cust,x.sale,x.rn,x.qn,x.calid,x.desc,x.model,x.manuf,x.sn,fmtD(x.due),x.price.toFixed(2)].map(q).join(",")); }));
  const blob=new Blob(["\ufeff"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"});
  const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download="Recall_Quotations_Draft.csv"; document.body.appendChild(a); a.click(); a.remove();
};
$("export").onclick=()=>{
  const head=["Due Date","ระยะเวลา","สถานะ","Customer ID","End User Name","Sale Name","Cal. ID","Description","Model","Manuf.","Serial No.","Cert. ล่าสุด","Cal. Date","RN เดิม","QN เดิม","ราคาประมาณ","QN ใหม่","RN ใหม่","Cal ID ต้องตรวจ"];
  const q=v=>{ v=String(v==null?"":v); return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; };
  const lines=[head.map(q).join(",")].concat(currentRows.map(x=>{const a=ACT[x.key]||{}; return [fmtD(x.due),x._b.t,STATUS[x._st].t,x.cid,x.cust,x.sale,x.calid,x.desc,x.model,x.manuf,x.sn,x.cert,fmtD(x.cal),x.rn,x.qn,x.price.toFixed(2),a.qn||"",x.newrn,x.weak?"ตรวจ":""].map(q).join(",");}));
  const blob=new Blob(["﻿"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"});
  const a=document.createElement("a"); a.href=URL.createObjectURL(blob);
  a.download=`Recall_${$("fFrom").value}_${$("fTo").value}.csv`; document.body.appendChild(a); a.click(); a.remove();
};

let tmr; const deb=()=>{clearTimeout(tmr); tmr=setTimeout(render,250);};
["fFrom","fTo","fSale","fGroup","fWeak","fFollow"].forEach(id=>$(id).addEventListener("change",()=>{ if(id==="fFrom"||id==="fTo") [...$("quick").children].forEach(x=>x.classList.remove("on")); render(); }));
$("fStatus").addEventListener("change",render);
["fCust","fCustId","fText"].forEach(id=>$(id).addEventListener("input",deb));
$("mClose").onclick=closeModal;
$("modal").addEventListener("click",e=>{
  if(e.target.id==="modal"||e.target.id==="lCancel") closeModal();
  if(e.target.id==="lSave") saveLog();
  if(e.target.id==="eSave") saveLogEdit(Number(e.target.dataset.id));
  const le=e.target.closest("[data-ledit]"); if(le) openLogEdit(le.dataset.ledit);
  const lv=e.target.closest("[data-lvoid]"); if(lv) voidLog(Number(lv.dataset.lvoid));
});
$("modal").addEventListener("change",e=>{
  if(e.target.id==="lRes"||e.target.id==="lReason"){
    const c=$("lRes").value==="CANCEL"; $("lReasonBox").style.display=c?"":"none";
    $("lCompBox").style.display=(c&&$("lReason").value==="COMPETITOR")?"":"none";
  }
  if(e.target.name==="lScope"||e.target.id==="lRN"||e.target.id==="lQN"){
    if(e.target.id==="lRN") document.querySelector('input[name="lScope"][value="rn"]').checked=true;
    if(e.target.id==="lQN") document.querySelector('input[name="lScope"][value="qn"]').checked=true;
    updateScopeInfo(); }
  if(e.target.id==="lPerson") $("lNewBox").style.display=e.target.value==="__new"?"":"none";
  if(e.target.id==="sumSale") openModal("ตัวอย่างอีเมลสรุปเช้าให้ Sale", saleSummaryHTML(e.target.value));
});
document.addEventListener("keydown",e=>{ if(e.key==="Escape") closeModal(); });
$("sumMail").onclick=()=>{ const s=$("fSale").value || [...new Set(R.map(x=>x.sale))].filter(Boolean).sort()[0]; openModal("ตัวอย่างอีเมลสรุปเช้าให้ Sale", saleSummaryHTML(s)); };

/* =====================================================================
   VIEWS: งานของฉันวันนี้ / ปฏิทิน / Kanban / รายละเอียดลูกค้า / Timeline / ใบแจ้ง Recall
   ===================================================================== */
var VIEW = "list";
const SALES_ALL = [...new Set(R.map(x=>x.sale))].filter(Boolean).sort();
const isOpenX = x => { const s=effStatus(x); return s!=="RECEIVED" && s!=="CANCELLED"; };
const lastLog = k => { const l=logsFor(k); return l.length ? l.reduce((a,b)=>(b.date+b.created)>(a.date+a.created)?b:a) : null; };
const saleOpts = (sel, allLabel) => (allLabel?`<option value="">${allLabel}</option>`:"") + SALES_ALL.map(s=>`<option ${s===sel?"selected":""}>${esc(s)}</option>`).join("");
const saleKey = s => String(s || "").toLowerCase().replace(/[\s.]+/g, "");
function saleOfUser(name){
  const k = saleKey(name);
  return k ? (SALES_ALL.find(s => saleKey(s) === k) || "") : "";
}
function defaultSale(){ return $("fSale").value || saleOfUser(window.AUTH && window.AUTH.saleName) || ""; }

function showView(v){
  VIEW=v;
  [...$("tabs").children].forEach(b=>b.classList.toggle("on", b.dataset.v===v));
  $("vList").style.display = v==="list" ? "" : "none";
  $("vToday").style.display = v==="today" ? "" : "none";
  $("vCal").style.display = v==="cal" ? "" : "none";
  $("vKanban").style.display = v==="kanban" ? "" : "none";
  if(v==="list") render(); else rerenderView();
}
function rerenderView(){ if(VIEW==="today") renderToday(); else if(VIEW==="cal") renderCal(); else if(VIEW==="kanban") renderKanban(); }
$("tabs").addEventListener("click", e=>{ const b=e.target.closest("button[data-v]"); if(b) showView(b.dataset.v); });

/* ---------- 1. งานของฉันวันนี้ ---------- */
let tdSale=null, tdTier=null, tdShown=60;
const TIERS = {
  1:{t:"นัดติดตามถึงวันนี้", c:"t1", b:"b-t1"},
  2:{t:"เกินกำหนด ≤ 30 วัน", c:"t2", b:"b-over"},
  3:{t:"ครบกำหนดใน 7 วัน", c:"t3", b:"b-30"},
  4:{t:"เกินกำหนด 31–90 วัน", c:"t4", b:"b-t4"},
  5:{t:"เกิน 90 วัน (เสี่ยงเสีย)", c:"t5", b:"b-done"},
};
function tierOf(x){
  const nf=nextFollow(x.key);
  if(nf && nf<=ASOF) return 1;
  if(x.days<0 && x.days>=-30) return 2;
  if(x.days>=0 && x.days<=7) return 3;
  if(x.days<-30 && x.days>=-90) return 4;
  if(x.days<-90) return 5;
  return 0;
}
function todayTasks(sale){
  const m=new Map();
  R.forEach(x=>{
    if(x.sale!==sale || !isOpenX(x)) return;
    const tr=tierOf(x); if(!tr) return;
    const k=tr+"|"+x.cid; let o=m.get(k);
    if(!o){ o={tier:tr,cid:x.cid,cust:x.cust,items:[],v:0,first:x.due,rns:new Set(),qns:new Set(),st:new Map()}; m.set(k,o); }
    o.items.push(x); o.v+=x.price; if(x.due<o.first) o.first=x.due; o.rns.add(x.rn); o.qns.add(x.qn);
    const s=effStatus(x); o.st.set(s,(o.st.get(s)||0)+1);
  });
  return [...m.values()].sort((a,b)=>a.tier-b.tier || a.first.localeCompare(b.first) || b.v-a.v);
}
function renderToday(){
  if(tdSale == null) tdSale = defaultSale();
  const all=todayTasks(tdSale), cnt={1:0,2:0,3:0,4:0,5:0}, items={1:0,2:0,3:0,4:0,5:0};
  all.forEach(t=>{ cnt[t.tier]++; items[t.tier]+=t.items.length; });
  const list=tdTier?all.filter(t=>t.tier===tdTier):all;
  const show=list.slice(0,tdShown);
  $("vToday").innerHTML = `
  <div class="vbar"><h2>⭐ งานของฉันวันนี้ · ${fmtD(ASOF)}</h2>
    <div><label>Sale</label><select id="tdSale">${saleOpts(tdSale, "เลือก Sale")}</select></div>
    <button class="btn" id="tdMail">ตัวอย่างอีเมลสรุปเช้า</button></div>
  <div class="tiers">${[1,2,3,4,5].map(n=>`<div class="tier ${TIERS[n].c} ${tdTier===n?"sel":""}" data-t="${n}"><div class="l">${n}. ${TIERS[n].t}</div><div class="v">${fmtN(cnt[n])} <small style="font-size:12px;font-weight:400;color:var(--muted)">ลูกค้า · ${fmtN(items[n])} เครื่อง</small></div></div>`).join("")}</div>
  <div class="sub" style="margin-bottom:8px">เรียงตามความเร่งด่วน: นัดติดตาม → เกินกำหนดไม่นาน (ยังตามง่าย) → ครบใน 7 วัน → เกิน 31–90 วัน → เกิน 90 วัน · ในแต่ละกลุ่มเรียงจาก Due เก่าสุด · ${tdTier?`<a class="custlink" id="tdAll">แสดงทุกกลุ่ม</a>`:"คลิกการ์ดด้านบนเพื่อกรอง"}</div>
  ${show.length?show.map(t=>{
    const ll=t.items.map(x=>lastLog(x.key)).filter(Boolean).sort((a,b)=>(b.date).localeCompare(a.date))[0];
    const nf=t.items.map(x=>nextFollow(x.key)).filter(Boolean).sort()[0];
    return `<div class="task" data-keys="${esc(t.items.map(x=>x.key).join("~"))}">
      <div><span class="badge ${TIERS[t.tier].b}">${TIERS[t.tier].t}</span></div>
      <div><div class="nm"><span class="cid">${esc(t.cid)}</span> <a class="custlink" data-cid="${esc(t.cid)}">${esc(t.cust)}</a></div>
        <div class="sm">RN ${esc([...t.rns].slice(0,4).join(", "))}${t.rns.size>4?" ...":""} · QN ${esc([...t.qns].slice(0,3).join(", "))}</div></div>
      <div class="sm">Due เก่าสุด <b>${fmtD(t.first)}</b>${t.first<ASOF?` (เกิน ${Math.round((asofD-new Date(t.first+"T00:00:00"))/DAY)} วัน)`:""}<br>
        ${ll?`ติดต่อล่าสุด ${fmtD(ll.date)} · ${RESULT[ll.res]}`:"ยังไม่เคยติดต่อ"}${nf?` · นัด ${fmtD(nf)}`:""}<br>
        ${[...t.st.entries()].map(([s,n])=>`${STATUS[s].t} ${n}`).join(" · ")}</div>
      <div class="r"><b>${t.items.length}</b> <span class="sm">เครื่อง</span></div>
      <div class="r"><b>${fmtM(t.v)}</b></div>
      <div class="acts"><button class="btn tdlog">📝 บันทึก</button><button class="btn tdprint">🖨 ใบแจ้ง</button></div></div>`; }).join("")
    : `<div class="empty">${tdSale ? `ไม่มีงานค้างสำหรับ ${esc(tdSale)}` : "เลือก Sale เพื่อดูงานของคนนั้น"}</div>`}
  ${list.length>show.length?`<div class="more"><button class="btn" id="tdMore">แสดงเพิ่ม (${fmtN(list.length-show.length)})</button></div>`:""}`;
}
$("vToday").addEventListener("click", e=>{
  const tr=e.target.closest(".tier"); if(tr){ const n=+tr.dataset.t; tdTier=tdTier===n?null:n; tdShown=60; renderToday(); return; }
  if(e.target.id==="tdAll"){ tdTier=null; renderToday(); return; }
  if(e.target.id==="tdMore"){ tdShown+=60; renderToday(); return; }
  if(e.target.id==="tdMail"){ if(tdSale) openModal("ตัวอย่างอีเมลสรุปเช้าให้ Sale", saleSummaryHTML(tdSale)); return; }
  const task=e.target.closest(".task"); if(!task) return;
  const keys=task.dataset.keys.split("~");
  if(e.target.closest(".tdlog")) openLogModal(keys);
  if(e.target.closest(".tdprint")) openPrint(keys);
});
$("vToday").addEventListener("change", e=>{ if(e.target.id==="tdSale"){ tdSale=e.target.value; tdTier=null; tdShown=60; renderToday(); } });

/* ---------- 2. ปฏิทิน Due Date ---------- */
let calMode="month", calRef=ASOF, calSale="", calSel=ASOF;
const DOW=["จ.","อ.","พ.","พฤ.","ศ.","ส.","อา."];
function calIndex(){
  const m=new Map();
  R.forEach(x=>{ if(calSale && x.sale!==calSale) return; let o=m.get(x.due); if(!o){o={open:0,over:0,done:0,items:[]};m.set(x.due,o);}
    const s=effStatus(x); if(s==="RECEIVED"||s==="CANCELLED") o.done++; else if(x.days<0) o.over++; else o.open++; o.items.push(x); });
  return m;
}
const mondayOf = s => { const d=new Date(s+"T00:00:00"); const wd=(d.getDay()+6)%7; d.setDate(d.getDate()-wd); return isoLocal(d); };
function renderCal(){
  const idx=calIndex(), ref=new Date(calRef+"T00:00:00");
  let days=[], title="";
  if(calMode==="month"){
    const first=isoLocal(new Date(ref.getFullYear(), ref.getMonth(), 1)), start=mondayOf(first);
    for(let i=0;i<42;i++) days.push(addDays(start,i));
    if(days[35].slice(0,7)!==first.slice(0,7)) days=days.slice(0,35);
    title=MONTH_TH[ref.getMonth()]+" "+(ref.getFullYear()+543);
  } else {
    const start=mondayOf(calRef); for(let i=0;i<7;i++) days.push(addDays(start,i));
    title=`สัปดาห์ ${fmtD(days[0])} – ${fmtD(days[6])}`;
  }
  const max=Math.max(1,...days.map(d=>{ const o=idx.get(d); return o?o.open+o.over:0; }));
  const tot=days.reduce((a,d)=>{ const o=idx.get(d); if(o){a.open+=o.open;a.over+=o.over;a.done+=o.done;} return a; },{open:0,over:0,done:0});
  const cell=d=>{ const o=idx.get(d)||{open:0,over:0,done:0,items:[]}, n=o.open+o.over, a=n?0.08+0.42*n/max:0;
    const bg=n?`color-mix(in srgb, var(${o.over?"--danger":"--warning"}) ${Math.round(a*100)}%, var(--panel))`:"var(--panel)";
    return `<div class="day ${calMode==="month"&&d.slice(0,7)!==calRef.slice(0,7)?"out":""} ${d===ASOF?"today":""} ${d===calSel?"sel":""}" data-d="${d}" style="background:${d===calSel?"":bg}">
      <div class="dn">${+d.slice(8,10)}</div>
      ${n||o.done?`<div class="cnt">${fmtN(n)} <small>เครื่อง</small></div><div class="chips">${o.over?`<span class="b-over">เกิน ${o.over}</span>`:""}${o.open?`<span class="b-30">รอ ${o.open}</span>`:""}${o.done?`<span class="b-done">ปิด ${o.done}</span>`:""}</div>`:""}</div>`; };
  const weekCol=d=>{ const o=idx.get(d)||{items:[]}; const bc=new Map();
    o.items.filter(isOpenX).forEach(x=>{ let c=bc.get(x.cid); if(!c){c={cust:x.cust,n:0};bc.set(x.cid,c);} c.n++; });
    return `<div class="wcol ${d===ASOF?"today":""}"><div class="wh"><span>${DOW[(new Date(d+"T00:00:00").getDay()+6)%7]} ${fmtD(d)}</span><span>${o.items.filter(isOpenX).length}</span></div>
      ${[...bc.entries()].sort((a,b)=>b[1].n-a[1].n).map(([cid,c])=>`<div class="wi" data-d="${d}" data-cid="${esc(cid)}"><b>${c.n}</b> · ${esc(c.cust)}</div>`).join("")||`<div class="wi sub">-</div>`}</div>`; };
  const selO=idx.get(calSel); const sb=new Map();
  (selO?selO.items:[]).forEach(x=>{ let c=sb.get(x.cid); if(!c){c={cust:x.cust,items:[]};sb.set(x.cid,c);} c.items.push(x); });
  $("vCal").innerHTML = `
  <div class="vbar"><h2>📅 ปฏิทิน Due Date · ${title}</h2>
    <div><label>Sale</label><select id="calSale">${saleOpts(calSale,"ทุกคน")}</select></div>
    <div><label>มุมมอง</label><select id="calMode"><option value="month" ${calMode==="month"?"selected":""}>รายเดือน</option><option value="week" ${calMode==="week"?"selected":""}>รายสัปดาห์</option></select></div>
    <button class="btn" id="calPrev">◀</button><button class="btn" id="calToday">วันนี้</button><button class="btn" id="calNext">▶</button></div>
  <div class="sub" style="margin-bottom:8px">ช่วงนี้: รอ ${fmtN(tot.open)} · เกินกำหนด ${fmtN(tot.over)} · ปิดแล้ว ${fmtN(tot.done)} เครื่อง · สีเข้ม = เครื่องครบกำหนดมาก · คลิกวันเพื่อดูรายการ</div>
  <div class="calwrap">
    <div>${calMode==="month"
      ? `<div class="calgrid">${DOW.map(d=>`<div class="dow">${d}</div>`).join("")}${days.map(cell).join("")}</div>`
      : `<div class="weekgrid">${days.map(weekCol).join("")}</div>`}</div>
    <div class="side"><h3>${fmtD(calSel)} · ${selO?selO.items.length:0} เครื่อง</h3>
      ${[...sb.entries()].map(([cid,c])=>`<div class="ci"><div><span class="cid">${esc(cid)}</span> <a class="custlink" data-cid="${esc(cid)}">${esc(c.cust)}</a></div>
        <div class="sub">${c.items.map(x=>`<a class="tllink" data-k="${esc(x.key)}">${esc(x.calid)}</a> <span class="badge ${STATUS[effStatus(x)].c}">${STATUS[effStatus(x)].t}</span>`).join(" · ")}</div>
        <div style="margin-top:4px"><button class="btn calLog" data-keys="${esc(c.items.filter(isOpenX).map(x=>x.key).join("~"))}" ${c.items.some(isOpenX)?"":"disabled"}>📝 บันทึก</button>
        <button class="btn calPrint" data-keys="${esc(c.items.filter(isOpenX).map(x=>x.key).join("~"))}" ${c.items.some(isOpenX)?"":"disabled"}>🖨 ใบแจ้ง</button></div></div>`).join("") || `<div class="sub">ไม่มีเครื่องครบกำหนดวันนี้</div>`}
    </div></div>`;
}
$("vCal").addEventListener("click", e=>{
  const d=e.target.closest(".day,.wi[data-d]"); if(d && !e.target.closest(".custlink")){ calSel=d.dataset.d; renderCal(); return; }
  if(e.target.id==="calPrev"||e.target.id==="calNext"){ const s=e.target.id==="calPrev"?-1:1;
    if(calMode==="month"){ const r=new Date(calRef+"T00:00:00"); calRef=isoLocal(new Date(r.getFullYear(), r.getMonth()+s, 1)); } else calRef=addDays(calRef,7*s);
    renderCal(); return; }
  if(e.target.id==="calToday"){ calRef=ASOF; calSel=ASOF; renderCal(); return; }
  const lg=e.target.closest(".calLog"); if(lg){ openLogModal(lg.dataset.keys.split("~")); return; }
  const pr=e.target.closest(".calPrint"); if(pr){ openPrint(pr.dataset.keys.split("~")); return; }
});
$("vCal").addEventListener("change", e=>{
  if(e.target.id==="calSale"){ calSale=e.target.value; renderCal(); }
  if(e.target.id==="calMode"){ calMode=e.target.value; calRef=calSel||ASOF; renderCal(); }
});

/* ---------- 5. Kanban ---------- */
const KSTAGES=[["WAIT","รอแจ้ง"],["NOTIFIED","แจ้งแล้ว"],["QUOTED","ออก QN"],["ACCEPTED","ลูกค้าตอบรับ"],["SCHEDULED","นัดรับเครื่อง"],["RECEIVED","กลับมาแล้ว"]];
const stageOf = s => (s==="OPEN"||s==="OVERDUE") ? "WAIT" : s;
let kbSale=null, kbRange="60", kbLimit=40;
function kbCards(){
  const lo = kbRange==="all" ? "0000" : addDays(ASOF,-90), hi = kbRange==="all" ? "9999" : addDays(ASOF,+kbRange);
  const m=new Map();
  R.forEach(x=>{
    if(x.sale!==kbSale || x.due<lo || x.due>hi) return;
    const s=effStatus(x); if(s==="CANCELLED") return;
    const k=x.cid+"|"+(x.qn||"-"); let c=m.get(k);
    if(!c){ c={k,cid:x.cid,cust:x.cust,qn:x.qn,items:[],v:0,first:x.due}; m.set(k,c); }
    c.items.push(x); c.v+=x.price; if(x.due<c.first) c.first=x.due;
  });
  const order=KSTAGES.map(s=>s[0]);
  return [...m.values()].map(c=>{
    const open=c.items.filter(isOpenX);
    c.stage = open.length ? order[Math.min(...open.map(x=>order.indexOf(stageOf(effStatus(x)))))] : "RECEIVED";
    c.open=open.length; c.over=open.some(x=>x.days<0); return c;
  }).sort((a,b)=>a.first.localeCompare(b.first));
}
function renderKanban(){
  kbSale = kbSale || defaultSale();
  const cards=kbCards(), by={}; KSTAGES.forEach(([k])=>by[k]=[]); cards.forEach(c=>by[c.stage].push(c));
  $("vKanban").innerHTML = `
  <div class="vbar"><h2>🗂 Kanban สถานะ Recall</h2>
    <div><label>Sale</label><select id="kbSale">${saleOpts(kbSale)}</select></div>
    <div><label>ช่วง Due</label><select id="kbRange"><option value="30" ${kbRange==="30"?"selected":""}>เกินกำหนด ≤90 วัน + อีก 30 วัน</option><option value="60" ${kbRange==="60"?"selected":""}>เกินกำหนด ≤90 วัน + อีก 60 วัน</option><option value="90" ${kbRange==="90"?"selected":""}>เกินกำหนด ≤90 วัน + อีก 90 วัน</option><option value="all" ${kbRange==="all"?"selected":""}>ทั้งหมด</option></select></div></div>
  <div class="sub" style="margin-bottom:8px">1 การ์ด = ลูกค้า + QN เดิม · ลากการ์ดไปคอลัมน์อื่นเพื่อเปลี่ยนสถานะทุกเครื่องในการ์ด (หรือใช้ช่อง "ย้ายไป") · คอลัมน์ "กลับมาแล้ว" ระบบย้ายให้เองเมื่อเครื่องเข้ามาสอบเทียบ</div>
  <div class="kb">${KSTAGES.map(([k,l])=>`<div class="kcol" data-stage="${k}"><div class="kh">${l}<span>${by[k].length} การ์ด · ${fmtN(by[k].reduce((a,c)=>a+(k==="RECEIVED"?c.items.length:c.open),0))} เครื่อง</span></div>
    ${by[k].slice(0,kbLimit).map(c=>`<div class="kcard ${k==="RECEIVED"?"done":c.over?"over":""}" draggable="${k!=="RECEIVED"}" data-k="${esc(c.k)}">
      <div class="nm"><a class="custlink" data-cid="${esc(c.cid)}">${esc(c.cust)}</a></div>
      <div class="sm">${esc(c.qn||"-")} · ${k==="RECEIVED"?c.items.length:c.open} เครื่อง · ${fmtM(c.v)}</div>
      <div class="row"><span class="badge ${c.first<ASOF&&k!=="RECEIVED"?"b-over":"b-info"}">Due ${fmtD(c.first)}</span>
      ${k!=="RECEIVED"?`<select class="kmove" title="ย้ายไป"><option value="">ย้ายไป...</option>${KSTAGES.filter(s=>s[0]!==k&&s[0]!=="RECEIVED").map(s=>`<option value="${s[0]}">${s[1]}</option>`).join("")}</select>`:""}</div></div>`).join("")}
    ${by[k].length>kbLimit?`<div class="kmore">+ อีก ${by[k].length-kbLimit} การ์ด</div>`:""}</div>`).join("")}</div>
  ${cards.length&&Object.values(by).some(a=>a.length>kbLimit)?`<div class="more"><button class="btn" id="kbMore">แสดงการ์ดเพิ่ม</button></div>`:""}`;
}
function kbMove(cardKey, stage){
  if(stage==="RECEIVED") return false;
  const c=kbCards().find(c=>c.k===cardKey); if(!c) return false;
  const ids=c.items.filter(isOpenX).map(x=>x.id); if(!ids.length) return false;
  if(stage==="CANCELLED" && !confirm(`ยกเลิก recall ${ids.length} เครื่อง?`)) return false;
  save("status", {ids, status: stage==="WAIT"?"OPEN":stage}); return true;
}
let kbDrag=null;
$("vKanban").addEventListener("dragstart", e=>{ const c=e.target.closest(".kcard"); if(!c||c.getAttribute("draggable")!=="true") return; kbDrag=c.dataset.k; c.classList.add("dragging"); try{ e.dataTransfer.setData("text/plain", kbDrag); e.dataTransfer.effectAllowed="move"; }catch(_){} });
$("vKanban").addEventListener("dragend", e=>{ const c=e.target.closest(".kcard"); if(c) c.classList.remove("dragging"); document.querySelectorAll(".kcol.drop").forEach(x=>x.classList.remove("drop")); });
$("vKanban").addEventListener("dragover", e=>{ const col=e.target.closest(".kcol"); if(!col||!kbDrag||col.dataset.stage==="RECEIVED") return; e.preventDefault(); document.querySelectorAll(".kcol.drop").forEach(x=>x!==col&&x.classList.remove("drop")); col.classList.add("drop"); });
$("vKanban").addEventListener("drop", e=>{ const col=e.target.closest(".kcol"); if(!col) return; e.preventDefault(); const k=kbDrag||e.dataTransfer.getData("text/plain"); kbDrag=null; if(k) kbMove(k, col.dataset.stage); });
$("vKanban").addEventListener("change", e=>{
  if(e.target.id==="kbSale"){ kbSale=e.target.value; kbLimit=40; renderKanban(); }
  if(e.target.id==="kbRange"){ kbRange=e.target.value; kbLimit=40; renderKanban(); }
  if(e.target.classList.contains("kmove") && e.target.value) kbMove(e.target.closest(".kcard").dataset.k, e.target.value);
});
$("vKanban").addEventListener("click", e=>{ if(e.target.id==="kbMore"){ kbLimit+=40; renderKanban(); } });

/* ---------- 3. หน้ารายละเอียดลูกค้า ---------- */
function openCustomer(cid){
  const xs=(byCid.get(cid)||[]).slice().sort((a,b)=>a.due.localeCompare(b.due));
  if(!xs.length) return;
  const keys=new Set(xs.map(x=>x.key)), open=xs.filter(isOpenX), over=open.filter(x=>x.days<0), rec=xs.filter(x=>effStatus(x)==="RECEIVED");
  const names=[...new Set(xs.map(x=>x.cust))], sales=[...new Set(xs.map(x=>x.sale))];
  const logs=LOGS.filter(L=>L.keys.some(k=>keys.has(k))).sort((a,b)=>(b.date+b.created).localeCompare(a.date+a.created));
  /* รอบที่กลับมาแล้วของงานหนึ่ง = ครั้งสอบเทียบของงานรอบถัดไป ตัดซ้ำด้วย Cal. ID + วันที่ */
  const hm=new Map(); xs.forEach(x=>{ if(x.cal) hm.set(x.calid+"|"+x.cal,{d:x.cal,x,rn:x.rn,qn:x.qn,cert:x.cert}); });
  xs.forEach(x=>{ if(x.newcal && !hm.has(x.calid+"|"+x.newcal)) hm.set(x.calid+"|"+x.newcal,{d:x.newcal,x,rn:x.newrn,qn:"",cert:"",nw:1}); });
  const hist=[...hm.values()];
  hist.sort((a,b)=>b.d.localeCompare(a.d));
  const qmap=new Map(); xs.forEach(x=>{ if(!x.qn) return; let q=qmap.get(x.qn); if(!q){q={n:0,v:0,rns:new Set(),last:x.cal};qmap.set(x.qn,q);} q.n++; q.v+=x.price; q.rns.add(x.rn); if(x.cal>q.last) q.last=x.cal; });
  const drafts=QUOTES.filter(Q=>Q.keys.some(k=>keys.has(k)));
  const contacts=getContacts(cid);
  const stb=x=>{ const s=effStatus(x); return `<span class="badge ${STATUS[s].c}">${STATUS[s].t}</span>`; };
  openModal(`ลูกค้า · ${names[0]}`, `<div class="mcont">
    <div><span class="cid">${esc(cid)}</span> <b>${esc(names[0])}</b>${names.length>1?` <span class="sub">(ชื่ออื่น: ${esc(names.slice(1).join(" / "))})</span>`:""}</div>
    <div class="sub">Sale: ${esc(sales.join(", "))} · ผู้ติดต่อ: ${contacts.map(c=>esc(contactLabel(c))+(c.recall?" ✉":"")).join(" | ")||"-"}</div>
    <div class="cd-grid">
      <div class="cd-k"><div class="l">เครื่องทั้งหมด</div><div class="v">${fmtN(xs.length)}</div></div>
      <div class="cd-k"><div class="l">ยังเปิดอยู่</div><div class="v">${fmtN(open.length)}</div></div>
      <div class="cd-k"><div class="l">เกินกำหนด</div><div class="v" style="color:var(--over)">${fmtN(over.length)}</div></div>
      <div class="cd-k"><div class="l">กลับมาแล้ว</div><div class="v">${fmtN(rec.length)}</div></div>
      <div class="cd-k"><div class="l">มูลค่าที่ยังเปิด (ประมาณ)</div><div class="v">${fmtM(open.reduce((a,x)=>a+x.price,0))}</div></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn cdLog" ${open.length?"":"disabled"}>📝 บันทึกการติดตาม (${open.length} เครื่องที่เปิด)</button>
      <button class="btn cdPrint" ${open.length?"":"disabled"}>🖨 ใบแจ้ง Recall (PDF)</button>
      <button class="btn cdMail">ตัวอย่างอีเมลแจ้งลูกค้า</button></div>
    <div class="cd-sec"><h4>เครื่องทั้งหมด (${xs.length})</h4><div class="cd-scroll"><table class="hist"><thead><tr><th>Due</th><th>Cal. ID</th><th>Description</th><th>Model</th><th>Serial</th><th>สอบเทียบล่าสุด</th><th>RN / QN</th><th>สถานะ</th><th>กลับมา</th></tr></thead><tbody>
      ${xs.map(x=>`<tr><td>${fmtD(x.due)}</td><td><a class="tllink" data-k="${esc(x.key)}">${esc(x.calid)}</a></td><td>${esc(x.desc)}</td><td>${esc(x.model)}</td><td>${esc(x.sn)}</td><td>${fmtD(x.cal)}</td><td>${esc(x.rn)} / ${esc(x.qn)}</td><td>${stb(x)}</td><td>${x.newcal?fmtD(x.newcal)+" · "+esc(x.newrn):""}</td></tr>`).join("")}
    </tbody></table></div></div>
    <div class="cd-sec"><h4>ประวัติสอบเทียบ</h4><div class="cd-scroll"><table class="hist"><thead><tr><th>วันที่สอบเทียบ</th><th>Cal. ID</th><th>Description</th><th>RN</th><th>QN</th><th>Cert.</th></tr></thead><tbody>
      ${hist.map(h=>`<tr><td>${fmtD(h.d)}${h.nw?' <span class="badge b-90">รอบใหม่</span>':""}</td><td><a class="tllink" data-k="${esc(h.x.key)}">${esc(h.x.calid)}</a></td><td>${esc(h.x.desc)}</td><td>${esc(h.rn)}</td><td>${esc(h.qn)}</td><td>${esc(h.cert)}</td></tr>`).join("")}
    </tbody></table></div><div class="sub">รอบที่อยู่ในงาน Recall (Rc_RecallTask → Rc_CalEvent)</div></div>
    <div class="cd-sec"><h4>ประวัติการติดต่อ (${logs.length})</h4>
      ${logs.length?`<div class="cd-scroll"><table class="hist"><thead><tr><th>วันที่</th><th>Sale</th><th>ผู้ติดต่อลูกค้า</th><th>ช่องทาง</th><th>ผล</th><th>เหตุผล</th><th>นัดถัดไป</th><th>เครื่อง</th><th>บันทึก</th><th></th></tr></thead><tbody>
      ${logs.map(L=>`<tr><td>${fmtD(L.date)}</td><td>${esc(L.by)}</td><td>${esc(L.person)}</td><td>${CHANNEL[L.ch]}</td><td>${RESULT[L.res]}</td><td>${L.reason?REASON[L.reason]+(L.comp?" : "+esc(L.comp):""):""}</td><td>${fmtD(L.next)}</td><td>${L.keys.length}</td><td style="white-space:normal">${esc(L.note)}</td><td style="white-space:nowrap">${logAct(L)}</td></tr>`).join("")}</tbody></table></div>`:`<div class="sub">ยังไม่มีการติดต่อ</div>`}</div>
    <div class="cd-sec"><h4>ใบเสนอราคา</h4><div class="cd-scroll"><table class="hist"><thead><tr><th>เลขที่</th><th>ประเภท</th><th>RN</th><th>เครื่อง</th><th>ยอด (ประมาณ)</th><th>วันที่</th></tr></thead><tbody>
      ${drafts.map(Q=>`<tr><td class="qno">${esc(Q.no)}</td><td>ร่างใหม่ · ${QMODE[Q.mode]}</td><td>${esc(Q.rns.join(", "))}</td><td>${Q.keys.length}</td><td>${fmtM(Q.amount)}</td><td>${fmtD(Q.created)}</td></tr>`).join("")}
      ${[...qmap.entries()].sort((a,b)=>b[1].last.localeCompare(a[1].last)).map(([qn,q])=>`<tr><td>${esc(qn)}</td><td>QN เดิม</td><td>${esc([...q.rns].join(", "))}</td><td>${q.n}</td><td>${fmtM(q.v)}</td><td>${fmtD(q.last)}</td></tr>`).join("")}
    </tbody></table></div></div>
  </div>`);
  $("mBody").dataset.cid=cid;
}

/* ---------- 4. Timeline รายเครื่อง ---------- */
function openTimeline(key){
  const x=byKey.get(key); if(!x) return;
  const a=ACT[key]||{}, ev=[];
  ev.push({d:x.cal, ic:"🔧", c:"var(--info)", t:"สอบเทียบครั้งก่อน", x:`RN ${esc(x.rn)} · QN ${esc(x.qn)} · Cert. ${esc(x.cert)} · ${fmtM(x.price)} บาท`});
  [90,60,30].forEach(l=>{ const d=addDays(x.due,-l); if(d<x.cal) return;
    if(x.newcal && d>x.newcal) return;
    ev.push({d, ic:"✉", c:"var(--violet)", t:`แจ้งเตือนอัตโนมัติ ${l} วัน`, x:"อีเมลถึงลูกค้า / Sale (sp_Rc_SendNotifications · จำลอง)"}); });
  logsFor(key).forEach(L=>ev.push({d:L.date, ic:"📞", c:"var(--success)", t:`ติดต่อลูกค้า · ${RESULT[L.res]}`,
    x:`${esc(L.by)} → ${esc(L.person||"-")} · ${CHANNEL[L.ch]}${L.reason?" · "+REASON[L.reason]+(L.comp?" : "+esc(L.comp):""):""}${L.next?" · นัด "+fmtD(L.next):""}${L.note?"<br>"+esc(L.note):""}`}));
  (a.h||[]).forEach(([d,s])=>ev.push({d, ic:"•", c:"var(--neutral)", t:`เปลี่ยนสถานะ → ${STATUS[s]?STATUS[s].t:s}`, x:""}));
  QUOTES.filter(Q=>Q.keys.includes(key)).forEach(Q=>ev.push({d:Q.created, ic:"📄", c:"var(--warning)", t:`ออกใบเสนอราคา ${esc(Q.no)}`, x:`${QMODE[Q.mode]} · ${Q.keys.length} เครื่อง · ${fmtM(Q.amount)} บาท`}));
  if(a.qn && !QUOTES.some(Q=>Q.no===a.qn)) ev.push({d:(a.h||[]).filter(h=>h[1]==="QUOTED").map(h=>h[0]).pop()||ASOF, ic:"📄", c:"var(--warning)", t:`ใส่เลข QN ใหม่ ${esc(a.qn)}`, x:""});
  ev.push({d:x.due, ic:"⏰", c:x.days<0&&!x.newcal?"var(--danger)":"var(--amber)", t:"ครบกำหนดสอบเทียบ", x:x.days<0&&isOpenX(x)?`เกินกำหนด ${-x.days} วัน`:""});
  if(x.newcal) ev.push({d:x.newcal, ic:"✅", c:"var(--success)", t:"กลับมาสอบเทียบ", x:`RN ${esc(x.newrn)} · ${x.newcal<x.due?"ก่อนกำหนด":"หลังกำหนด"} ${Math.abs(Math.round((new Date(x.newcal)-new Date(x.due))/DAY))} วัน`});
  if(effStatus(x)==="CANCELLED") ev.push({d:(a.h||[]).filter(h=>h[1]==="CANCELLED").map(h=>h[0]).pop()||ASOF, ic:"✕", c:"var(--danger)", t:"ยกเลิก recall", x:a.reason?REASON[a.reason]:""});
  ev.sort((p,q)=>p.d.localeCompare(q.d));
  let nowDone=false;
  const html=ev.map(e=>{ let pre=""; if(!nowDone && e.d>ASOF){ nowDone=true; pre=`<div class="now">◀ วันนี้ ${fmtD(ASOF)}</div>`; }
    return pre+`<div class="ev ${e.d>ASOF?"future":""}" data-ic="${e.ic}" style="--c:${e.c}"><div class="d">${fmtD(e.d)}</div><div class="t">${e.t}</div>${e.x?`<div class="x">${e.x}</div>`:""}</div>`; }).join("")
    + (nowDone?"":`<div class="now">◀ วันนี้ ${fmtD(ASOF)}</div>`);
  openModal(`Timeline · ${x.calid}`, `<div class="mcont">
    <div><b>${esc(x.calid)}</b> · ${esc(x.desc)} · ${esc(x.model)} · ${esc(x.manuf)} · S/N ${esc(x.sn)}</div>
    <div class="sub">ลูกค้า: <a class="custlink" data-cid="${esc(x.cid)}">${esc(x.cust)}</a> · Sale ${esc(x.sale)} · สถานะ <span class="badge ${STATUS[effStatus(x)].c}">${STATUS[effStatus(x)].t}</span></div>
    <div style="margin:10px 0;display:flex;gap:8px">${isOpenX(x)?`<button class="btn tlLog" data-k="${esc(key)}">📝 บันทึกการติดตาม</button><button class="btn tlPrint" data-k="${esc(key)}">🖨 ใบแจ้ง Recall</button>`:""}</div>
    <div class="tl">${html}</div></div>`);
}

/* ---------- 6. ใบแจ้ง Recall (พิมพ์ / PDF) ---------- */
let PR_KEYS=[];
function letterHTML(cid, items, withPrice){
  const x0=items[0], ct=getContacts(cid).find(c=>c.recall)||getContacts(cid)[0], ag=agentOf(cid);
  const greet = ag ? (ag.via === "BOTH" ? `${ag.name} และ ${x0.cust}` : ag.name) : x0.cust;
  const no=`RCL-${ASOF.replace(/-/g,"")}-${cid.replace(/\D/g,"")}`;
  const sorted=items.slice().sort((a,b)=>a.due.localeCompare(b.due)||a.calid.localeCompare(b.calid));
  return `<div class="letter">
    <div class="lh"><div class="logo">โลโก้บริษัท</div><div style="text-align:right;font-size:11.5px"><b>[ชื่อบริษัทของคุณ]</b><br>[ที่อยู่ / โทร / อีเมล]<br>เลขที่ ${no}<br>วันที่ ${fmtD(ASOF)}</div></div>
    <h2>ใบแจ้งเตือนครบกำหนดสอบเทียบเครื่องมือ</h2><div class="en">Calibration Recall Notice</div>
    <div>เรียน <b>${esc(greet)}</b>${ag?` <span>(นายหน้าของ ${esc(x0.cust)} ${esc(cid)}${ag.via==="BOTH"?" · แจ้งทั้งคู่":""})</span>`:` (${esc(cid)})`}${!ag&&ct?`<br>ผู้ติดต่อ: ${esc(ct.name)}${ct.pos?" ("+esc(ct.pos)+")":""}`:""}${ag&&ag.phone?`<br>${esc(ag.phone)} ${esc(ag.email)}`:""}</div>
    <p>ตามที่ท่านได้ใช้บริการสอบเทียบเครื่องมือกับบริษัทฯ เครื่องมือรายการต่อไปนี้ <b>ครบกำหนดหรือใกล้ครบกำหนดสอบเทียบ</b>
    เพื่อให้เครื่องมือของท่านมีผลการสอบเทียบที่ต่อเนื่องและเป็นไปตามข้อกำหนดของระบบคุณภาพ กรุณาติดต่อกลับเพื่อนัดหมายหรือขอใบเสนอราคา</p>
    <table><thead><tr><th>#</th><th>Cal. ID</th><th>Description</th><th>Model</th><th>Manuf.</th><th>Serial No.</th><th>สอบเทียบล่าสุด</th><th>ครบกำหนด</th><th>หมายเหตุ</th>${withPrice?"<th>ราคา (ประมาณ)</th>":""}</tr></thead><tbody>
    ${sorted.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.calid)}</td><td>${esc(x.desc)}</td><td>${esc(x.model)}</td><td>${esc(x.manuf)}</td><td>${esc(x.sn)}</td><td>${fmtD(x.cal)}</td><td>${fmtD(x.due)}</td><td>${x.days<0?"เลยกำหนด "+(-x.days)+" วัน":"อีก "+x.days+" วัน"}</td>${withPrice?`<td style="text-align:right">${fmtM(x.price)}</td>`:""}</tr>`).join("")}
    </tbody>${withPrice?`<tfoot><tr><td colspan="9" style="text-align:right"><b>รวม</b></td><td style="text-align:right"><b>${fmtM(sorted.reduce((a,x)=>a+x.price,0))}</b></td></tr></tfoot>`:""}</table>
    <div>รวม ${sorted.length} รายการ · อ้างอิง RN ${esc([...new Set(sorted.map(x=>x.rn))].join(", "))} · QN ${esc([...new Set(sorted.map(x=>x.qn))].join(", "))}</div>
    <p style="font-size:12px">Dear Customer, the instruments listed above are due (or overdue) for calibration. Please contact us to schedule calibration or request a quotation.</p>
    <div class="sig"><div><div class="ln">${esc(x0.sale)}</div>ผู้ประสานงานขาย</div><div><div class="ln">&nbsp;</div>ผู้ตอบรับ / ลูกค้า (ถ้าต้องการส่งสอบเทียบ)</div></div>
  </div>`;
}
function printBody(){
  const sc=(document.querySelector('input[name="pScope"]:checked')||{}).value||"sel";
  const withPrice=$("pPrice")&&$("pPrice").checked;
  let keys=PR_KEYS;
  if(sc==="cust"){ const cid=byKey.get(PR_KEYS[0]).cid; keys=(byCid.get(cid)||[]).filter(isOpenX).map(x=>x.key); }
  const by=new Map(); keys.map(k=>byKey.get(k)).filter(Boolean).forEach(x=>{ if(!by.has(x.cid)) by.set(x.cid,[]); by.get(x.cid).push(x); });
  return [...by.entries()].map(([cid,xs])=>letterHTML(cid,xs,withPrice)).join("");
}
function openPrint(keys){
  PR_KEYS=keys.filter(k=>byKey.has(k)); if(!PR_KEYS.length) return;
  const x0=byKey.get(PR_KEYS[0]), nCust=(byCid.get(x0.cid)||[]).filter(isOpenX).length;
  openModal(`ใบแจ้ง Recall · ${x0.cust}`, `<div class="mcont">
    <div class="scope"><span class="ttl">พิมพ์</span>
      <label><input type="radio" name="pScope" value="sel" checked> เครื่องที่เลือก (${PR_KEYS.length})</label>
      <label><input type="radio" name="pScope" value="cust"> ทุกเครื่องที่ยังเปิดของลูกค้านี้ (${nCust})</label>
      <label><input type="checkbox" id="pPrice"> แสดงราคาประมาณ</label>
      <button class="btn primary" id="pGo" style="margin-left:auto">🖨 พิมพ์ / บันทึกเป็น PDF</button></div>
    <div class="sub" style="margin-bottom:8px">กดพิมพ์แล้วเลือกเครื่องพิมพ์ "Save as PDF" / "Microsoft Print to PDF" เพื่อได้ไฟล์ PDF ส่งให้ลูกค้า · แก้ชื่อบริษัท/โลโก้ที่ส่วนหัวได้ในโค้ด (letterHTML)</div>
    <div id="pPrev">${printBody()}</div></div>`);
}
function doPrint(){ $("printArea").innerHTML=$("pPrev").innerHTML; window.print(); }

/* ---------- เชื่อมปุ่ม ---------- */
document.addEventListener("click", e=>{
  const cl=e.target.closest(".custlink[data-cid]"); if(cl){ e.preventDefault(); e.stopPropagation(); openCustomer(cl.dataset.cid); return; }
  const tl=e.target.closest(".tllink[data-k]"); if(tl){ e.preventDefault(); e.stopPropagation(); openTimeline(tl.dataset.k); return; }
}, true);
$("list").addEventListener("click", e=>{
  const gp=e.target.closest(".gprint"); if(!gp) return;
  const el=gp.closest(".grp"), g=groups[+el.dataset.g];
  let keys=[...el.querySelectorAll(".ichk:checked")].map(c=>c.dataset.k);
  if(!keys.length) keys=g.items.filter(isOpenX).map(x=>x.key);
  if(keys.length) openPrint(keys);
});
$("modal").addEventListener("click", e=>{
  if(e.target.id==="pGo"){ doPrint(); return; }
  const cid=$("mBody").dataset.cid;
  if(e.target.closest(".cdLog")){ const ks=(byCid.get(cid)||[]).filter(isOpenX).map(x=>x.key); if(ks.length) openLogModal(ks); return; }
  if(e.target.closest(".cdPrint")){ const ks=(byCid.get(cid)||[]).filter(isOpenX).map(x=>x.key); if(ks.length) openPrint(ks); return; }
  if(e.target.closest(".cdMail")){ const xs=(byCid.get(cid)||[]); xs.forEach(x=>{ x._st=effStatus(x); }); openModal("ตัวอย่างอีเมลแจ้งลูกค้า · "+xs[0].cust, `<div class="mcont">${custMailHTML({cust:xs[0].cust,items:xs})}</div>`); return; }
  const tlg=e.target.closest(".tlLog"); if(tlg){ openLogModal([tlg.dataset.k]); return; }
  const tpr=e.target.closest(".tlPrint"); if(tpr){ openPrint([tpr.dataset.k]); return; }
});
$("modal").addEventListener("change", e=>{ if(e.target.name==="pScope"||e.target.id==="pPrice") $("pPrev").innerHTML=printBody(); });

render();
})();
