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
const ST = { P: ["รออนุมัติ", "warning"], A: ["อนุมัติแล้ว", "danger"], X: ["ยกเลิก", "neutral"] };
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
let open = [];
const dlg = ListView.dialog("dlg");
const lv = ListView($("list"), {
  search: { ph: "ใบแจ้งหนี้ ลูกค้า เหตุผล", keys: ["invoice", "name", "cid", "reason"] },
  dates: { k: "date", label: "วันที่เสนอ" },
  chips: { k: "status", tones: ST, off: ["X"] },
  kpis: [
    { l: "รออนุมัติ", tone: "warning", f: x => x.status === "P", v: sum, money: true },
    { l: "อนุมัติแล้ว", tone: "danger", f: x => x.status === "A", v: sum, money: true, s: () => "ตัดออกจากลูกหนี้แล้ว" },
    { l: "ใบที่เสนอได้", tone: "brand", v: () => sum(open), money: true, s: () => open.length + " ใบที่ยังไม่รับชำระ" },
  ],
  cols: [{ k: "invoice", t: "ใบแจ้งหนี้", type: "key" }, { k: "cid", t: "ลูกค้า", type: "cust", name: "name", wrap: true },
    { k: "amount", t: "ยอดตามใบ", type: "money" }, { k: "reason", t: "เหตุผล", wrap: true }, { k: "date", t: "วันที่เสนอ", type: "date" },
    { k: "approved", t: "วันที่อนุมัติ", type: "date" },
    { k: "status", t: "สถานะ", type: "badge", tones: ST },
    { t: "", csv: false, sort: false, html: x => {
      const mgr = window.AUTH && AUTH.can("ADMIN", "SALES_MGR", "GM", "MD");
      const mine = window.AUTH && x.by && AUTH.name === x.by;
      return x.status === "P"
        ? `${mgr && !mine ? `<button class="btn sm primary" data-act="ok" data-id="${x.id}">อนุมัติ</button> ` : ""}<button class="btn sm danger" data-act="x" data-id="${x.id}">ยกเลิก</button>`
        : x.status === "A" && mgr ? `<button class="btn sm danger" data-act="x" data-id="${x.id}">ถอนการอนุมัติ</button>`
        : x.status === "X" && x.cancelReason ? `<span class="note">${esc(x.cancelledBy || "")} : ${esc(x.cancelReason)}</span>` : "";
    } }],
  title: "คำขอตัดหนี้สูญ", unit: "คำขอ", sum: "amount", csvName: "Write_Off", empty: "ยังไม่มีคำขอ", sort: { k: "date", desc: true },
  actions: [{ t: "+ เสนอตัดหนี้", cls: "primary", on: () => { $("reason").value = ""; dlg.open(); } }],
});
async function load() {
  const [ar, wo] = await Promise.all([api("/api/account/data?open=1&lines=0"), api("/api/account/writeoff")]);
  const F = {}; ar.fields.forEach((f, i) => F[f] = i);
  const proposed = new Set(wo.rows.filter(x => x.status === "P" || x.status === "A").map(x => x.invoice));
  open = ar.rows.filter(r => r[F.Status] === "OPEN" && !proposed.has(r[F.InvoiceNo])).map(r => ({ no: r[F.InvoiceNo], name: r[F.CustomerName], amount: r[F.Amount] }));
  $("inv").innerHTML = open.map(x => `<option value="${esc(x.no)}">${esc(x.no)} · ${esc(x.name)} · ${money(x.amount)}</option>`).join("") || `<option value="">ไม่มีใบที่เสนอได้</option>`;
  $("asof").textContent = wo.rows.filter(x => x.status === "P").length + " คำขอรออนุมัติ · อนุมัติแล้ว " + wo.rows.filter(x => x.status === "A").length + " · ใบที่เสนอได้ " + open.length;
  lv.set(wo.rows);
}
$("bSave").onclick = async () => {
  try { await api("/api/account/writeoff", { invoice: $("inv").value, reason: $("reason").value }); dlg.close(); await load(); } catch (e) { dlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const b = e.target.closest("button[data-id]");
  if (!b) return;
  const approve = b.dataset.act === "ok";
  let reason = "";
  if (approve) { if (!confirm("อนุมัติคำขอนี้? ยอดจะถูกตัดออกจากลูกหนี้")) return; }
  else { reason = prompt("ยกเลิก / ถอนคำขอนี้\nเหตุผล (จำเป็น)", ""); if (reason === null) return; }
  try {
    await api(approve ? "/api/account/writeoff-approve" : "/api/account/writeoff-cancel", { id: +b.dataset.id, reason: reason.trim() });
    await load();
  } catch (err) { alert(err.message); }
});
if (window.authReady) await authReady;
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
