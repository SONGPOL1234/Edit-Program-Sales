(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money, fdate = ListView.date;
const cid = new URLSearchParams(location.search).get("cid");
$("bPrint").onclick = () => window.print();
const AG = [["cur", "ยังไม่ถึงกำหนด"], ["d30", "เกิน 1–30 วัน"], ["d60", "31–60 วัน"], ["d90", "61–90 วัน"], ["d90p", "เกิน 90 วัน"]];
try {
  if (!cid) throw new Error("ไม่ได้ระบุลูกค้า");
  if (window.authReady) await authReady;
  const [r1, r2, r3] = await Promise.all([fetch("/api/account/statement?cid=" + encodeURIComponent(cid)), fetch("/api/quotation/form"),
    fetch("/api/customer/get?cid=" + encodeURIComponent(cid))]);
  const s = await r1.json(), f = await r2.json().catch(() => ({})), party = r3.ok ? await r3.json() : null;
  if (!r1.ok) throw new Error(s.error || r1.status);
  const a = ["BILL", "OFFICE", "CERT"].map(t => ((party && party.addresses) || []).find(x => x.type === t)).find(Boolean);
  const addr = a ? [a.text, a.province, a.postCode].filter(Boolean).join(" ") : "";
  document.title = "ใบแจ้งยอด " + (s.customer.name || cid);
  $("doc").innerHTML = `<div class="top">
      ${f.logo ? `<img src="${esc(f.logo)}" alt="">` : `<div class="lg">LOGO</div>`}
      <div class="co"><b>${esc(f.coTh || s.company.name || "")}</b><br>${esc(f.coEn || "")}<br>${esc(f.addr || s.company.address || "")}<br>${esc(f.tel || s.company.tel || "")}${(f.tax || s.company.taxId) ? "<br>เลขประจำตัวผู้เสียภาษี " + esc(f.tax || s.company.taxId) : ""}</div>
      <div class="ttl"><h2>ใบแจ้งยอดค้างชำระ</h2>STATEMENT OF ACCOUNT<br><span class="no">ณ ${esc(fdate(s.asOf))}</span></div>
    </div>
    <div class="box">
      <div><span class="k">ลูกค้า</span><b>${esc([cid, s.customer.name].filter(Boolean).join(" "))}</b><br>
        ${addr ? `<span class="k">ที่อยู่</span>${esc(addr)}<br>` : ""}
        ${s.customer.taxId ? `<span class="k">เลขผู้เสียภาษี</span>${esc(s.customer.taxId)}${s.customer.branch ? " สาขา " + esc(s.customer.branch) : ""}` : ""}</div>
      <div><span class="k">ยอดค้างรวม</span><b>${money(s.balance)}</b> บาท<br><span class="k">จำนวนใบ</span>${s.invoices.length}</div>
    </div>
    <h4>อายุหนี้</h4>
    <table><thead><tr>${AG.map(x => `<th class="n">${x[1]}</th>`).join("")}<th class="n">รวม</th></tr></thead>
      <tbody><tr>${AG.map(x => `<td class="n">${money(s.aging[x[0]])}</td>`).join("")}<td class="n"><b>${money(s.balance)}</b></td></tr></tbody></table>
    <h4>ใบแจ้งหนี้ค้างชำระ</h4>
    <table><thead><tr><th class="n">#</th><th>เลขที่</th><th>วันที่</th><th>ครบกำหนด</th><th class="n">เกินกำหนด (วัน)</th><th class="n">ยอดค้าง</th></tr></thead>
      <tbody>${s.invoices.map((i, n) => `<tr><td class="n">${n + 1}</td><td>${esc(i.no)}</td><td>${esc(fdate(i.date || ""))}</td><td>${esc(fdate(i.due || ""))}</td><td class="n">${i.daysOver > 0 ? i.daysOver : ""}</td><td class="n">${money(i.amount)}</td></tr>`).join("") || `<tr><td colspan="6">ไม่มียอดค้าง</td></tr>`}</tbody></table>
    ${s.receipts.length ? `<h4>รับชำระแล้ว 90 วันล่าสุด (ขอบคุณ)</h4>
    <table><thead><tr><th>ใบเสร็จ</th><th>ใบแจ้งหนี้</th><th>วันที่รับ</th><th class="n">ยอด</th><th class="n">หัก ณ ที่จ่าย</th></tr></thead>
      <tbody>${s.receipts.map(r => `<tr><td>${esc(r.no || "")}</td><td>${esc(r.inv || "")}</td><td>${esc(fdate(r.date || ""))}</td><td class="n">${money(r.amount)}</td><td class="n">${r.wht ? money(r.wht) : ""}</td></tr>`).join("")}</tbody></table>` : ""}
    <div class="words">ยอดค้างชำระรวม ${money(s.balance)} บาท</div>
    <p class="sub">หากท่านชำระแล้ว ขออภัยและขอบคุณมา ณ ที่นี้ · สอบถามยอดได้ที่ฝ่ายบัญชี</p>
    <div class="sig"><div><div class="ln">ผู้จัดทำ</div></div><div><div class="ln">ผู้ตรวจสอบ</div></div><div><div class="ln">ผู้มีอำนาจลงนาม</div></div></div>`;
  /* QR พร้อมเพย์ยอดค้างรวม (ถ้าเปิด) */
  if (s.balance > 0) {
    const q = await fetch("/api/account/promptpay.svg?amount=" + s.balance).catch(() => null);
    if (q && q.ok) {
      const box = document.createElement("div"); box.className = "qr";
      box.innerHTML = `<img alt="QR พร้อมเพย์" src="${URL.createObjectURL(await q.blob())}"><div>สแกนจ่ายด้วยพร้อมเพย์ ยอดค้างรวม ${money(s.balance)} บาท<br>กรุณาแจ้งเลขใบแจ้งหนี้เมื่อโอนแล้ว</div>`;
      document.querySelector("#doc .words").after(box);
    }
  }
} catch (e) { $("doc").innerHTML = ""; $("msg").textContent = "โหลดไม่ได้: " + e.message; }
})();
