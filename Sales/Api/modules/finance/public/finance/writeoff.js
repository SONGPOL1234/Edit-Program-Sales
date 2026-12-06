(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const ST = { P: ["เสนอแล้ว", "warning"], C: ["ยกเลิก", "neutral"] };
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
let open = [];
const dlg = ListView.dialog("dlg");
const lv = ListView($("list"), {
  search: { ph: "ใบแจ้งหนี้ ลูกค้า เหตุผล", keys: ["invoice", "name", "cid", "reason"] },
  dates: { k: "date", label: "วันที่เสนอ" },
  chips: { k: "status", tones: ST, off: ["C"] },
  kpis: [
    { l: "เสนอตัดหนี้", tone: "warning", f: x => x.status === "P", v: sum, money: true },
    { l: "ใบที่เสนอได้", tone: "brand", v: () => sum(open), money: true, s: () => open.length + " ใบที่ยังไม่รับชำระ" },
    { l: "ยกเลิก", tone: "neutral", f: x => x.status !== "P", v: sum, money: true },
  ],
  cols: [{ k: "invoice", t: "ใบแจ้งหนี้", type: "key" }, { k: "cid", t: "ลูกค้า", type: "cust", name: "name", wrap: true },
    { k: "amount", t: "ยอดตามใบ", type: "money" }, { k: "reason", t: "เหตุผล", wrap: true }, { k: "date", t: "วันที่", type: "date" },
    { k: "status", t: "สถานะ", type: "badge", tones: ST },
    { t: "", csv: false, sort: false, html: x => x.status === "P" ? `<button class="btn sm danger" data-id="${x.id}">ยกเลิกคำขอ</button>` : "" }],
  title: "คำขอตัดหนี้สูญ", unit: "คำขอ", sum: "amount", csvName: "Write_Off", empty: "ยังไม่มีคำขอ", sort: { k: "date", desc: true },
  actions: [{ t: "+ เสนอตัดหนี้", cls: "primary", on: () => { $("reason").value = ""; dlg.open(); } }],
});
async function load() {
  const [ar, wo] = await Promise.all([api("/api/account/data"), api("/api/account/writeoff")]);
  const F = {}; ar.fields.forEach((f, i) => F[f] = i);
  const proposed = new Set(wo.rows.filter(x => x.status === "P").map(x => x.invoice));
  open = ar.rows.filter(r => r[F.Status] === "OPEN" && !proposed.has(r[F.InvoiceNo])).map(r => ({ no: r[F.InvoiceNo], name: r[F.CustomerName], amount: r[F.Amount] }));
  $("inv").innerHTML = open.map(x => `<option value="${esc(x.no)}">${esc(x.no)} · ${esc(x.name)} · ${money(x.amount)}</option>`).join("") || `<option value="">ไม่มีใบที่เสนอได้</option>`;
  wo.rows.forEach(x => { if (x.status !== "P") x.status = "C"; });
  $("asof").textContent = wo.rows.filter(x => x.status === "P").length + " คำขอที่ยังไม่ยกเลิก · ใบที่เสนอได้ " + open.length;
  lv.set(wo.rows);
}
$("bSave").onclick = async () => {
  try { await api("/api/account/writeoff", { invoice: $("inv").value, reason: $("reason").value }); dlg.close(); await load(); } catch (e) { dlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const b = e.target.closest("button[data-id]");
  if (!b || !confirm("ยกเลิกคำขอนี้?")) return;
  try { await api("/api/account/writeoff-cancel", { id: +b.dataset.id }); await load(); } catch (err) { alert(err.message); }
});
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
