(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const today = new Date().toISOString().slice(0, 10);
const MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const CHK = [["date", "ยืนยันวัน"], ["pin", "ปักหมุด"], ["train", "อบรม"], ["list", "List รายการ"], ["other", "อื่นๆ"]];
async function api(path, body) {
  const r = await fetch("/api/crm/" + path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const dO = ListView.dialog("dlgO"), dR = ListView.dialog("dlgR"), dC = ListView.dialog("dlgC");
let D = null, osId = null, rmId = null, ceId = null;
const now = new Date().getFullYear();
$("year").innerHTML = [now + 1, now, now - 1, now - 2].map(y => `<option${y === now ? " selected" : ""}>${y}</option>`).join("");
$("rMonth").innerHTML = MON.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("");
ListView.tabs("tabs");

/* ---------- On-site ---------- */
const os = ListView($("osList"), {
  search: { ph: "ลูกค้า QN เซลล์", keys: ["cid", "cust", "qn", "sale", "note"] },
  selects: [{ k: "sale", label: "เซลล์", all: "ทุกคน" }],
  dates: { k: "date", label: "วันที่ออกงาน" },
  kpis: [
    { l: "งาน On-site", tone: "brand" },
    { l: "เตรียมครบทุกข้อ", tone: "success", f: x => x.ok },
    { l: "เตรียมไม่ครบ", tone: "danger", f: x => !x.ok },
  ],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "cid", t: "ลูกค้า", type: "cust" }, { k: "cust", t: "ชื่อ" }, { k: "qn", t: "QN", type: "key" },
    { k: "sale", t: "เซลล์" },
    { t: "เตรียม", html: x => CHK.map(([k, l]) => `<span class="badge t-${x.chk[k] ? "success" : "neutral"}">${l}</span>`).join(" "),
      csv: x => CHK.filter(([k]) => x.chk[k]).map(([, l]) => l).join(" "), sortBy: x => CHK.filter(([k]) => x.chk[k]).length },
    { k: "note", t: "หมายเหตุ", wrap: true },
    { k: "id", t: "", csv: false, sort: false, html: x => x.canEdit ? `<button class="btn sm" data-oedit="${x.id}">แก้</button> <button class="btn sm" data-ovoid="${x.id}">ยกเลิก</button>` : "" }],
  title: "การยืนยันงาน On-site", unit: "งาน", csvName: "OnSite_Jobs", empty: "ยังไม่มีงาน On-site ปีนี้", sort: { k: "date", desc: true },
  actions: [{ t: "+ งาน On-site", cls: "primary", on: () => openOs(null) }],
});
function openOs(x) {
  osId = x ? x.id : null;
  $("oTitle").textContent = x ? "แก้งาน On-site" : "งาน On-site";
  $("oDate").value = x ? x.date : today; $("oCid").value = x ? x.cid : ""; $("oQn").value = x ? x.qn : ""; $("oNote").value = x ? x.note : "";
  $("oSaleBox").hidden = !D.isMgr && !!D.mySale;
  $("oSale").innerHTML = `<option value="">ผู้ดูแลลูกค้า</option>` + D.sales.map(s => `<option>${esc(s)}</option>`).join("");
  $("oSale").value = x ? x.sale : "";
  $("cDate").checked = !!(x && x.chk.date); $("cPin").checked = !!(x && x.chk.pin); $("cTrain").checked = !!(x && x.chk.train);
  $("cList").checked = !!(x && x.chk.list); $("cOther").checked = !!(x && x.chk.other);
  $("oWhy").value = ""; $("oWhyBox").hidden = !x;
  dO.open();
}
$("bOs").onclick = async () => {
  try {
    await api("onsite", { id: osId, date: $("oDate").value, cid: $("oCid").value.trim(), qn: $("oQn").value.trim(), sale: $("oSale").value,
      chk: { date: $("cDate").checked, pin: $("cPin").checked, train: $("cTrain").checked, list: $("cList").checked, other: $("cOther").checked },
      note: $("oNote").value.trim(), reason: $("oWhy").value.trim() });
    dO.close(); await load();
  } catch (e) { dO.err(e.message); }
};
$("osList").addEventListener("click", async e => {
  const ed = e.target.closest("button[data-oedit]"), vd = e.target.closest("button[data-ovoid]");
  if (ed) { const x = D.onsite.find(o => o.id === +ed.dataset.oedit); if (x) openOs(x); return; }
  if (!vd) return;
  const why = prompt("ยกเลิกงาน On-site นี้ (ไม่นับใน KPI)\nเหตุผล (จำเป็น)", ""); if (why === null) return;
  if (!why.trim()) { alert("กรุณาใส่เหตุผล"); return; }
  try { await api("onsite-void", { id: +vd.dataset.ovoid, reason: why.trim() }); await load(); } catch (err) { alert(err.message); }
});

/* ---------- Road Map ---------- */
const rm = ListView($("rmList"), {
  search: { ph: "หัวข้อ เซลล์", keys: ["topic", "sale", "note"] },
  selects: [{ k: "sale", label: "เซลล์", all: "ทุกคน" }, { k: "monthText", label: "เดือน", all: "ทุกเดือน" }],
  kpis: [
    { l: "หัวข้อทั้งหมด", tone: "brand" },
    { l: "อบรมครบ", tone: "success", f: x => !!x.done },
    { l: "ถึงกำหนดแล้วยังไม่อบรม", tone: "danger", f: x => !x.done && x.dueStart <= today },
  ],
  cols: [{ k: "sale", t: "เซลล์" }, { k: "monthText", t: "ถึงกำหนด", sortBy: x => x.month }, { k: "topic", t: "หัวข้อ", wrap: true },
    { k: "done", t: "อบรมครบเมื่อ", type: "date" }, { k: "note", t: "หมายเหตุ", wrap: true },
    { k: "id", t: "", csv: false, sort: false, html: x => x.canEdit ? `<button class="btn sm" data-redit="${x.id}">แก้</button> <button class="btn sm" data-rvoid="${x.id}">ยกเลิก</button>` : "" }],
  title: "หัวข้อ Road Map", unit: "หัวข้อ", csvName: "RoadMap", empty: "ยังไม่ได้ตั้งหัวข้อ Road Map ปีนี้", sort: { k: "monthText", desc: false },
  actions: [{ t: "+ หัวข้อ", cls: "primary", on: () => openRm(null) }],
});
function openRm(x) {
  if (!D.canPlan) { alert("ตั้งหัวข้อ Road Map ได้เฉพาะผู้จัดการและผู้ดูแลระบบ"); return; }
  rmId = x ? x.id : null;
  $("rTitle").textContent = x ? "แก้หัวข้อ Road Map" : "หัวข้อ Road Map";
  $("rSale").innerHTML = D.sales.map(s => `<option>${esc(s)}</option>`).join("");
  $("rSale").value = x ? x.sale : D.sales[0] || "";
  $("rMonth").value = x ? x.month : new Date().getMonth() + 1;
  $("rTopic").value = x ? x.topic : ""; $("rDone").value = x ? x.done : ""; $("rNote").value = x ? x.note : "";
  $("rWhy").value = ""; $("rWhyBox").hidden = !x;
  dR.open();
}
$("bRm").onclick = async () => {
  try {
    await api("roadmap", { id: rmId, year: +$("year").value, sale: $("rSale").value, month: +$("rMonth").value, topic: $("rTopic").value.trim(),
      done: $("rDone").value, note: $("rNote").value.trim(), reason: $("rWhy").value.trim() });
    dR.close(); await load();
  } catch (e) { dR.err(e.message); }
};
$("rmList").addEventListener("click", async e => {
  const ed = e.target.closest("button[data-redit]"), vd = e.target.closest("button[data-rvoid]");
  if (ed) { const x = D.roadmap.find(o => o.id === +ed.dataset.redit); if (x) openRm(x); return; }
  if (!vd) return;
  const why = prompt("ยกเลิกหัวข้อนี้ (ไม่นับใน KPI)\nเหตุผล (จำเป็น)", ""); if (why === null) return;
  if (!why.trim()) { alert("กรุณาใส่เหตุผล"); return; }
  try { await api("roadmap-void", { id: +vd.dataset.rvoid, reason: why.trim() }); await load(); } catch (err) { alert(err.message); }
});

/* ---------- Cert ผิด ---------- */
const CAUSE = { Y: ["ผิดจากฝ่ายขาย", "danger"], N: ["ไม่ใช่ฝ่ายขาย", "neutral"], U: ["ยังไม่ระบุ", "warning"] };
const ce = ListView($("ceList"), {
  search: { ph: "ลูกค้า เลขรับงาน ใบรับรอง เหตุผล", keys: ["cid", "rn", "cert", "calid", "reason", "sale"] },
  dates: { k: "date", label: "วันที่ส่ง" },
  chips: { k: "cause", label: "สาเหตุ", tones: CAUSE },
  kpis: [
    { l: "ยกเลิกการส่ง", tone: "brand" },
    { l: "ยังไม่ระบุสาเหตุ", tone: "warning", f: x => x.cause === "U" },
    { l: "ผิดจากฝ่ายขาย", tone: "danger", f: x => x.cause === "Y", v: rs => rs.reduce((a, x) => a + (x.amount || 0), 0), money: true },
  ],
  cols: [{ k: "date", t: "วันที่ส่ง", type: "date" }, { k: "cid", t: "ลูกค้า", type: "cust" }, { k: "rn", t: "เลขรับงาน", type: "key" }, { k: "cert", t: "ใบรับรอง" },
    { k: "sale", t: "Sale ในใบรับงาน" }, { k: "reason", t: "เหตุผลที่ยกเลิก", wrap: true },
    { k: "cause", t: "สาเหตุ", type: "badge", tones: CAUSE }, { k: "amount", t: "ยอดเงิน", type: "money" },
    { k: "id", t: "", csv: false, sort: false, html: x => x.canEdit ? `<button class="btn sm" data-cedit="${x.id}">ระบุ</button>` : "" }],
  title: "ใบรับรองที่ยกเลิกการส่ง", unit: "รายการ", sum: "amount", csvName: "Cert_Errors", empty: "ไม่มีการยกเลิกการส่งใบรับรองปีนี้", sort: { k: "date", desc: true },
});
$("ceList").addEventListener("click", e => {
  const b = e.target.closest("button[data-cedit]"); if (!b) return;
  const x = D.certs.find(c => c.id === +b.dataset.cedit); if (!x) return;
  ceId = x.id;
  $("ceInfo").value = `${x.cert} · ${x.rn} · ${x.cid}`;
  $("ceSales").value = x.sales === false ? "false" : "true";
  $("ceVal").value = x.value == null ? "" : x.value; $("ceVal").placeholder = x.item == null ? "" : "ราคาเครื่อง " + x.item.toLocaleString("en-US");
  $("ceWhy").value = ""; $("ceWhyBox").hidden = x.sales == null;
  dC.open();
});
$("bCe").onclick = async () => {
  try { await api("cert-cause", { id: ceId, sales: $("ceSales").value === "true", value: $("ceVal").value, reason: $("ceWhy").value.trim() }); dC.close(); await load(); }
  catch (e) { dC.err(e.message); }
};

/* ---------- รายงาน QA (2.1 2.2 เป็น % ตามรายงาน) และ Questionnaire (2.4) : ช่องว่าง = ยังไม่มีข้อมูล ไม่ใช่ 0 ---------- */
const QROWS = [
  { t: "2.1", c: "CertErrPct", label: "% Cert. Error รายเดือน ตามรายงาน QA", whole: "% Cert. Error ทั้งปี จากช่อง Average % ของ QA (ฉบับล่าสุด)", unit: "%", step: "0.01", pct: true, sys: "CertErr" },
  { t: "2.2", c: "ComplaintPct", label: "% Complaint รายเดือน ตามรายงาน QA", whole: "% Complaint ทั้งปี จากช่อง Average % ของ QA (ฉบับล่าสุด)", unit: "%", step: "0.01", pct: true, sys: "Complaint" },
  { t: "2.4", c: "SvPeople", label: "จำนวนลูกค้าที่ตอบแบบสอบถาม", unit: "ราย" },
  { t: "2.4", c: "SvSum", label: "ผลรวมคะแนนทั้ง 4 หัวข้อ", unit: "คะแนน", step: "0.01" },
  { t: "2.4", c: "SvAnswers", label: "จำนวนคำตอบของ 4 หัวข้อ (ไม่นับช่องว่าง)", unit: "คำตอบ" },
];
let QAD = null, qaSeq = 0;
const nf = v => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
function qaRead() {
  const v = {};
  for (const r of QROWS) v[r.c] = Array(12).fill(null);
  $("qaGrid").querySelectorAll("input[data-c]").forEach(i => { v[i.dataset.c][+i.dataset.m - 1] = i.value.trim() === "" ? null : +i.value; });
  v.whole = {};
  $("qaGrid").querySelectorAll("input[data-w]").forEach(i => { v.whole[i.dataset.w] = i.value.trim() === "" ? null : +i.value; });
  return v;
}
const badPct = x => x != null && (x < 0 || x > 100 || (x > 0 && x < 0.01));
function qaCalc() {
  if (!QAD) return;
  const v = qaRead(), sum = c => v[c].reduce((a, x) => a + (x || 0), 0), any = c => v[c].some(x => x != null);
  const topic = t => D.topics.find(x => x.t === t), grade = (t, x) => " ระดับ " + KpiForm.GRADE[KpiForm.level(topic(t), x)];
  for (const r of QROWS) {
    const xs = v[r.c].filter(x => x != null);
    $("qaGrid").querySelector(`tr[data-r="${r.c}"] [data-tot]`).textContent = !xs.length ? "" : r.pct ? "เฉลี่ย " + (sum(r.c) / xs.length).toFixed(2) : nf(sum(r.c));
  }
  /* เงื่อนไขเดียวกับคอลัมน์เตือนของแบบประเมิน */
  const per = r => {
    const xs = v[r.c].filter(x => x != null), y = v.whole[r.c];
    if (!xs.length && y == null) return r.t + " ยังไม่มีข้อมูล";
    if ([...xs, y].some(badPct)) return r.t + " เลข % ไม่ถูก พิมพ์แบบ 0.12";
    if (y == null) return r.t + " ยังไม่ได้กรอก % ทั้งปีของ QA";
    if (xs.length && (y < Math.min(...xs) - 0.0051 || y > Math.max(...xs) + 0.0051)) return r.t + " % ทั้งปีไม่สอดคล้องกับรายเดือน ยังไม่ตัดเกรด";
    return `${r.t} ทั้งปี ${y}%${grade(r.t, y / 100)}${xs.length ? "" : " (ยังไม่ได้กรอก % รายเดือน)"}`;
  };
  const n = sum("SvPeople"), min = QAD.minPeople, rate = sum("SvAnswers") > 0 ? sum("SvSum") / (sum("SvAnswers") * 5) : null;
  const sv = !any("SvPeople") || rate == null ? "2.4 ยังไม่มีข้อมูล"
    : `2.4 ${(rate * 100).toFixed(1)}%` + (min == null ? ` ผู้ตอบ ${n} ราย ยังไม่มีฐานลูกค้าปีก่อน` : n < min ? ` ผู้ตอบ ${n} จากขั้นต่ำ ${min} ราย ไม่ตัดเกรด` : `${grade("2.4", rate)} ผู้ตอบ ${n} จากขั้นต่ำ ${min} ราย`);
  MON.forEach((_, i) => {
    const a = v.SvAnswers[i], s = v.SvSum[i];
    $("qaGrid").querySelector(`[data-sv="${i}"]`).textContent = a > 0 && s != null ? (s / (a * 5) * 100).toFixed(0) + "%" : "";
  });
  $("qaGrid").querySelector("[data-svtot]").textContent = rate == null ? "" : (rate * 100).toFixed(1) + "%";
  $("qaSum").textContent = [...QROWS.filter(r => r.pct).map(per), sv].join(" · ");
}
function qaPaint() {
  const ro = !QAD.canEdit;
  $("qaGrid").innerHTML = `<thead><tr><th>ข้อ</th><th>รายการ</th><th>หน่วย</th>${MON.map((m, i) => `<th class="r">${m}${QAD.months[i].closed ? " 🔒" : ""}</th>`).join("")}<th class="r">รวมปี</th></tr></thead>
    <tbody>${QROWS.map(r => {
      const main = `<tr data-r="${r.c}"><td>${r.t}</td><td>${esc(r.label)}</td><td>${r.unit}</td>
      ${QAD.months.map((x, i) => `<td class="r"><input type="number" min="0"${r.pct ? ' max="100"' : ""} step="${r.step || 1}" aria-label="${esc(r.label)} ${MON[i]}" data-c="${r.c}" data-m="${x.m}" value="${x[r.c] == null ? "" : x[r.c]}"${ro || x.closed || x.future ? " disabled" : ""}></td>`).join("")}
      <td class="r" data-tot></td></tr>`;
      if (!r.pct) return main;
      /* ระบบนับได้ : จำนวนฉบับที่ผิด ÷ เลขใบรับรองในระบบ */
      const rate = (e, c) => c > 0 ? (e / c * 100).toFixed(2) : e ? e + " ฉบับ" : "–";
      const E = QAD.months.map(x => x.sys[r.sys] || 0), C = QAD.months.map(x => x.sys.CertAll || 0), add = xs => xs.reduce((a, x) => a + x, 0);
      return main + `<tr><td></td><td><b>${esc(r.whole)}</b></td><td>%</td><td colspan="12" class="lmeta">ใช้ตัดเกรด${QAD.whole.by ? ` · บันทึกโดย ${esc(QAD.whole.by)} ${esc(QAD.whole.at)}` : ""}</td>
        <td class="r"><input type="number" min="0" max="100" step="0.01" aria-label="${esc(r.whole)}" data-w="${r.c}" value="${QAD.whole[r.c] == null ? "" : QAD.whole[r.c]}"${ro || QAD.whole.closed || QAD.whole.future ? " disabled" : ""}></td></tr>
        <tr class="calc"><td></td><td>ระบบนับได้ (ฉบับที่ผิด ÷ Cert. ในระบบ)</td><td>%</td>${E.map((e, i) => `<td class="r" title="${e} / ${C[i]} ฉบับ">${QAD.months[i].future ? "" : rate(e, C[i])}</td>`).join("")}<td class="r" title="${add(E)} / ${add(C)} ฉบับ">${rate(add(E), add(C))}</td></tr>`;
    }).join("")}
    <tr class="calc"><td></td><td>จำนวนผู้ตอบขั้นต่ำ (20% ของฐานลูกค้าปีก่อน ${QAD.base == null ? "ยังไม่มีฐาน" : QAD.base + " ราย"} และไม่น้อยกว่า 10)</td><td>ราย</td><td colspan="12"></td><td class="r">${QAD.minPeople == null ? "" : QAD.minPeople}</td></tr>
    <tr class="calc"><td></td><td>% ความพึงพอใจ (ผลรวมคะแนน ÷ (คำตอบ × 5))</td><td>%</td>${MON.map((_, i) => `<td class="r" data-sv="${i}"></td>`).join("")}<td class="r" data-svtot></td></tr></tbody>`;
  $("bQa").hidden = $("qaWhy").hidden = ro;
  qaCalc();
}
async function loadQa() {
  const seq = ++qaSeq, sale = $("qaSale").value;
  /* ล็อกตารางจนกว่าข้อมูลของคน / ปีที่เลือกจะมา กันพิมพ์ลงตารางเก่าแล้วหาย */
  QAD = null; $("qaGrid").inert = true; $("qaSum").textContent = "กำลังโหลด…";
  if (!sale) return;
  const d = await api("qa?" + new URLSearchParams({ year: $("year").value, sale }));
  if (seq !== qaSeq) return;
  QAD = d; $("qaErr").textContent = ""; $("qaWhy").value = "";
  qaPaint(); $("qaGrid").inert = false;
}
$("qaGrid").addEventListener("input", qaCalc);
$("qaSale").onchange = () => loadQa().catch(e => { $("qaErr").textContent = e.message; });
$("bQa").onclick = async () => {
  if (!QAD) return;
  const v = qaRead();
  const months = QAD.months.filter(x => !x.closed && !x.future).map(x => { const o = { m: x.m }; for (const r of QROWS) o[r.c] = v[r.c][x.m - 1]; return o; });
  try {
    const r = await api("qa", { year: QAD.year, sale: QAD.sale, months, whole: v.whole, reason: $("qaWhy").value.trim() });
    await loadQa(); $("qaErr").textContent = [r.changed ? r.changed + " เดือน" : "", r.wholeChanged ? "% ทั้งปี" : ""].filter(Boolean).join(" และ ").replace(/^(?=.)/, "บันทึกแล้ว ") || "ไม่มีตัวเลขเปลี่ยน";
  } catch (e) { $("qaErr").textContent = e.message; }
};

/* ---------- Part D/E : หยุดงานและวินัย ---------- */
const STEPS = [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25];
let HRD = null, hrLoaded = false;
function hrRows() {
  const f = HRD.factors;
  return [...f.filter(x => x.part === "D"),
    { code: "Vacation", part: "", label: "ลาพักร้อนใช้ไป (ไม่ตัด)", unit: "วัน", factor: null },
    { code: "Ordain", part: "", label: "ลาบวช / ลาคลอด (ไม่ตัด)", unit: "วัน", factor: null },
    ...f.filter(x => x.part === "E")];
}
function hrRead() {
  const v = {};
  $("hrGrid").querySelectorAll("input[data-c]").forEach(i => { (v[i.dataset.c] = v[i.dataset.c] || [])[+i.dataset.m - 1] = +i.value || 0; });
  return v;
}
function hrCalc() {
  if (!HRD) return;
  const v = hrRead(), rows = hrRows();
  let d = 0, e = 0;
  for (const r of rows) {
    const tot = (v[r.code] || []).reduce((a, x) => a + (x || 0), 0);
    const cut = r.factor == null ? null : Math.round(tot * r.factor * 100) / 100;
    const tr = $("hrGrid").querySelector(`tr[data-r="${r.code}"]`);
    tr.querySelector("[data-tot]").textContent = tot ? tot.toLocaleString("en-US") : "";
    tr.querySelector("[data-cut]").textContent = cut ? cut.toLocaleString("en-US") : "";
    if (r.part === "D") d += cut; if (r.part === "E") e += cut;
  }
  const cut = Math.round((d + e) * 100) / 100, level = cut > 25 ? 0 : 10 - STEPS.filter(x => x < cut).length;
  const vac = (v.Vacation || []).reduce((a, x) => a + (x || 0), 0);
  $("hrSum").textContent = `ตัด D ${d} + E ${e} = ${cut} · ระดับ ${level} · คะแนน ${level * 3} / 30 · พักร้อนคงเหลือ ${(+$("hrVac").value || 0) - vac} วัน`;
}
function hrPaint() {
  const rows = hrRows(), ro = !HRD.canEdit;
  $("hrGrid").innerHTML = `<thead><tr><th>Part</th><th>รายการ</th><th>หน่วย</th><th class="r">ตัด ×</th>${MON.map((m, i) => `<th class="r">${m}${HRD.months[i].closed ? " 🔒" : ""}</th>`).join("")}<th class="r">ทั้งปี</th><th class="r">ตัดคะแนน</th></tr></thead>
    <tbody>${rows.map(r => `<tr data-r="${r.code}"><td>${r.part || "D"}</td><td>${esc(r.label)}</td><td>${esc(r.unit)}</td><td class="r">${r.factor == null ? "ไม่ตัด" : r.factor}</td>
      ${HRD.months.map(x => `<td class="r"><input type="number" min="0" max="99" step="0.5" data-c="${r.code}" data-m="${x.m}" value="${x[r.code] ? x[r.code] : ""}"${ro || x.closed ? " disabled" : ""}></td>`).join("")}
      <td class="r" data-tot></td><td class="r" data-cut></td></tr>`).join("")}</tbody>`;
  $("hrVac").value = HRD.vacRight; $("hrVac").disabled = ro;
  $("bHr").hidden = $("hrWhy").hidden = ro;
  $("hrRule").hidden = !D.isMgr;
  $("hfGrid").innerHTML = `<thead><tr><th>Part</th><th>รายการ</th><th>หน่วย</th><th class="r">ตัด ×</th></tr></thead><tbody>${HRD.factors.map(f =>
    `<tr><td>${f.part}</td><td>${esc(f.label)}</td><td>${esc(f.unit)}</td><td class="r"><input type="number" min="0" max="100" step="0.5" data-f="${f.code}" value="${f.factor}"></td></tr>`).join("")}</tbody>`;
  hrCalc();
}
async function loadHr() {
  const sale = $("hrSale").value;
  HRD = await api("hr?" + new URLSearchParams({ year: $("year").value, sale }));
  hrLoaded = true; $("hrErr").textContent = ""; $("hrWhy").value = "";
  hrPaint();
}
$("hrGrid").addEventListener("input", hrCalc);
$("hrVac").addEventListener("input", hrCalc);
$("hrSale").onchange = () => loadHr().catch(e => { $("hrErr").textContent = e.message; });
$("bHr").onclick = async () => {
  const v = hrRead();
  const months = HRD.months.filter(x => !x.closed).map(x => { const o = { m: x.m }; for (const r of hrRows()) o[r.code] = (v[r.code] || [])[x.m - 1] || 0; return o; });
  try {
    const r = await api("hr", { year: +$("year").value, sale: $("hrSale").value, months, vacRight: $("hrVac").value, reason: $("hrWhy").value.trim() });
    await loadHr(); $("hrErr").textContent = r.changed ? "บันทึกแล้ว " + r.changed + " เดือน" : "ไม่มีตัวเลขเปลี่ยน";
  } catch (e) { $("hrErr").textContent = e.message; }
};
$("bHf").onclick = async () => {
  const factors = [...$("hfGrid").querySelectorAll("input[data-f]")].map(i => ({ code: i.dataset.f, factor: i.value }));
  try { await api("hr-factor", { factors, reason: $("hfWhy").value.trim() }); $("hfWhy").value = ""; await loadHr(); $("hfErr").textContent = "บันทึกตัวคูณแล้ว"; }
  catch (e) { $("hfErr").textContent = e.message; }
};
document.querySelector('#tabs [data-t="hr"]').addEventListener("click", () => { if (!hrLoaded) loadHr().catch(e => { $("hrErr").textContent = e.message; }); });

async function load() {
  D = await api("salescal?" + new URLSearchParams({ year: $("year").value }));
  $("asof").textContent = `ปี ${D.year} · On-site ${D.onsite.length} · Road Map ${D.roadmap.length} · Cert ยกเลิก ${D.certs.length}`;
  $("formHead").innerHTML = KpiForm.formHead(D);
  document.querySelectorAll("[data-crit]").forEach(el => { const pick = el.dataset.crit.split(" "); el.innerHTML = KpiForm.criteria(D, pick) + KpiForm.duties(D, pick); });
  os.set(D.onsite);
  rm.set(D.roadmap.map(x => ({ ...x, monthText: String(x.month).padStart(2, "0") + " " + MON[x.month - 1], dueStart: `${x.year}-${String(x.month).padStart(2, "0")}-01` })));
  for (const id of ["hrSale", "qaSale"]) {
    const cur = $(id).value;
    $(id).innerHTML = (D.isMgr || D.canPlan || !D.mySale ? D.sales : [D.mySale]).map(s => `<option>${esc(s)}</option>`).join("");
    if (cur && [...$(id).options].some(o => o.value === cur)) $(id).value = cur;
  }
  await loadQa();
  if (hrLoaded) await loadHr();
  ce.set(D.certs.map(x => ({ ...x, cause: x.sales == null ? "U" : x.sales ? "Y" : "N", amount: x.sales ? (x.value != null ? x.value : x.item || 0) : null })));
}
$("year").onchange = () => load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
