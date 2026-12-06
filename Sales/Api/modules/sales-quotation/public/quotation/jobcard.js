/* Job Card : ใบงานสำหรับช่าง จาก /api/quotation/jobcard (API ไม่ส่งราคามาเลย)  เปิดจาก URL : jobcard.html#qn=QN00001/26 */
(function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtD = s => s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "";
const ST = { DRAFT: "ร่าง", WAIT: "รอ PO", PARTIAL: "ได้ PO บางรายการ", PO: "ได้ PO แล้ว", JOB: "รับงานแล้ว", INV: "ออก Invoice ครบ", LOST: "ไม่ได้งาน", CANCEL: "ยกเลิก" };
const LST = { SUBMIT: "รอ PO", PO: "ได้ PO", JOB: "รับงาน", INV: "Invoice", LOST: "ไม่ได้งาน", CANCEL: "ยกเลิก" };

async function load(no) {
  no = String(no || "").trim().toUpperCase();
  if (!no) return;
  $("no").value = no;
  $("card").innerHTML = `<p class="note">กำลังโหลด…</p>`;
  const r = await fetch("/api/quotation/jobcard?no=" + encodeURIComponent(no));
  const d = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) { $("card").innerHTML = `<p class="note">${esc(d.error || "โหลดไม่ได้")}</p>`; return; }
  history.replaceState(null, "", "#qn=" + encodeURIComponent(d.no));
  document.title = "Job Card " + d.no;
  const work = d.lines.filter(l => l.st !== "LOST" && l.st !== "CANCEL");
  const m = (k, v) => v ? `<div><b>${k}</b>${esc(v)}</div>` : "";
  $("card").innerHTML = `<div class="jc">
    <h2>Job Card · ${esc(d.no)}${d.rev ? " Rev." + d.rev : ""}</h2>
    <div class="note" style="margin:0">${esc(d.type)} · ${esc(ST[d.st] || d.st)} · พิมพ์ ${fmtD(new Date().toISOString().slice(0, 10))}</div>
    ${d.discrepancies.length ? `<div class="warn"><b>ยังไม่ตกลงกับลูกค้า ${d.discrepancies.length} เรื่อง : ห้ามเริ่มงาน</b><ul style="margin:4px 0 0">${d.discrepancies.map(x => `<li>${fmtD(x.date)} ${esc(x.details)}</li>`).join("")}</ul></div>` : ""}
    ${d.review && d.review.result !== "PASS" ? `<div class="warn">ทบทวนสัญญาครั้งล่าสุดยังไม่ผ่าน (${fmtD(d.review.date)} ${esc(d.review.by)})</div>` : ""}
    <div class="meta">
      ${m("ลูกค้า", (d.cust || "") + (d.cid ? " (" + d.cid + ")" : ""))}${m("ผู้ติดต่อ", d.contact)}${m("Sale", d.sale)}
      ${m("PO", d.po)}${m("โครงการ", d.project)}${m("ส่งมอบที่", d.deliverTo)}${m("ระยะเวลา", d.delivery)}
      ${m("สาขา", d.branch)}${m("ที่อยู่", d.addr)}
      ${d.onsite ? m("On-site", [fmtD(d.onsite.date), d.onsite.area].filter(Boolean).join(" · ")) : ""}
      ${d.review ? m("ทบทวนสัญญา", `ครั้งที่ ${d.review.attempt} ${d.review.result === "PASS" ? "ผ่าน" : "ให้แก้"} · ${fmtD(d.review.date)} ${d.review.by}`) : ""}
    </div>
    ${d.requests.length ? `<p style="margin:0 0 4px"><b>คำขอของลูกค้า</b></p><ul style="margin:0 0 10px">${d.requests.map(x => `<li>${esc(x.label)}${x.note ? " · " + esc(x.note) : ""}</li>`).join("")}</ul>` : ""}
    <table><thead><tr><th>#</th><th>Cal ID</th><th>รายการ</th><th>ยี่ห้อ / รุ่น</th><th>Serial</th><th>จำนวน</th><th>ประเภท</th><th>Cert</th><th>มอก. / ANAB</th><th>RN</th><th>สถานะ</th><th class="chk">ช่างตรวจ</th></tr></thead><tbody>
      ${work.map(l => `<tr><td>${l.ln}</td><td>${esc(l.calid)}</td><td>${esc(l.desc)}</td><td>${esc([l.manuf, l.model].filter(x => x && x !== "-").join(" / "))}</td><td>${esc(l.sn)}</td>
        <td>${l.qty}</td><td>${esc(l.type)}</td><td>${esc(l.cert)}</td><td>${esc([l.tisi, l.anab].filter(x => x && x !== "Not").join(" / "))}</td><td>${esc(l.rn)}</td><td>${esc(LST[l.st] || l.st)}</td><td></td></tr>`).join("")
        || `<tr><td colspan="12" class="note">ไม่มีรายการที่ต้องทำ</td></tr>`}
    </tbody></table>
    ${d.noteItem ? `<p><b>หมายเหตุรายการ</b> ${esc(d.noteItem)}</p>` : ""}
    ${d.remark ? `<p><b>หมายเหตุใบรายงาน</b> ${esc(d.remark)}</p>` : ""}
    <div class="sign"><div>ผู้รับงาน / วันที่</div><div>ช่างผู้ปฏิบัติงาน / วันที่</div><div>ผู้ตรวจสอบ / วันที่</div></div>
  </div>`;
}
$("bOpen").onclick = () => load($("no").value).catch(e => { $("card").textContent = e.message; });
$("no").addEventListener("keydown", e => { if (e.key === "Enter") $("bOpen").click(); });
$("bPrint").onclick = () => window.print();
const qn = new URLSearchParams(location.hash.slice(1)).get("qn") || new URLSearchParams(location.search).get("no");
if (qn) load(qn).catch(e => { $("card").textContent = e.message; });
})();
