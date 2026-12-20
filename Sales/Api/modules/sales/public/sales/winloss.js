(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money;
const pct = v => v == null ? "–" : v + "%";
const tone = v => v == null ? "neutral" : v >= 60 ? "success" : v >= 40 ? "warning" : "danger";
/* ตารางสรุปเล็ก : กลุ่ม · ส่ง · ได้ · แพ้ · รอ · อัตราชนะ (มีแถบ) · ยอดที่ได้ */
function table(rows, opt) {
  opt = opt || {};
  if (!rows.length) return `<p class="note">ไม่มีข้อมูลในช่วงนี้</p>`;
  return `<div class="gridwrap"><table class="grid"><thead><tr><th>${esc(opt.head || "กลุ่ม")}</th><th class="r">ส่ง</th><th class="r">ได้</th><th class="r">แพ้</th>
    ${opt.open === false ? "" : `<th class="r">รอ</th>`}<th>อัตราชนะ</th>${opt.extra ? `<th class="r">${esc(opt.extra[0])}</th>` : ""}${opt.amount === false ? "" : `<th class="r">ยอดที่ได้</th>`}</tr></thead><tbody>
    ${rows.map(x => `<tr><td>${esc(x.label)}</td><td class="r">${x.n}</td><td class="r">${x.won}</td><td class="r">${x.lost}</td>
      ${opt.open === false ? "" : `<td class="r">${x.open}</td>`}
      <td><span class="badge t-${tone(x.rate)}">${pct(x.rate)}</span><span class="meter" style="--k:var(--${tone(x.rate) === "neutral" ? "muted" : tone(x.rate)})"><i style="width:${x.rate || 0}%"></i></span></td>
      ${opt.extra ? `<td class="r">${opt.extra[1](x)}</td>` : ""}${opt.amount === false ? "" : `<td class="r">${money(x.wonAmt)}</td>`}</tr>`).join("")}
    </tbody></table></div>`;
}
const lost = ListView($("lost"), {
  search: { ph: "QN ลูกค้า เหตุผล", keys: ["no", "cid", "cust", "reason", "note"] },
  selects: [{ k: "reason", label: "เหตุผล", all: "ทุกเหตุผล" }, { k: "sale", label: "Sale", all: "ทุกคน" }],
  cols: [{ k: "no", t: "QN", html: x => `<a href="../quotation-calibration/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "type", t: "ธุรกิจ" }, { k: "submit", t: "ส่งเมื่อ", type: "date" },
    { k: "reason", t: "เหตุผล", wrap: true, html: x => `${esc(x.reason)}${x.note ? `<span class="age">${esc(x.note)}</span>` : ""}`, csv: x => x.reason + (x.note ? " · " + x.note : "") },
    { k: "touches", t: "ติดตาม (ครั้ง)", type: "num" }, { k: "disc", t: "ส่วนลดทั้งใบ %", type: "num" },
    { k: "amount", t: "มูลค่า", type: "money" }, { k: "sale", t: "Sale" }],
  title: "ใบที่ไม่ได้งาน", unit: "ใบ", sum: "amount", csvName: "Quote_Lost", empty: "ไม่มีใบที่ไม่ได้งานในช่วงนี้", sort: { k: "amount", desc: true },
});
let first = true;
async function load() {
  const p = new URLSearchParams({ months: $("months").value });
  if ($("sale").value) p.set("sale", $("sale").value);
  $("asof").textContent = "กำลังโหลด…";
  try {
    const r = await fetch("/api/quotation/winloss?" + p);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.status);
    if (first && d.seeAll) {
      $("saleBox").hidden = false;
      $("sale").insertAdjacentHTML("beforeend", (d.sales || []).map(s => `<option>${esc(s)}</option>`).join(""));
    }
    first = false;
    const s = d.summary;
    const fmtD = v => v == null ? "–" : Math.round(v) + " วัน";
    $("kpis").innerHTML = [
      ["อัตราชนะ", pct(s.rate), `ได้ ${s.won} · แพ้ ${s.lost} · รอ ${s.open} ใบ`, tone(s.rate) === "neutral" ? "brand" : tone(s.rate)],
      ["ยอดที่ได้งาน", money(s.wonAmt), `จากที่ส่ง ${money(s.amount)}`, "success"],
      ["ยอดที่แพ้", money(s.lostAmt), `${s.lost} ใบ`, "danger"],
      ["เวลาจากส่งถึงได้ PO", fmtD(s.wonDays), "เฉลี่ยของใบที่ได้งาน", "info"],
      ["ส่วนลดทั้งใบเฉลี่ย", s.wonDisc == null && s.lostDisc == null ? "–" : `${s.wonDisc ?? 0}% / ${s.lostDisc ?? 0}%`, "ใบที่ได้ / ใบที่แพ้", "teal"],
    ].map(k => `<div class="kpi" style="--k:var(--${k[3]})"><div class="l">${esc(k[0])}</div><div class="v">${esc(k[1])}</div><div class="s">${esc(k[2])}</div></div>`).join("");
    $("tTouch").innerHTML = table(d.byTouch, { head: "ติดตาม", open: false, amount: false })
      + `<p class="note">นับเฉพาะใบที่ปิดแล้ว (ได้หรือแพ้) · ถ้าใบที่ติดตามหลายครั้งชนะมากกว่า แปลว่าการติดตามช่วยปิดงาน</p>`;
    $("tBand").innerHTML = table(d.byBand, { head: "มูลค่าใบ", extra: ["แพ้ด้านราคา", x => x.lostPrice] });
    $("tCust").innerHTML = table(d.byCustomer, { head: "ลูกค้า" });
    $("tSource").innerHTML = table(d.bySource, { head: "ที่มา" });
    $("tType").innerHTML = table(d.byType, { head: "ประเภท" });
    $("tReason").innerHTML = d.lostReasons.length ? `<div class="gridwrap"><table class="grid"><thead><tr><th>เหตุผล</th><th class="r">ใบ</th><th class="r">มูลค่า</th></tr></thead><tbody>
      ${d.lostReasons.map(x => `<tr><td>${esc(x.text)}</td><td class="r">${x.n}</td><td class="r">${money(x.amount)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="note">ไม่มีใบที่ไม่ได้งานในช่วงนี้</p>`;
    $("tPipe").innerHTML = d.pipeline.length ? `<div class="gridwrap"><table class="grid"><thead><tr><th>ที่มา</th><th class="r">โอกาส</th><th class="r">ได้</th><th class="r">แพ้</th><th class="r">ยังเปิด</th><th>อัตราชนะ</th><th class="r">วันเฉลี่ยถึงปิด</th></tr></thead><tbody>
      ${d.pipeline.map(x => `<tr><td>${esc(x.label)}</td><td class="r">${x.n}</td><td class="r">${x.won}</td><td class="r">${x.lost}</td><td class="r">${x.open}</td>
        <td><span class="badge t-${tone(x.rate)}">${pct(x.rate)}</span></td><td class="r">${x.days == null ? "–" : Math.round(x.days)}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="note">ยังไม่มีโอกาสขายในไปป์ไลน์ช่วงนี้</p>`;
    lost.set(d.lostRows || []);
    $("asof").textContent = `ส่งใบตั้งแต่ ${window.fmtDate ? window.fmtDate(d.from) : d.from} · ${s.n} ใบ` + (d.sale ? " · " + d.sale : "");
  } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
}
$("months").addEventListener("change", load);
$("sale").addEventListener("change", load);
load();
})();
