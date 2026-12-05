(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
try {
  const [arRes, bRes] = await Promise.all([fetch("/api/account/data"), fetch("/api/account/board")]);
  const ar = await arRes.json();
  const b = await bRes.json();
  if (!arRes.ok) throw new Error(ar.error || arRes.status);
  if (!bRes.ok) throw new Error(b.error || bRes.status);
  const F = {}; ar.fields.forEach((f, i) => F[f] = i);
  const rows = ar.rows.map(r => ({ st: r[F.Status], amount: r[F.Amount], days: r[F.Days], tax: r[F.TaxInvoiceDate] || "" }));
  const pay = ar.payDays || 30;
  const month = (ar.asof || "").slice(0, 7);
  const open = rows.filter(x => x.st !== "PAID");
  const over = open.filter(x => x.days > pay);
  const paid = rows.filter(x => x.st === "PAID");
  const paidMonth = paid.filter(x => x.tax.slice(0, 7) === month);
  const sum = list => list.reduce((a, x) => a + x.amount, 0);
  $("asof").textContent = "ลูกหนี้ ณ " + (ar.asof || "");
  $("kpis").innerHTML = [
    ["ค้างชำระ", money(sum(open)), open.length + " ใบ", "k-wait"],
    ["เกินกำหนด", money(sum(over)), over.length + " ใบ", "k-over"],
    ["รับเดือนนี้", money(sum(paidMonth)), paidMonth.length + " ใบ · ทั้งก้อน " + money(sum(paid)), "k-ok"],
    ["กำไรสินค้า", money(b.product.gp), "จากรายการที่ขายแล้ว", "k-amt"],
  ].map(([l, v, s, c]) => `<div class="kpi ${c}"><div class="l">${l}</div><div class="v">${esc(v)}</div><div class="s">${esc(s)}</div></div>`).join("");
  $("won").innerHTML = b.won.map(x => `<tr><td>${esc(x.type)}</td><td class="r">${x.n}</td><td class="r">${money(x.amount)}</td></tr>`).join("");
  $("jobs").innerHTML = b.jobs.map(x => `<tr><td>${esc(x.no)}</td><td>${esc(x.type)}</td><td>${esc(x.cust)}</td><td class="r">${money(x.sales)}</td><td class="r">${money(x.cost)}</td><td class="r">${money(x.gp)}</td><td class="r">${x.gpPct == null ? "" : x.gpPct}</td></tr>`).join("")
    || `<tr><td colspan="7" class="note">ยังไม่มีใบที่ได้งานและกรอกต้นทุน</td></tr>`;
  $("prod").textContent = "สินค้าที่ขายแล้ว ยอด " + money(b.product.sales) + " ต้นทุน " + money(b.product.cost) + " กำไร " + money(b.product.gp);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
