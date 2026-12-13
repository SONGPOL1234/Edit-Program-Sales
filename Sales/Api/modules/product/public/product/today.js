(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
async function api(path) {
  const r = await fetch("/api/product/" + path);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
function table(cols, rows) {
  if (!rows.length) return `<p class="note">ไม่มีรายการ</p>`;
  return `<div class="gridwrap"><table class="grid"><thead><tr>${cols.map(c => `<th>${esc(c.t)}</th>`).join("")}</tr></thead><tbody>${
    rows.map(r => `<tr>${cols.map(c => `<td>${c.html ? c.html(r) : esc(r[c.k])}</td>`).join("")}</tr>`).join("")
  }</tbody></table></div>`;
}
const ST = { OUT: "หมด", LOW: "ต่ำกว่า ROP", INCOMING: "รอของเข้า" };
try {
  const d = await api("today");
  $("asof").textContent = (d.asOf || "") + " · ROP " + (d.rop || []).length
    + " · GP " + (d.gp || []).length + " · พอส่ง " + (d.ready || []).length
    + (d.unmapped ? " · ยังไม่จับคู่ " + d.unmapped + " บรรทัด" : "");
  $("unmap").innerHTML = d.unmapped
    ? `<p class="note"><b>${d.unmapped}</b> บรรทัดใบเสนอราคาที่ได้ PO แล้วยังไม่จับคู่ชื่อกับ SKU · <a class="btn sm primary" href="alias.html">จับคู่ชื่อเลย</a></p>`
    : `<p class="note">จับคู่ครบแล้ว</p>`;
  $("rop").innerHTML = table([
    { t: "SKU", html: r => `<b>${esc(r.sku)}</b>` }, { t: "ชื่อ", k: "name" },
    { t: "พร้อมขาย", k: "available" }, { t: "กำลังสั่ง", k: "onOrder" }, { t: "ROP", k: "rop" },
    { t: "สถานะ", html: r => `<span class="badge t-${r.st === "OUT" ? "danger" : r.st === "LOW" ? "warning" : "amber"}">${esc(ST[r.st] || r.st)}</span>` },
  ], d.rop || []);
  $("gp").innerHTML = table([
    { t: "SKU", k: "sku" }, { t: "ชื่อ", k: "name" }, { t: "ราคาที่ขอ", k: "price" },
    { t: "GP%", k: "gp" }, { t: "เกณฑ์", k: "minGp" }, { t: "QN", k: "qn" }, { t: "ผู้ขอ", k: "by" },
  ], d.gp || []);
  $("ready").innerHTML = table([
    { t: "QN", html: r => r.no ? `<a href="../quotation/?no=${encodeURIComponent(r.no)}"><b>${esc(r.no)}</b></a>` : "" },
    { t: "บรรทัด", k: "line" }, { t: "SKU", k: "sku" }, { t: "จำนวน", k: "qty" },
    { t: "ลูกค้า", k: "cust" }, { t: "Sale", k: "sale" }, { t: "PO", k: "po" },
    { t: "", html: r => r.no ? `<a class="btn sm" href="ship.html">ไปส่งของ</a>` : "" },
  ], d.ready || []);
  $("odd").innerHTML = table([
    { t: "SKU", k: "sku" }, { t: "ชื่อ", k: "name" }, { t: "คงเหลือ", k: "onHand" },
    { t: "จอง", k: "reserved" }, { t: "พร้อมขาย", k: "available" },
  ], d.odd || []);
  $("adj").innerHTML = table([
    { t: "วันที่", k: "date" }, { t: "SKU", k: "sku" }, { t: "จำนวน", k: "qty" },
    { t: "หมายเหตุ", k: "note" }, { t: "โดย", k: "by" },
  ], d.adjusts || []);
} catch (e) {
  $("asof").textContent = "โหลดไม่ได้: " + e.message;
}
})();
