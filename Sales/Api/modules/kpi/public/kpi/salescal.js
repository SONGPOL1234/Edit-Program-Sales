(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const today = new Date().toISOString().slice(0, 10);
const MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const CHK = [["date", "ยืนยันวัน"], ["pin", "ปักหมุด"], ["train", "อบรม"], ["list", "List"], ["other", "อื่นๆ"]];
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
    { l: "เตรียมครบ", tone: "success", f: x => x.ok },
    { l: "ยังไม่ครบ", tone: "danger", f: x => !x.ok },
  ],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "cid", t: "ลูกค้า", type: "cust" }, { k: "cust", t: "ชื่อ" }, { k: "qn", t: "QN", type: "key" },
    { k: "sale", t: "เซลล์" },
    { t: "เตรียม", html: x => CHK.map(([k, l]) => `<span class="badge t-${x.chk[k] ? "success" : "neutral"}">${l}</span>`).join(" "),
      csv: x => CHK.filter(([k]) => x.chk[k]).map(([, l]) => l).join(" "), sortBy: x => CHK.filter(([k]) => x.chk[k]).length },
    { k: "note", t: "หมายเหตุ", wrap: true },
    { k: "id", t: "", csv: false, sort: false, html: x => x.canEdit ? `<button class="btn sm" data-oedit="${x.id}">แก้</button> <button class="btn sm" data-ovoid="${x.id}">ยกเลิก</button>` : "" }],
  title: "งาน On-site", unit: "งาน", csvName: "OnSite_Jobs", empty: "ยังไม่มีงาน On-site ปีนี้", sort: { k: "date", desc: true },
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
    { l: "อบรมแล้ว", tone: "success", f: x => !!x.done },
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
  os.set(D.onsite);
  rm.set(D.roadmap.map(x => ({ ...x, monthText: String(x.month).padStart(2, "0") + " " + MON[x.month - 1], dueStart: `${x.year}-${String(x.month).padStart(2, "0")}-01` })));
  const cur = $("hrSale").value;
  $("hrSale").innerHTML = (D.isMgr || D.canPlan || !D.mySale ? D.sales : [D.mySale]).map(s => `<option>${esc(s)}</option>`).join("");
  if (cur && [...$("hrSale").options].some(o => o.value === cur)) $("hrSale").value = cur;
  if (hrLoaded) await loadHr();
  ce.set(D.certs.map(x => ({ ...x, cause: x.sales == null ? "U" : x.sales ? "Y" : "N", amount: x.sales ? (x.value != null ? x.value : x.item || 0) : null })));
}
$("year").onchange = () => load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
