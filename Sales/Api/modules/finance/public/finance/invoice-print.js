/* พิมพ์ใบแจ้งหนี้ A4 : ใบในโปรแกรมเดิม และใบ IVN ของระบบนี้ (ร่าง / ยกเลิก มีคำกำกับบนกระดาษ)
   เปิดจากปุ่ม "พิมพ์ A4" ในหน้ารายละเอียด : invoice-print.html?no=IV00001/26 */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money, num = ListView.num, fdate = ListView.date;
const no = new URLSearchParams(location.search).get("no") || "";
$("bPrint").onclick = () => window.print();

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
  if (window.authReady) await authReady;
  if (!no) throw new Error("ไม่ได้ระบุเลขที่ใบแจ้งหนี้");
  const [r1, r2] = await Promise.all([
    fetch("/api/account/doc/iv/" + encodeURIComponent(no)),
    fetch("/api/quotation/form"),
  ]);
  const d = await r1.json(), f = await r2.json().catch(() => ({}));
  if (!r1.ok) throw new Error(d.error || r1.status);
  const h = d.head;
  let party = null;
  if (h.cid) {
    const cr = await fetch("/api/customer/get?cid=" + encodeURIComponent(h.cid));
    if (cr.ok) party = await cr.json();
  }
  const c = party && party.customer || {};
  const addr = billAddr(party && party.addresses);
  const extra = l => [l.manuf, l.model, l.range].filter(Boolean).join(" · ");
  document.title = "ใบแจ้งหนี้ " + h.no;
  $("doc").innerHTML = `
    <div class="top">
      ${f.logo ? `<img src="${esc(f.logo)}" alt="">` : `<div class="lg">LOGO</div>`}
      <div class="co"><b>${esc(f.coTh || "")}</b><br>${esc(f.coEn || "")}<br>${esc(f.addr || "")}<br>${esc(f.tel || "")}${f.tax ? "<br>เลขประจำตัวผู้เสียภาษี " + esc(f.tax) : ""}</div>
      <div class="ttl"><h2>ใบแจ้งหนี้</h2>INVOICE<br><span class="no">${esc(h.no)}</span>${h.book === "D" ? `<br><b class="err">ฉบับร่าง · ยังไม่ใช่เอกสารจริง</b>` : h.book === "V" ? `<br><b class="err">ยกเลิกแล้ว</b>` : ""}</div>
    </div>
    <div class="box">
      <div><span class="k">ลูกค้า</span><b>${esc([h.cid, h.cust].filter(Boolean).join(" "))}</b><br>
        ${addr ? `<span class="k">ที่อยู่</span>${esc(addr)}<br>` : ""}
        ${c.tax ? `<span class="k">เลขผู้เสียภาษี</span>${esc(c.tax)}${c.branch ? " สาขา " + esc(c.branch) : ""}<br>` : ""}
        ${h.subject ? `<span class="k">เรื่อง</span>${esc(h.subject)}` : ""}</div>
      <div><span class="k">วันที่</span>${esc(fdate(h.date))}<br>
        <span class="k">ครบกำหนด</span>${esc(fdate(h.due || ""))}<br>
        <span class="k">เงื่อนไข</span>${esc(h.payTerm || "")}<br>
        <span class="k">QN</span>${esc(h.qn || "")}<br>
        <span class="k">RN</span>${esc(h.rn || "")}<br>
        <span class="k">PO</span>${esc(h.po || "")}</div>
    </div>
    <table><thead><tr><th class="n">#</th><th>รายการ</th><th>หน่วย</th><th class="n">จำนวน</th><th class="n">ลด %</th><th class="n">ราคา/หน่วย</th><th class="n">จำนวนเงิน</th></tr></thead>
    <tbody>${(d.lines || []).map(l => `<tr><td class="n">${esc(l.item)}</td><td>${esc(l.desc || "")}${extra(l) ? `<br><span class="sub">${esc(extra(l))}</span>` : ""}</td><td>${esc(l.unit || "")}</td><td class="n">${num(l.qty)}</td><td class="n">${num(l.discPct)}</td><td class="n">${money(l.price)}</td><td class="n">${money(l.amount)}</td></tr>`).join("") || `<tr><td colspan="7">ไม่มีรายการ</td></tr>`}</tbody></table>
    ${(d.instruments || []).length ? `<table><thead><tr><th>Cal ID</th><th>ใบรับรอง</th><th>เครื่องมือ</th><th>S/N</th><th>RN</th><th class="n">ราคา</th></tr></thead>
    <tbody>${d.instruments.map(i => `<tr><td>${esc(i.calId || "")}</td><td>${esc(i.cert || "")}</td><td>${esc([i.desc, i.manuf, i.model].filter(Boolean).join(" · "))}</td><td>${esc(i.serial || "")}</td><td>${esc(i.rn || "")}</td><td class="n">${money(i.price)}</td></tr>`).join("")}</tbody></table>` : ""}
    <div class="tot"><div>
        ${h.comments || h.note ? `<div class="terms"><b>หมายเหตุ</b>\n${esc([h.comments, h.note].filter(Boolean).join("\n"))}</div>` : ""}
        ${h.whtPct ? `<div class="terms">ลูกค้าหัก ณ ที่จ่าย ${esc(h.whtPct)}% ตอนจ่าย ยอดในใบนี้ยังไม่หัก</div>` : ""}
      </div>
      <table><tbody>
        ${row("รวมเป็นเงิน", money(h.total))}
        ${h.discount ? row("ส่วนลด", money(h.discount)) : ""}
        ${row("ก่อนภาษีมูลค่าเพิ่ม", money(h.net))}
        ${row("ภาษีมูลค่าเพิ่ม" + (h.vatPct != null ? " " + num(h.vatPct) + "%" : ""), money(h.vat))}
        <tr><td><b>รวมทั้งสิ้น</b></td><td class="n"><b>${money(h.grand)}</b></td></tr>
      </tbody></table></div>
    <div class="words">${esc(bahtText(h.grand))}</div>
    <div class="sig">
      <div><div class="ln">ผู้รับ<br>${esc(h.receiver || "")}</div></div>
      <div><div class="ln">ผู้ส่งมอบ<br>${esc(h.deliverer || "")}</div></div>
      <div><div class="ln">ผู้มีอำนาจลงนาม</div></div>
    </div>`;
  if (!h.paid && h.status !== "VOID") await promptPayQr(h.grand, h.no);
} catch (e) { $("doc").innerHTML = ""; $("msg").textContent = "โหลดไม่ได้: " + e.message; }
})();
