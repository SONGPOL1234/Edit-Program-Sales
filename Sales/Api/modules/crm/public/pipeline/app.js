/* ไปป์ไลน์การขาย : /api/pipeline  ดีลที่ยังเปิดแสดงเป็นคอลัมน์ตามขั้น  คลิกการ์ดเพื่อแก้ / ย้ายขั้น
   เปิดจาก URL : /pipeline/#cid=C00001 (กรองลูกค้า) */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtM = v => (+v || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
const fmtD = s => window.fmtDate(s);
const SRC = { REFERRAL: "แนะนำต่อ", WEB: "เว็บไซต์", PHONE: "โทรเข้า", EMAIL: "อีเมล", EXHIBITION: "งานแสดงสินค้า", RECALL: "Recall", EXISTING: "ลูกค้าเดิม", AGENT: "นายหน้า", OTHER: "อื่น ๆ" };
const HINT = { WON: "ใบได้ PO แล้ว ย้ายเป็นได้งาน", LOST: "ใบไม่ได้งานแล้ว", OVERDUE: "เลยวันที่คาดว่าจะปิด" };
const me = await window.authReady;
const MGR = window.AUTH.can("SALES_MGR", "GM", "MD");
const LV = window.ListView, dlg = LV.dialog("dlgE");
let quick = "";
async function api(path, body) {
  const r = await fetch("/api/pipeline/" + path, body === undefined ? {} :
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
let D = null, sel = null, cidFilter = new URLSearchParams(location.hash.slice(1)).get("cid") || "";
if (cidFilter) $("q").value = cidFilter;

fetch("/api/quotation/lookups").then(r => r.json()).then(L => {
  $("custList").innerHTML = (L.cust || []).slice(0, 5000).map(c => `<option value="${esc(c[0])}">${esc(c[1])}</option>`).join("");
}).catch(() => {});

async function load() {
  D = await api("data" + ($("fAll").value ? "?all=1" : ""));
  $("asof").textContent = "ข้อมูล ณ " + fmtD(D.asof);
  if (!$("fSource").options.length) {
    $("fSource").innerHTML = D.sources.map(s => `<option value="${s}">${SRC[s] || s}</option>`).join("");
    $("fService").innerHTML = D.services.map(s => `<option>${s}</option>`).join("");
    $("saleList").innerHTML = D.sales.map(s => `<option value="${esc(s)}">`).join("");
    $("mReason").innerHTML = `<option value="">-</option>` + Object.entries(D.reasons).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("");
    const owners = [...new Set(D.rows.map(r => r.owner).filter(Boolean).concat(D.sales))].sort();
    $("fOwner").innerHTML = `<option value="">ทุกคน</option>` + owners.map(o => `<option>${esc(o)}</option>`).join("");
    $("fOwner").closest("div").hidden = !D.seeAll;
  }
  draw();
}
function filtered() {
  const q = $("q").value.trim().toLowerCase(), o = $("fOwner").value;
  return D.rows.filter(r => (!o || r.owner === o) && (!q || [r.title, r.party, r.cid, r.qn, r.contact].join(" ").toLowerCase().includes(q))
    && (!quick || (quick === "hint" ? r.hint && !r.closed : r.hint === "OVERDUE")));
}
function draw() {
  const rows = filtered(), open = rows.filter(r => !r.closed);
  const won = rows.filter(r => r.stage === "WON"), lost = rows.filter(r => r.stage === "LOST");
  const sum = (a, k) => a.reduce((s, r) => s + r[k], 0);
  const rate = won.length + lost.length ? Math.round(100 * won.length / (won.length + lost.length)) : null;
  LV.kpis($("kpis"), [
    { l: "ดีลที่เปิดอยู่", v: open.length, s: "มูลค่า " + fmtM(sum(open, "value")), tone: "info" },
    { l: "ยอดคาดการณ์ (ถ่วงโอกาส)", v: fmtM(sum(open, "weighted")), s: "มูลค่า × โอกาสได้งาน", tone: "amber" },
    { l: "ได้งาน", v: won.length, s: "มูลค่า " + fmtM(sum(won, "value")), tone: "success" },
    { l: "ไม่ได้งาน", v: lost.length, s: "มูลค่า " + fmtM(sum(lost, "value")), tone: "danger" },
    { l: "อัตราได้งาน", v: rate == null ? "-" : rate + "%", s: `ได้ ${won.length} · ไม่ได้ ${lost.length}`, tone: "teal" },
  ]);
  $("cBoard").textContent = `${open.length} ดีล · มูลค่า ${fmtM(sum(open, "value"))}`;
  $("board").innerHTML = D.stages.filter(s => !s.closed).map(s => {
    const list = open.filter(r => r.stage === s.code);
    return `<div class="col"><h3><span>${esc(s.text)}</span><span>${list.length} · ${fmtM(sum(list, "value"))}</span></h3>
      ${list.map(r => `<div class="card ${sel && sel.id === r.id ? "sel" : ""}" data-id="${r.id}"><b>${esc(r.title)}</b>
        <div class="m">${esc(r.party)}${r.qn ? " · " + esc(r.qn) : ""}</div>
        <div class="m">${fmtM(r.value)} บาท · ${r.prob}%${r.close ? " · ปิด " + fmtD(r.close) : ""}${r.owner ? " · " + esc(r.owner) : ""}</div>
        ${r.hint ? `<span class="badge t-${r.hint === "WON" ? "success" : r.hint === "LOST" ? "danger" : "warning"}">${HINT[r.hint]}</span>` : ""}</div>`).join("") || `<p class="note">ไม่มี</p>`}</div>`;
  }).join("");
  const fc = (a, label) => a.map(x => `<tr><td>${esc(label(x.key))}</td><td class="r">${x.deals}</td><td class="r">${fmtM(x.value)}</td><td class="r">${fmtM(x.weighted)}</td></tr>`).join("") || `<tr><td colspan="4" class="note">ไม่มีดีลที่เปิดอยู่</td></tr>`;
  $("byMonth").innerHTML = fc(D.forecast.byMonth, k => k ? k.slice(5) + "/" + k.slice(0, 4) : "ยังไม่ระบุ");
  $("byOwner").innerHTML = fc(D.forecast.byOwner, k => k || "ยังไม่ระบุ");
  closedLV.set(rows.filter(r => r.closed));
}
const closedLV = LV($("closedList"), {
  title: "ดีลที่ปิดแล้ว", unit: "ดีล", sum: "value", csvName: "ดีลที่ปิดแล้ว", sort: { k: "closedAt", desc: true },
  cols: [
    { k: "title", t: "ดีล", type: "key", wrap: true }, { k: "cid", t: "ลูกค้า", type: "cust", name: "party" },
    { k: "stage", t: "ผล", type: "badge", tones: { WON: ["ได้งาน", "success"], LOST: ["ไม่ได้งาน", "danger"] } },
    { k: "value", t: "มูลค่า", type: "money" }, { k: "qn", t: "QN" }, { k: "owner", t: "Sale" },
    { k: "closedAt", t: "ปิดเมื่อ", type: "date" }, { k: "lost", t: "เหตุผล", html: r => esc(D.reasons[r.lost] || ""), csv: r => D.reasons[r.lost] || "" },
  ],
  empty: "ยังไม่มีดีลที่ปิด", onRow: r => edit(r),
});
const F = ["Title:title", "Cid:cid", "Prospect:prospect", "Contact:contact", "Tel:tel", "Source:source", "Service:service", "Value:value", "Prob:prob", "Close:close", "OwnerIn:owner", "Qn:qn", "Note:note"].map(x => x.split(":"));
function edit(r) {
  sel = r;
  $("eTitle").textContent = r ? r.title : "โอกาสขายใหม่";
  $("eBadge").innerHTML = r ? `<span class="badge t-${r.stage === "WON" ? "success" : r.stage === "LOST" ? "danger" : "info"}">${esc(r.stageText)}</span>` : "";
  $("hist").innerHTML = "";
  $("eOk").textContent = "";
  F.forEach(([id, k]) => { $("f" + id).value = r ? (r[k] ?? "") : ""; });
  if (!r) { $("fSource").value = "OTHER"; $("fService").value = "Calibration"; $("fOwnerIn").value = me.saleName || ""; $("fCid").value = cidFilter; }
  const locked = r && r.closed;
  $("form").querySelectorAll("input,select").forEach(el => { el.disabled = !!locked; });
  if (!D.seeAll) { $("fOwnerIn").value = r ? r.owner : D.me; $("fOwnerIn").disabled = true; }
  $("bSave").disabled = !!locked;
  $("moveBox").hidden = !(r && !r.closed);
  $("bReopen").hidden = !(r && r.closed && MGR);
  $("bVoid").hidden = !(r && r.stage !== "WON" && (!r.closed || MGR));
  const toCus = r && !r.closed && !r.cid && r.prospect;
  $("bToCus").hidden = !toCus;
  if (toCus) $("bToCus").href = "../customers/master.html#new&opp=" + r.id + "&name=" + encodeURIComponent(r.prospect)
    + "&contact=" + encodeURIComponent(r.contact || "") + "&tel=" + encodeURIComponent(r.tel || "");
  if (r) {
    $("mStage").innerHTML = D.stages.filter(s => s.code !== r.stage).map(s => `<option value="${s.code}">${esc(s.text)}</option>`).join("");
    if (r.hint === "WON" || r.hint === "LOST") $("mStage").value = r.hint;
    $("mQn").value = r.qn; $("mReason").value = ""; $("mNote").value = "";
    api("hist?id=" + r.id).then(h => { $("hist").innerHTML = h.map(x => `${esc(window.fmtDate(x.at))} ${esc(x.from ? x.from + " → " : "")}${esc(x.to)} ${esc(x.by)}${x.note ? " · " + esc(x.note) : ""}`).join("<br>"); }).catch(() => {});
  }
  if (!dlg.el.classList.contains("show")) dlg.open();
  draw();
}
$("bNew").onclick = () => edit(null);
dlg.el.addEventListener("click", e => { if (e.target === dlg.el || e.target.closest("[data-close]")) { sel = null; draw(); } });
$("board").onclick = e => { const c = e.target.closest(".card[data-id]"); if (c) edit(D.rows.find(r => r.id === +c.dataset.id)); };
$("bSave").onclick = async () => {
  dlg.err("");
  const b = { id: sel ? sel.id : null };
  F.forEach(([id, k]) => { b[k] = $("f" + id).value.trim(); });
  try {
    const r = await api("save", b);
    await load();
    edit(D.rows.find(x => x.id === r.id) || null);
    $("eOk").textContent = "บันทึกแล้ว";
  } catch (e) { dlg.err(e.message); }
};
$("bMove").onclick = async () => {
  try {
    await api("stage", { id: sel.id, stage: $("mStage").value, qn: $("mQn").value.trim(), reason: $("mReason").value, note: $("mNote").value });
    const id = sel.id;
    await load();
    edit(D.rows.find(x => x.id === id) || null);
  } catch (e) { dlg.err(e.message); }
};
$("bReopen").onclick = async () => {
  const why = prompt("เปิดดีล \"" + sel.title + "\" ใหม่\nเหตุผล (จำเป็น)", ""); if (why === null) return;
  try { const id = sel.id; await api("reopen", { id, reason: why.trim() }); await load(); edit(D.rows.find(x => x.id === id) || null); }
  catch (e) { dlg.err(e.message); }
};
$("bVoid").onclick = async () => {
  const why = prompt("ยกเลิกดีล \"" + sel.title + "\" (สร้างผิด ไม่นับเป็นไม่ได้งาน)\nเหตุผล (จำเป็น)", ""); if (why === null) return;
  try { await api("void", { id: sel.id, reason: why.trim() }); sel = null; dlg.close(); await load(); }
  catch (e) { dlg.err(e.message); }
};
$("q").addEventListener("input", draw);
$("fOwner").onchange = draw;
const setQuick = k => { quick = k && quick === k ? "" : k; $("qHint").classList.toggle("on", quick === "hint"); $("qLate").classList.toggle("on", quick === "late"); draw(); };
$("qHint").onclick = () => setQuick("hint");
$("qLate").onclick = () => setQuick("late");
$("bClear").onclick = () => { $("q").value = ""; $("fOwner").value = ""; cidFilter = ""; quick = ""; setQuick(""); };
LV.tabs("tabs");
$("fAll").onchange = () => load().catch(e => alert(e.message));
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
