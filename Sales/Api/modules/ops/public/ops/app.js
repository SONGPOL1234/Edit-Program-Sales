(async function () {
"use strict";
const $ = id => document.getElementById(id);
const LV = ListView, esc = LV.esc, money = LV.money;
const ST = { OK: ["ปกติ", "success"], WARN: ["ต้องดู", "warning"], FAIL: ["ใช้ไม่ได้", "danger"] };
const MOD = { sales: "sales", crm: "crm", finance: "บัญชี", training: "training", repair: "repair", procurement: "procurement", ops: "งานตามเวลา" };
const OPEN = {
  "finance/open-invoice": ["../account/", "เปิดลูกหนี้"],
  "finance/overdue": ["../finance/collect.html", "เปิดทวงหนี้"],
  "finance/over-limit": ["../finance/collect.html", "เปิดเครดิต"],
};
const GROUPS = [
  ["G1", "Sales กลุ่ม 1", "Calibration Fee", "dashboard.html?g=G1"],
  ["G2", "Sales กลุ่ม 2", "Product Sale · Repair Fee · Training Fee", "dashboard.html?g=G2"],
  ["AD", "Admin กลุ่ม 1", "Calibration Fee", "dashboard.html?v=kpi"],
  ["A2", "Admin กลุ่ม 2", "Product Sale · Repair Fee · Training Fee", "dashboard.html?v=kpi"],
];
const GRADE = { A: "success", B: "info", C: "warning", D: "danger" };
const FEES = [[0, "Calibration Fee", "G1"], [3, "Product Sale", ""], [1, "Repair Fee", ""], [2, "Training Fee", ""], [4, "Rental", "R"]];
let period = new URLSearchParams(location.search).get("p") === "month" ? "month" : "year";
let dashPack = null, accNow = null, accPrev = null, scoreNow = null, scorePrev = null, stamp = "";
let work = null;
let arNow = null, arPrior = null;
const scoreCache = new Map();
const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const addDays = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return iso(d); };
const daySpan = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 864e5);
function asofOf() {
  return (dashPack && dashPack.asof) || (accNow && accNow.asof) || iso(new Date());
}
function currentRange(asof) {
  if (period === "month") return { from: asof.slice(0, 8) + "01", to: asof };
  return { from: asof.slice(0, 4) + "-01-01", to: asof };
}
function priorRange(from, to, asof) {
  if (from === asof.slice(0, 4) + "-01-01" && to === asof) return [(+asof.slice(0, 4) - 1) + "-01-01", (+asof.slice(0, 4) - 1) + asof.slice(4)];
  if (from === asof.slice(0, 8) + "01" && to === asof) {
    const end = new Date(asof + "T00:00:00");
    const prevEnd = new Date(end.getFullYear(), end.getMonth(), 0);
    const day = Math.min(end.getDate(), prevEnd.getDate());
    return [iso(new Date(prevEnd.getFullYear(), prevEnd.getMonth(), 1)), iso(new Date(prevEnd.getFullYear(), prevEnd.getMonth(), day))];
  }
  const len = daySpan(from, to);
  const prevTo = addDays(from, -1);
  return [addDays(prevTo, -len), prevTo];
}
function won(q) { return q.st === "PO" || q.st === "JOB" || q.st === "INV"; }
function feeStats(from, to, fee) {
  const quotes = (dashPack && dashPack.quotes) || [];
  const sent = quotes.filter(q => (q.fee || 0) === fee && q.sub && q.sub >= from && q.sub <= to);
  const got = sent.filter(won).length;
  const lost = sent.filter(q => q.st === "LOST").length;
  const po = quotes.filter(q => (q.fee || 0) === fee && won(q) && q.po && q.po >= from && q.po <= to);
  return {
    sent: sent.reduce((s, q) => s + (q.amount || 0), 0),
    wonAmt: po.reduce((s, q) => s + (q.order || q.amount || 0), 0),
    rate: (got + lost) ? got / (got + lost) : null,
  };
}
function quoteRate(from, to, fee) {
  const quotes = (dashPack && dashPack.quotes) || [];
  const sent = quotes.filter(q => (fee == null || (q.fee || 0) === fee) && q.sub && q.sub >= from && q.sub <= to);
  const got = sent.filter(won).length;
  const lost = sent.filter(q => q.st === "LOST").length;
  return (got + lost) ? got / (got + lost) : null;
}
async function api(path, post) {
  const r = await fetch(path, post ? { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || String(r.status));
  return j;
}
const list = ListView($("list"), {
  search: { ph: "โมดูล รายการ", keys: ["moduleName", "title", "detail"] },
  chips: { k: "status", tones: ST },
  kpis: [
    { l: "ปกติ", tone: "success", f: r => r.status === "OK" },
    { l: "ต้องดู", tone: "warning", f: r => r.status === "WARN" },
    { l: "ใช้ไม่ได้", tone: "danger", f: r => r.status === "FAIL" },
  ],
  cols: [
    { k: "moduleName", t: "โมดูล" },
    { k: "title", t: "ตรวจ", type: "key" },
    { k: "status", t: "สถานะ", type: "badge", tones: ST },
    { k: "detail", t: "ผล", wrap: true },
    { k: "open", t: "", html: r => r.href ? `<a href="${r.href}">${esc(r.open)}</a>` : "" },
    { k: "at", t: "เมื่อ" },
  ],
  title: "ผลการตรวจล่าสุด", unit: "รายการ", csvName: "Ops", empty: "ยังไม่มีการตรวจ",
});
const hist = ListView($("hist"), {
  search: { ph: "โมดูล รายการ", keys: ["moduleName", "title", "detail"] },
  chips: { k: "status", tones: ST },
  cols: [
    { k: "at", t: "เมื่อ" },
    { k: "moduleName", t: "โมดูล" },
    { k: "title", t: "ตรวจ" },
    { k: "status", t: "สถานะ", type: "badge", tones: ST },
    { k: "detail", t: "ผล", wrap: true },
    { k: "by", t: "โดย" },
  ],
  title: "ประวัติ", unit: "ครั้ง", csvName: "Ops_History", empty: "ยังไม่มีประวัติ", sort: { k: "at", desc: true }, limit: 200,
});
function paint(rows) {
  rows.forEach(r => {
    r.moduleName = MOD[r.module] || r.module;
    const link = OPEN[r.module + "/" + r.code];
    r.open = link ? link[1] : "";
    r.href = link ? link[0] : "";
  });
  return rows;
}
function sampleSale(name) {
  return /^(Test |sales [AB]$)|ตัวอย่าง/.test(name || "");
}
function earned(line) {
  if (!line || line.actual == null || line.target == null || !(line.weight > 0)) return null;
  let ratio = line.dir === "L" ? (line.actual <= 0 ? 1.2 : line.target / line.actual) : line.actual / line.target;
  if (ratio > 1.2) ratio = 1.2;
  return ratio * line.weight;
}
function gradeOf(score, weight) {
  if (score == null || weight < 50) return "";
  if (score >= 95) return "A";
  if (score >= 85) return "B";
  if (score >= 70) return "C";
  return "D";
}
function rollup(code, people, linesOf) {
  const rows = people.map(p => linesOf(p.sale).find(x => x.code === code)).filter(Boolean);
  const withData = rows.filter(x => x.actual != null);
  if (!withData.length) return null;
  const sample = withData[0];
  const nums = withData.map(x => x.num);
  const dens = withData.map(x => x.den);
  const same = nums.every(v => v != null) && dens.every(v => v != null) && nums.every(v => v === nums[0]) && dens.every(v => v === dens[0]);
  let actual = null, num = null, den = null;
  if (same) { actual = sample.actual; num = sample.num; den = sample.den; }
  else if (withData.every(x => x.den == null)) num = actual = withData.reduce((s, x) => s + (x.num || 0), 0);
  else if (withData.every(x => x.num != null && x.den > 0)) {
    num = withData.reduce((s, x) => s + x.num, 0);
    den = withData.reduce((s, x) => s + x.den, 0);
    const pct = (sample.unit || "").includes("%") || (sample.unit || "").includes("100");
    actual = pct ? 100 * num / den : num / den;
  } else {
    const w = withData.reduce((s, x) => s + (x.den || 1), 0);
    actual = withData.reduce((s, x) => s + x.actual * (x.den || 1), 0) / w;
  }
  const targets = withData.map(x => x.target).filter(t => t != null);
  let target = null;
  if (targets.length && withData.every(x => x.den == null)) target = targets.reduce((s, t) => s + t, 0);
  else if (targets.length) target = targets.every(t => t === targets[0]) ? targets[0] : targets.reduce((s, t) => s + t, 0) / targets.length;
  const counts = new Map();
  rows.forEach(x => counts.set(x.weight || 0, (counts.get(x.weight || 0) || 0) + 1));
  let weight = 0, n = -1;
  counts.forEach((c, w) => { if (c > n) { n = c; weight = w; } });
  return { actual, num, den, target, weight, dir: sample.dir, unit: sample.unit };
}
function deptOf(group, pack) {
  const people = (pack.people || []).filter(p => p.group === group && !sampleSale(p.sale));
  const linesOf = sale => (pack.lines || []).filter(x => x.group === group && x.sale === sale);
  const codes = [...new Set((pack.lines || []).filter(x => x.group === group && x.weight > 0).map(x => x.code))];
  const lines = codes.map(code => rollup(code, people, linesOf)).filter(Boolean);
  const used = lines.filter(x => earned(x) != null);
  const weight = used.reduce((s, x) => s + x.weight, 0);
  const score = weight ? 100 * used.reduce((s, x) => s + earned(x), 0) / weight : null;
  return { score, weight, grade: gradeOf(score, weight) };
}
function tile(href, label, value, sub, tone, mark) {
  return `<a class="kpi" href="${href}" style="--k:var(--${tone})"><div class="l">${esc(label)}</div><div class="v">${value}</div><div class="s">${esc(sub)}${mark || ""}</div></a>`;
}
function delta(now, prev, goodUp) {
  if (now == null || prev == null) return "";
  if (prev === 0) return now ? ` <span class="flat">ไม่มีฐานช่วงก่อน</span>` : ` <span class="flat">เท่าช่วงก่อน</span>`;
  const p = (now - prev) / Math.abs(prev) * 100;
  if (Math.abs(p) < 0.5) return ` <span class="flat">เท่าช่วงก่อน</span>`;
  const up = p > 0;
  return ` <span class="${(goodUp ? up : !up) ? "up" : "dn"}">${up ? "▲" : "▼"} ${Math.abs(p).toFixed(0)}%</span>`;
}
function dashHref(extra) {
  const asof = asofOf();
  const cur = currentRange(asof);
  const q = new URLSearchParams(Object.assign({ from: cur.from, to: cur.to }, extra));
  return "../kpi/dashboard.html?" + q.toString();
}
function renderBrief() {
  const acc = accNow;
  if (!acc) { $("brief").innerHTML = ""; return; }
  const open = acc.open || { n: 0, amount: 0 };
  const over = acc.overdue || { n: 0, amount: 0, maxDays: 0 };
  const collect = acc.collect || {};
  const score = acc.score || {};
  const prevCollect = accPrev && accPrev.collect;
  const prevScore = accPrev && accPrev.score;
  const yearNote = period === "month" ? "คิดทั้งปี" : "ทั้งปีนี้";
  const asof = asofOf();
  const cur = currentRange(asof);
  const [pf, pt] = priorRange(cur.from, cur.to, asof);
  const rate = quoteRate(cur.from, cur.to, null);
  const prevRate = quoteRate(pf, pt, null);
  const tone = GRADE[score.grade] || "brand";
  const linked = arMatches();
  const vs = linked ? "เทียบ " + LV.date(arPrior.date) : "ยอด ณ วันนี้";
  $("brief").innerHTML = [
    tile("../account/", "ลูกหนี้ค้าง", money(open.amount), open.n + " ใบ · " + vs, open.n ? "warning" : "success", linked ? delta(open.amount, arPrior.open.amount, false) : ""),
    tile("../finance/collect.html", "เกินกำหนด", money(over.amount), over.n + " ใบ · " + vs + (over.maxDays ? " · นานสุด " + over.maxDays + " วัน" : ""), over.n ? "danger" : "success", linked ? delta(over.amount, arPrior.overdue.amount, false) : ""),
    tile(dashHref({}), "อัตราได้ PO", rate == null ? "–" : Math.round(rate * 100) + "%", period === "month" ? "เดือนนี้ เทียบเดือนก่อน" : "ปีนี้ เทียบช่วงเดียวกันปีก่อน", rate == null ? "neutral" : rate >= 0.5 ? "success" : "warning", delta(rate, prevRate, true)),
    tile("../kpi/dashboard.html?v=acc", "เก็บเงินทันกำหนด", collect.pct == null ? "–" : collect.pct + "%", yearNote + " · เป้าตั้งแต่ 90%", collect.pct >= 90 ? "success" : "warning", period === "year" ? delta(collect.pct, prevCollect && prevCollect.pct, true) : ""),
    tile("../kpi/dashboard.html?v=acc", "KPI account", score.grade || "–", yearNote + (score.pct == null ? " · ยังไม่ให้เกรด" : " · คะแนน " + score.pct), tone, period === "year" ? delta(score.pct, prevScore && prevScore.pct, true) : ""),
  ].join("");
}
function gapCount(group, pack) {
  if (!pack || pack.allowed === false) return null;
  const people = (pack.people || []).filter(p => p.group === group && !sampleSale(p.sale));
  const linesOf = sale => (pack.lines || []).filter(x => x.group === group && x.sale === sale);
  const codes = [...new Set((pack.lines || []).filter(x => x.group === group && x.weight > 0).map(x => x.code))];
  return codes.filter(code => {
    const line = rollup(code, people, linesOf);
    return !line || line.actual == null;
  }).length;
}
function renderGroups() {
  const pack = scoreNow;
  const asof = asofOf();
  const cur = currentRange(asof);
  const q = "from=" + encodeURIComponent(cur.from) + "&to=" + encodeURIComponent(cur.to);
  if (!pack || pack.allowed === false) {
    $("groups").innerHTML = `<p class="note">${esc((pack && pack.error) || "กำลังจัดคะแนน…")}</p>`;
    return;
  }
  $("groups").innerHTML = GROUPS.map(([code, name, fees]) => {
    const d = deptOf(code, pack);
    const prev = scorePrev && scorePrev.allowed !== false ? deptOf(code, scorePrev) : null;
    const tone = GRADE[d.grade] || "neutral";
    const value = d.score == null ? "–" : Math.round(d.score) + (d.grade ? " " + d.grade : "");
    const miss = code === "AD" || code === "A2" ? gapCount(code, pack) : 0;
    const sub = miss ? "ขาด " + miss + " หัวข้อ" : fees + (d.weight < 50 ? " · น้ำหนักที่มีข้อมูลยังไม่ถึง 50" : "");
    const href = miss ? "../kpi/events.html" : "../kpi/dashboard.html?v=kpi&g=" + code + "&" + q;
    return tile(href, name, esc(value), sub, tone, delta(d.score, prev && prev.score, true));
  }).join("");
}
function renderFees() {
  if (!dashPack) { $("fees").innerHTML = `<p class="note">ยังโหลดยอดขายไม่ได้</p>`; return; }
  const asof = asofOf();
  const cur = currentRange(asof);
  const [pf, pt] = priorRange(cur.from, cur.to, asof);
  $("fees").innerHTML = FEES.map(([fee, name, g]) => {
    const a = feeStats(cur.from, cur.to, fee);
    const b = feeStats(pf, pt, fee);
    const href = dashHref(g ? { g } : { fee: String(fee) });
    const rate = a.rate == null ? "–" : Math.round(a.rate * 100) + "%";
    return tile(href, name, money(a.wonAmt), "ส่ง " + money(a.sent) + " · อัตรา " + rate, a.wonAmt ? "brand" : "neutral", delta(a.wonAmt, b.wonAmt, true));
  }).join("");
}
function watchLink(tone, title, detail, href) {
  return `<a href="${href}" style="--k:var(--${tone})"><span><span class="badge t-${tone}">ต้องดู</span> <span class="t">${esc(title)}</span></span><span class="d">${esc(detail)}</span></a>`;
}
function workItems() {
  const items = [];
  const p = work && work.pending;
  if (p) {
    if (p.approvals) items.push(watchLink("warning", "รออนุมัติใบ", p.approvals + " ใบ", "../quotation/approve.html"));
    if (p.reviews) items.push(watchLink("warning", "รอทบทวนสัญญา", p.reviews + " ใบ", "../quotation/review.html"));
    if (p.discrepancies) items.push(watchLink("danger", "ใบไม่ตรงสัญญา", p.discrepancies + " เรื่อง", "../quotation/review.html#disc"));
    if (p.followUps) items.push(watchLink("warning", "ถึงรอบติดตาม", p.followUps + " ใบ", "../quotation/#f=FU"));
    if (p.expired) items.push(watchLink("danger", "ราคาหมดอายุ", p.expired + " ใบ", "../quotation/#f=EXPX"));
  }
  const pendingWo = ((work && work.writeoffs) || []).filter(x => x.status === "P").length;
  if (pendingWo) items.push(watchLink("warning", "ตัดหนี้รออนุมัติ", pendingWo + " คำขอ", "../finance/writeoff.html"));
  const today = asofOf();
  const broken = ((work && work.chase) || []).filter(x => x.promise && x.promise < today).length;
  if (broken) items.push(watchLink("danger", "เลยวันนัดจ่าย", broken + " ใบ", "../finance/collect.html"));
  const bank = work && work.bank;
  if (bank && !(bank.rows || []).length) items.push(watchLink("warning", "เดินบัญชียังไม่บันทึก", "ปี " + (bank.year || today.slice(0, 4)), "../finance/bank.html"));
  const budget = work && work.budget;
  if (budget) {
    const month = Number(today.slice(5, 7)) || 0;
    const row = (budget.months || []).find(x => x.month === month);
    if (row && row.budgetIncome == null && row.budgetExpense == null) items.push(watchLink("warning", "เดือนนี้ยังไม่ตั้งงบ", "เดือน " + month, "../finance/budget.html"));
  }
  const repair = work && work.repair;
  if (repair) {
    const shop = repair.shop || {};
    const queue = ["RECV", "CHECK", "FIX", "DONE"].reduce((n, k) => n + (shop[k] || 0), 0);
    if (repair.waitingParts) items.push(watchLink("warning", "ซ่อมรออะไหล่", repair.waitingParts + " ใบ", "../repair/#part"));
    if (queue) items.push(watchLink("warning", "คิวช่างยังไม่ส่งคืน", queue + " ใบ", "../repair/#queue"));
  }
  const buy = work && work.buy;
  if (buy && buy.late) items.push(watchLink("danger", "ใบสั่งเลยกำหนดส่ง", buy.late + " ใบ", "../procurement/#late"));
  const short = ((work && work.demand && work.demand.rows) || []).filter(x => x.ready === false).length;
  if (short) items.push(watchLink("warning", "ลูกค้ารอของไม่พอส่ง", short + " รายการ", "../product/purchase.html#dm"));
  const unpaid = ((work && work.training && work.training.unpaid) || []).length;
  if (unpaid) items.push(watchLink("warning", "อบรมจบแล้วยังไม่ครบ", unpaid + " รายการ", "../training/#pay"));
  const overPay = work && work.payable && work.payable.overN;
  if (overPay) items.push(watchLink("danger", "เจ้าหนี้เกินกำหนด", overPay + " ใบ", "../finance/payable.html"));
  return items;
}
function renderWatch(rows) {
  const hot = rows.filter(r => r.status === "WARN" || r.status === "FAIL");
  const checks = hot.map(r => {
    const tone = r.status === "FAIL" ? "danger" : "warning";
    if (r.code === "close-month") {
      return `<div class="row" style="--k:var(--${tone})"><span><span class="badge t-${tone}">${esc(ST[r.status][0])}</span> <span class="t">${esc(r.title)}</span></span><span class="d">${esc(r.detail)}</span><button type="button" class="btn" data-close>ปิดเดือน</button></div>`;
    }
    const href = r.href || "#detail";
    return `<a href="${href}" style="--k:var(--${tone})"><span><span class="badge t-${tone}">${esc(ST[r.status][0])}</span> <span class="t">${esc(r.title)}</span></span><span class="d">${esc(r.detail)}</span></a>`;
  });
  const html = workItems().concat(checks).join("");
  $("watch").innerHTML = html || `<p class="note">ไม่มีเรื่องที่ต้องทำ</p>`;
}
function paintPeriod() {
  $("period").querySelectorAll("button").forEach(x => x.classList.toggle("on", x.dataset.p === period));
  const name = period === "month" ? "เดือนนี้" : "ปีนี้";
  const vs = period === "month" ? "เดือนก่อน" : "ช่วงเดียวกันปีก่อน";
  $("scoreHead").textContent = "คะแนนขาย · " + name;
  $("feeHead").textContent = "ยอดได้ PO · " + name + " เทียบ" + vs;
}
function renderLead(checkedAt) {
  const asof = asofOf();
  const cur = currentRange(asof);
  const open = (accNow && accNow.open) || { amount: 0 };
  const over = (accNow && accNow.overdue) || { amount: 0 };
  const arNote = arMatches() ? `ลูกหนี้เทียบ ${LV.date(arPrior.date)}` : "ลูกหนี้และหนี้เกินกำหนดเป็นยอดวันนี้";
  $("lead").textContent = `${LV.date(cur.from)} – ${LV.date(cur.to)} · ${arNote} · KPI account คิดทั้งปี · ลูกหนี้ค้าง ${money(open.amount)} · เกินกำหนด ${money(over.amount)}` + (checkedAt ? ` · ตรวจระบบ ${checkedAt}` : "");
}
function closeEnough(a, b) {
  return Math.abs(Number(a) - Number(b)) < 0.02;
}
function arMatches() {
  if (!arNow || !arPrior || !accNow || !accNow.open || !accNow.overdue) return false;
  return closeEnough(accNow.open.amount, arNow.open.amount)
    && closeEnough(accNow.open.n, arNow.open.n)
    && closeEnough(accNow.overdue.amount, arNow.overdue.amount)
    && closeEnough(accNow.overdue.n, arNow.overdue.n);
}
async function loadAr() {
  const asof = asofOf();
  const cur = currentRange(asof);
  const pt = priorRange(cur.from, cur.to, asof)[1];
  const [now, prev] = await Promise.all([
    api("/api/ops/ar-asof?date=" + encodeURIComponent(asof)).catch(() => null),
    api("/api/ops/ar-asof?date=" + encodeURIComponent(pt)).catch(() => null),
  ]);
  arNow = now;
  arPrior = prev;
}
async function scoreFor(from, to) {
  const key = from + "|" + to;
  if (scoreCache.has(key)) return scoreCache.get(key);
  const pack = await api("/api/crm/scorecard?" + new URLSearchParams({ from, to })).catch(e => ({ allowed: false, error: e.message }));
  scoreCache.set(key, pack);
  return pack;
}
async function loadScores() {
  const asof = asofOf();
  const cur = currentRange(asof);
  const [pf, pt] = priorRange(cur.from, cur.to, asof);
  $("groups").innerHTML = `<p class="note">กำลังจัดคะแนน…</p>`;
  const [now, prev] = await Promise.all([scoreFor(cur.from, cur.to), scoreFor(pf, pt)]);
  scoreNow = now;
  scorePrev = prev;
  renderGroups();
}
function paintStory(checkedAt) {
  paintPeriod();
  renderBrief();
  renderFees();
  renderLead(checkedAt);
}
async function show(ops) {
  stamp = ops.at || "";
  $("asof").textContent = (ops.db || "") + (stamp ? " · ตรวจเมื่อ " + stamp : "");
  const rows = paint(ops.rows || []);
  list.set(rows);
  renderWatch(rows);
  await loadAr();
  paintStory(stamp);
  await loadScores();
}
async function loadWork() {
  const [quote, wo, bank, budget, collect, repair, buy, demand, training, board] = await Promise.all([
    api("/api/quotation/dashboard").catch(() => null),
    api("/api/account/writeoff").catch(() => null),
    api("/api/account/bank").catch(() => null),
    api("/api/account/budget").catch(() => null),
    api("/api/account/collect").catch(() => null),
    api("/api/repair/").catch(() => null),
    api("/api/procurement/").catch(() => null),
    api("/api/procurement/demand").catch(() => null),
    api("/api/training/").catch(() => null),
    api("/api/account/board").catch(() => null),
  ]);
  work = {
    pending: quote && quote.pending,
    writeoffs: (wo && wo.rows) || [],
    bank,
    budget,
    chase: (collect && collect.chase) || [],
    repair,
    buy,
    demand,
    training,
    payable: board && board.payable,
  };
}
async function load() {
  $("err").textContent = "";
  const year = new Date().getFullYear();
  const [ops, acc, prevAcc, h, dash] = await Promise.all([
    api("/api/ops"),
    api("/api/kpi/account-kpi").catch(e => { $("err").textContent = e.message; return null; }),
    api("/api/kpi/account-kpi?year=" + (year - 1)).catch(() => null),
    api("/api/ops/history"),
    api("/api/kpi/sales-dashboard").catch(() => null),
    loadWork(),
  ]);
  accNow = acc;
  accPrev = prevAcc;
  dashPack = dash;
  hist.set(paint(h.rows || []));
  await show(ops);
  if (!list.all().length) await run();
}
async function run() {
  $("err").textContent = "";
  try {
    const j = await api("/api/ops/run", true);
    const rows = paint(j.rows || []);
    list.set(rows);
    renderWatch(rows);
    $("asof").textContent = (j.db || "") + (j.at ? " · ตรวจเมื่อ " + j.at : "");
    const h = await api("/api/ops/history");
    hist.set(paint(h.rows || []));
  } catch (e) { $("err").textContent = e.message; }
}
$("period").onclick = e => {
  const b = e.target.closest("[data-p]"); if (!b || b.dataset.p === period) return;
  period = b.dataset.p;
  const u = new URL(location.href);
  if (period === "month") u.searchParams.set("p", "month"); else u.searchParams.delete("p");
  history.replaceState(null, "", u);
  loadAr().then(() => { paintStory(stamp); return loadScores(); }).catch(err => { $("err").textContent = err.message; });
};
$("btnRun").onclick = () => run();
$("watch").onclick = e => {
  if (!e.target.closest("[data-close]")) return;
  closeMonth().catch(err => { $("err").textContent = err.message; });
};
let closing = false;
async function closeMonth() {
  if (closing) return;
  if (!confirm("ปิดผล KPI ของเดือนก่อน ปิดซ้ำได้ถ้าตัวเลขเปลี่ยน")) return;
  closing = true;
  $("err").textContent = "";
  try {
    const j = await api("/api/ops/close-month", true);
    const rows = paint(j.rows || []);
    list.set(rows);
    renderWatch(rows);
    $("asof").textContent = (j.db || "") + (j.at ? " · ตรวจเมื่อ " + j.at : "");
    const h = await api("/api/ops/history");
    hist.set(paint(h.rows || []));
  } finally { closing = false; }
}
$("btnShow").onclick = async () => {
  const on = !document.body.classList.contains("present");
  document.body.classList.toggle("present", on);
  $("btnShow").classList.toggle("on", on);
  try {
    if (on) await document.documentElement.requestFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
  } catch (e) { /* เบราว์เซอร์ไม่ให้เต็มจอ ก็ยังซ่อนตารางตรวจ */ }
};
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) {
    document.body.classList.remove("present");
    $("btnShow").classList.remove("on");
  }
});
load().catch(e => { $("err").textContent = e.message; $("asof").textContent = ""; $("lead").textContent = "จัดสรุปไม่ได้"; });
})();
