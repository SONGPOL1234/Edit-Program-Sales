(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money, num = ListView.num, fdate = ListView.date;
const no = new URLSearchParams(location.search).get("no") || "";
$("bPrint").onclick = () => window.print();
const ST = { DRAFT: "ร่าง", WAITAPP: "รออนุมัติ", CANCEL: "ยกเลิก" };
try {
  const [r1, r2] = await Promise.all([fetch("/api/procurement/purchase-orders/" + encodeURIComponent(no) + "/print"), fetch("/api/quotation/form")]);
  const o = await r1.json(), f = await r2.json().catch(() => ({}));
  if (!r1.ok) throw new Error(o.error || r1.status);
  const s = o.supplierInfo || {};
  const vat = f.vat == null ? 7 : +f.vat;
  const sub = o.lines.reduce((a, l) => a + l.qty * l.orderCost, 0);
  const thb = o.currency === "THB";
  const vatAmt = thb ? Math.round(sub * vat) / 100 : 0;
  const draft = ST[o.st];
  if (draft) $("msg").textContent = `ใบนี้ยัง${draft === "ยกเลิก" ? "ถูกยกเลิก" : "เป็น " + draft} พิมพ์ได้เพื่อตรวจทาน ไม่ควรส่งผู้ขายจนกว่าจะอนุมัติ`;
  document.title = "ใบสั่งซื้อ " + o.no;
  $("doc").innerHTML = `
    <div class="top">
      ${f.logo ? `<img src="${esc(f.logo)}" alt="">` : `<div class="lg">LOGO</div>`}
      <div class="co"><b>${esc(f.coTh || "")}</b><br>${esc(f.coEn || "")}<br>${esc(f.addr || "")}<br>${esc(f.tel || "")}${f.tax ? "<br>เลขประจำตัวผู้เสียภาษี " + esc(f.tax) : ""}</div>
      <div class="ttl"><h2>ใบสั่งซื้อ</h2>PURCHASE ORDER<br><span class="no">${esc(o.no)}</span>${draft ? "<br>(" + esc(draft) + ")" : ""}</div>
    </div>
    <div class="box">
      <div><span class="k">ผู้ขาย</span><b>${esc(s.name || o.supplierName || o.supplier)}</b><br>
        ${s.address ? `<span class="k">ที่อยู่</span>${esc(s.address)}<br>` : ""}
        ${s.taxId ? `<span class="k">เลขผู้เสียภาษี</span>${esc(s.taxId)}<br>` : ""}
        ${s.contact ? `<span class="k">ผู้ติดต่อ</span>${esc(s.contact)}<br>` : ""}
        ${s.tel || s.email ? `<span class="k">โทร / อีเมล</span>${esc([s.tel, s.email].filter(Boolean).join(" · "))}` : ""}</div>
      <div><span class="k">วันที่</span>${esc(fdate(o.date))}<br>
        <span class="k">กำหนดส่ง</span>${esc(fdate(o.eta || ""))}<br>
        <span class="k">เงื่อนไขชำระ</span>${esc(s.term || (s.payDays ? "เครดิต " + s.payDays + " วัน" : ""))}<br>
        <span class="k">สกุลเงิน</span>${esc(o.currency)}</div>
    </div>
    <table><thead><tr><th class="n">#</th><th>รหัสสินค้า</th><th>รายการ</th><th class="n">จำนวน</th><th>หน่วย</th><th class="n">ราคา/หน่วย</th><th class="n">จำนวนเงิน</th></tr></thead>
    <tbody>${o.lines.map(l => `<tr><td class="n">${l.line}</td><td>${esc(l.sku)}</td><td>${esc(l.name || "")}</td><td class="n">${num(l.qty)}</td><td>${esc(l.unit || "")}</td><td class="n">${money(l.orderCost)}</td><td class="n">${money(l.qty * l.orderCost)}</td></tr>`).join("")}</tbody></table>
    <div class="tot"><div>${o.remark ? `<div class="terms"><b>หมายเหตุ</b>\n${esc(o.remark)}</div>` : ""}</div>
      <table><tbody>
        <tr><td>รวมเป็นเงิน</td><td class="n">${money(sub)}</td></tr>
        ${thb ? `<tr><td>ภาษีมูลค่าเพิ่ม ${num(vat)}%</td><td class="n">${money(vatAmt)}</td></tr>` : ""}
        <tr><td><b>รวมทั้งสิ้น (${esc(o.currency)})</b></td><td class="n"><b>${money(sub + vatAmt)}</b></td></tr>
      </tbody></table></div>
    <div class="terms">กรุณาระบุเลขใบสั่งซื้อนี้ในใบส่งของและใบแจ้งหนี้ทุกครั้ง</div>
    <div class="sig">
      <div><div class="ln">ผู้จัดทำ<br>${esc(o.by || "")}</div></div>
      <div><div class="ln">ผู้อนุมัติ<br>${esc(o.approved2 || o.approved1 || "")}</div></div>
      <div><div class="ln">ผู้ขายยืนยันรับคำสั่งซื้อ</div></div>
    </div>`;
} catch (e) { $("msg").textContent = "โหลดไม่ได้: " + e.message; }
})();
