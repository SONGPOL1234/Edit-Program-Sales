(async function () {
"use strict";
const $ = id => document.getElementById(id);
const VIA = { AGENT: ["นายหน้า", "violet"], BOTH: ["ทั้งคู่", "info"], ENDUSER: ["ผู้ใช้", "teal"] };
async function api(path, body) {
  const r = await fetch("/api/crm/" + path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const dlg = ListView.dialog("dlg");
let ROWS = [], editId = null;
/* x = แก้ช่องทางแจ้ง / หมายเหตุ (เปลี่ยนนายหน้า / ลูกค้า ให้สิ้นสุดแล้วผูกใหม่) */
function openDlg(x) {
  editId = x ? x.id : null;
  $("dTitle").textContent = x ? "แก้ความสัมพันธ์นายหน้า" : "ผูกนายหน้ากับลูกค้าปลายทาง";
  $("agent").value = x ? x.agentNo : ""; $("user").value = x ? x.userNo : ""; $("remark").value = x ? x.remark : "";
  $("via").value = x ? x.via : "AGENT"; $("agent").disabled = $("user").disabled = !!x;
  dlg.open();
}
const lv = ListView($("list"), {
  search: { ph: "นายหน้า ลูกค้า รหัส", keys: ["agent", "agentNo", "user", "userNo", "remark"] },
  selects: [{ k: "agent", label: "นายหน้า", all: "ทุกคน" }],
  chips: { k: "via", label: "แจ้ง Recall ถึง", tones: VIA },
  dates: { k: "start", label: "เริ่ม" },
  kpis: [
    { l: "ความสัมพันธ์ที่ใช้อยู่", tone: "brand", s: rs => new Set(rs.map(x => x.agentNo)).size + " นายหน้า" },
    ...Object.entries(VIA).map(([k, v]) => ({ l: "แจ้งถึง" + v[0], tone: v[1], f: x => x.via === k })),
  ],
  cols: [
    { k: "agentNo", t: "นายหน้า", type: "cust", name: "agent" },
    { k: "userNo", t: "ลูกค้าปลายทาง", type: "cust", name: "user" },
    { k: "via", t: "แจ้งถึง", type: "badge", tones: VIA },
    { k: "start", t: "เริ่ม", type: "date" },
    { k: "remark", t: "หมายเหตุ", wrap: true },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm" data-edit="${x.id}">แก้</button> <button class="btn sm danger" data-end="${x.id}">สิ้นสุด</button>` },
  ],
  title: "นายหน้าของลูกค้า", unit: "รายการ", csvName: "Agents", empty: "ยังไม่ผูกนายหน้า", sort: { k: "agent" },
  actions: [{ t: "+ ผูกนายหน้า", cls: "primary", on: () => openDlg(null) }],
});
async function load() {
  const d = await api("agents");
  $("asof").textContent = d.rows.length + " ความสัมพันธ์ที่ยังใช้";
  ROWS = d.rows; lv.set(d.rows);
}
$("bSave").onclick = async () => {
  try {
    await api("agents", { id: editId, agentNo: $("agent").value.trim(), userNo: $("user").value.trim(), via: $("via").value, remark: $("remark").value });
    dlg.close(); await load();
  } catch (e) { dlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const ed = e.target.closest("button[data-edit]");
  if (ed) { const x = ROWS.find(r => r.id === +ed.dataset.edit); if (x) openDlg(x); return; }
  const b = e.target.closest("button[data-end]");
  if (!b || !confirm("สิ้นสุดความสัมพันธ์นี้?")) return;
  try { await api("agent-end", { id: +b.dataset.end }); await load(); } catch (err) { alert(err.message); }
});
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
