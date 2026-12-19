/* Same two-decimal inputs as sp_Qt_SaveDocument. Round each line before summing. */
(function () {
  "use strict";
  function cents(value) {
    const n = Number(value || 0);
    if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER / 100) throw new Error("ยอดเงินเกินช่วงที่รองรับ");
    return Math.round((n + Number.EPSILON * Math.abs(n)) * 100);
  }
  function amount(n) {
    if (!Number.isSafeInteger(n)) throw new Error("ยอดเงินเกินช่วงที่รองรับ");
    return n / 100;
  }
  function line(l) {
    const product = BigInt(cents(l.up)) * BigInt(cents(l.qty)) * BigInt(10000 - cents(l.disc));
    // SQL Server LineTotal: intermediate DECIMAL(38,6), then ROUND(...,2).
    const micro = (product + 50n) / 100n;
    return amount(Number((micro + 5000n) / 10000n));
  }
  const percent = (base, pct) => Number((BigInt(base) * BigInt(cents(pct)) + 5000n) / 10000n);
  function totals(q, vatRate) {
    let sum = 0;
    for (const l of q.lines || []) if (l.st !== "CANCEL") sum += cents(line(l));
    const mode = q.specialMode === "pct" ? "pct" : "baht";
    const pct = mode === "pct" ? Math.max(0, Math.min(100, amount(cents(q.specialPct)))) : 0;
    const discount = mode === "pct" ? percent(sum, pct) : Math.min(sum, Math.max(0, cents(q.special)));
    const net = sum - discount, vat = percent(net, vatRate);
    return { sub: amount(sum), special: amount(discount), net: amount(net), vat: amount(vat),
      grand: amount(net + vat), mode, pct };
  }
  const api = { line, totals, cents };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.QuoteMoney = api;
})();
