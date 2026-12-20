/* พิมพ์เอกสารบัญชีมาตรฐาน A4 (ใบกำกับ/ใบเสร็จ วางบิล ลดหนี้ ตั้งเจ้าหนี้ ใบสำคัญจ่าย)
   เปิดจากปุ่ม "พิมพ์ A4" ในหน้าต่างรายละเอียด docview.js : doc-print.html?kind=rv&no=RV00001/26
   อ่านจาก /api/account/doc/:kind/:no เหมือนหน้าต่างรายละเอียด หัวกระดาษจาก /api/quotation/form ที่อยู่ลูกค้าจาก /api/customer/get */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money, num = ListView.num, fdate = ListView.date;
const qs = new URLSearchParams(location.search);
const kind = qs.get("kind") || "", no = qs.get("no") || "";
$("bPrint").onclick = () => window.print();

const TITLE = {
  rv: ["ใบกำกับภาษี / ใบเสร็จรับเงิน", "TAX INVOICE / RECEIPT"],
  bl: ["ใบวางบิล", "BILLING STATEMENT"],
  ct: ["ใบลดหนี้", "CREDIT NOTE"],
  ap: ["ตั้งเจ้าหนี้", "ACCOUNTS PAYABLE"],
  pm: ["ใบสำคัญจ่าย", "PAYMENT VOUCHER"],
};
const REF = { INV: "ใบแจ้งหนี้", RV: "ใบกำกับ/ใบเสร็จ", BILL: "ใบวางบิล" };

function bahtText(v) {
  const D = ["", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"], P = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];
  const part = s => {
    let out = "";
    s = String(+s);
    if (s.length > 6) return part(s.slice(0, -6)) + "ล้าน" + part(s.slice(-6));
    for (let i = 0; i < s.length; i++) {
      const d = +s[i], p = s.length - i - 1;
      if (!d) continue;
      if (p === 1 && d === 1) out += "สิบ";
      else if (p === 1 && d === 2) out += "ยี่สิบ";
      else if (p === 0 && d === 1 && s.length > 1) out += "เอ็ด";
      else out += D[d] + P[p];
    }
    return out;
  };
  const [b, s] = (Math.round((+v || 0) * 100) / 100).toFixed(2).split(".");
  return (+b ? part(b) + "บาท" : "") + (+s ? part(s) + "สตางค์" : "ถ้วน");
}
function billAddr(list) {
  const a = ["BILL", "OFFICE", "CERT"].map(t => (list || []).find(x => x.type === t)).find(Boolean);
  return a ? [a.text, a.province, a.postCode].filter(Boolean).join(" ") : "";
}
const row = (l, v) => `<tr><td>${esc(l)}</td><td class="n">${v}</td></tr>`;
const extra = l => [l.manuf, l.model, l.range].filter(Boolean).join(" · ");

function top(f, ttl, h) {
  return `<div class="top">
    ${f.logo ? `<img src="${esc(f.logo)}" alt="">` : `<div class="lg">LOGO</div>`}
    <div class="co"><b>${esc(f.coTh || "")}</b><br>${esc(f.coEn || "")}<br>${esc(f.addr || "")}<br>${esc(f.tel || "")}${f.tax ? "<br>เลขประจำตัวผู้เสียภาษี " + esc(f.tax) : ""}</div>
    <div class="ttl"><h2>${ttl[0]}</h2>${ttl[1]}<br><span class="no">${esc(h.no)}</span></div>
  </div>`;
}

function custBox(h, c, addr) {
  return `<div class="box">
    <div><span class="k">ลูกค้า</span><b>${esc([h.cid, h.cust].filter(Boolean).join(" "))}</b><br>
      ${addr ? `<span class="k">ที่อยู่</span>${esc(addr)}<br>` : ""}
      ${c.tax ? `<span class="k">เลขผู้เสียภาษี</span>${esc(c.tax)}${c.branch ? " สาขา " + esc(c.branch) : ""}<br>` : ""}
      ${h.subject ? `<span class="k">เรื่อง</span>${esc(h.subject)}` : ""}</div>
    <div><span class="k">วันที่</span>${esc(fdate(h.date))}<br>
      <span class="k">ครบกำหนด</span>${esc(fdate(h.due || ""))}<br>
      <span class="k">Sale</span>${esc(h.sale || "")}</div>
  </div>`;
}
function lineTable(rows) {
  return `<table><thead><tr><th class="n">#</th><th>รายการ</th><th>หน่วย</th><th class="n">จำนวน</th><th class="n">ลด %</th><th class="n">ราคา/หน่วย</th><th class="n">จำนวนเงิน</th></tr></thead>
    <tbody>${rows.map(l => `<tr><td class="n">${esc(l.item)}</td><td>${esc(l.desc || "")}${extra(l) ? `<br><span class="sub">${esc(extra(l))}</span>` : ""}</td><td>${esc(l.unit || "")}</td><td class="n">${num(l.qty)}</td><td class="n">${num(l.discPct)}</td><td class="n">${money(l.price)}</td><td class="n">${money(l.amount)}</td></tr>`).join("") || `<tr><td colspan="7">ไม่มีรายการ</td></tr>`}</tbody></table>`;
}
const sig = (a, b, c) => `<div class="sig">
  <div><div class="ln">${a || ""}</div></div>
  <div><div class="ln">${b || ""}</div></div>
  <div><div class="ln">${c || "ผู้มีอำนาจลงนาม"}</div></div>
</div>`;

/* ---------- เนื้อในแต่ละชนิด ---------- */
const BODY = {
  rv: (h, d, c) => {
    const addr = billAddr(c.addresses);
    return custBox(h, { tax: c.tax, branch: c.branch }, addr)
      + (h.ref ? `<div class="box"><div><span class="k">อ้างอิง</span>${esc(h.ref)}</div></div>` : "")
      + lineTable(d.lines || [])
      + `<div class="tot"><div>
          ${h.payName ? `<div class="terms"><b>รับโดย</b>\n${esc(h.payName)}${h.bank ? " · " + esc([h.bank, h.branch].filter(Boolean).join(" ")) : ""}${h.chequeNo ? " · เลข " + esc(h.chequeNo) : ""}</div>` : ""}
          ${h.note ? `<div class="terms"><b>หมายเหตุ</b>\n${esc(h.note)}</div>` : ""}
          ${h.cancelled ? `<div class="terms"><b class="err">ใบนี้ถูกยกเลิก</b></div>` : ""}
        </div>
        <table><tbody>
          ${row("รวมเป็นเงิน", money(h.total))}
          ${h.discount ? row("ส่วนลด", money(h.discount)) : ""}
          ${row("ก่อนภาษีมูลค่าเพิ่ม", money(h.net))}
          ${row("ภาษีมูลค่าเพิ่ม" + (h.vatPct != null ? " " + num(h.vatPct) + "%" : ""), money(h.vat))}
          ${h.wht ? row("หัก ณ ที่จ่าย" + (h.whtPct != null ? " " + num(h.whtPct) + "%" : ""), money(h.wht)) : ""}
          <tr><td><b>รับสุทธิ</b></td><td class="n"><b>${money(h.grand)}</b></td></tr>
        </tbody></table></div>`
      + `<div class="words">${esc(bahtText(h.grand))}</div>` + sig("ผู้รับเงิน", "ผู้ออกใบเสร็จ", "ผู้มีอำนาจลงนาม");
  },
  bl: (h, d, c) => {
    const addr = billAddr(c.addresses);
    return `<div class="box">
      <div><span class="k">ลูกค้า</span><b>${esc([h.cid, h.cust].filter(Boolean).join(" "))}</b><br>
        ${addr ? `<span class="k">ที่อยู่</span>${esc(addr)}<br>` : ""}
        ${c.tax ? `<span class="k">เลขผู้เสียภาษี</span>${esc(c.tax)}<br>` : ""}</div>
      <div><span class="k">วันที่ใบ</span>${esc(fdate(h.date))}<br>
        <span class="k">วันวางบิล</span>${esc(fdate(h.billDate || ""))}<br>
        <span class="k">ผู้วางบิล</span>${esc(h.by || "")}</div>
    </div>`
      + `<table><thead><tr><th class="n">#</th><th>ใบแจ้งหนี้</th><th>วันที่</th><th>รายการ</th><th class="n">ก่อน VAT</th><th class="n">รวม</th><th>ครบกำหนด</th></tr></thead>
        <tbody>${(d.lines || []).map(l => `<tr><td class="n">${esc(l.item)}</td><td>${esc(l.iv || "")}</td><td>${esc(fdate(l.ivDate || ""))}</td><td>${esc(l.desc || "")}</td><td class="n">${money(l.total)}</td><td class="n">${money(l.grand)}</td><td>${esc(fdate(l.due || ""))}</td></tr>`).join("") || `<tr><td colspan="7">ไม่มีรายการ</td></tr>`}</tbody></table>`
      + `<div class="tot"><div>${h.note ? `<div class="terms"><b>หมายเหตุ</b>\n${esc(h.note)}</div>` : ""}</div>
        <table><tbody>
          ${row("รวมเป็นเงิน", money(h.total))}
          ${h.discount ? row("ส่วนลด", money(h.discount)) : ""}
          ${row("ภาษีมูลค่าเพิ่ม" + (h.vatPct != null ? " " + num(h.vatPct) + "%" : ""), money(h.vat))}
          <tr><td><b>รวมทั้งสิ้น</b></td><td class="n"><b>${money(h.grand)}</b></td></tr>
        </tbody></table></div>`
      + `<div class="words">${esc(bahtText(h.grand))}</div>` + sig("ผู้วางบิล" + (h.by ? " " + esc(h.by) : ""), "ผู้รับวางบิล", "");
  },
  ct: (h, d, c) => {
    const addr = billAddr(c.addresses);
    return `<div class="box">
      <div><span class="k">ลูกค้า</span><b>${esc([h.cid, h.cust].filter(Boolean).join(" "))}</b><br>
        ${addr ? `<span class="k">ที่อยู่</span>${esc(addr)}<br>` : ""}
        ${c.tax ? `<span class="k">เลขผู้เสียภาษี</span>${esc(c.tax)}<br>` : ""}
        ${h.subject ? `<span class="k">เรื่อง</span>${esc(h.subject)}` : ""}</div>
      <div><span class="k">วันที่</span>${esc(fdate(h.date))}<br>
        <span class="k">อ้าง</span>${esc((REF[h.refKind] || (h.refKind || "")) + " " + (h.ref || ""))}<br>
        <span class="k">วันที่เอกสารที่อ้าง</span>${esc(fdate(h.refDate || ""))}<br>
        <span class="k">ผู้อนุมัติ</span>${esc(h.approvedBy || "")}</div>
    </div>`
      + `<table><thead><tr><th class="n">#</th><th>รายการ</th><th>หน่วย</th><th class="n">จำนวน</th><th class="n">ราคาเดิม</th><th class="n">ราคาใหม่</th><th class="n">จำนวนเงิน</th></tr></thead>
        <tbody>${(d.lines || []).map(l => `<tr><td class="n">${esc(l.item)}</td><td>${esc(l.desc || "")}</td><td>${esc(l.unit || "")}</td><td class="n">${num(l.qty)}</td><td class="n">${money(l.prev)}</td><td class="n">${money(l.price)}</td><td class="n">${money(l.amount)}</td></tr>`).join("") || `<tr><td colspan="7">ไม่มีรายการ</td></tr>`}</tbody></table>`
      + `<div class="tot"><div>${h.note ? `<div class="terms"><b>หมายเหตุ</b>\n${esc(h.note)}</div>` : ""}</div>
        <table><tbody>
          ${row("ยอดเดิม", money(h.refTotal))}
          ${row("ยอดใหม่", money(h.newTotal))}
          ${row("ส่วนลด", money(h.diff))}
          ${row("ภาษีมูลค่าเพิ่ม" + (h.vatPct != null ? " " + num(h.vatPct) + "%" : ""), money(h.vat))}
          <tr><td><b>รวมทั้งสิ้น</b></td><td class="n"><b>${money(h.grand)}</b></td></tr>
        </tbody></table></div>`
      + `<div class="words">${esc(bahtText(h.grand))}</div>` + sig("ผู้อนุมัติ" + (h.approvedBy ? " " + esc(h.approvedBy) : ""), "ผู้รับทราบ", "");
  },
  ap: h => {
    return `<div class="box">
      <div><span class="k">ผู้ขาย</span><b>${esc([h.sid, h.supp].filter(Boolean).join(" "))}</b><br>
        <span class="k">ใบกำกับผู้ขาย</span>${esc(h.supInv || "")}<br>
        <span class="k">PO</span>${esc(h.po || "")}<br>
        <span class="k">รหัสค่าใช้จ่าย</span>${esc([h.expCode, h.expName].filter(Boolean).join(" "))}</div>
      <div><span class="k">วันที่</span>${esc(fdate(h.date))}<br>
        <span class="k">ครบกำหนด</span>${esc(fdate(h.due || ""))}<br>
        <span class="k">สถานะ</span>${esc(h.paid ? "จ่ายแล้ว " + (h.paidDate ? fdate(h.paidDate) : "") : "ค้างจ่าย")}</div>
    </div>`
      + `<div class="tot"><div>${h.remarks ? `<div class="terms"><b>หมายเหตุ</b>\n${esc(h.remarks)}</div>` : ""}</div>
        <table><tbody>
          ${row("รวมเป็นเงิน", money(h.total))}
          ${h.discount ? row("ส่วนลด", money(h.discount)) : ""}
          ${row("ภาษีมูลค่าเพิ่ม" + (h.vatPct != null ? " " + num(h.vatPct) + "%" : ""), money(h.vat))}
          ${h.wht ? row("หัก ณ ที่จ่าย" + (h.whtPct != null ? " " + num(h.whtPct) + "%" : ""), money(h.wht)) : ""}
          <tr><td><b>ยอดจ่าย</b></td><td class="n"><b>${money(h.grand)}</b></td></tr>
        </tbody></table></div>`
      + `<div class="words">${esc(bahtText(h.grand))}</div>` + sig("ผู้ตั้งหนี้", "ผู้อนุมัติ", "ผู้มีอำนาจลงนาม");
  },
  pm: (h, d) => {
    return `<div class="box">
      <div><span class="k">ผู้ขาย</span><b>${esc([h.sid, h.supp].filter(Boolean).join(" "))}</b><br>
        <span class="k">รายการ</span>${esc(h.subject || "")}<br>
        <span class="k">รหัสค่าใช้จ่าย</span>${esc(h.expCode || "")}</div>
      <div><span class="k">วันที่</span>${esc(fdate(h.date))}<br>
        <span class="k">จ่ายโดย</span>${esc(h.payName || "")}<br>
        <span class="k">ธนาคาร / สาขา</span>${esc([h.bank, h.branch].filter(Boolean).join(" "))}<br>
        <span class="k">เลขเช็ค / บัญชี</span>${esc(h.chequeNo || "")}<br>
        <span class="k">วันที่เช็ค / โอน</span>${esc(fdate(h.chequeDate || ""))}<br>
        <span class="k">เงื่อนไข</span>${esc(h.payTerm || "")}</div>
    </div>`
      + `<table><thead><tr><th class="n">#</th><th>PO</th><th>ใบกำกับ</th><th>วันที่</th><th>รายการ</th><th class="n">ก่อน VAT</th><th class="n">VAT</th><th class="n">หัก ณ ที่จ่าย</th><th class="n">รวม</th></tr></thead>
        <tbody>${(d.lines || []).map(l => `<tr><td class="n">${esc(l.item)}</td><td>${esc(l.po || "")}</td><td>${esc(l.inv || "")}</td><td>${esc(fdate(l.invDate || ""))}</td><td>${esc(l.desc || "")}</td><td class="n">${money(l.total)}</td><td class="n">${money(l.vat)}</td><td class="n">${money(l.wht)}</td><td class="n">${money(l.grand)}</td></tr>`).join("") || `<tr><td colspan="9">ไม่มีรายการ</td></tr>`}</tbody></table>`
      + `<div class="tot"><div></div>
        <table><tbody>
          ${row("ก่อนภาษีมูลค่าเพิ่ม", money(h.total))}
          <tr><td><b>ยอดจ่าย</b></td><td class="n"><b>${money(h.grand)}</b></td></tr>
        </tbody></table></div>`
      + `<div class="words">${esc(bahtText(h.grand))}</div>` + sig("ผู้จ่าย", "ผู้รับเงิน", "ผู้มีอำนาจลงนาม");
  },
};

/* QR พร้อมเพย์ตามยอดใบ : แสดงเมื่อผู้จัดการเปิดพร้อมเพย์ที่หน้า ค่าตั้งบัญชี (ปิดอยู่ = 404 ไม่แสดง) */
async function promptPayQr(amount, ref) {
  if (!(amount > 0)) return;
  const r = await fetch("/api/account/promptpay.svg?amount=" + encodeURIComponent(amount)).catch(() => null);
  if (!r || !r.ok) return;
  const url = URL.createObjectURL(await r.blob());
  const box = document.createElement("div");
  box.className = "qr";
  box.innerHTML = `<img alt="QR พร้อมเพย์" src="${url}"><div>สแกนจ่ายด้วยพร้อมเพย์ ยอด ${money(amount)} บาท<br>กรุณาแจ้งเลขที่ ${esc(ref)} เมื่อโอนแล้ว</div>`;
  const w = document.querySelector("#doc .words");
  if (w) w.after(box);
}

try {
  if (!TITLE[kind]) throw new Error("ไม่รองรับเอกสารชนิดนี้");
  if (!no) throw new Error("ไม่ได้ระบุเลขที่เอกสาร");
  if (window.authReady) await authReady;
  const [r1, r2] = await Promise.all([
    fetch("/api/account/doc/" + encodeURIComponent(kind) + "/" + encodeURIComponent(no)),
    fetch("/api/quotation/form"),
  ]);
  const d = await r1.json(), f = await r2.json().catch(() => ({}));
  if (!r1.ok) throw new Error(d.error || r1.status);
  const h = d.head;
  let party = null;
  if (h.cid && (kind === "rv" || kind === "bl" || kind === "ct")) {
    const cr = await fetch("/api/customer/get?cid=" + encodeURIComponent(h.cid));
    if (cr.ok) party = await cr.json();
  }
  const c = party && party.customer || {};
  c.addresses = party && party.addresses || [];
  document.title = TITLE[kind][0] + " " + h.no;
  $("hTitle").textContent = "พิมพ์ " + TITLE[kind][0];
  $("doc").innerHTML = top(f, TITLE[kind], h) + BODY[kind](h, d, c);
  if (kind === "bl" && h.status !== "VOID") await promptPayQr(h.grand, h.no);
} catch (e) { $("doc").innerHTML = ""; $("msg").textContent = "โหลดไม่ได้: " + e.message; }
})();