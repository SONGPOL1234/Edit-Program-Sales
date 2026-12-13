(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const fmtM = ListView.money;
const KIND = {
  QUOTE: "ใบเสนอราคา", JOBCARD: "Job Card", PO: "PO", CN: "คำขอ", REV: "Revision",
  RN: "RN", CERT: "ใบรับรอง", INV: "Invoice", CONTRACT: "สัญญา",
};

function render(data) {
  const folders = data.folders || [];
  if (!data.q && !data.cid) { $("out").innerHTML = ""; return; }
  if (!folders.length) {
    $("out").innerHTML = `<div class="panel empty">ไม่พบเอกสารที่ตรงเงื่อนไข</div>`;
    return;
  }
  $("out").innerHTML = folders.map(f => `<section class="panel folder">
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <h2 style="margin:0;flex:1"><a href="${esc(f.href)}">${esc(f.qn)}</a>
        <span class="badge">${esc(f.stText || f.st)}</span></h2>
      <span class="lmeta">${esc(f.type)} · ${fmtM(f.amount)}</span>
      <a class="btn sm" href="${esc(f.track)}">ติดตามงาน</a>
      <a class="btn sm ghost" href="${esc(f.href)}">เปิดใบ</a>
    </div>
    <p class="note"><span class="cid">${esc(f.cid)}</span> ${esc(f.cust)} · Sale ${esc(f.sale) || "-"}${f.po ? " · PO " + esc(f.po) : ""}</p>
    <div class="docs">${(f.docs || []).map(d => `<a class="doc" href="${esc(d.href)}"${d.kind === "PO" || d.kind === "CN" ? ' target="_blank"' : ""}>
      <span class="badge t-info">${esc(KIND[d.kind] || d.kind)}</span>
      <b>${esc(d.title)}</b>
      <span class="age">${esc(d.meta || "")}</span>
    </a>`).join("")}</div>
  </section>`).join("");
}

async function go() {
  const q = $("q").value.trim();
  const cid = $("cid").value.trim();
  $("asof").textContent = "กำลังค้นหา…";
  if (!q && !cid) { render({ folders: [] }); $("asof").textContent = ""; return; }
  try {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (cid) p.set("cid", cid);
    const r = await fetch("/api/crm/docs?" + p);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.status);
    $("asof").textContent = d.folders.length + " งาน";
    render(d);
    const hash = q ? "q=" + encodeURIComponent(q) : "cid=" + encodeURIComponent(cid);
    history.replaceState(null, "", "#" + hash);
  } catch (e) {
    $("asof").textContent = "";
    $("out").innerHTML = `<div class="panel empty" style="color:var(--danger)">ค้นหาไม่ได้: ${esc(e.message)}</div>`;
  }
}

$("f").onsubmit = e => { e.preventDefault(); go(); };
const h = new URLSearchParams(location.hash.slice(1));
if (h.get("q")) $("q").value = h.get("q");
if (h.get("cid")) $("cid").value = h.get("cid");
window.authReady.then(u => { $("asof").textContent = u.name; if ($("q").value || $("cid").value) go(); });
$("q").focus();
})();
