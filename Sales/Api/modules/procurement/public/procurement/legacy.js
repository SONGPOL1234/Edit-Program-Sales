/* ใบขอซื้อ / ใบสั่งซื้อของโปรแกรมเดิม : /api/procurement/legacy/pr|po (อ่านอย่างเดียว)  คลิกแถวเปิดรายการและผู้อนุมัติ */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money, fdate = ListView.date, num = ListView.num;
const iso = d => d.toISOString().slice(0, 10);
const sum = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const ST_PO = { OPEN: ["รอตั้งหนี้", "info"], BILLED: ["ตั้งหนี้แล้ว", "warning"], PAID: ["จ่ายแล้ว", "success"] };
const ST_PR = { WAIT: ["รออนุมัติ", "warning"], APPROVED: ["อนุมัติแล้ว", "info"], PO: ["ออก PO แล้ว", "success"] };
const supp = { k: "sid", t: "ผู้ขาย", type: "cust", name: "supp" };

const box = document.createElement("div");
box.className = "mback"; box.id = "legDlg";
box.innerHTML = `<div class="mbox"><div class="mhead"><h3 data-t></h3><button class="btn x" data-close>✕</button></div>
  <div class="mcont" data-body></div><div class="mfoot"><span class="err" data-err></span><span class="sp"></span><button class="btn" data-close>ปิด</button></div></div>`;
document.querySelector("main").appendChild(box);
const dlg = ListView.dialog("legDlg");
const badge = (tones, v) => { const x = tones[v] || [v, "neutral"]; return `<span class="badge t-${x[1]}">${esc(x[0])}</span>`; };
const kv = pairs => `<div class="grid">${pairs.filter(p => p[1] != null && p[1] !== "").map(([k, v]) => `<div><label>${esc(k)}</label><b>${v}</b></div>`).join("")}</div>`;
const lineTable = (ls, disc) => `<h4>รายการ ${ls.length}</h4><div class="gridwrap"><table class="grid"><thead><tr><th>#</th><th>รายการ</th><th>ยี่ห้อ</th><th class="r">จำนวน</th><th>หน่วย</th><th class="r">ราคา</th>${disc ? '<th class="r">ส่วนลด</th>' : ""}<th class="r">รวม</th><th>รหัสค่าใช้จ่าย</th></tr></thead><tbody>`
  + ls.map(l => `<tr><td>${l.item ?? ""}</td><td>${esc(l.desc || "")}</td><td>${esc(l.manuf || "")}</td><td class="r">${num(l.qty)}</td><td>${esc(l.unit || "")}</td><td class="r">${money(l.price)}</td>${disc ? `<td class="r">${money(l.discount)}</td>` : ""}<td class="r">${money(l.total)}</td><td>${esc(l.expCode || "")}</td></tr>`).join("")
  + `</tbody></table></div>`;

function showPo(r) {
  box.querySelector("[data-t]").innerHTML = `ใบสั่งซื้อ ${esc(r.no)} ${badge(ST_PO, r.status)}`;
  box.querySelector("[data-body]").innerHTML = kv([
    ["ผู้ขาย", esc([r.sid, r.supp].filter(Boolean).join(" "))], ["วันที่", esc(fdate(r.date))], ["ใบขอซื้อ", r.pr ? `<a href="#pr&q=${encodeURIComponent(r.pr)}" data-go="pr" data-q="${esc(r.pr)}">${esc(r.pr)}</a>` : ""],
    ["QN", esc(r.qn || "")], ["เงื่อนไขชำระ", esc(r.payTerm || "")], ["อนุมัติโดย", esc([r.approvedBy, fdate(r.approvedAt)].filter(Boolean).join(" · "))],
    ["ก่อน VAT", money(r.total - r.discount)], ["VAT" + (r.vatPct != null ? " " + r.vatPct + "%" : ""), money(r.vat)], ["รวม", money(r.grand)],
    ["ตั้งหนี้", r.ap ? esc(r.ap + " · " + fdate(r.apDate) + " · " + money(r.apGrand)) : "ยังไม่มี"], ["ใบสำคัญจ่าย", r.pm ? esc(r.pm + " · " + fdate(r.paidDate)) : ""],
  ]) + lineTable(r.lines, false);
  dlg.open();
}
function showPr(r) {
  box.querySelector("[data-t]").innerHTML = `ใบขอซื้อ ${esc(r.no)} ${badge(ST_PR, r.status)}`;
  box.querySelector("[data-body]").innerHTML = kv([
    ["วันที่", esc(fdate(r.date))], ["ผู้ขาย", esc([r.sid, r.supp].filter(Boolean).join(" "))], ["ประเภท", esc(r.kind || "")],
    ["ผู้ขอ", esc([r.by, r.dept].filter(Boolean).join(" · "))], ["ถึง", esc(r.to || "")], ["รหัสค่าใช้จ่าย", esc([r.expCode, r.expName].filter(Boolean).join(" "))],
    ["QN", esc(r.qn || "")], ["ใบสั่งซื้อ", r.po ? `<a href="#po" data-go="po" data-q="${esc(r.po)}">${esc(r.po)}</a>` : ""], ["รวม", money(r.grand)],
  ]) + `<h4>ผู้อนุมัติ</h4><div class="gridwrap"><table class="grid"><thead><tr><th>ขั้น</th><th>ผล</th><th>ผู้อนุมัติ</th><th>วันที่</th></tr></thead><tbody>`
    + r.steps.map(s => `<tr><td>${esc(s.name)}</td><td>${s.ok ? badge({ Y: ["อนุมัติ", "success"] }, "Y") : badge({ N: ["รอ", "warning"] }, "N")}</td><td>${esc(s.by || "")}</td><td>${esc(fdate(s.at))}</td></tr>`).join("")
    + `</tbody></table></div>` + lineTable(r.lines, true);
  dlg.open();
}

const views = {
  po: ListView($("poList"), {
    search: { ph: "กรองในรายการที่โหลด", keys: ["no", "pr", "sid", "supp", "qn", "ap", "pm"] },
    chips: { k: "status", label: "สถานะ", tones: ST_PO },
    kpis: [
      { l: "ยอดสั่งซื้อ", tone: "brand", v: sum("grand"), money: true, s: rs => rs.length + " ใบ" },
      { l: "รอตั้งหนี้", tone: "info", f: x => x.status === "OPEN", v: sum("grand"), money: true },
      { l: "ตั้งหนี้แล้วยังไม่จ่าย", tone: "warning", f: x => x.status === "BILLED", v: sum("grand"), money: true },
      { l: "จ่ายแล้ว", tone: "success", f: x => x.status === "PAID", v: sum("grand"), money: true },
    ],
    cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, supp, { k: "pr", t: "PR" },
      { t: "รายการ", html: r => esc(r.lines.map(l => l.desc).join(", ")), csv: r => r.lines.map(l => l.desc).join(", "), wrap: true },
      { k: "total", t: "ก่อน VAT", type: "money" }, { k: "vat", t: "VAT", type: "money" }, { k: "grand", t: "รวม", type: "money" },
      { k: "payTerm", t: "ชำระ" }, { k: "status", t: "สถานะ", type: "badge", tones: ST_PO }, { k: "ap", t: "AP" }, { k: "pm", t: "PM" }],
    title: "ใบสั่งซื้อ", unit: "ใบ", sum: "grand", csv: "ใบสั่งซื้อโปรแกรมเดิม", sort: { k: "date", desc: true }, onRow: showPo,
    empty: "ไม่มีใบสั่งซื้อในช่วงนี้",
  }),
  pr: ListView($("prList"), {
    search: { ph: "กรองในรายการที่โหลด", keys: ["no", "po", "sid", "supp", "by", "dept", "qn"] },
    chips: { k: "status", label: "สถานะ", tones: ST_PR },
    selects: [{ k: "kind", label: "ประเภท", all: "ทั้งหมด" }],
    kpis: [
      { l: "ยอดขอซื้อ", tone: "brand", v: sum("grand"), money: true, s: rs => rs.length + " ใบ" },
      { l: "รออนุมัติ", tone: "warning", f: x => x.status === "WAIT", v: sum("grand"), money: true },
      { l: "อนุมัติแล้วยังไม่ออก PO", tone: "info", f: x => x.status === "APPROVED", v: sum("grand"), money: true },
      { l: "ออก PO แล้ว", tone: "success", f: x => x.status === "PO", v: sum("grand"), money: true },
    ],
    cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, { k: "kind", t: "ประเภท" }, { k: "by", t: "ผู้ขอ" }, { k: "dept", t: "แผนก" }, supp,
      { t: "รายการ", html: r => esc(r.lines.map(l => l.desc).join(", ")), csv: r => r.lines.map(l => l.desc).join(", "), wrap: true },
      { k: "grand", t: "รวม", type: "money" },
      { t: "อนุมัติ", html: r => esc(r.steps.filter(s => s.ok).length + " / " + r.steps.length), csv: r => r.steps.filter(s => s.ok).length + "/" + r.steps.length },
      { k: "status", t: "สถานะ", type: "badge", tones: ST_PR }, { k: "po", t: "PO" }],
    title: "ใบขอซื้อ", unit: "ใบ", sum: "grand", csv: "ใบขอซื้อโปรแกรมเดิม", sort: { k: "date", desc: true }, onRow: showPr,
    empty: "ไม่มีใบขอซื้อในช่วงนี้",
  }),
};

async function load(k, q) {
  const p = new URLSearchParams({ from: $(k + "From").value, to: $(k + "To").value });
  if (q != null) $(k + "Q").value = q;
  if ($(k + "Q").value.trim()) p.set("q", $(k + "Q").value.trim());
  try {
    const r = await fetch(`/api/procurement/legacy/${k}?` + p);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.status);
    views[k].set(j.rows);
  } catch (e) { views[k].set([]); $(k + "List").querySelector('[data-lv="count"]').textContent = "โหลดไม่ได้: " + e.message; }
}
for (const k of ["po", "pr"]) {
  $(k + "From").value = iso(new Date(Date.now() - 365 * 864e5)); $(k + "To").value = iso(new Date());
  $(k + "Load").onclick = () => load(k);
  $(k + "Q").addEventListener("keydown", e => { if (e.key === "Enter") load(k); });
}
/* ลิงก์ PR ↔ PO ในหน้าต่างรายละเอียด : สลับแท็บแล้วค้นเลขนั้น */
box.addEventListener("click", e => {
  const a = e.target.closest("[data-go]"); if (!a) return;
  e.preventDefault(); dlg.close(); tabs.show(a.dataset.go); history.replaceState(null, "", "#" + a.dataset.go); load(a.dataset.go, a.dataset.q);
});
const tabs = ListView.tabs("tabs");
if (window.authReady) await authReady;
await Promise.all([load("po"), load("pr")]);
})();
