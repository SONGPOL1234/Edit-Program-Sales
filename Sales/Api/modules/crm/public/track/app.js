(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const fmtD = ListView.date;
const fmtM = ListView.money;

const pipe = job => {
  const has = (pred) => (job.instruments || []).some(pred) || (job.timeline || []).some(pred);
  const steps = [
    { t: "เสนอราคา", done: !!job.quoteDate, d: job.quoteDate },
    { t: "ส่งลูกค้า", done: !!job.submitDate, d: job.submitDate },
    { t: "ได้ PO", done: !!(job.po || !["DRAFT", "WAIT_PO"].includes(job.st)), d: "" },
    { t: "รับเครื่อง", done: !!(job.rns || []).length || has(x => x.received || (x.title || "").includes("รับ")), d: (job.rns[0] && job.rns[0].date) || "" },
    { t: "สอบเทียบ/ซ่อม", done: has(x => x.calDate || (x.title || "").includes("สอบเทียบ")), d: "" },
    { t: "ใบรับรอง", done: has(x => x.certDate || x.certSent || (x.title || "").includes("ใบรับรอง")), d: "" },
    { t: "ส่งคืน", done: has(x => x.returned || (x.title || "").includes("ส่งคืน")), d: "" },
    { t: "Invoice", done: has(x => x.invoice || x.invoiceDate || (x.title || "").includes("Invoice")), d: "" },
  ];
  let cur = steps.findIndex(s => !s.done);
  if (cur < 0) cur = steps.length - 1;
  return steps.map((s, i) => {
    const cls = s.done ? "done" : (i === cur ? "cur" : "");
    return `<div class="step ${cls}"><span class="dot"></span><div class="t">${esc(s.t)}</div>${s.d ? `<div class="age">${esc(fmtD(s.d))}</div>` : ""}</div>`;
  }).join("");
};

function render(data) {
  const jobs = data.jobs || [];
  if (!data.q) { $("out").innerHTML = ""; return; }
  if (!jobs.length) {
    $("out").innerHTML = `<div class="panel empty">ไม่พบงานที่ตรงกับ “${esc(data.q)}” ในขอบเขตที่คุณเห็น</div>`;
    return;
  }
  $("out").innerHTML = jobs.map(j => {
    const inst = (j.instruments || []).length
      ? `<div class="gridwrap"><table class="grid"><thead><tr><th>CalID</th><th>SN</th><th>RN</th><th>รุ่น</th><th>สถานะ</th><th>รับ</th><th>สอบเทียบ</th><th>ใบรับรอง</th><th>ส่งคืน</th><th>Invoice</th></tr></thead><tbody>
        ${j.instruments.map(x => `<tr><td><b>${esc(x.calid)}</b></td><td>${esc(x.sn)}</td><td>${esc(x.rn)}</td><td>${esc(x.model || x.desc)}</td><td>${esc(x.status)}</td>
          <td>${esc(fmtD(x.received))}</td><td>${esc(fmtD(x.calDate))}</td><td>${esc(fmtD(x.certDate || x.certSent))}</td>
          <td>${esc(fmtD(x.returned))}</td><td>${esc(x.invoice || fmtD(x.invoiceDate))}</td></tr>`).join("")}
        </tbody></table></div>`
      : `<p class="note">ยังไม่มีเครื่องในสถานะแล็บที่ผูกกับใบนี้</p>`;
    const tl = (j.timeline || []).length
      ? `<ul class="tl">${j.timeline.map(x => `<li><span class="age">${esc(fmtD(x.at) || x.at)}</span> · <b>${esc(x.title)}</b>${x.detail ? " · " + esc(x.detail) : ""}${x.by ? ` <span class="age">· ${esc(x.by)}</span>` : ""}</li>`).join("")}</ul>`
      : `<p class="note">ยังไม่มีเหตุการณ์</p>`;
    return `<section class="panel job">
      <div class="side-h" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <h2 style="margin:0;flex:1"><a href="${esc(j.href)}">${esc(j.qn)}</a> <span class="badge">${esc(j.stText || j.st)}</span></h2>
        <span class="lmeta">${esc(j.type)} · ${fmtM(j.amount)}</span>
        <a class="btn sm" href="${esc(j.href)}">เปิดใบ</a>
        <a class="btn sm ghost" href="../status/#q=${encodeURIComponent(j.qn)}">สถานะเครื่อง</a>
      </div>
      <p class="note"><span class="cid">${esc(j.cid)}</span> ${esc(j.cust)} · Sale ${esc(j.sale) || "-"}${j.po ? " · PO " + esc(j.po) : ""}</p>
      <div class="steps">${pipe(j)}</div>
      <h3>เครื่องในงาน</h3>${inst}
      <h3>ไทม์ไลน์</h3>${tl}
    </section>`;
  }).join("");
}

async function go(q) {
  const key = String(q || "").trim();
  $("asof").textContent = key ? "กำลังค้นหา…" : "";
  if (!key) { render({ q: "", jobs: [] }); return; }
  try {
    const r = await fetch("/api/crm/job-track?" + new URLSearchParams({ q: key }));
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.status);
    $("asof").textContent = d.jobs.length + " งาน";
    render(d);
    history.replaceState(null, "", "#q=" + encodeURIComponent(key));
  } catch (e) {
    $("asof").textContent = "";
    $("out").innerHTML = `<div class="panel empty" style="color:var(--danger)">ค้นหาไม่ได้: ${esc(e.message)}</div>`;
  }
}

$("f").onsubmit = e => { e.preventDefault(); go($("q").value); };
const fromHash = () => {
  const q = new URLSearchParams(location.hash.slice(1)).get("q");
  if (q) { $("q").value = q; go(q); }
};
window.authReady.then(u => { $("asof").textContent = u.name; fromHash(); });
$("q").focus();
})();
