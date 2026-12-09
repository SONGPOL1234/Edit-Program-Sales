(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let rows = [], sales1 = [], sales2 = [];
const [g1, g2] = await Promise.all([fetch("/api/crm/sales?group=G1"), fetch("/api/crm/sales?group=G2")]);
if (g1.ok) sales1 = (await g1.json()).rows || [];
if (g2.ok) sales2 = (await g2.json()).rows || [];
const ST = { PROSPECT: "เป้าหมาย", ACTIVE: "ใช้งาน", DORMANT: "เงียบ", LOST: "เสียลูกค้า", CLOSED: "ปิด" };
const REPAIR = { NONE: ["ยังไม่รับเครื่อง", "neutral"], RECV: ["รับเครื่อง", "info"], CHECK: ["ตรวจเช็ค", "info"], QUOTE: ["รอลูกค้าอนุมัติ", "amber"], FIX: ["กำลังซ่อม", "indigo"],
  PART: ["รออะไหล่", "warning"], DONE: ["ซ่อมเสร็จ", "teal"], BACK: ["ส่งคืน", "success"], BILL: ["วางบิล", "violet"], CANCEL: ["แพ้งาน / ยกเลิก", "neutral"] };
const repairBadge = x => { const [l, tone] = REPAIR[x.stage] || [x.stage, "neutral"]; return `<span class="badge t-${tone}">${esc(l)}</span>` + (x.open && x.late ? ` <span class="badge t-danger">ค้างเกินเกณฑ์</span>` : ""); };
const REASON = [["COMPETITOR", "ย้ายไปใช้บริการเจ้าอื่น"], ["PRICE", "ราคาสูง"], ["IN_HOUSE", "ทำเอง"], ["NOJOB", "ไม่มีงาน"], ["OTHER", "อื่น ๆ"]];
const r = await fetch("/api/crm/customers");
const d = await r.json();
if (!r.ok) { $("asof").textContent = d.error || "โหลดไม่ได้"; return; }
rows = d.rows;
$("asof").textContent = rows.length.toLocaleString() + " ราย" + (d.seeAll === false ? " · เฉพาะลูกค้าที่คุณดูแลหรือเคยออกใบ" : "");
const SEG = { "มีงานเปิด": ["มีงานเปิด", "info"], "ใช้งาน": ["ใช้งาน", "success"], "ต้องดูแล": ["ต้องดูแล", "danger"], "ยังเงียบ": ["ยังเงียบ", "neutral"] };
const sumOf = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const dlg = ListView.dialog("dlg");
const lv = ListView($("list"), {
  search: { ph: "รหัส ชื่อ เบอร์ลูกค้า", keys: ["cid", "name", "phone"] },
  selects: [{ k: "saleG2", label: "ผู้ดูแลกลุ่ม 2", all: "ทุกคน" }, { k: "type", label: "ประเภท", all: "ทุกประเภท" }],
  chips: { k: "segment", label: "สุขภาพ", tones: SEG },
  quick: [{ t: "มีหนี้เกินกำหนด", f: x => x.overAr > 0 }, { t: "เครื่องเลยกำหนด", f: x => x.late > 0 }, { t: "หนี้เกินวงเงิน", f: x => x.limit != null && x.openAr > x.limit }, { t: "ยังไม่มีผู้ดูแลกลุ่ม 2", f: x => !x.saleG2 }],
  kpis: [
    { l: "ลูกค้าทั้งหมด", tone: "brand", s: rs => "มีงานเปิด " + rs.filter(x => x.quotes > 0).length + " ราย" },
    { l: "มูลค่าใบที่เปิด", tone: "info", f: x => x.openAmt > 0, v: sumOf("openAmt"), money: true, s: rs => rs.length + " ราย" },
    { l: "หนี้คงค้าง", tone: "warning", f: x => x.openAr > 0, v: sumOf("openAr"), money: true, s: rs => rs.length + " ราย" },
    { l: "หนี้เกินกำหนด", tone: "danger", f: x => x.overAr > 0, v: sumOf("overAr"), money: true, s: rs => rs.length + " ราย" },
    { l: "มีเครื่องเลยกำหนด", tone: "amber", f: x => x.late > 0, v: sumOf("late"), s: rs => rs.length + " ราย" },
    { l: "ต้องดูแล (คะแนนต่ำกว่า 60)", tone: "violet", f: x => x.segment === "ต้องดูแล" },
  ],
  cols: [
    { k: "cid", t: "รหัส", type: "cust" }, { k: "name", t: "ชื่อลูกค้า", wrap: true, html: x => `${esc(x.name)}<span class="age">${esc(x.phone || "")}</span>` },
    { k: "segment", t: "สุขภาพ", type: "badge", tones: SEG }, { k: "score", t: "คะแนน", type: "num" },
    { k: "saleG2", t: "ผู้ดูแลกลุ่ม 2" }, { k: "quotes", t: "ใบเสนอราคา", type: "num" }, { k: "openAmt", t: "มูลค่าที่เปิด", type: "money" },
    { k: "openAr", t: "หนี้ค้าง", type: "money" }, { k: "overAr", t: "เกินกำหนด", type: "money", html: x => x.overAr ? `<b style="color:var(--danger)">${money(x.overAr)}</b>` : "" },
    { k: "limit", t: "วงเงิน", type: "money" }, { k: "late", t: "เครื่องเลยกำหนด", type: "num", html: x => x.late ? `<span class="badge t-danger">${x.late}</span>` : "" },
  ],
  title: "ลูกค้า", unit: "ราย", sum: "openAmt", sumText: "มูลค่าที่เปิด", csvName: "Customers_360", sort: { k: "name" },
  actions: [{ t: "+ ลูกค้าใหม่", cls: "primary", on: () => { location.href = "master.html#new"; } }],
  onRow: x => open(x.cid),
  rows,
});
const draw = () => lv.refresh();
async function open(cid) {
  const res = await fetch("/api/crm/customer?cid=" + encodeURIComponent(cid));
  const j = await res.json();
  if (!res.ok) { alert(j.error || "โหลดไม่ได้"); return; }
  const c = j.customer;
  $("dTitle").innerHTML = `<span class="cid">${esc(c.cid)}</span> ${esc(c.name)}`;
  /* บันทึกการติดต่อ (โทร เยี่ยม อีเมล …) : บันทึกแล้วไทม์ไลน์โหลดใหม่ */
  $("dAct").onclick = () => window.ActivityLog.open(c.cid, { onSaved: () => timeline(c.cid) });
  if (!$("dlg").classList.contains("show")) dlg.open();
  const qb = v => ListView.qst(v);
  const tbl = (head, rowsHtml, empty) => `<div class="subwrap"><table class="sub"><thead><tr>${head.map(h => `<th${h[0] === ">" ? ' class="r"' : ""}>${esc(h.replace(/^>/, ""))}</th>`).join("")}</tr></thead><tbody>${rowsHtml || `<tr><td colspan="${head.length}" class="note">${esc(empty || "ไม่มี")}</td></tr>`}</tbody></table></div>`;
  const openQ = j.quotes.filter(x => ["DRAFT", "WAIT_PO", "PARTIAL_PO"].includes(x.st));
  const unpaid = j.invoices.filter(x => x.paid !== x.items);
  const prev = j.prevInvoices || [], link = (no, nm) => `<a href="#cid=${encodeURIComponent(no)}"><span class="cid">${esc(no)}</span></a> ${esc(nm)}`;
  const succ = (j.succession || []).map(s => s.dir === "OUT"
    ? `<b>เปลี่ยนเป็นนิติบุคคลใหม่</b> ${link(s.into, s.intoName)} มีผล ${esc(ListView.date(s.eff))} · ออกใบใหม่ที่รหัสใหม่`
    : `<b>รับช่วงจาก</b> ${link(s.from, s.fromName)} มีผล ${esc(ListView.date(s.eff))} · ${s.debt === "KEEP" ? "หนี้ค้างคงไว้ที่รหัสเดิม นับรวมวงเงินรหัสนี้" : "หนี้ค้างโอนมาที่รหัสนี้"}`).join("<br>");
  const TABS = [["sum", "ภาพรวม"], ["qn", `ใบเสนอราคา (${j.quotes.length})`], ["inv", `ใบแจ้งหนี้ (${j.invoices.length})`], ["buy", `สินค้า / อบรม / ซ่อม${(j.repairs || []).some(x => x.repeatOf) ? " ⚠" : ""}`],
    ["ins", `เครื่องเลยกำหนด (${(j.instruments || []).length})`], ["tl", "ไทม์ไลน์"], ["reg", "ทะเบียน"]];
  $("detail").innerHTML = `
    ${succ ? `<div class="hint">${succ}</div>` : ""}
    <div id="dk"></div>
    <p class="note" style="margin-top:0">${esc(c.phone || "")} ${esc(c.email || "")} ${c.days != null ? "· เทอม " + c.days + " วัน" : ""} ${c.limit != null ? "· วงเงิน " + money(c.limit) : ""}
      · กลุ่ม 1 <b>${esc(c.saleG1 || "ยังไม่กำหนด")}</b> · กลุ่ม 2 <b>${esc(c.saleG2 || "ยังไม่กำหนด")}</b> · สถานะ <b>${esc(ST[c.status] || c.status || "ยังไม่ทราบ")}</b>
      · <a href="../pipeline/#cid=${encodeURIComponent(cid)}">โอกาสขาย</a></p>
    <div class="mtabs" id="dTabs">${TABS.map(([k, t], i) => `<button data-t="${k}" class="${i ? "" : "on"}">${esc(t)}</button>`).join("")}</div>
    <section data-p="sum">
      <div class="split"><div>
        <h3>ผู้ติดต่อ</h3>${tbl(["ชื่อ", "โทร"], j.contacts.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.phone || "")}</td></tr>`).join(""))}
        <h3>นายหน้า <a class="btn sm" href="agents.html">จัดการ</a></h3>${tbl(["นายหน้า", "แจ้งถึง"], (j.agents || []).map(x => `<tr><td><span class="cid">${esc(x.no)}</span> ${esc(x.name)}</td><td>${x.via === "BOTH" ? "ทั้งคู่" : x.via === "AGENT" ? "นายหน้า" : "ผู้ใช้"}</td></tr>`).join(""), "ไม่มี แจ้งผู้ใช้โดยตรง")}
        <h3>คำขอที่ติ๊กไว้ <a class="btn sm" href="requests.html?cid=${encodeURIComponent(cid)}">แก้</a></h3>${tbl(["คำขอ", "หมายเหตุ"], (j.requests || []).map(x => `<tr><td>${esc(x.label)}</td><td>${esc(x.note || "")}</td></tr>`).join(""))}
      </div><div>
        <h3>ผู้ดูแล</h3>${ownerBox(c)}
        <h3>สถานะลูกค้า</h3>${statusBox(c)}
        <h3>ความพึงพอใจล่าสุด</h3><p>${j.csat ? `${esc(window.fmtDate(j.csat.date))} · <b>${j.csat.score}/5</b> ${esc(j.csat.comment)}` : `<span class="note">ยังไม่มี</span>`}</p>
        <h3>ข้อร้องเรียนที่ยังเปิด</h3>${tbl(["หมวด", "สถานะ", "เรื่อง"], (j.complaints || []).map(x => `<tr><td>${esc(x.category)}</td><td><span class="badge t-warning">${esc(x.status)}</span></td><td>${esc(x.text)}</td></tr>`).join(""))}
      </div></div>
    </section>
    <section data-p="qn" hidden>${tbl(["QN", "ประเภท", "สถานะ", ">มูลค่า", "ผู้แนะนำ"], j.quotes.map(x => `<tr><td><a href="../quotation/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a></td><td>${esc(x.type)}</td><td>${qb(x.st)}</td><td class="r">${money(x.amount)}</td><td>${esc(x.refer || "")}</td></tr>`).join(""))}</section>
    <section data-p="inv" hidden>${tbl(["ใบแจ้งหนี้", ">ยอด", "สถานะ"], j.invoices.map(x => `<tr><td><a href="../account/#inv=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a></td><td class="r">${money(x.amount)}</td><td>${x.paid === x.items ? `<span class="badge t-success">รับแล้ว</span>` : `<span class="badge t-warning">ค้างชำระ</span>`}</td></tr>`).join(""))}
      ${prev.length ? `<h3>หนี้ค้างของนิติบุคคลเดิม</h3>${tbl(["ใบแจ้งหนี้", "รหัสเดิม", "วันที่", ">ยอด", "สถานะ"], prev.map(x => `<tr><td><a href="../account/#inv=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a></td><td>${link(x.cid, x.name)}</td><td>${esc(ListView.date(x.date))}</td><td class="r">${money(x.amount)}</td><td>${x.transferred ? `<span class="badge t-info">โอนมาแล้ว</span>` : `<span class="badge t-neutral">คงไว้ที่รหัสเดิม</span>`}${x.over ? ` <span class="badge t-danger">เกินกำหนด</span>` : ""}</td></tr>`).join(""))}` : ""}</section>
    <section data-p="buy" hidden><h3>สินค้าที่ซื้อ</h3>${tbl(["SKU", "สินค้า", ">ยอด"], (j.products || []).map(x => `<tr><td><b>${esc(x.sku)}</b></td><td>${esc(x.name)}</td><td class="r">${money(x.amount)}</td></tr>`).join(""))}
      <h3>อบรม <a class="btn sm" href="../training/?cid=${encodeURIComponent(cid)}#hist">ประวัติเต็ม</a></h3>${tbl(["ชื่อ", "หลักสูตร", "ใบประกาศ", "สถานะ"], (j.training || []).map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.course)}</td><td>${esc(x.cert || "")}</td><td>${x.certStatus === "VALID" ? `<span class="badge t-success">ใช้ได้</span>` : x.certStatus === "SOON" ? `<span class="badge t-warning">ใกล้หมด</span>` : x.certStatus === "EXPIRED" ? `<span class="badge t-danger">หมดอายุ</span>` : `<span class="badge t-neutral">${esc(x.certStatus === "ABSENT" ? "ขาด" : x.certStatus === "FAIL" ? "ไม่ผ่าน" : "ยังไม่ได้รับ")}</span>`}</td></tr>`).join(""))}
      <h3>งานซ่อม <a class="btn sm" href="../repair/?cid=${encodeURIComponent(cid)}#req">เปิดหน้างานซ่อม</a></h3>${tbl(["QN", "เครื่อง", "สถานะงาน", "รับ / ส่งคืน", ">วัน"], (j.repairs || []).map(x => `<tr><td><a href="../quotation/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a></td><td>${esc([x.model, x.serial && "S/N " + x.serial, x.calid].filter(Boolean).join(" · ") || x.subject || "")}${x.repeatOf ? ` <span class="badge t-danger">ซ่อมซ้ำในประกัน (${esc(x.repeatOf)})</span>` : ""}</td><td>${repairBadge(x)}</td><td>${esc(ListView.date(x.received) || "-")} → ${esc(ListView.date(x.back) || "-")}</td><td class="r">${x.tat == null ? "" : x.tat}</td></tr>`).join(""))}</section>
    <section data-p="ins" hidden>${tbl(["Cal. ID", "ครบกำหนด", "เครื่องมือ"], (j.instruments || []).map(x => `<tr><td><b>${esc(x.calid)}</b></td><td><span class="badge t-danger">${esc(x.due || "")}</span></td><td>${esc(x.desc || "")}</td></tr>`).join(""))}</section>
    <section data-p="tl" hidden><div class="toolbar"><label style="margin:0">เรื่อง</label><select id="tlKind" style="width:auto"><option value="">ทุกเรื่อง</option>${Object.entries(TL).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div><div id="tl" class="note">กำลังโหลด…</div></section>
    <section data-p="reg" hidden><iframe id="regFrame" title="ทะเบียนลูกค้า" style="width:100%;height:70vh;border:0;background:var(--card)"></iframe></section>`;
  ListView.kpis($("dk"), [
    { l: "สุขภาพ", v: c.score == null ? "-" : c.score, s: c.segment || "", tone: c.score != null && c.score < 60 ? "danger" : "success" },
    { l: "ใบที่เปิดอยู่", v: openQ.reduce((a, x) => a + (+x.amount || 0), 0), money: true, s: openQ.length + " ใบ", tone: "info" },
    { l: "หนี้คงค้าง", v: +c.openAr || 0, money: true, s: unpaid.length + " ใบแจ้งหนี้", tone: "warning" },
    { l: "หนี้เกินกำหนด", v: +c.overAr || 0, money: true, tone: "danger" },
    ...(c.prevAr ? [{ l: "หนี้รหัสเดิม (คงไว้)", v: c.prevAr, money: true, s: "นับรวมวงเงิน", tone: "warning" }] : []),
    { l: "เครื่องเลยกำหนด", v: c.late || 0, s: "เครื่อง", tone: "amber" },
  ]);
  $("dTabs").onclick = e => {
    const b = e.target.closest("button[data-t]"); if (!b) return;
    $("dTabs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    $("detail").querySelectorAll("section[data-p]").forEach(x => { x.hidden = x.dataset.p !== b.dataset.t; });
    if (b.dataset.t === "reg") {
      const f = $("regFrame");
      const src = "master.html?embed=1#cid=" + encodeURIComponent(cid);
      if (f.dataset.cid !== cid) { f.dataset.cid = cid; f.src = src; }
    }
  };
  timeline(cid);
  $("tlKind").onchange = () => timeline(cid);
  const b = $("bG2");
  if (b) b.onclick = async () => {
    const res = await fetch("/api/crm/group-sale", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cid, saleId: +$("g2").value }) });
    const body = await res.json();
    if (!res.ok) { alert(body.error || "บันทึกไม่ได้"); return; }
    const row = rows.find(x => x.cid === cid);
    if (row) row.saleG2 = sales2.find(s => s.id === +$("g2").value)?.name || row.saleG2;
    draw();
    open(cid);
  };
  const m = $("bMove");
  if (m) m.onclick = async () => {
    const saleId = +$("g2to").value;
    const res = await fetch("/api/crm/transfer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cid, saleId, note: $("g2note").value }) });
    const body = await res.json();
    if (!res.ok) { alert(body.error || "โอนไม่ได้"); return; }
    const row = rows.find(x => x.cid === cid);
    if (row) row.saleG2 = sales2.find(s => s.id === saleId)?.name || row.saleG2;
    draw();
    open(cid);
  };
  const m1 = $("bMove1");
  if (m1) m1.onclick = () => move(cid, "G1", +$("g1to").value, $("g1note").value, "saleG1");
  const st = $("bSt");
  if (st) st.onclick = async () => {
    const status = $("st").value;
    if (status === "ACTIVE" && !confirm("ระบบจะคำนวณสถานะลูกค้าทั้งทะเบียนตามงานล่าสุด")) return;
    const res = await fetch("/api/crm/customer-status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cid, status, reason: $("stReason").value, note: "ตั้งจากหน้ารายละเอียดลูกค้า" }) });
    const body = await res.json();
    if (!res.ok) { alert(body.error || "บันทึกสถานะไม่ได้"); return; }
    open(cid);
  };
}
/* ไทม์ไลน์ : ทุกเหตุการณ์ของลูกค้าจาก /api/crm/timeline (ใหม่ไปเก่า) */
const TL = { ACTIVITY: "บันทึกการติดต่อ", FOLLOWUP: "ติดตามใบเสนอราคา", QUOTE: "สถานะใบ", REVIEW: "ทบทวนสัญญา", APPROVAL: "อนุมัติ", DISCREPANCY: "ไม่ตรงกับสัญญา",
  RECALL: "Recall", CERT: "ส่งใบรับรอง", CSAT: "ความพึงพอใจ", COMPLAINT: "ข้อร้องเรียน", DEAL: "โอกาสขาย", COLLECT: "ทวงหนี้", PROFILE: "ชื่อ / ที่อยู่ / นิติบุคคล" };
async function timeline(cid) {
  const box = $("tl");
  if (!box) return;
  const kind = $("tlKind") ? $("tlKind").value : "";
  const res = await fetch(`/api/crm/timeline?cid=${encodeURIComponent(cid)}&top=100${kind ? "&kind=" + kind : ""}`);
  const j = await res.json().catch(() => ({}));
  if (!$("tl") || $("tl") !== box) return;
  if (!res.ok) { box.textContent = j.error || "โหลดไม่ได้"; return; }
  const ref = x => /^QN/i.test(x.ref) ? `<a href="../quotation/#qn=${encodeURIComponent(x.ref)}">${esc(x.ref)}</a>` : esc(x.ref);
  box.classList.remove("note");
  box.innerHTML = j.rows.length ? `<table class="sub"><thead><tr><th>เมื่อ</th><th>เรื่อง</th><th>อ้างอิง</th><th>รายละเอียด</th><th>โดย</th></tr></thead><tbody>
    ${j.rows.map(x => `<tr><td style="white-space:nowrap">${esc(window.fmtDate(x.at))}</td><td>${esc(x.title)}</td>
      <td>${ref(x)}</td><td>${esc(x.detail)}</td><td>${esc(x.by)}</td></tr>`).join("")}</tbody></table>
    ${j.rows.length >= 100 ? `<p class="note">แสดง 100 เรื่องล่าสุด</p>` : ""}` : `<p class="note">ยังไม่มีเหตุการณ์</p>`;
}
async function move(cid, group, saleId, note, field) {
  const res = await fetch("/api/crm/transfer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cid, saleId, note, group }) });
  const body = await res.json();
  if (!res.ok) { alert(body.error || "โอนไม่ได้"); return; }
  const people = group === "G1" ? sales1 : sales2;
  const row = rows.find(x => x.cid === cid);
  if (row && field === "saleG2") row.saleG2 = people.find(s => s.id === saleId)?.name || row.saleG2;
  draw();
  open(cid);
}
function ownerBox(c) {
  const g2 = !c.saleG2
    ? (sales2.length
      ? `<div class="grid" style="grid-template-columns:1fr auto;align-items:end"><div><label>กำหนดผู้ดูแลกลุ่ม 2 ครั้งแรก</label><select id="g2">${sales2.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div><div><button class="btn primary" id="bG2">บันทึก</button></div></div>`
      : `<p class="note">ทะเบียนกลุ่ม 2 ยังไม่มีรหัส Sale จึงกำหนดผู้ดูแลจากหน้านี้ไม่ได้</p>`)
    : moveFields("กลุ่ม 2", "g2to", "g2note", "bMove", sales2.filter(s => s.id !== c.saleG2Id));
  const g1 = c.saleG1
    ? moveFields("กลุ่ม 1", "g1to", "g1note", "bMove1", sales1.filter(s => s.id !== c.saleG1Id))
    : `<p class="note">กลุ่ม 1 ยังไม่มีผู้ดูแลในทะเบียน Sale</p>`;
  return g1 + g2;
}
function moveFields(label, sel, note, btn, people) {
  if (!people.length) return `<p class="note">${label} มีผู้ดูแลคนเดียว จึงยังโอนไม่ได้</p>`;
  const hint = label === "กลุ่ม 1" ? "การโอนกลุ่ม 1 ย้ายเป้า KPI ของเดือนที่เหลือ งาน recall ที่ยังเปิด และแผนกที่คนเดิมดูแล" : "การโอนกลุ่ม 2 ย้ายเป้า KPI ของเดือนที่เหลือ";
  return `<div class="grid" style="grid-template-columns:1fr 1fr auto;align-items:end"><div><label>โอนผู้ดูแล${label}</label><select id="${sel}">${people.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div><div><label>หมายเหตุ</label><input id="${note}"></div><div><button class="btn primary" id="${btn}">โอน</button></div></div><p class="note">${hint}</p>`;
}
function statusBox() {
  return `<div class="grid" style="grid-template-columns:1fr 1fr auto;align-items:end"><div><label>สถานะลูกค้า</label><select id="st"><option value="LOST">เสียลูกค้า</option><option value="PROSPECT">ลูกค้าเป้าหมาย</option><option value="ACTIVE">ให้ระบบคำนวณใหม่</option></select></div><div><label>เหตุผลเมื่อเสียลูกค้า</label><select id="stReason"><option value="">เลือกเหตุผล</option>${REASON.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></div><div><button class="btn" id="bSt">บันทึกสถานะ</button></div></div>`;
}
const fromHash = () => { const cid = new URLSearchParams(location.hash.slice(1)).get("cid"); if (cid) open(cid); };
window.addEventListener("hashchange", fromHash);
fromHash();
})();
