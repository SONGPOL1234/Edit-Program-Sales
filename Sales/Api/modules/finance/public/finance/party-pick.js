/* ช่องชื่อผู้ขาย / ผู้รับเงินที่ค้นจากทะเบียน (ต้องโหลด listview.js ก่อน)
   PartyPick.bind(input, { tax: inputเลขภาษี, addr: inputที่อยู่, onPick: p => … })
   พิมพ์แล้วเลือกจากรายการ : ชื่อจากทะเบียนผู้ขายบัญชี ทะเบียนจัดซื้อ โปรแกรมเดิม และชื่อที่เคยใช้
   ใต้ช่องบอกว่าชื่อนี้มีเลขผู้เสียภาษีในทะเบียนหรือไม่ (รายงานภาษีซื้อจับเลขจากชื่อที่ตรงกันทุกตัวอักษร) */
(function () {
"use strict";
const esc = ListView.esc;
let seq = 0;
const fmtTax = t => t && t.length === 13 ? `${t[0]}-${t.slice(1, 5)}-${t.slice(5, 10)}-${t.slice(10, 12)}-${t[12]}` : t || "";
const SRC = { REG: "ทะเบียนผู้ขาย", PD: "ทะเบียนจัดซื้อ", OLD: "โปรแกรมเดิม", USED: "เคยใช้" };
function bind(input, o) {
  if (!input || input.dataset.pp) return;
  o = o || {};
  const id = "ppList" + (++seq);
  input.dataset.pp = "1";
  input.setAttribute("list", id);
  input.setAttribute("autocomplete", "off");
  const dl = document.createElement("datalist"); dl.id = id;
  const hint = document.createElement("div"); hint.className = "lmeta"; hint.setAttribute("aria-live", "polite");
  input.insertAdjacentElement("afterend", hint);
  input.insertAdjacentElement("afterend", dl);
  let rows = [], timer = 0, last = null;
  async function fetchList(q) {
    if (q === last) return; last = q;
    try {
      const r = await fetch("/api/account/parties/suggest?q=" + encodeURIComponent(q));
      if (!r.ok) return;
      rows = (await r.json()).rows || [];
      dl.innerHTML = rows.map(p => `<option value="${esc(p.name)}">${esc([p.taxId ? fmtTax(p.taxId) : "", SRC[p.src] || ""].filter(Boolean).join(" · "))}</option>`).join("");
      show();
    } catch (e) { /* ค้นไม่ได้ก็พิมพ์เองต่อได้ */ }
  }
  function show() {
    const v = input.value.trim();
    if (!v) { hint.innerHTML = ""; return; }
    const p = rows.find(x => x.name === v);
    const add = `<a href="tax.html?party=${encodeURIComponent(v)}#parties" target="_blank" rel="noopener">เพิ่มในทะเบียนผู้ขาย</a>`;
    if (!p) { hint.innerHTML = `ชื่อใหม่ ไม่อยู่ในทะเบียน · ${add}`; return; }
    if (p.registered && p.taxOk) hint.innerHTML = `<span class="badge t-success">ในทะเบียน</span> เลขผู้เสียภาษี ${esc(fmtTax(p.taxId))}${p.branch ? " สาขา " + esc(p.branch) : ""}`;
    else if (p.taxId) hint.innerHTML = `<span class="badge t-${p.taxOk ? "info" : "warning"}">${p.taxOk ? esc(SRC[p.src] || "") : "เลขภาษีไม่ผ่านหลักตรวจสอบ"}</span> เลขผู้เสียภาษี ${esc(fmtTax(p.taxId))}${p.registered ? "" : " · " + add}`;
    else hint.innerHTML = `<span class="badge t-warning">ยังไม่มีเลขผู้เสียภาษี</span> · ${add}`;
  }
  function pick() {
    const p = rows.find(x => x.name === input.value.trim());
    show();
    if (!p) return;
    if (o.tax && !o.tax.value && p.taxId) o.tax.value = p.taxId;
    if (o.addr && !o.addr.value && p.addr) o.addr.value = p.addr;
    if (o.onPick) o.onPick(p);
  }
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const v = input.value.trim();
    if (rows.some(x => x.name === v)) { pick(); return; }
    timer = setTimeout(() => fetchList(v.slice(0, 40)), 250);
  });
  input.addEventListener("change", pick);
  input.addEventListener("focus", () => { if (last == null) fetchList(input.value.trim().slice(0, 40)); else show(); });
}
window.PartyPick = { bind, refresh: input => { if (input) input.dispatchEvent(new Event("input")); } };
})();
