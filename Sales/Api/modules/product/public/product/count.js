/* นับสต็อกเป็นรอบ (GET/POST /api/product/count*) : เจ้าหน้าที่เปิดรอบและกรอกยอด ผู้จัดการคนอื่นลงยอด */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const { esc, money, num } = ListView;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const ST = { OPEN: ["กำลังนับ", "info"], POSTED: ["ลงยอดแล้ว", "success"], CANCELLED: ["ยกเลิก", "neutral"] };
const dOpen = ListView.dialog("dOpen");
const dCount = ListView.dialog("dCount");
let me = { roles: [] }, cur = null, edits = new Map();
const isMgr = () => me.roles.some(r => ["SALES_MGR", "GM", "MD", "ADMIN"].includes(r));
const isDesk = () => isMgr() || me.roles.includes("STAFF");

const lv = ListView($("list"), {
  search: { ph: "เลขรอบ หมวด หมายเหตุ ผู้เปิด…", keys: ["CountNo", "CategoryName", "Note", "CreatedBy", "PostedBy"] },
  chips: { k: "Status", label: "สถานะ", tones: ST },
  kpis: [
    { l: "กำลังนับ", tone: "info", f: x => x.Status === "OPEN", v: rs => rs.length, s: rs => rs.reduce((a, x) => a + x.Lines - x.Counted, 0) + " บรรทัดยังไม่นับ" },
    { l: "ขาด (ลงยอดแล้ว)", tone: "danger", f: x => x.Status === "POSTED", v: rs => rs.reduce((a, x) => a + x.DiffMinus, 0), money: true, s: rs => rs.length + " รอบ" },
    { l: "เกิน (ลงยอดแล้ว)", tone: "success", f: x => x.Status === "POSTED", v: rs => rs.reduce((a, x) => a + x.DiffPlus, 0), money: true, s: () => "มูลค่าตามต้นทุนเฉลี่ย" },
  ],
  cols: [
    { k: "CountNo", t: "รอบ", type: "key" }, { k: "CategoryName", t: "หมวด" }, { k: "Status", t: "สถานะ", type: "badge", tones: ST },
    { k: "Counted", t: "นับแล้ว", html: x => `${x.Counted} / ${x.Lines}` }, { k: "DiffLines", t: "บรรทัดต่าง", type: "num" },
    { k: "DiffMinus", t: "ขาด", type: "money" }, { k: "DiffPlus", t: "เกิน", type: "money" }, { k: "BookValue", t: "มูลค่าในบัญชี", type: "money" },
    { k: "CreatedAt", t: "เปิดเมื่อ" }, { k: "CreatedBy", t: "ผู้เปิด" }, { k: "PostedAt", t: "ปิดเมื่อ" }, { k: "PostedBy", t: "ผู้ลงยอด" },
    { k: "Note", t: "หมายเหตุ", html: x => esc([x.Note, x.CancelReason].filter(Boolean).join(" · ")) },
  ],
  title: "รอบนับสต็อก", unit: "รอบ", csvName: "Stock_Count", empty: "ยังไม่มีรอบนับ", sort: { k: "CountNo", desc: true },
  onRow: x => open(x.CountId), actions: [{ t: "+ เปิดรอบนับ", cls: "primary", id: "aNew", on: () => dOpen.open() }],
});
if ($("aNew")) $("aNew").hidden = true;

async function load() {
  const d = await api("/api/product/counts");
  lv.set(d.rows);
  const o = d.rows.filter(x => x.Status === "OPEN");
  $("asof").textContent = o.length ? "กำลังนับ " + o.map(x => x.CountNo).join(", ") : "ไม่มีรอบที่เปิดอยู่";
}

$("oSave").onclick = async () => {
  try {
    const r = await api("/api/product/count/open", { categoryId: $("oCat").value || null, note: $("oNote").value });
    dOpen.close(); $("oNote").value = "";
    await load(); open(r.id);
  } catch (e) { dOpen.err(e.message); }
};

/* ---------- รอบนับ ---------- */
async function open(id) {
  const d = await api("/api/product/count?id=" + id);
  cur = d; edits = new Map();
  const c = d.count, live = c.Status === "OPEN";
  $("cT").textContent = `${c.CountNo} · ${c.CategoryName} · ${ST[c.Status][0]}`;
  paint();
  $("cSave").hidden = !(live && isDesk());
  $("cCancel").hidden = !(live && isDesk());
  $("cPost").hidden = !(live && isMgr());
  $("cCanBox").hidden = true; $("cReason").value = "";
  if (!dCount.el.classList.contains("show")) dCount.open(); else dCount.err("");
}
function lineOf(pid) { return cur.lines.find(x => x.ProductId === pid); }
function paint() {
  const c = cur.count, live = c.Status === "OPEN" && isDesk();
  const lines = cur.lines;
  const counted = lines.filter(x => (edits.has(x.ProductId) ? edits.get(x.ProductId).qty : x.CountedQty) != null).length;
  ListView.kpis($("cKpi"), [
    { l: "นับแล้ว", tone: "info", v: counted, s: "จาก " + lines.length + " บรรทัด" },
    { l: "บรรทัดต่าง", tone: "warning", v: c.DiffLines, s: "ตามที่บันทึกแล้ว" },
    { l: "ขาด", tone: "danger", v: c.DiffMinus, money: true, s: "มูลค่าตามต้นทุนเฉลี่ย" },
    { l: "เกิน", tone: "success", v: c.DiffPlus, money: true, s: "มูลค่าในบัญชี " + money(c.BookValue) },
  ]);
  const q = $("cQ").value.trim().toLowerCase(), only = $("cOnly").value;
  const show = lines.filter(x => (!q || [x.Sku, x.ProductName, x.Brand, x.Model].join(" ").toLowerCase().includes(q))
    && (only !== "todo" || x.CountedQty == null) && (only !== "diff" || (x.Diff != null && x.Diff !== 0)));
  $("cLines").innerHTML = show.slice(0, 1500).map(x => {
    const e = edits.get(x.ProductId) || {};
    const qty = "qty" in e ? e.qty : x.CountedQty;
    const diff = qty == null ? null : qty - x.BookQty;
    const tone = diff == null || diff === 0 ? "" : diff < 0 ? "danger" : "success";
    return `<tr data-p="${x.ProductId}"><td><b>${esc(x.Sku)}</b></td><td>${esc(x.ProductName)} <span class="lmeta">${esc([x.Brand, x.Model].filter(Boolean).join(" "))}</span></td>
      <td>${esc(x.Unit || "")}</td><td class="r">${num(x.BookQty)}</td>
      <td class="r">${live ? `<input type="number" min="0" step="0.01" data-k="qty" value="${qty == null ? "" : qty}" aria-label="นับได้ ${esc(x.Sku)}">` : num(qty)}</td>
      <td class="r">${diff == null ? "" : tone ? `<span class="badge t-${tone}">${num(diff)}</span>` : "0"}</td>
      <td class="r">${diff == null ? "" : money(diff * (x.UnitCost || 0))}</td>
      <td class="r">${x.MovedSince ? num(x.MovedSince) : ""}</td>
      <td>${live ? `<input class="n" data-k="note" maxlength="300" value="${esc("note" in e ? e.note : x.Note || "")}">` : esc(x.Note || "")}</td>
      <td class="lmeta">${esc(x.CountedBy || "")}</td></tr>`;
  }).join("") + (show.length > 1500 ? `<tr><td colspan="10" class="lmeta">แสดง 1,500 บรรทัดแรก ค้นหาเพื่อดูบรรทัดอื่น</td></tr>` : "");
}
$("cQ").addEventListener("input", paint);
/* สแกนบาร์โค้ด SKU ด้วยกล้อง : เจอบรรทัดเดียวไปที่ช่องนับได้ทันที */
if (window.Scan) Scan.attach($("cQ"), { onHit: () => {
  const qs = $("cLines").querySelectorAll('input[data-k="qty"]');
  if (qs.length === 1) { qs[0].focus(); qs[0].select(); }
} });
$("cOnly").addEventListener("change", paint);
$("cLines").addEventListener("change", e => {
  const tr = e.target.closest("tr[data-p]");
  if (!tr) return;
  const pid = Number(tr.dataset.p), x = lineOf(pid);
  const ed = edits.get(pid) || { qty: x.CountedQty, note: x.Note || "" };
  if (e.target.dataset.k === "qty") ed.qty = e.target.value === "" ? null : Number(e.target.value);
  if (e.target.dataset.k === "note") ed.note = e.target.value;
  edits.set(pid, ed);
  /* แก้เฉพาะช่องส่วนต่างของแถวนี้ ไม่วาดใหม่ทั้งตาราง (โฟกัสยังอยู่ที่ช่องถัดไป) */
  const diff = ed.qty == null ? null : ed.qty - x.BookQty;
  const tone = diff == null || diff === 0 ? "" : diff < 0 ? "danger" : "success";
  tr.cells[5].innerHTML = diff == null ? "" : tone ? `<span class="badge t-${tone}">${num(diff)}</span>` : "0";
  tr.cells[6].textContent = diff == null ? "" : money(diff * (x.UnitCost || 0));
});
async function saveEdits() {
  if (!edits.size) return;
  await api("/api/product/count/set", { id: cur.count.CountId, lines: [...edits].map(([productId, e]) => ({ productId, qty: e.qty, note: e.note })) });
}
$("cSave").onclick = async () => {
  try { await saveEdits(); await open(cur.count.CountId); await load(); } catch (e) { dCount.err(e.message); }
};
$("cPost").onclick = async () => {
  try {
    await saveEdits();
    await api("/api/product/count/post", { id: cur.count.CountId });
    await load(); await open(cur.count.CountId);
  } catch (e) { dCount.err(e.message); }
};
$("cCancel").onclick = async () => {
  if ($("cCanBox").hidden) { $("cCanBox").hidden = false; $("cReason").focus(); return; }
  try {
    await api("/api/product/count/cancel", { id: cur.count.CountId, reason: $("cReason").value });
    await load(); await open(cur.count.CountId);
  } catch (e) { dCount.err(e.message); }
};

if (window.authReady) me = (await authReady) || me;
if ($("aNew")) $("aNew").hidden = !isDesk();
api("/api/product/data").then(d => {
  $("oCat").innerHTML = `<option value="">ทั้งร้าน</option>` + (d.categories || []).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
}).catch(() => {});
await load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
const id = Number(new URLSearchParams(location.hash.slice(1)).get("id"));
if (id) open(id).catch(() => {});
})();
