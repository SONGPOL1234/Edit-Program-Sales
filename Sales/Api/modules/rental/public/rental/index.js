/* สัญญาเช่าเครื่องมือ (GET/POST /api/rental/*) : Sale เห็นเฉพาะลูกค้าตัวเอง ส่งเครื่อง / รับคืน = เจ้าหน้าที่ ผู้จัดการ */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const { esc, money } = ListView;
/* วันที่จาก SQL DATE มากับเวลา 00:00Z : ตัดเหลือวัน */
const fd = s => ListView.date(s ? String(s).slice(0, 10) : "");
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const TODAY = iso(new Date());
const ST = { BOOKED: ["จอง", "indigo"], OUT: ["ออกอยู่", "info"], LATE: ["เลยวันคืน", "danger"], RETURNED: ["คืนแล้ว", "success"], CANCELLED: ["ยกเลิก", "neutral"] };
const COND = { OK: ["ปกติ", "success"], DAMAGED: ["เสียหาย", "warning"], LOST: ["หาย", "danger"] };
const ACT = { BOOK: "จอง", OUT: "ส่งเครื่อง", RETURN: "รับคืน", CLOSED: "ปิดสัญญา", EXTEND: "ต่อสัญญา", CANCEL: "ยกเลิก", INVOICE: "ใบแจ้งหนี้" };
const stOf = x => (x.Status === "OUT" && x.DaysToEnd < 0 ? "LATE" : x.Status);

const dBook = ListView.dialog("dBook");
const dView = ListView.dialog("dView");
let can = {}, status = "OPEN", cur = null, avail = [];

const lv = ListView($("list"), {
  search: { ph: "เลขสัญญา ลูกค้า เครื่อง ใบเสนอราคา…", keys: ["ContractNo", "CustomerID", "CustomerName", "UnitCodes", "QNNo", "SaleName"] },
  selects: [{ k: "SaleName", label: "Sale", all: "ทุกคน" }],
  chips: { k: "st", label: "สถานะ", tones: ST },
  kpis: [
    { l: "จองรอส่ง", tone: "indigo", f: x => x.st === "BOOKED", v: rs => rs.length, s: rs => rs.filter(x => x.StartDate <= addDays(TODAY, 3)).length + " ส่งภายใน 3 วัน" },
    { l: "ออกอยู่", tone: "info", f: x => x.st === "OUT", v: rs => rs.length, s: rs => rs.filter(x => x.DaysToEnd <= 3).length + " ใกล้วันคืน" },
    { l: "เลยวันคืน", tone: "danger", f: x => x.st === "LATE", v: rs => rs.length, s: rs => "ค่าปรับสะสม " + money(rs.reduce((a, x) => a + x.LateFee, 0)) },
    { l: "รอเรียกเก็บ", tone: "warning", f: x => x.Status === "RETURNED" && !x.InvoiceNo && x.LateFee + x.DamageFee > 0, v: rs => rs.reduce((a, x) => a + x.LateFee + x.DamageFee, 0), money: true, s: rs => rs.length + " สัญญา" },
  ],
  cols: [
    { k: "ContractNo", t: "เลขสัญญา", type: "key" },
    { k: "CustomerID", t: "ลูกค้า", type: "cust", name: "CustomerName" },
    { k: "SaleName", t: "Sale" },
    { k: "UnitCodes", t: "เครื่อง", html: x => esc(x.UnitCodes) + (x.Units > 1 ? ` <span class="lmeta">(${x.Units})</span>` : "") },
    { k: "StartDate", t: "เริ่ม", type: "date" }, { k: "EndDate", t: "คืน", type: "date" },
    { k: "st", t: "สถานะ", type: "badge", tones: ST },
    { k: "DaysToEnd", t: "เหลือ (วัน)", type: "num", html: x => x.Status === "OUT" || x.Status === "BOOKED" ? (x.DaysToEnd < 0 ? `<span class="badge t-danger">เกิน ${-x.DaysToEnd}</span>` : esc(x.DaysToEnd)) : "" },
    { k: "Amount", t: "ค่าเช่า", type: "money" }, { k: "Deposit", t: "มัดจำ", type: "money" },
    { k: "LateFee", t: "ค่าปรับ", type: "money" }, { k: "DamageFee", t: "ค่าเสียหาย", type: "money" },
    { k: "InvoiceNo", t: "ใบแจ้งหนี้" }, { k: "QNNo", t: "ใบเสนอราคา" },
  ],
  title: "สัญญาเช่า", unit: "สัญญา", sum: "Amount", csvName: "Rental_Contracts", empty: "ยังไม่มีสัญญาเช่า",
  sort: { k: "EndDate", desc: false }, onRow: x => view(x.ContractId),
  actions: [{ t: "+ จองเช่า", cls: "primary", id: "aNew", on: () => book() }],
});

/* ปุ่มเพิ่มแสดงหลังรู้สิทธิ์ (summary.can) */
if ($("aNew")) $("aNew").hidden = true;

async function load() {
  const [s, d] = await Promise.all([api("/api/rental/summary"), api("/api/rental/contracts?status=" + status)]);
  can = s.can || {};
  d.rows.forEach(x => { x.st = stOf(x); });
  lv.set(d.rows);
  $("asof").textContent = `เครื่องว่าง ${s.UnitsAvail} · ออก ${s.UnitsOut} · ซ่อม ${s.UnitsMaint}` + (s.Late ? ` · เลยวันคืน ${s.Late} สัญญา` : "");
  if ($("aNew")) $("aNew").hidden = !can.book;
}
$("tabs").addEventListener("click", e => {
  const b = e.target.closest("button[data-st]");
  if (!b) return;
  status = b.dataset.st;
  $("tabs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
  load().catch(err => { $("asof").textContent = "โหลดไม่ได้: " + err.message; });
});

/* ---------- จอง ---------- */
let custT = 0;
$("bCust").addEventListener("input", () => {
  clearTimeout(custT);
  const q = $("bCust").value.trim();
  if (q.length < 2 || / · /.test(q)) return;
  custT = setTimeout(async () => {
    const d = await api("/api/rental/customers?q=" + encodeURIComponent(q)).catch(() => ({ rows: [] }));
    $("bCustL").innerHTML = d.rows.map(x => `<option value="${esc(x.id + " · " + x.name)}">`).join("");
  }, 250);
});
function book() {
  if (!can.book) return;
  $("bCust").value = ""; $("bQn").value = ""; $("bContact").value = ""; $("bPhone").value = ""; $("bTo").value = ""; $("bNote").value = "";
  $("bStart").value = TODAY; $("bEnd").value = addDays(TODAY, 29);
  dBook.open();
  loadAvail();
}
async function loadAvail() {
  const s = $("bStart").value, e = $("bEnd").value;
  if (!s || !e || e < s) { $("bUnits").innerHTML = `<tr><td colspan="8" class="lmeta">เลือกช่วงวันก่อน</td></tr>`; return; }
  const d = await api(`/api/rental/available?start=${s}&end=${e}`);
  avail = d.rows;
  const days = (new Date(e) - new Date(s)) / 864e5 + 1;
  $("bDays").textContent = `${days} วัน · ว่าง ${avail.filter(x => x.Free).length} จาก ${avail.length} เครื่อง`;
  $("bUnits").innerHTML = avail.map(x => `<tr class="${x.Free ? "" : "no"}"><td><input type="checkbox" value="${x.UnitId}"${x.Free ? "" : " disabled"}></td>
    <td><b>${esc(x.UnitCode)}</b></td><td>${esc(x.Description)} <span class="lmeta">${esc([x.Manufacturer, x.Model].filter(Boolean).join(" "))}</span></td>
    <td class="r">${money(x.DayRate)}</td><td class="r">${money(x.MonthRate)}</td><td class="r">${money(x.Deposit)}</td><td>${esc(fd(x.CalDue))}</td>
    <td class="lmeta">${esc(x.Free ? "" : x.Why)}</td></tr>`).join("") || `<tr><td colspan="8" class="lmeta">ยังไม่มีเครื่องให้เช่า เพิ่มที่หน้าเครื่องให้เช่า</td></tr>`;
  price();
}
function picked() { return [...$("bUnits").querySelectorAll("input:checked")].map(i => Number(i.value)); }
/* คำนวณแบบเดียวกับ sp_Rt_Book : เดือนเต็ม × รายเดือน + วันที่เหลือ × รายวัน */
function price() {
  const s = $("bStart").value, e = $("bEnd").value;
  const days = s && e ? (new Date(e) - new Date(s)) / 864e5 + 1 : 0;
  const us = avail.filter(x => picked().includes(x.UnitId));
  $("bAmt").value = us.reduce((a, x) => a + Math.floor(days / 30) * x.MonthRate + (days % 30) * x.DayRate, 0).toFixed(2);
  $("bDep").value = us.reduce((a, x) => a + x.Deposit, 0).toFixed(2);
  $("bLate").value = us.reduce((a, x) => a + x.DayRate, 0).toFixed(2);
}
$("bStart").addEventListener("change", () => loadAvail().catch(e => dBook.err(e.message)));
$("bEnd").addEventListener("change", () => loadAvail().catch(e => dBook.err(e.message)));
$("bUnits").addEventListener("change", price);
$("bSave").onclick = async () => {
  try {
    const cid = $("bCust").value.split(" · ")[0].trim();
    const r = await api("/api/rental/book", {
      customerId: cid, qnNo: $("bQn").value, start: $("bStart").value, end: $("bEnd").value, units: picked(),
      amount: $("bAmt").value, deposit: $("bDep").value, lateFeeDay: $("bLate").value,
      contact: $("bContact").value, phone: $("bPhone").value, deliverTo: $("bTo").value, note: $("bNote").value,
    });
    dBook.close(); history.replaceState(null, "", location.pathname);
    await load(); view(r.id);
  } catch (e) { dBook.err(e.message); }
};

/* ---------- ดูสัญญา ---------- */
async function view(id) {
  const d = await api("/api/rental/contract?id=" + id);
  const c = d.contract; cur = d;
  const st = stOf(c);
  $("vT").textContent = `${c.ContractNo} · ${c.CustomerID} ${c.CustomerName || ""}`;
  const f = (l, v) => `<div><div class="l">${esc(l)}</div><div>${v}</div></div>`;
  $("vFacts").innerHTML = [
    f("สถานะ", `<span class="badge t-${ST[st][1]}">${esc(ST[st][0])}</span>`),
    f("ช่วงเช่า", `${esc(fd(c.StartDate))} → ${esc(fd(c.EndDate))}`),
    f("Sale", esc(c.SaleName || "-")),
    f("ค่าเช่า / มัดจำ", `${money(c.Amount)} / ${money(c.Deposit)}`),
    f("ค่าปรับต่อวัน", money(c.LateFeeDay) + (c.LateDays ? ` · เกิน ${c.LateDays} วัน = <b>${money(c.LateFee)}</b>` : "")),
    f("ค่าเสียหาย", money(c.DamageFee) + (c.InvoiceNo ? ` · ใบแจ้งหนี้ ${esc(c.InvoiceNo)}` : "")),
    f("ผู้ติดต่อ", esc([c.ContactName, c.Phone].filter(Boolean).join(" · ") || "-")),
    f("ส่งที่", esc(c.DeliverTo || "-")),
    f("ใบเสนอราคา / หมายเหตุ", esc([c.QNNo, c.Note, c.CancelReason].filter(Boolean).join(" · ") || "-")),
  ].join("");
  const canRet = can.desk && c.Status === "OUT";
  $("vRetH").hidden = !canRet;
  $("vUnits").innerHTML = d.units.map(u => `<tr><td><b>${esc(u.UnitCode)}</b></td><td>${esc(u.Description)} <span class="lmeta">${esc(u.Model || "")}</span></td><td>${esc(u.SerialNo || "")}</td>
    <td>${esc(fd(u.ReturnedAt))}</td>
    <td>${u.Condition ? `<span class="badge t-${COND[u.Condition][1]}">${esc(COND[u.Condition][0])}</span> ${esc(u.DamageNote || "")}` : ""}</td>
    <td class="r">${u.ReturnedAt ? money(u.DamageFee) : ""}</td>
    ${canRet ? `<td>${u.ReturnedAt ? "" : `<div class="inline" data-u="${u.UnitId}"><label><input type="checkbox" data-k="on"> คืน</label>
      <select data-k="cond"><option value="OK">ปกติ</option><option value="DAMAGED">เสียหาย</option><option value="LOST">หาย</option></select>
      <input data-k="note" placeholder="ความเสียหาย" maxlength="500" style="width:140px"><input data-k="fee" type="number" min="0" step="0.01" placeholder="ค่าเสียหาย" style="width:100px"></div>`}</td>` : ""}</tr>`).join("");
  $("vHist").innerHTML = d.hist.map(h => `<li><b>${esc(ACT[h.Action] || h.Action)}</b>${h.UnitCode ? " " + esc(h.UnitCode) : ""} ${esc(h.Detail || "")}
    <div class="d">${esc(String(h.At).replace("T", " ").slice(0, 16))} · ${esc(h.ChangedBy || "")}</div></li>`).join("");
  $("vRet").hidden = !canRet; $("vRetDate").value = TODAY;
  ["vExt", "vCan", "vInv"].forEach(k => { $(k).hidden = true; });
  $("vEnd").value = c.EndDate; $("vAdd").value = ""; $("vReason").value = ""; $("vCanR").value = ""; $("vInvNo").value = c.InvoiceNo || "";
  $("aOut").hidden = !(can.desk && c.Status === "BOOKED");
  $("aReturn").hidden = !canRet;
  $("aExtend").hidden = !(can.book && (c.Status === "BOOKED" || c.Status === "OUT"));
  $("aCancel").hidden = !(can.book && c.Status === "BOOKED");
  $("aInvoice").hidden = !(can.bill && c.Status === "RETURNED");
  history.replaceState(null, "", "#no=" + encodeURIComponent(c.ContractNo));
  if (!dView.el.classList.contains("show")) dView.open(); else dView.err("");
}
async function act(fn) {
  try { await fn(); await load(); await view(cur.contract.ContractId); } catch (e) { dView.err(e.message); }
}
/* ปุ่มที่ต้องกรอกก่อน : กดครั้งแรกเปิดช่อง กดครั้งที่สองบันทึก */
function twoStep(btn, box, run) {
  $(btn).onclick = () => {
    if ($(box).hidden) { ["vExt", "vCan", "vInv"].forEach(k => { $(k).hidden = k !== box; }); const f = $(box).querySelector("input"); if (f) f.focus(); return; }
    act(run);
  };
}
$("aOut").onclick = () => act(() => api("/api/rental/checkout", { id: cur.contract.ContractId }));
$("aReturn").onclick = () => act(() => {
  const items = [...$("vUnits").querySelectorAll("[data-u]")].filter(r => r.querySelector('[data-k="on"]').checked).map(r => ({
    unitId: Number(r.dataset.u), condition: r.querySelector('[data-k="cond"]').value,
    note: r.querySelector('[data-k="note"]').value, fee: r.querySelector('[data-k="fee"]').value,
  }));
  if (!items.length) throw new Error("ติ๊กเครื่องที่รับคืน");
  return api("/api/rental/return", { id: cur.contract.ContractId, date: $("vRetDate").value, items });
});
twoStep("aExtend", "vExt", () => api("/api/rental/extend", { id: cur.contract.ContractId, end: $("vEnd").value, addAmount: $("vAdd").value, reason: $("vReason").value }));
twoStep("aCancel", "vCan", () => api("/api/rental/cancel", { id: cur.contract.ContractId, reason: $("vCanR").value }));
twoStep("aInvoice", "vInv", () => api("/api/rental/invoice", { id: cur.contract.ContractId, invoiceNo: $("vInvNo").value }));

if (window.authReady) await authReady;
await load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
const h = new URLSearchParams(location.hash.slice(1));
if (location.hash === "#new") book();
else if (h.get("no")) {
  const no = h.get("no");
  const hit = lv.shown().find(x => x.ContractNo === no);
  if (hit) view(hit.ContractId).catch(() => {});
  else api("/api/rental/contract?no=" + encodeURIComponent(no)).then(d => view(d.contract.ContractId)).catch(() => {});
}
})();
