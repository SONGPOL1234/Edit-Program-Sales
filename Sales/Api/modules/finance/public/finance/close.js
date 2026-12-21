(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const ST = { CLOSED: ["ปิดแล้ว", "success"], OPEN: ["ยังเปิด", "warning"], FUTURE: ["ยังไม่ถึง", "neutral"] };
const LV = { block: ["ต้องแก้ก่อนปิด", "danger"], warn: ["คำเตือน", "warning"], ok: ["ผ่าน", "success"] };
const thisMonth = new Date().toISOString().slice(0, 7);
const dlg = ListView.dialog("dlg");
let data = null, cur = null;
const y0 = new Date().getFullYear();
const lv = ListView($("list"), {
  head: `<div><label>ปี</label><select id="year">${[0, 1, 2].map(i => `<option>${y0 - i}</option>`).join("")}</select></div>`,
  chips: { k: "st", tones: ST },
  kpis: [{ l: "ปิดแล้ว", tone: "success", f: x => x.st === "CLOSED", v: rs => rs.length, s: () => "เดือน" },
    { l: "ยังเปิด (ถึงเดือนแล้ว)", tone: "warning", f: x => x.st === "OPEN", v: rs => rs.length, s: () => "เดือน" }],
  cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "st", t: "สถานะ", type: "badge", tones: ST }, { k: "by", t: "ปิดโดย" },
    { k: "at", t: "เมื่อ", html: x => esc(x.at ? String(x.at).slice(0, 16).replace("T", " ") : "") }],
  title: "งวดบัญชีรายเดือน", unit: "เดือน", csv: false, sort: { k: "month" }, empty: "",
  onRow: x => { if (x.st !== "FUTURE") open(x); },
});
const hist = ListView($("hist"), {
  cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "action", t: "การทำ", type: "badge", tones: { CLOSE: ["ปิด", "success"], REOPEN: ["เปิด", "danger"] } },
    { k: "by", t: "โดย" }, { k: "at", t: "เมื่อ" }, { k: "reason", t: "เหตุผล", wrap: true }],
  title: "ประวัติ", unit: "ครั้ง", csvName: "Close_History", sort: { k: "at", desc: true }, empty: "ยังไม่มีประวัติ",
});
async function load() {
  data = await api("/api/account/close?year=" + $("year").value);
  data.months.forEach(m => { m.st = m.closed ? "CLOSED" : m.month > thisMonth ? "FUTURE" : "OPEN"; });
  lv.set(data.months); hist.set(data.hist);
  const open = data.months.filter(m => m.st === "OPEN").length;
  $("asof").textContent = data.year + " · ยังเปิด " + open + " เดือน";
}
async function open(m) {
  cur = m;
  $("dT").textContent = (m.closed ? "งวด " : "ตรวจก่อนปิดงวด ") + m.month;
  $("dSt").innerHTML = `<span class="badge t-${ST[m.st][1]}">${ST[m.st][0]}</span>`;
  $("chk").innerHTML = `<tr><td colspan="4">กำลังตรวจ…</td></tr>`;
  $("why").value = ""; $("force").checked = false;
  $("bClose").hidden = m.closed; $("bReopen").hidden = !m.closed || !data.canReopen;
  $("forceBox").hidden = true;
  dlg.open();
  try {
    const c = await api("/api/account/close/check?month=" + m.month);
    $("chk").innerHTML = c.items.map(i => {
      const t = i.n ? LV[i.level] : LV.ok;
      const link = i.n && i.link ? `<a href="${esc(i.link)}">เปิด</a>` : "";
      return `<tr><td><span class="badge t-${t[1]}">${t[0]}</span></td><td>${esc(i.label)}${i.detail && i.detail.length ? `<br><small>${esc(i.detail.join(" · "))}</small>` : ""}</td><td class="r">${i.n || ""}</td><td>${link}</td></tr>`;
    }).join("");
    $("forceBox").hidden = m.closed || !c.blocking || !data.canForce;
  } catch (e) { dlg.err(e.message); }
}
$("bClose").onclick = async () => {
  try { await api("/api/account/close", { month: cur.month, reason: $("why").value, force: $("force").checked }); dlg.close(); await load(); }
  catch (e) { dlg.err(e.message); }
};
$("bReopen").onclick = async () => {
  if (!confirm("เปิดงวด " + cur.month + " ให้แก้เอกสารได้อีกครั้ง?")) return;
  try { await api("/api/account/close-reopen", { month: cur.month, reason: $("why").value }); dlg.close(); await load(); }
  catch (e) { dlg.err(e.message); }
};
$("year").onchange = () => load().catch(e => alert(e.message));
try {
  if (window.authReady) await authReady;
  /* close.html?month=YYYY-MM : เปิดรายการตรวจของเดือนนั้นทันที (ลิงก์จากแดชบอร์ด) */
  const qm = new URLSearchParams(location.search).get("month");
  if (/^\d{4}-\d{2}$/.test(qm || "")) { if (![...$("year").options].some(o => o.value === qm.slice(0, 4))) $("year").insertAdjacentHTML("beforeend", `<option>${esc(qm.slice(0, 4))}</option>`); $("year").value = qm.slice(0, 4); }
  await load();
  const m = qm && data.months.find(x => x.month === qm);
  if (m) await open(m);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
