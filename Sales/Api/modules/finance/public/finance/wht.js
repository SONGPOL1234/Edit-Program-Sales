/* หน้า 50 ทวิ : รายการของเดิม + ที่ระบบนี้ออก (DocView)  ออก / ยกเลิก / พิมพ์ ได้เมื่อผู้จัดการตั้งให้ระบบนี้ออก WH (หน้า ผู้ออกเอกสาร)
   เปิดฟอร์มพร้อมค่าจากหน้าอื่น : wht.html?new=1&srcKind=EXP&srcRef=12&payee=…&base=…&date=… */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const dNew = ListView.dialog("dNew"), dVoid = ListView.dialog("dVoid");
let series = null, voidId = null;
const on = () => series && series.issuer === "SALES";

const dv = DocView($("list"), "wh", {
  actions: [{ t: "+ ออกหนังสือรับรอง", cls: "primary", id: "bNew", on: () => openNew({}) }],
});
DocView.extra.wh = (h, box) => {
  if (h.src !== "SALES") return;
  box.innerHTML = `<a class="btn" href="whcert.html?id=${h.id}" target="_blank">พิมพ์ 50 ทวิ</a> `
    + (h.status === "OK" ? `<button class="btn danger" data-void="${h.id}" data-no="${esc(h.no)}">ยกเลิก</button>` : "");
  const b = box.querySelector("[data-void]");
  if (b) b.onclick = () => { voidId = +b.dataset.void; $("vT").textContent = "ยกเลิก " + b.dataset.no; $("vWhy").value = ""; dVoid.open(); };
};

function calc() {
  const base = +$("nBase").value || 0, pct = +$("nPct").value || 0, tax = $("nTax").value.replace(/\D/g, "");
  const form = tax.length === 13 ? (tax[0] === "0" ? "ภ.ง.ด.53 (นิติบุคคล)" : "ภ.ง.ด.3 (บุคคลธรรมดา)") : "ใส่เลข 13 หลักเพื่อเลือกแบบ";
  $("nCalc").textContent = `ภาษีที่หัก ${money(Math.round(base * pct) / 100)} บาท · ${form}`;
}
["nBase", "nPct", "nTax"].forEach(k => $(k).addEventListener("input", calc));
PartyPick.bind($("nPayee"), { tax: $("nTax"), addr: $("nAddr"), onPick: () => calc() });
function openNew(p) {
  if (!on()) { alert("หนังสือรับรองหัก ณ ที่จ่ายยังออกในโปรแกรมเดิม : ผู้จัดการตั้งให้ระบบนี้ออกได้ที่หน้า ผู้ออกเอกสาร"); return; }
  $("nDate").value = p.date || new Date().toISOString().slice(0, 10);
  $("nPayee").value = p.payee || ""; $("nTax").value = p.taxNo || ""; $("nAddr").value = p.addr || "";
  $("nIncome").value = p.income || "ค่าบริการ"; $("nMode").value = "1";
  $("nBase").value = p.base || ""; $("nPct").value = p.pct || 3;
  $("nSrc").value = p.srcKind || ""; $("nRef").value = p.srcRef || ""; $("nNote").value = "";
  calc(); PartyPick.refresh($("nPayee")); dNew.open();
}
$("nSave").onclick = async () => {
  try {
    const r = await api("/api/account/wht", {
      date: $("nDate").value, payee: $("nPayee").value, taxNo: $("nTax").value, addr: $("nAddr").value, income: $("nIncome").value,
      payMode: +$("nMode").value, base: $("nBase").value, pct: $("nPct").value, srcKind: $("nSrc").value, srcRef: $("nRef").value, note: $("nNote").value,
    });
    dNew.close();
    await dv.load();
    DocView.show("wh", r.no);
  } catch (e) { dNew.err(e.message); }
};
$("vSave").onclick = async () => {
  try { await api("/api/account/wht-void", { id: voidId, reason: $("vWhy").value }); dVoid.close(); document.getElementById("docDlg").classList.remove("show"); await dv.load(); }
  catch (e) { dVoid.err(e.message); }
};

try {
  if (window.authReady) await authReady;
  series = (await api("/api/account/series")).rows.find(x => x.kind === "WH");
  const b = $("bNew");
  if (b) { b.disabled = !on(); b.title = on() ? "" : "ยังออกในโปรแกรมเดิม"; }
  $("mode").innerHTML = on()
    ? `ระบบนี้ออกหนังสือรับรองตั้งแต่ ${esc(ListView.date(series.onFrom))} · เลขต่อจากเลขสุดท้ายของปีในโปรแกรมเดิม`
      + (series.legacyAfter ? ` <span class="badge t-danger">โปรแกรมเดิมยังออกใบหลังวันเริ่ม ${series.legacyAfter} ใบ : เลขอาจชน</span>` : "")
    : `ยังออกในโปรแกรมเดิม (หน้านี้อ่านอย่างเดียว) · ย้ายมาออกที่ระบบนี้ได้ที่ <a href="issuer.html">ผู้ออกเอกสาร</a>`;
  const p = new URLSearchParams(location.search);
  if (p.get("new") && on()) openNew(Object.fromEntries(p));
} catch (e) { $("mode").textContent = "อ่านสถานะผู้ออกเอกสารไม่ได้: " + e.message; }
})();
