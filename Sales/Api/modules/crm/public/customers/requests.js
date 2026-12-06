(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
async function api(path, body) {
  const r = await fetch("/api/crm/" + path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
let rows = [], cust = "";
const lv = ListView($("list"), {
  head: `<div><label>รหัสลูกค้า *</label><div class="inline"><input id="cid" list="custList" placeholder="เช่น C00001"><button class="btn" id="bLoad">โหลด</button></div><datalist id="custList"></datalist></div>`,
  search: { ph: "คำขอ หมวด หมายเหตุ", keys: ["section", "label", "note"] },
  selects: [{ k: "section", label: "หมวด", all: "ทุกหมวด" }],
  quick: [{ t: "เฉพาะข้อที่เลือก", f: x => x.on }, { t: "ยังไม่เลือก", f: x => !x.on }],
  kpis: [{ l: "คำขอมาตรฐาน", tone: "brand" }, { l: "ข้อที่เลือก", tone: "success", f: x => x.on }, { l: "มีหมายเหตุ", tone: "info", f: x => x.note }],
  cols: [
    { k: "on", t: "เลือก", csv: x => x.on ? "ใช่" : "", sortBy: x => x.on ? 0 : 1, html: x => `<input type="checkbox" data-code="${esc(x.code)}"${x.on ? " checked" : ""}>` },
    { k: "section", t: "หมวด", type: "badge" }, { k: "label", t: "คำขอ", wrap: true },
    { k: "note", t: "หมายเหตุ", html: x => `<input data-note="${esc(x.code)}" value="${esc(x.note)}">` },
  ],
  title: "คำขอลูกค้า", unit: "ข้อ", csvName: "Customer_Requests", empty: "ใส่รหัสลูกค้าแล้วกดโหลด",
  actions: [{ t: "บันทึกข้อที่เลือก", cls: "primary", id: "bSave", on: save }],
});
$("list").addEventListener("change", e => {
  const c = e.target.dataset.code, n = e.target.dataset.note;
  const r = rows.find(x => x.code === (c || n));
  if (!r) return;
  if (c) r.on = e.target.checked; else r.note = e.target.value;
  lv.refresh();
});
async function load() {
  cust = $("cid").value.trim();
  const d = await api("requests?cid=" + encodeURIComponent(cust));
  rows = d.rows;
  lv.set(rows);
  $("asof").textContent = cust + " · " + rows.filter(x => x.on).length + " ข้อที่เลือก จาก " + rows.length;
}
async function save() {
  try {
    if (!cust) throw new Error("ใส่รหัสลูกค้าแล้วกดโหลดก่อน");
    const r = await api("requests", { cid: cust, items: rows.map(x => ({ code: x.code, on: !!x.on, note: x.note || "" })) });
    await load();
    $("asof").textContent = "บันทึก " + r.n + " ข้อ · " + $("asof").textContent;
  } catch (e) { alert(e.message); }
}
$("bLoad").onclick = () => load().catch(e => alert(e.message));
$("cid").addEventListener("keydown", e => { if (e.key === "Enter") $("bLoad").click(); });
fetch("/api/customer/list").then(r => r.json()).then(d => {
  $("custList").innerHTML = (d.rows || d || []).slice(0, 5000).map(c => `<option value="${esc(c.cid || c.no)}">${esc(c.name)}</option>`).join("");
}).catch(() => {});
const q = new URLSearchParams(location.search).get("cid");
if (q) { $("cid").value = q; load().catch(e => { $("asof").textContent = e.message; }); }
})();
