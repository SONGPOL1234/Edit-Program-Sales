(async function () {
"use strict";
const $ = id => document.getElementById(id);
const money = ListView.money, esc = ListView.esc;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const sum = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const ST = { OVER90: ["เกิน 90 วัน", "danger"], OVER: ["เกินกำหนด", "warning"], OK: ["ยังไม่เกิน", "info"] };
const AG = [["cur", "ยังไม่ถึงกำหนด", "info"], ["d30", "1–30 วัน", "amber"], ["d60", "31–60 วัน", "warning"], ["d90", "61–90 วัน", "danger"], ["d90p", "เกิน 90 วัน", "danger"]];
const dlg = ListView.dialog("dlg");
let cur = null;
const pick = new Set();
const lv = ListView($("list"), {
  search: { ph: "รหัส ชื่อลูกค้า อีเมล", keys: ["cid", "name", "email"] },
  chips: { k: "st", tones: ST },
  quick: [{ t: "รับอัตโนมัติ", f: x => x.optIn }, { t: "ไม่มีอีเมล", f: x => !x.email }],
  kpis: [
    { l: "ยอดค้างรวม", tone: "brand", v: sum("amount"), money: true, s: rs => rs.length + " ราย" },
    { l: "เกินกำหนด", tone: "danger", f: x => x.over > 0, v: sum("over"), money: true, s: rs => rs.length + " ราย" },
    { l: "รับอัตโนมัติ", tone: "teal", f: x => x.optIn, v: rs => rs.length, s: () => "ราย" },
  ],
  cols: [{ t: "", sort: false, csv: false, html: x => x.email ? `<input type="checkbox" data-pick="${esc(x.cid)}"${pick.has(x.cid) ? " checked" : ""} aria-label="เลือก">` : "" },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "name" }, { k: "n", t: "ใบค้าง", type: "num" }, { k: "amount", t: "ยอดค้าง", type: "money" },
    { k: "over", t: "เกินกำหนด", type: "money" }, { k: "maxDays", t: "เกินสูงสุด (วัน)", type: "num" }, { k: "st", t: "สถานะ", type: "badge", tones: ST },
    { k: "email", t: "อีเมล" }, { t: "อัตโนมัติ", html: x => x.optIn ? `<span class="badge t-teal">รับ</span>` : "" },
    { k: "lastSent", t: "ส่งล่าสุด", html: x => esc(x.lastSent ? String(x.lastSent).slice(0, 10) : "") }],
  title: "ลูกค้าที่มียอดค้าง", unit: "ราย", sum: "amount", csvName: "Statement_List", sort: { k: "amount", desc: true }, empty: "ไม่มียอดค้าง",
  actions: [{ t: "เลือกทั้งหมดที่แสดง", on: () => { lv.shown().filter(x => x.email).forEach(x => pick.add(x.cid)); lv.refresh(); showPick(); } },
    { t: "ส่งที่เลือก", cls: "primary", id: "bBulk", on: () => sendBulk() }],
  onRow: x => open(x.cid),
});
function showPick() { const b = $("bBulk"); if (b) b.textContent = pick.size ? `ส่งที่เลือก (${pick.size})` : "ส่งที่เลือก"; }
$("list").addEventListener("change", e => {
  const c = e.target.dataset && e.target.dataset.pick; if (!c) return;
  if (e.target.checked) pick.add(c); else pick.delete(c);
  showPick();
});
async function sendBulk() {
  if (!pick.size) { alert("ติ๊กเลือกลูกค้าก่อน (เฉพาะรายที่มีอีเมล)"); return; }
  if (!confirm(`ส่งใบแจ้งยอดทางอีเมลถึงลูกค้า ${pick.size} ราย ?\nอีเมลใช้ที่ลูกค้าขอรับไว้ หรือในทะเบียนลูกค้า`)) return;
  try {
    const r = await api("/api/account/statement/send-bulk", { cids: [...pick] });
    pick.clear(); showPick(); await load();
    alert(`เข้าคิวส่ง ${r.sent.length} ราย` + (r.skipped.length ? `\nข้าม ${r.skipped.length} ราย :\n` + r.skipped.slice(0, 15).map(x => x.cid + " " + x.why).join("\n") : ""));
  } catch (e) { alert(e.message); }
}
async function load() {
  const rows = (await api("/api/account/statement/list")).rows;
  rows.forEach(x => { x.st = x.maxDays > 90 ? "OVER90" : x.over > 0 ? "OVER" : "OK"; });
  lv.set(rows);
  $("asof").textContent = rows.length + " ราย · " + money(sum("amount")(rows));
}
async function open(cid) {
  try {
    cur = await api("/api/account/statement?cid=" + encodeURIComponent(cid));
    $("dT").textContent = "ใบแจ้งยอด " + cid + " " + (cur.customer.name || "") + " · " + money(cur.balance);
    $("aging").innerHTML = AG.map(a => `<div class="kpi" style="--k:var(--${a[2]})"><div class="l">${a[1]}</div><div class="v">${money(cur.aging[a[0]])}</div></div>`).join("");
    $("email").value = cur.customer.email || ""; $("optin").checked = cur.customer.optIn;
    $("bPrint").href = "statement-print.html?cid=" + encodeURIComponent(cid);
    $("log").innerHTML = cur.log.map(l => `<tr><td>${esc(String(l.at || "").slice(0, 16).replace("T", " "))}${l.auto ? " (อัตโนมัติ)" : ""}</td><td>${esc(l.to)}</td><td class="r">${money(l.balance)}</td><td>${esc(l.by || "")}</td></tr>`).join("") || `<tr><td colspan="4">ยังไม่เคยส่ง</td></tr>`;
    dlg.open();
  } catch (e) { alert(e.message); }
}
$("bSend").onclick = async () => {
  if (!confirm("ส่งใบแจ้งยอดถึง " + $("email").value + " ?")) return;
  try { await api("/api/account/statement/send", { cid: cur.customer.cid, to: $("email").value }); await open(cur.customer.cid); await load(); dlg.err("เข้าคิวส่งแล้ว"); }
  catch (e) { dlg.err(e.message); }
};
$("bOpt").onclick = async () => {
  try { await api("/api/account/statement/optin", { cid: cur.customer.cid, email: $("email").value, on: $("optin").checked }); await load(); dlg.err("บันทึกแล้ว"); }
  catch (e) { dlg.err(e.message); }
};
try { if (window.authReady) await authReady; await load(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
