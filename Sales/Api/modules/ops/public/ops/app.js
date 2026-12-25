(async function () {
"use strict";
/* สรุปผู้บริหาร : แท็บภาพรวม (เงิน ขาย คะแนนทีม + เรื่องที่ต้องทำ) รายงานแต่ละโมดูล สุขภาพระบบ สรุปรายสัปดาห์ ประวัติการตรวจ */
const $ = id => document.getElementById(id);
const LV = ListView, esc = LV.esc, money = LV.money;
const money0 = v => Math.round(+v || 0).toLocaleString("en-US");
const ST = { OK: ["ปกติ", "success"], WARN: ["ต้องดู", "warning"], FAIL: ["ใช้ไม่ได้", "danger"] };
const MOD = { sales: "sales", crm: "crm", finance: "บัญชี", training: "training", repair: "repair", procurement: "procurement", ops: "งานตามเวลา" };
/* ฝ่ายที่รับผิดชอบเรื่องจากผลตรวจของแต่ละโมดูล */
const DEPT_OF = { sales: "ขาย", crm: "ขาย", finance: "บัญชี", training: "อบรม", repair: "ซ่อม", procurement: "จัดซื้อ", ops: "ระบบ" };
const DEPTS = ["ขาย", "บัญชี", "ซ่อม", "จัดซื้อ", "อบรม", "ระบบ"];
const OPEN = {
  "finance/open-invoice": ["../account/", "เปิดลูกหนี้"],
  "finance/overdue": ["../finance/collect.html", "เปิดทวงหนี้"],
  "finance/over-limit": ["../finance/collect.html", "เปิดเครดิต"],
};
const GROUPS = [
  ["G1", "Sales กลุ่ม 1", "Calibration Fee"],
];
const GRADE = { A: "success", B: "info", C: "warning", D: "danger" };
const FEES = [[0, "Calibration Fee", "G1"], [3, "Product Sale", ""], [1, "Repair Fee", ""], [2, "Training Fee", ""], [4, "Rental", "R"]];
const TH_MONTH = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const REFRESH_MS = 5 * 60 * 1000;

const qs = new URLSearchParams(location.search);
let period = ["month", "custom"].includes(qs.get("p")) ? qs.get("p") : "year";
let cFrom = qs.get("from") || "", cTo = qs.get("to") || "";
if (period === "custom" && !(cFrom && cTo && cFrom <= cTo)) period = "year";
let dashPack = null, accNow = null, accPrev = null, scoreNow = null, scorePrev = null, stamp = "";
let work = null, checks = [], failed = [], dept = "all", weekLoaded = false, modLoaded = false, timer = null;
let arNow = null, arPrior = null;
const scoreCache = new Map();

/* ---------- วันที่และช่วงเวลา ---------- */
const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const addDays = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return iso(d); };
const daySpan = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 864e5);
const monthName = s => TH_MONTH[+s.slice(5, 7) - 1] + " " + (+s.slice(0, 4) + 543);
function asofOf() {
  return (dashPack && dashPack.asof) || (accNow && accNow.asof) || iso(new Date());
}
function currentRange(asof) {
  if (period === "custom") return { from: cFrom, to: cTo };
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
function lastMonth(asof) {
  const d = new Date(asof + "T00:00:00");
  const end = new Date(d.getFullYear(), d.getMonth(), 0);
  return { from: iso(new Date(end.getFullYear(), end.getMonth(), 1)), to: iso(end) };
}
function periodWords() {
  const asof = asofOf(), cur = currentRange(asof), [pf, pt] = priorRange(cur.from, cur.to, asof);
  const span = `${LV.date(cur.from)} – ${LV.date(cur.to)}`;
  const vs = `${LV.date(pf)} – ${LV.date(pt)}`;
  if (period === "month") return { short: "เดือนนี้", note: `เดือนนี้ (${span}) เทียบ ${vs}` };
  if (period === "year") return { short: "ปีนี้", note: `ปีนี้ (${span}) เทียบช่วงเดียวกันปีก่อน` };
  return { short: "ช่วงที่เลือก", note: `${span} เทียบช่วงยาวเท่ากันก่อนหน้า (${vs})` };
}

/* ---------- ยอดขายจากแพ็กแดชบอร์ด ---------- */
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
/* แหล่งข้อมูลที่โหลดไม่ได้ต้องบอกผู้ใช้ ไม่ให้เรื่องหายไปเงียบ ๆ */
const src = (name, p) => p.catch(() => { if (!failed.includes(name)) failed.push(name); return null; });

/* ---------- ตารางสุขภาพระบบและประวัติ ---------- */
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
  actions: [{ t: "ตรวจตอนนี้", cls: "primary", on: () => run() }],
});
const hist = ListView($("histList"), {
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
const weekLate = ListView($("weekLate"), {
  cols: [
    { k: "no", t: "ใบแจ้งหนี้", type: "key" },
    { k: "name", t: "ลูกค้า" },
    { k: "amount", t: "ยอด", type: "money" },
    { k: "due", t: "ครบกำหนด", type: "date" },
    { k: "days", t: "เกินมา (วัน)", type: "num" },
  ],
  title: "ใบเกินกำหนดยอดสูง", unit: "ใบ", sum: "amount", csvName: "Weekly_Overdue", empty: "ไม่มีใบเกินกำหนด", sort: { k: "amount", desc: true },
  url: false,
  /* คลิกแถวไปหน้าอายุหนี้ที่ค้นเลขใบนี้ไว้ ทวงต่อได้เลย */
  onRow: x => { location.href = "../finance/collect.html?q=" + encodeURIComponent(x.no) + "#aging"; },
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

/* ---------- คะแนน KPI (คิดแบบเดียวกับสกอร์การ์ด) ---------- */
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
  let actual, num = null, den = null;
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
/* ---------- ชิ้นส่วนการ์ด ---------- */
/* เทียบช่วงก่อน : mode "pct" = เปลี่ยนกี่ %  "pt" = ต่างกันกี่จุด (อัตรา คะแนน)  มีคำ ดีขึ้น / แย่ลง กำกับเสมอ */
function delta(now, prev, goodUp, mode) {
  if (now == null || prev == null) return "";
  let d;
  if (mode === "pt") d = now - prev;
  else {
    if (prev === 0) return now ? `<span class="flat">ไม่มีฐานช่วงก่อน</span>` : `<span class="flat">เท่าช่วงก่อน</span>`;
    d = (now - prev) / Math.abs(prev) * 100;
  }
  if (Math.abs(d) < 0.5) return `<span class="flat">เท่าช่วงก่อน</span>`;
  const up = d > 0, good = goodUp ? up : !up;
  return `<span class="${good ? "up" : "dn"}">${up ? "▲" : "▼"} ${Math.abs(d).toFixed(0)}${mode === "pt" ? " จุด" : "%"} ${good ? "ดีขึ้น" : "แย่ลง"}</span>`;
}
function tile(o) {
  const scope = o.scope ? `<span class="badge t-neutral tag-r">${esc(o.scope)}</span>` : "";
  return `<a class="kpi ${o.cls || ""}" href="${o.href}" style="--k:var(--${o.tone})"><div class="l">${scope}${esc(o.label)}</div>`
    + `<div class="v">${o.value}</div>${o.extra || ""}<div class="s">${o.sub || ""}</div></a>`;
}
const join = parts => parts.filter(Boolean).join(" · ");
function dashHref(extra) {
  const cur = currentRange(asofOf());
  const q = new URLSearchParams(Object.assign({ from: cur.from, to: cur.to }, extra));
  return "../kpi/dashboard.html?" + q.toString();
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

/* ---------- ภาพรวม : เงิน ---------- */
function renderMoney() {
  const acc = accNow;
  if (!acc) { $("money").innerHTML = `<p class="note">ยังโหลดข้อมูลลูกหนี้ไม่ได้</p>`; $("moneyNote").textContent = ""; return; }
  const open = acc.open || { n: 0, amount: 0 };
  const over = acc.overdue || { n: 0, amount: 0, maxDays: 0 };
  const collect = acc.collect || {};
  const prevCollect = accPrev && accPrev.collect;
  const linked = arMatches();
  $("moneyNote").textContent = linked ? "ลูกหนี้เทียบยอด ณ " + LV.date(arPrior.date) : "ลูกหนี้เป็นยอด ณ วันนี้";
  const pct = collect.pct;
  const gap = pct == null ? "" : pct >= 90 ? "ถึงเป้าแล้ว" : "ขาดอีก " + Math.ceil(90 - pct) + " จุด";
  $("money").innerHTML = [
    tile({ href: "../account/", label: "ลูกหนี้ค้าง", scope: "ณ วันนี้", value: money(open.amount), tone: open.n ? "warning" : "success",
      sub: join([open.n + " ใบ", linked ? delta(open.amount, arPrior.open.amount, false) : ""]) }),
    tile({ href: "../finance/collect.html", label: "เกินกำหนด", scope: "ณ วันนี้", value: money(over.amount), tone: over.n ? "danger" : "success", cls: over.n ? "hot" : "",
      sub: join([over.n + " ใบ", over.maxDays ? "นานสุด " + over.maxDays + " วัน" : "", linked ? delta(over.amount, arPrior.overdue.amount, false) : ""]) }),
    tile({ href: "../finance/collect.html", label: "เก็บเงินทันกำหนด", scope: "ทั้งปี", value: pct == null ? "–" : pct + "%", tone: pct >= 90 ? "success" : "warning",
      extra: pct == null ? "" : `<div class="meter wide"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i><b style="left:90%"></b></div>`,
      sub: join(["เป้า 90%", gap, delta(pct, prevCollect && prevCollect.pct, true, "pt")]) }),
  ].join("");
}

/* ---------- ภาพรวม : ขาย ---------- */
function renderFees() {
  const w = periodWords();
  $("salesNote").textContent = w.note;
  if (!dashPack) { $("fees").innerHTML = `<p class="note">ยังโหลดยอดขายไม่ได้</p>`; $("salesRate").innerHTML = ""; return; }
  const asof = asofOf(), cur = currentRange(asof), [pf, pt] = priorRange(cur.from, cur.to, asof);
  const rate = quoteRate(cur.from, cur.to, null), prevRate = quoteRate(pf, pt, null);
  $("salesRate").innerHTML = rate == null ? "" : `<a href="${dashHref({})}">อัตราได้ PO รวม <b>${Math.round(rate * 100)}%</b></a> `
    + (prevRate == null ? "" : delta(rate * 100, prevRate * 100, true, "pt"));
  const rows = FEES.map(([fee, name, g]) => ({ name, g, fee, a: feeStats(cur.from, cur.to, fee), b: feeStats(pf, pt, fee) }));
  const max = Math.max(1, ...rows.map(r => r.a.wonAmt));
  $("fees").innerHTML = `<div style="overflow-x:auto"><table class="fees"><thead><tr><th>ค่าบริการ</th><th class="r">ส่งใบ</th><th class="r">ได้ PO</th>`
    + `<th>สัดส่วนยอดได้ PO</th><th class="r">อัตรา</th><th class="r">เทียบช่วงก่อน</th></tr></thead><tbody>`
    + rows.map(r => `<tr><td><a href="${dashHref(r.g ? { g: r.g } : { fee: String(r.fee) })}">${esc(r.name)}</a></td>`
      + `<td class="r">${money0(r.a.sent)}</td><td class="r"><b>${money0(r.a.wonAmt)}</b></td>`
      + `<td class="bar"><div class="meter wide"><i style="width:${(100 * r.a.wonAmt / max).toFixed(1)}%"></i></div></td>`
      + `<td class="r">${r.a.rate == null ? "–" : Math.round(r.a.rate * 100) + "%"}</td>`
      + `<td class="r">${delta(r.a.wonAmt, r.b.wonAmt, true) || "–"}</td></tr>`).join("")
    + `</tbody></table></div>`;
}

/* ---------- ภาพรวม : คะแนนทีม ---------- */
function renderGroups() {
  const pack = scoreNow;
  $("teamNote").textContent = periodWords().short + " · ให้เกรดเมื่อหัวข้อที่มีข้อมูลรวมน้ำหนักได้ 50 ขึ้นไป";
  const cur = currentRange(asofOf());
  const q = "from=" + encodeURIComponent(cur.from) + "&to=" + encodeURIComponent(cur.to);
  if (!pack || pack.allowed === false) {
    $("groups").innerHTML = `<p class="note">${esc((pack && pack.error) || "กำลังจัดคะแนน…")}</p>`;
    return;
  }
  $("groups").innerHTML = GROUPS.map(([code, name, fees]) => {
    /* แบบประเมินห้ามรวมคะแนนหลายคนเป็นคะแนนแผนก */
    if ((pack.lines || []).some(x => x.group === code && x.form)) {
      const team = (pack.people || []).filter(p => p.group === code), graded = team.filter(p => p.grade).length;
      return tile({ href: "../kpi/dashboard.html?v=kpi&" + q, label: name + " · " + fees, tone: "info",
        value: "ดูรายคน", sub: join(["ได้เกรดแล้ว " + graded + " จาก " + team.length + " คน", "แบบประเมินไม่รวมเป็นคะแนนแผนก"]) });
    }
    const d = deptOf(code, pack);
    const prev = scorePrev && scorePrev.allowed !== false ? deptOf(code, scorePrev) : null;
    const label = name + " · " + fees;
    if (d.score == null) {
      return tile({ href: "../kpi/dashboard.html?v=kpi&" + q, label, tone: "neutral", cls: "na", value: "ยังให้คะแนนไม่ได้", sub: "ยังไม่มีข้อมูลในช่วงนี้" });
    }
    const grade = d.grade ? ` <span class="badge t-${GRADE[d.grade]}">${d.grade}</span>` : "";
    return tile({ href: "../kpi/dashboard.html?v=kpi&" + q, label, tone: GRADE[d.grade] || "neutral",
      value: Math.round(d.score) + grade,
      sub: join([delta(d.score, prev && prev.score, true, "pt"), d.weight < 50 ? "น้ำหนักที่มีข้อมูลยังไม่ถึง 50" : ""]) });
  }).join("");
}

/* ---------- เรื่องที่ต้องทำ ---------- */
const sumOf = (rows, f) => rows.reduce((s, x) => s + (+f(x) || 0), 0);
function workItems() {
  const W = [];
  const add = (lv, n, title, sub, dpt, href) => { if (n) W.push({ lv, n, title, sub: sub || "", dept: dpt, href }); };
  const today = asofOf();
  const p = work && work.pending;
  if (p) {
    add("hot", p.discrepancies, "ใบไม่ตรงสัญญา", "รับงานไม่ได้จนกว่าจะปิดเรื่อง", "ขาย", "../quotation/review.html#disc");
    add("hot", p.expired, "ราคาหมดอายุ ยังไม่ปิดใบ", p.expiredAmt ? "รวม " + money0(p.expiredAmt) + " บาท" : "", "ขาย", "../quotation/#f=EXPX");
    add("warn", p.approvals, "รออนุมัติใบเสนอราคา", "", "ขาย", "../quotation/approve.html");
    add("warn", p.reviews, "รอทบทวนสัญญา", "", "ขาย", "../quotation/review.html");
    add("warn", p.followUps, "ใบเสนอราคาถึงรอบติดตาม", "", "ขาย", "../quotation/#f=FU");
  }
  const broken = ((work && work.chase) || []).filter(x => x.promise && x.promise < today);
  if (broken.length) {
    const late = Math.max(...broken.map(x => daySpan(x.promise, today)));
    add("hot", broken.length, "เลยวันนัดจ่าย", join(["รวม " + money0(sumOf(broken, x => x.promiseAmt != null ? x.promiseAmt : x.amount)) + " บาท", "เลยนัดนานสุด " + late + " วัน"]), "บัญชี", "../finance/collect.html");
  }
  const payable = work && work.payable;
  if (payable && payable.overN) add("hot", payable.overN, "เจ้าหนี้เกินกำหนด", payable.over ? "รวม " + money0(payable.over) + " บาท" : "", "บัญชี", "../finance/payable.html");
  const wo = ((work && work.writeoffs) || []).filter(x => x.status === "P");
  add("warn", wo.length, "ตัดหนี้รออนุมัติ", wo.length ? "รวม " + money0(sumOf(wo, x => x.amount)) + " บาท" : "", "บัญชี", "../finance/writeoff.html");
  const bank = work && work.bank;
  if (bank && !(bank.rows || []).length) add("warn", 1, "เดินบัญชียังไม่บันทึก", "ปี " + (bank.year || today.slice(0, 4)), "บัญชี", "../finance/bank.html");
  const budget = work && work.budget;
  if (budget) {
    const month = Number(today.slice(5, 7)) || 0;
    const row = (budget.months || []).find(x => x.month === month);
    if (row && row.budgetIncome == null && row.budgetExpense == null) add("warn", 1, "เดือนนี้ยังไม่ตั้งงบ", "เดือน " + TH_MONTH[month - 1], "บัญชี", "../finance/budget.html");
  }
  const buy = work && work.buy;
  if (buy) add("hot", buy.late, "ใบสั่งซื้อเลยกำหนดส่ง", "", "จัดซื้อ", "../procurement/#late");
  const short = ((work && work.demand && work.demand.rows) || []).filter(x => x.ready === false).length;
  add("warn", short, "ลูกค้ารอของไม่พอส่ง", "", "จัดซื้อ", "../procurement/purchase.html#dm");
  const repair = work && work.repair;
  if (repair) {
    const shop = repair.shop || {};
    add("warn", repair.waitingParts, "ซ่อมรออะไหล่", "", "ซ่อม", "../repair/#part");
    add("warn", ["RECV", "CHECK", "FIX", "DONE"].reduce((n, k) => n + (shop[k] || 0), 0), "คิวช่างยังไม่ส่งคืน", "", "ซ่อม", "../repair/#queue");
  }
  const unpaid = (work && work.training && work.training.unpaid) || [];
  add("warn", unpaid.length, "อบรมจบแล้วยังเก็บเงินไม่ครบ", unpaid.length ? "รวม " + money0(sumOf(unpaid, x => x.amount)) + " บาท" : "", "อบรม", "../training/#pay");
  /* ผลตรวจระบบที่ไม่ผ่าน (ยกเว้นปิดเดือน ซึ่งมีแถบของตัวเอง) */
  checks.filter(r => (r.status === "WARN" || r.status === "FAIL") && r.code !== "close-month").forEach(r => {
    W.push({ lv: r.status === "FAIL" ? "hot" : "warn", n: "!", title: r.title, sub: r.detail, dept: DEPT_OF[r.module] || "ระบบ", href: r.href || "#health" });
  });
  return W.filter(x => x.lv === "hot").concat(W.filter(x => x.lv === "warn"));
}
function renderInbox() {
  const all = workItems();
  const counts = {};
  all.forEach(x => { counts[x.dept] = (counts[x.dept] || 0) + 1; });
  if (dept !== "all" && !counts[dept]) dept = "all";
  $("deptPills").innerHTML = [["all", "ทั้งหมด", all.length]].concat(DEPTS.filter(d => counts[d]).map(d => [d, d, counts[d]]))
    .map(([k, t, n]) => `<button type="button" data-dept="${esc(k)}" class="${k === dept ? "on" : ""}" aria-pressed="${k === dept}">${esc(t)} ${n}</button>`).join("");
  const shown = all.filter(x => dept === "all" || x.dept === dept);
  $("inboxN").textContent = shown.length ? shown.length + " เรื่อง · เรียงตามความด่วน" : "";
  let last = "";
  $("items").innerHTML = shown.length ? shown.map(x => {
    const tone = x.lv === "hot" ? "danger" : "warning";
    const n = shown.filter(y => y.lv === x.lv).length;
    const head = x.lv !== last ? `<div class="igrp badge t-${tone}" data-level="${x.lv}">${x.lv === "hot" ? "ด่วน" : "ต้องดู"} · ${n}</div>` : "";
    last = x.lv;
    return head + `<a class="item" href="${esc(x.href)}" style="--k:var(--${tone})" data-level="${x.lv}"><span class="n">${esc(x.n)}</span>`
      + `<span class="b"><b>${esc(x.title)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ""}</span><span class="who">${esc(x.dept)}</span></a>`;
  }).join("") : `<p class="empty">${failed.length ? "ไม่มีเรื่องจากข้อมูลที่โหลดได้" : "ไม่มีเรื่องที่ต้องทำ"}</p>`;
  const close = checks.find(r => r.code === "close-month" && (r.status === "WARN" || r.status === "FAIL"));
  $("closeBar").innerHTML = close ? `<div class="ibar"><span><b>${esc(close.title)}</b><br>${esc(close.detail)}</span>`
    + `<button type="button" class="btn primary sm" data-close-month>ปิดเดือน…</button></div>` : "";
  renderStatus(all);
}
function renderStatus(all) {
  const hot = all.filter(x => x.lv === "hot").length, warn = all.length - hot;
  const ok = checks.filter(r => r.status === "OK").length;
  const bad = checks.length - ok;
  const head = hot + warn ? `วันนี้มี ${hot} เรื่องด่วน และ ${warn} เรื่องที่ต้องดู` : "วันนี้ไม่มีเรื่องค้าง";
  $("status").innerHTML = `<b>${esc(head)}</b>`
    + (hot ? `<span class="badge t-danger">ด่วน ${hot}</span>` : "")
    + (warn ? `<span class="badge t-warning">ต้องดู ${warn}</span>` : "")
    + (checks.length ? `<a href="#health" class="badge t-${bad ? "warning" : "success"}">ตรวจระบบผ่าน ${ok} จาก ${checks.length}</a>` : "")
    + (failed.length ? `<span class="load">โหลดข้อมูล${esc(failed.join(", "))}ไม่ได้ · <button type="button" class="btn sm" data-reload>ลองใหม่</button></span>` : "");
  const fail = checks.some(r => r.status === "FAIL");
  $("healthN").hidden = !bad;
  $("healthN").className = "badge t-" + (fail ? "danger" : "warning");
  $("healthN").textContent = bad;
}

/* ---------- วาดทั้งภาพรวม ---------- */
function paintPeriod() {
  $("period").querySelectorAll("button").forEach(x => { x.classList.toggle("on", x.dataset.p === period); x.setAttribute("aria-pressed", x.dataset.p === period); });
  $("customRange").classList.toggle("show", period === "custom");
  const asof = asofOf();
  $("asof").textContent = join(["ข้อมูล ณ " + LV.date(asof), stamp ? "ตรวจระบบ " + LV.date(stamp) : ""]);
}
function paintStory() {
  paintPeriod();
  renderMoney();
  renderFees();
  renderInbox();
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
  if (!scoreNow) $("groups").innerHTML = `<p class="note">กำลังจัดคะแนน…</p>`;
  const [now, prev] = await Promise.all([scoreFor(cur.from, cur.to), scoreFor(pf, pt)]);
  scoreNow = now;
  scorePrev = prev;
  renderGroups();
}
function setChecks(ops) {
  stamp = ops.at || stamp;
  checks = paint(ops.rows || []);
  list.set(checks);
}
async function loadWork() {
  const [quote, wo, bank, budget, collect, repair, buy, demand, training, board] = await Promise.all([
    src("ใบเสนอราคา", api("/api/quotation/dashboard")),
    src("ตัดหนี้", api("/api/account/writeoff")),
    src("เดินบัญชี", api("/api/account/bank")),
    src("งบประมาณ", api("/api/account/budget")),
    src("ทวงหนี้", api("/api/account/collect")),
    src("งานซ่อม", api("/api/repair/")),
    src("จัดซื้อ", api("/api/procurement/")),
    src("ลูกค้ารอของ", api("/api/procurement/demand")),
    src("อบรม", api("/api/training/")),
    src("เจ้าหนี้", api("/api/account/board")),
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
  failed = [];
  scoreCache.clear();
  const year = new Date().getFullYear();
  const [ops, acc, prevAcc, h, dash] = await Promise.all([
    api("/api/ops"),
    src("ลูกหนี้", api("/api/kpi/ar-summary")),
    api("/api/kpi/ar-summary?year=" + (year - 1)).catch(() => null),
    api("/api/ops/history").catch(() => ({ rows: [] })),
    src("ยอดขาย", api("/api/kpi/sales-dashboard")),
    loadWork(),
  ]);
  accNow = acc;
  accPrev = prevAcc;
  dashPack = dash;
  hist.set(paint(h.rows || []));
  setChecks(ops);
  await loadAr();
  paintStory();
  await loadScores();
  if (weekLoaded) await loadWeek();
  if (modLoaded) await loadMods();
  if (!checks.length) await run();
}
async function run() {
  $("err").textContent = "";
  try {
    setChecks(await api("/api/ops/run", true));
    paintStory();
    hist.set(paint((await api("/api/ops/history")).rows || []));
  } catch (e) { $("err").textContent = e.message; }
}

/* ---------- สรุปรายสัปดาห์ ---------- */
async function loadWeek() {
  const d = await api("/api/ops/weekly");
  weekLoaded = true;
  $("weekAsof").textContent = "ณ " + LV.date(d.asof);
  LV.kpis($("weekKpis"), [
    /* คลิกการ์ดไปดูรายการจริงของตัวเลขนั้น */
    { l: "ลูกหนี้ค้าง", v: d.ar.openAmt, money: true, s: d.ar.openN + " ใบ", tone: d.ar.openN ? "warning" : "success", href: "../finance/collect.html#aging" },
    { l: "เกินกำหนด", v: d.ar.overAmt, money: true, s: d.ar.overN + " ใบ", tone: d.ar.overN ? "danger" : "success", href: "../finance/collect.html?chip=A30,A60,A90,A90P#aging" },
    { l: "รออนุมัติใบเสนอราคา", v: d.approvals, s: "ใบ", tone: d.approvals ? "warning" : "success", href: "../quotation/approve.html" },
    { l: "ใบรอ PO", v: d.waitPo, s: "ใบ", tone: "brand", href: "../quotation/#f=WAIT" },
    { l: "ใกล้หมดอายุยืนราคา", v: d.soon, s: "ภายใน 7 วัน", tone: d.soon ? "amber" : "success", href: "../quotation/#f=EXPS" },
    { l: "เลยวันนัดจ่าย", v: d.payLate, s: "ใบ", tone: d.payLate ? "danger" : "success", href: "../finance/collect.html?quick=" + encodeURIComponent("เลยวันนัดจ่าย") + "#aging" },
  ]);
  weekLate.set((d.overdue || []).map(x => ({ ...x, days: x.due ? Math.max(0, daySpan(x.due, d.asof)) : null })));
}

/* ---------- รายงานแต่ละโมดูล ---------- */
const ACT = { EDIT: "แก้", VOID: "ยกเลิก", CANCEL: "ยกเลิก", DELETE: "ลบ", REOPEN: "ถอยเป็นร่าง", REVISE: "ออก Revision", VOIDPAY: "ยกเลิกการจ่าย",
  VOIDGR: "ยกเลิกใบรับ", CLEAR: "ล้างการวางบิล", MOVE: "ย้ายรุ่น", ADD: "เพิ่มคน", NAME: "แก้ชื่อ", DISC_OK: "อนุมัติส่วนลด", DISC_NO: "ไม่อนุมัติส่วนลด",
  PRICE: "แก้ราคา", COST: "แก้ต้นทุน", HOURS: "แก้ชั่วโมง", DEVICE: "แก้ข้อมูลเครื่อง", INTAKE: "แก้การรับเครื่อง", STORAGE: "ค่าฝาก", PHOTO: "รูป", SIGN: "ลายเซ็น", MARK: "ระบุสาเหตุ" };
const MODS = [
  ["sales", "ขาย (ใบเสนอราคา)", "../sales/", m => [
    { l: "ส่งใบเสนอราคา", v: m.qNewAmt, money: true, s: m.qNew + " ใบ", tone: "brand" },
    { l: "ได้ PO", v: m.wonAmt, money: true, s: m.won + " ใบ · แพ้ " + m.lost + " ใบ", tone: "success" },
    { l: "รอ PO (ณ วันนี้)", v: m.waitPoAmt, money: true, s: m.waitPo + " ใบ", tone: "warning" },
    { l: "ออก Revision", v: m.revs, s: "ครั้ง", tone: m.revs ? "amber" : "neutral" }],
    [["../sales/", "ใบเสนอราคา"], ["../quotation/approve.html", "อนุมัติ"], ["../kpi/dashboard.html", "แดชบอร์ดขาย"], ["../kpi/analytics.html", "รายงานบริหาร"]]],
  ["crm", "CRM (ติดตามลูกค้า)", "../crm/", m => [
    { l: "กิจกรรม", v: m.acts, s: "เสร็จ " + m.done, tone: "brand" },
    { l: "นัดเลยกำหนด (ณ วันนี้)", v: m.overdue, s: "ยังไม่ทำ", tone: m.overdue ? "danger" : "success" },
    { l: "ยกเลิกกิจกรรม", v: m.voided, s: "รายการ", tone: m.voided ? "amber" : "neutral" }],
    [["../crm/", "CRM"], ["../pipeline/", "ไปป์ไลน์"], ["../pipeline/waitpo.html", "งานรอ PO"], ["../customers/quality.html", "ความพึงพอใจ / ข้อร้องเรียน"], ["../recall/", "เรียกกลับสอบเทียบ"]]],
  ["finance", "บัญชี", "../finance/menu.html", m => [
    { l: "เงินเข้า", v: m.cashIn, money: true, tone: "success" },
    { l: "เงินออก", v: m.cashOut, money: true, tone: "brand" },
    { l: "ลูกหนี้เกินกำหนด (ณ วันนี้)", v: m.overAr, money: true, s: m.overArN + " ใบ · ค้างทั้งหมด " + money0(m.openAr), tone: m.overArN ? "danger" : "success" },
    { l: "เจ้าหนี้ครบใน 7 วัน", v: m.apDue, money: true, s: m.apDueN + " ใบ", tone: m.apDueN ? "warning" : "success" }],
    [["../finance/income.html", "รายงานรายได้"], ["../finance/collect.html#aging", "อายุหนี้"], ["../finance/payable.html", "เจ้าหนี้"], ["../finance/tax.html", "ภาษี"], ["../finance/budget.html", "งบประมาณ"]]],
  ["training", "อบรม", "../training/menu.html", m => [
    { l: "รุ่นที่เริ่ม", v: m.classes, s: m.classCancel ? "ยกเลิก " + m.classCancel + " รุ่น" : "รุ่น", tone: "brand" },
    { l: "ลงทะเบียน", v: m.regAmt, money: true, s: m.regs + " คน", tone: "success" },
    { l: "วางบิลรอรับเงิน (ณ วันนี้)", v: m.unpaid, money: true, s: m.unpaidN + " ราย", tone: m.unpaidN ? "warning" : "success" }],
    [["../training/#ov", "ภาพรวม"], ["../training/#pay", "ค้างชำระ"], ["../training/#cost", "ต้นทุนรุ่น"], ["../training/#warn", "คำเตือนรุ่น"]]],
  ["repair", "ซ่อม", "../repair/menu.html", m => [
    { l: "รับเครื่อง / ส่งคืน", v: m.recv, s: "ส่งคืน " + m.back + (m.repeat ? " · ซ่อมซ้ำ " + m.repeat : ""), tone: "brand" },
    { l: "กำไรจริงงานที่ส่งคืน", v: m.gp, money: true, tone: m.gp < 0 ? "danger" : "success" },
    { l: "งานค้าง (ณ วันนี้)", v: m.open, s: m.late ? "เลยเกณฑ์ " + m.late : "ไม่มีงานเลยเกณฑ์", tone: m.late ? "danger" : "info" }],
    [["../repair/#rep", "รายงาน"], ["../repair/#st", "บอร์ด"], ["../repair/#send", "ผู้รับเหมา"]]],
  ["procurement", "จัดซื้อ", "../procurement/menu.html", m => [
    { l: "ใบสั่งซื้อ", v: m.poAmt, money: true, s: m.po + " ใบ", tone: "brand" },
    { l: "รับของเข้า", v: m.recv, money: true, s: m.hold ? "รออนุมัติราคา " + m.hold : "", tone: "success" },
    { l: "รออนุมัติ / เลยกำหนดส่ง (ณ วันนี้)", v: m.waitApp, s: "เลยกำหนด " + m.late + " ใบ", tone: m.late ? "danger" : m.waitApp ? "warning" : "success" },
    { l: "เจ้าหนี้ครบใน 7 วัน", v: m.apDue, money: true, tone: m.apDue ? "warning" : "success" }],
    [["../procurement/#ov", "ภาพรวม"], ["../procurement/#late", "เลยกำหนดส่ง"], ["../procurement/#rpt", "ผลงานผู้ขาย"], ["../procurement/purchase.html#po", "ใบสั่งซื้อ"]]],
];
const MODNAME = Object.fromEntries(MODS.map(x => [x[0], x[1]]));
const edits = ListView($("editList"), {
  search: { ph: "เลขที่ ผู้แก้ เหตุผล", keys: ["ref", "by", "reason", "what"] },
  selects: [{ k: "modName", label: "โมดูล", all: "ทุกโมดูล" }, { k: "act", label: "ทำ", all: "ทุกอย่าง" }, { k: "by", label: "ผู้แก้", all: "ทุกคน" }],
  cols: [
    { k: "at", t: "เมื่อ" }, { k: "modName", t: "โมดูล" }, { k: "what", t: "รายการ" }, { k: "ref", t: "เลขที่", type: "key" },
    { k: "act", t: "ทำ" }, { k: "by", t: "ผู้แก้" }, { k: "reason", t: "เหตุผล", wrap: true },
  ],
  title: "การแก้ / ยกเลิกในช่วงนี้", unit: "ครั้ง", csvName: "Module_Edits", empty: "ไม่มีการแก้หรือยกเลิกในช่วงนี้", sort: { k: "at", desc: true }, limit: 500,
});
async function loadMods() {
  const { from, to } = currentRange(asofOf());
  const d = await api("/api/ops/modules?" + new URLSearchParams({ from, to }));
  modLoaded = true;
  $("modAsof").textContent = LV.date(d.from) + " ถึง " + LV.date(d.to);
  $("mods").innerHTML = MODS.map(([k, name, home, , links]) => `<section class="panel"><div class="sec-h"><h2>${esc(name)}</h2>
    <span>${d.editN[k] ? `<a href="#mod" data-mod="${k}">แก้ / ยกเลิก ${d.editN[k]} ครั้ง</a>` : "ไม่มีการแก้ / ยกเลิก"}</span><a class="end" href="${home}">เปิดโมดูล</a></div>
    <div class="kpis tight" data-k="${k}"></div>
    <nav class="links noprint">${links.map(([h, t]) => `<a href="${h}">${esc(t)}</a>`).join("")}</nav></section>`).join("");
  MODS.forEach(([k, , , figs]) => LV.kpis($("mods").querySelector(`[data-k="${k}"]`), figs(d.modules[k] || {})));
  edits.set(d.edits.map(e => ({ ...e, modName: MODNAME[e.mod] || e.mod, act: ACT[e.action] || e.action, what: e.tbl })));
}
$("mods").onclick = e => {
  const a = e.target.closest("[data-mod]"); if (!a) return;
  e.preventDefault();
  const sel = [...$("editList").querySelectorAll("select")].find(x => [...x.options].some(o => o.value === MODNAME[a.dataset.mod]));
  if (sel) { sel.value = MODNAME[a.dataset.mod]; sel.dispatchEvent(new Event("change", { bubbles: true })); }
  $("editList").scrollIntoView({ behavior: "smooth" });
};
$("modPrint").onclick = () => print();

/* ---------- ปิดเดือน ---------- */
const dlg = LV.dialog("dlgClose");
let closing = false;
async function openClose() {
  const lm = lastMonth(asofOf());
  const name = monthName(lm.from);
  $("cmTitle").textContent = "ปิดผล KPI เดือน" + name;
  $("cmGo").textContent = "ปิดผลเดือน" + name;
  const nightly = checks.find(r => r.code === "nightly");
  const close = checks.find(r => r.code === "close-month");
  const info = rows => { $("cmInfo").innerHTML = rows.map(([k, v]) => `<span>${esc(k)}</span><span>${esc(v)}</span>`).join(""); };
  const base = [
    ["ซิงก์ล่าสุด", nightly ? join([ST[nightly.status] ? ST[nightly.status][0] : nightly.status, nightly.detail]) : "ไม่มีผลตรวจ"],
    ["สถานะปิดเดือน", close ? close.detail : "ไม่มีผลตรวจ"],
  ];
  info(base.concat([["KPI ที่ปิด", "Sales กลุ่ม 1 · Calibration Fee"]]));
  dlg.open();
}
async function closeMonth() {
  if (closing) return;
  closing = true;
  $("cmGo").disabled = true;
  dlg.err("");
  try {
    setChecks(await api("/api/ops/close-month", true));
    paintStory();
    hist.set(paint((await api("/api/ops/history")).rows || []));
    dlg.close();
  } catch (e) { dlg.err(e.message); }
  finally { closing = false; $("cmGo").disabled = false; }
}

/* ---------- KPI เซลล์สอบเทียบ (แบบประเมิน KPI SALES 2027.xlsx) ---------- */
const MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TCODES = ["1.1", "1.2", "1.3", "2.1", "2.2", "2.3", "2.4", "3.1", "4.1"];
let SCK = null, sckLoaded = false, sckSel = null;
const pct = (v, d) => v == null ? "" : (v * 100).toFixed(d == null ? 2 : d) + "%";
const gBadge = KpiForm.badge;
const isBaht = u => u === "บาท";
const fmtV = (v, unit) => v == null ? "" : isBaht(unit) ? money0(v) : unit === "%" ? (+v).toFixed(2) : (+v).toLocaleString("en-US");
const sckList = ListView($("sckList"), {
  search: { ph: "ชื่อเซลล์", keys: ["name"] },
  kpis: [
    { l: "เซลล์", tone: "brand" },
    { l: "KPI ตั้งแต่ 60", tone: "success", f: x => x.kpi70 != null && x.kpi70 >= 60 },
    { l: "KPI ต่ำกว่า 50", tone: "danger", f: x => x.kpi70 != null && x.kpi70 < 50 },
    { l: "หัวข้อยังไม่ครบ", tone: "warning", f: x => x.have < x.of },
    { l: "ยังไม่กรอก Part D/E", tone: "amber", f: x => !x.de },
  ],
  cols: [
    { k: "name", t: "ชื่อพนักงาน", type: "key" }, { k: "position", t: "ตำแหน่ง" },
    { k: "kpi70", t: "KPI 70", type: "num" },
    { k: "de30", t: "หยุดงาน+วินัย 30", type: "num" },
    { k: "total", t: "รวม 100", type: "num" },
    { k: "haveTxt", t: "หัวข้อที่มีผล", sortBy: x => x.have },
    ...TCODES.map((c, i) => ({ t: c, html: x => x.topics[i].ungraded ? '<span class="lmeta">ไม่ตัดเกรด</span>' : gBadge(x.topics[i].grade), csv: x => x.topics[i].grade || (x.topics[i].ungraded ? "ไม่ตัดเกรด" : ""), sortBy: x => x.topics[i].level || 0 })),
    { k: "warnTxt", t: "เตือน", wrap: true },
  ],
  title: "เซลล์กลุ่มสอบเทียบ", unit: "คน", csvName: "SalesCal_KPI", empty: "ไม่มีข้อมูลปีนี้", sort: { k: "total", desc: true },
  onRow: x => showSck(x),
});
function sckMonthRows(p) {
  const done = SCK.doneMonths, curM = +SCK.asOf.slice(5, 7), yr = +SCK.asOf.slice(0, 4);
  const lastM = yr > SCK.year ? 12 : curM;
  /* แถวที่กรอกจากรายงาน QA : ช่องว่างคือยังไม่มีข้อมูล ไม่แสดงเป็น 0 */
  const cell = (v, r, m) => m >= lastM + 1 || (v == null && r.manual) ? "" : fmtV(v == null ? 0 : v, r.unit);
  const tot = c => p.m[c].reduce((a, v) => a + (+v || 0), 0);
  const rows = SCK.rows.map(r => ({ t: r.t, label: r.label, unit: r.unit, vals: p.m[r.code].map((v, i) => cell(v, r, i + 1)), how: r.how,
    total: r.manual && p.m[r.code].every(v => v == null) ? "" : fmtV(r.avg ? tot(r.code) / p.m[r.code].filter(v => v != null).length : tot(r.code), r.unit) }));
  const T = Object.fromEntries(p.topics.map(x => [x.t, x]));
  /* แถวคำนวณ (สีจาง) : อัตราต่อเดือนแบบเดียวกับชีต */
  const rate = (a, b, f) => p.m[a].map((v, i) => i + 1 > lastM ? "" : (+p.m[b][i] || 0) > 0 ? f(+v || 0, +p.m[b][i]) : "");
  const calc = [
    { t: "1.1", label: "ฐานเฉพาะเดือนที่มีผล (เดือนที่จบแล้ว)", unit: "บาท", how: "ใช้เทียบ = Base Line ในแบบประเมิน", vals: p.m.BASE.map((v, i) => i + 1 > done ? "" : fmtV(+v || 0, "บาท")), total: fmtV(T["1.1"].base, "บาท") },
    { t: "1.1", label: "อัตราเติบโตเทียบเดือนเดียวกัน", unit: "%", how: "(รายได้ − ฐาน) ÷ ฐาน", vals: rate("REV", "BASE", (a, b) => pct((a - b) / b, 1)), total: T["1.1"].rate == null ? "" : pct(T["1.1"].rate, 1) + (done < lastM ? " *" : "") },
    { t: "1.2", label: "ฐานจำนวนลูกค้าสอบเทียบปีก่อนตามพอร์ต (ใช้กับ 1.2 และ 1.3)", unit: "ราย", vals: Array(12).fill(""), total: fmtV(p.y.BCUST || 0) },
    { t: "1.3", label: "จำนวนลูกค้าสอบเทียบเก่าที่สูญเสีย", unit: "ราย", vals: Array(12).fill(""), total: fmtV(p.y.LOST || 0) },
    { t: "1.2", label: "อัตราลูกค้าใหม่", unit: "%", how: "ลูกค้าใหม่ ÷ ฐานลูกค้า", vals: Array(12).fill(""), total: pct(T["1.2"].rate, 1) },
    { t: "1.3", label: "อัตราการสูญเสียลูกค้าเก่า", unit: "%", how: "สูญเสีย ÷ ฐานลูกค้า", vals: Array(12).fill(""), total: pct(T["1.3"].rate, 1) },
    { t: "2.1", label: "% Cert. Error ทั้งปี ที่ใช้ตัดเกรด", unit: "%", how: "Average % ของ QA ฉบับล่าสุด", vals: Array(12).fill(""), total: pct(T["2.1"].rate) },
    { t: "2.2", label: "% Complaint ทั้งปี ที่ใช้ตัดเกรด", unit: "%", how: "Average % ของ QA ฉบับล่าสุด", vals: Array(12).fill(""), total: pct(T["2.2"].rate) },
    { t: "2.3", label: "งานที่เตรียมไม่ครบ", unit: "งาน", how: "งานทั้งหมด − งานครบ", vals: p.m.OS_ALL.map((v, i) => i + 1 > lastM ? "" : String((+v || 0) - (+p.m.OS_OK[i] || 0))), total: T["2.3"].result == null ? "" : String(T["2.3"].result) },
    { t: "2.4", label: "จำนวนผู้ตอบขั้นต่ำ", unit: "ราย", how: "20% ของฐานลูกค้า และไม่น้อยกว่า 10", vals: Array(12).fill(""), total: fmtV(T["2.4"].base) },
    { t: "2.4", label: "% ความพึงพอใจ", unit: "%", how: "ผลรวมคะแนน ÷ (คำตอบ × 5)", vals: rate("SV_SUM", "SV_ANS", (a, b) => pct(a / (b * 5), 1)), total: pct(T["2.4"].rate, 1) },
    { t: "3.1", label: "อัตราหัวข้อ", unit: "%", how: "อบรมครบ ÷ ถึงกำหนด", vals: rate("RM_DONE", "RM_DUE", (a, b) => pct(a / b, 0)), total: pct(T["3.1"].rate, 0) },
    { t: "4.1", label: "อัตราการติดตาม recall", unit: "%", how: "ติดตามแล้ว ÷ ถึงกำหนด", vals: rate("RC_FOL", "RC_DUE", (a, b) => pct(a / b, 0)), total: pct(T["4.1"].rate, 0) },
  ].map(x => ({ ...x, calc: true }));
  /* เกณฑ์เกรด A ขึ้นที่แถวที่ใช้ตัดเกรดของแต่ละข้อ (แถวคำนวณแถวสุดท้าย) */
  for (const k of SCK.topics) { const last = calc.filter(x => x.t === k.t).pop(); if (last) last.goal = k.bands[0]; }
  const out = rows.concat(calc).sort((a, b) => a.t.localeCompare(b.t));
  /* Part D/E รายเดือน (แถว 39-51 ของชีต) */
  if (p.hr) {
    const lab = Object.fromEntries(SCK.factors.map(f => [f.code, f]));
    const DE = ["Late", "SickCert", "SickNoCert", "BizAdv", "BizNoAdv", "UnpaidAdv", "UnpaidNoAdv", "OtherLeave", "Vacation", "Ordain", "WarnVerbal", "WarnWritten", "Suspend"];
    const extra = { Vacation: ["ลาพักร้อนใช้ไป (ไม่ตัดคะแนน)", "วัน"], Ordain: ["ลาบวช / ลาคลอด (ไม่ตัดคะแนน)", "วัน"] };
    for (const c of DE) {
      const f = lab[c], label = f ? f.label : extra[c][0], unit = f ? f.unit : extra[c][1];
      out.push({ t: f && f.part === "E" ? "E" : "D", label, unit, vals: p.hr[c].map((v, i) => i + 1 > lastM ? "" : (v ? String(v) : "0")), total: String(p.hr[c].reduce((a, v) => a + (+v || 0), 0)) });
    }
  }
  return out;
}
function showSck(p) {
  sckSel = p.name;
  const rows = sckMonthRows(p);
  const UNIT = { "1.1": " บาท", "1.2": " ราย", "1.3": " ราย", "2.3": " งาน", "2.4": " ราย", "3.1": " หัวข้อ", "4.1": " รายการ" };
  const fmtN = (v, x) => v == null ? "" : (x.t === "1.1" ? money0(v) : v.toLocaleString("en-US")) + UNIT[x.t];
  const fmtRes = x => fmtN(x.result, x);
  const fmtBase = x => (x.t === "2.4" && x.base != null ? "ขั้นต่ำ " : "") + fmtN(x.base, x);
  const pctOf = x => x.kind === "count" ? "" : pct(x.rate, x.t === "2.1" || x.t === "2.2" ? 2 : 1);
  /* ช่อง A-E : ระบายช่องที่ได้ */
  const band = (x, l) => { const on = x.level === 5 - l; return `<td>${on ? `<span class="badge t-${KpiForm.TONE[x.grade]}">${x.grade} · ${esc(x.bands[l])}</span>` : `<span class="lmeta">${esc(x.bands[l])}</span>`}</td>`; };
  let grp = "";
  const head = x => { if (x.group === grp) return ""; grp = x.group; return `<tr><td colspan="15"><b>${x.t[0]} ${esc(x.group)}</b></td></tr>`; };
  $("sckDetail").innerHTML = `<section class="panel">
    <div class="sck-h"><h2>${esc(p.name)}</h2><span>${esc(p.position || SCK.form.jobTitle || "")}</span><span class="lmeta">${esc(SCK.form.form)} · Authority: ${esc(SCK.form.authority || "")} · Effective: ${esc(SCK.form.effective || "")} · ${esc(SCK.form.department)} · ${esc(SCK.form.section)} · ผู้บังคับบัญชา ${esc(SCK.form.reportTo)} · ปี ${SCK.year}</span>
      <span>KPI <b>${p.kpi70 == null ? "—" : p.kpi70}</b> / 70</span><span>หยุดงาน+วินัย <b>${p.de ? p.de.score30 : "—"}</b> / 30</span><span>รวม <b>${p.total == null ? "—" : p.total}</b> / 100</span><span>หัวข้อที่มีผล ${p.have} / ${p.of}${p.have < p.of ? " (ยังไม่ครบ เป็นคะแนนชั่วคราว)" : " (ครบ)"}</span></div>
    ${p.warn.length ? `<p class="note"><span class="badge t-warning">เตือน</span> ${esc(p.warn.join(" · "))}</p>` : ""}
    <div class="gridwrap full"><table class="sub sck-t"><thead><tr><th>ข้อ</th><th>หัวข้อ</th><th class="r">Base Line (${SCK.year - 1})</th><th>Target (${SCK.year})</th><th class="r">Result</th><th class="r">%</th><th class="r">Weight</th><th>A = 5</th><th>B = 4</th><th>C = 3</th><th>D = 2</th><th>E = 1</th><th class="r">Total</th><th class="r">Score</th><th>JD (ข้อ)</th></tr></thead>
    <tbody>${p.topics.map(x => `${head(x)}<tr><td>${x.t}</td><td>${esc(x.name)}${x.note ? `<br><span class="lmeta">${esc(x.note)}</span>` : ""}</td><td class="r">${fmtBase(x)}</td><td>${esc(x.target)}</td><td class="r">${fmtRes(x) || pctOf(x)}</td><td class="r">${pctOf(x)}</td>
      <td class="r">${x.weight}</td>${[0, 1, 2, 3, 4].map(l => band(x, l)).join("")}<td class="r">${x.full}</td><td class="r"><b>${x.score == null ? "" : x.score}</b></td><td>${KpiForm.jdNo(SCK.jd, x.t)}</td></tr>`).join("")}
      <tr class="calc"><td></td><td><b>Summary</b> (Total นับเฉพาะหัวข้อที่มีผล)</td><td colspan="4"></td><td class="r">${+p.topics.reduce((a, x) => a + x.weight, 0).toFixed(2)}</td><td colspan="5">คะแนน KPI = ${p.got} ÷ ${p.full} × 70</td><td class="r">${p.full}</td><td class="r"><b>${p.got}</b></td><td></td></tr></tbody></table></div>
    <details><summary>วิธีวัดและเกณฑ์ 9 หัวข้อ</summary>${KpiForm.criteria(SCK)}</details>
    <details><summary>Job Description : ภาพรวม หน้าที่ 20 ข้อ และขอบเขตอำนาจ</summary>${KpiForm.duties(SCK)}</details>
    <div class="gridwrap full"><table class="sub sck-t"><thead><tr><th>ข้อ</th><th>รายการ</th><th>หน่วย</th>${MON.map(m => `<th class="r">${m}</th>`).join("")}<th class="r">รวมปี</th><th>เกณฑ์เกรด A</th></tr></thead>
    <tbody>${rows.map(r => `<tr${r.calc ? ' class="calc"' : ""}><td>${r.t}</td><td>${esc(r.label)}${r.how ? `<br><span class="lmeta">${esc(r.how)}</span>` : ""}</td><td>${esc(r.unit)}</td>${r.vals.map(v => `<td class="r">${v}</td>`).join("")}<td class="r"><b>${r.total}</b></td><td>${esc(r.goal || "")}</td></tr>`).join("")}</tbody></table></div>
    ${p.de ? `<div class="gridwrap full"><table class="sub sck-t"><thead><tr><th>Part</th><th>รายการ</th><th class="r">ทั้งปี</th><th>หน่วย</th><th class="r">ตัด ×</th><th class="r">ตัดคะแนน</th></tr></thead><tbody>${p.de.lines.map(x => `<tr><td>${x.part}</td><td>${esc(x.label)}</td><td class="r">${x.qty}</td><td>${esc(x.unit)}</td><td class="r">${x.factor}</td><td class="r">${x.cut}</td></tr>`).join("")}
      <tr><td>D</td><td>ลาพักร้อน มีสิทธิ์ ${p.de.vacRight} วัน ใช้ไป ${p.de.vacation} วัน</td><td class="r">คงเหลือ ${p.de.vacLeft}</td><td>วัน</td><td class="r">ไม่ตัด</td><td></td></tr>
      <tr class="calc"><td></td><td>รวมตัด D ${p.de.dCut} + E ${p.de.eCut} = <b>${p.de.cut}</b> · ระดับ ${p.de.level} / 10</td><td></td><td></td><td></td><td class="r"><b>${p.de.score30} / 30</b></td></tr></tbody></table></div>` : `<p class="note">ยังไม่ได้กรอก Part D/E (หยุดงาน วินัย) ของปีนี้ : กรอกที่ <a href="../kpi/salescal.html#hr">หน้าข้อมูล KPI</a></p>`}
    ${SCK.doneMonths < 12 ? `<p class="note">* ข้อ 1.1 รวมปีเทียบเฉพาะเดือนที่จบแล้ว (${SCK.doneMonths} เดือน) เดือนปัจจุบันยังไม่ครบเดือน</p>` : ""}
  </section>`;
  $("sckDetail").scrollIntoView({ behavior: "smooth", block: "start" });
}
async function loadSck() {
  const y = $("sckYear").value || new Date().getFullYear();
  const d = await api("/api/ops/salescal?" + new URLSearchParams({ year: y }));
  SCK = d; sckLoaded = true;
  $("sckAsof").textContent = "ข้อมูลถึง " + LV.date(d.asOf);
  const list = d.sales.map(x => ({ ...x, haveTxt: x.have + " / " + x.of, de30: x.de ? x.de.score30 : null, warnTxt: x.warn.join(" · ") }));
  sckList.set(list);
  $("sckOut").textContent = d.outside.length ? "ไม่รวมงานสอบเทียบที่ไม่ได้อยู่กับเซลล์กลุ่ม 1 (รายได้ก่อน VAT) : " + d.outside.map(x => (x.name === "(ไม่ระบุ)" ? "ไม่ทราบผู้ดูแล" : x.name) + " " + Math.round(x.rev).toLocaleString("en-US") + " บาท").join(" · ") + " · ถ้าเป็นงานของกลุ่ม 1 ให้แก้ผู้ดูแลลูกค้าหรือย้ายกลุ่ม" : "";
  const cur = list.find(x => x.name === sckSel);
  if (cur) showSck(cur); else $("sckDetail").innerHTML = `<p class="note">กดชื่อเพื่อดูชีตรายเดือนและแบบประเมินของคนนั้น</p>`;
}
(function () {
  const now = new Date().getFullYear();
  $("sckYear").innerHTML = Array.from({ length: 4 }, (_, i) => now - i).map(y => `<option>${y}</option>`).join("");
})();
$("sckYear").onchange = () => loadSck().catch(e => { $("err").textContent = e.message; });
$("sckPrint").onclick = () => print();
/* Export : ชีตรายเดือนของทุกคนต่อกัน (หัวคอลัมน์แบบเดียวกับชีต ตัวอย่าง-รายเดือน) + สรุปแบบประเมิน */
$("sckCsv").onclick = () => {
  if (!SCK) return;
  const cv = v => { v = String(v == null ? "" : v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const out = [["KPI เซลล์สอบเทียบ ปี " + SCK.year, SCK.form.form, "ข้อมูลถึง " + SCK.asOf]];
  for (const p of sckList.shown()) {
    out.push([], ["ชื่อพนักงาน", p.name, "ตำแหน่ง", p.position || "", "KPI (เต็ม 70)", p.kpi70 == null ? "" : p.kpi70, "หัวข้อที่มีผล", p.haveTxt,
      "หยุดงาน+วินัย (30)", p.de ? p.de.score30 : "", "รวม (100)", p.total == null ? "" : p.total, "เตือน", p.warn.join(" · ")]);
    out.push(["รหัส", "รายการ", "หน่วย", "วิธีรวม", ...MON, "รวมปี", "เกณฑ์เกรด A"]);
    for (const r of sckMonthRows(p)) out.push([r.t, r.label, r.unit, r.how || "", ...r.vals.map(v => String(v).replace(/,/g, "")), String(r.total).replace(/,/g, ""), r.goal || ""]);
    out.push(["ข้อ", "หัวข้อ", "น้ำหนัก", "ฐาน", "ผล", "%", "เป้า", "ระดับ", "คะแนน"]);
    for (const x of p.topics) out.push([x.t, x.name, x.weight, x.base, x.result, x.rate == null ? "" : Math.round(x.rate * 10000) / 100 + "%", x.target, x.grade || (x.ungraded ? "ไม่ตัดเกรด" : ""), x.score == null ? "" : x.score]);
    if (p.de) {
      out.push(["Part", "รายการ", "ทั้งปี", "หน่วย", "ตัด ×", "ตัดคะแนน"]);
      for (const x of p.de.lines) out.push([x.part, x.label, x.qty, x.unit, x.factor, x.cut]);
      out.push(["", "รวมตัด D + E", p.de.cut, "", "ระดับ " + p.de.level, p.de.score30 + " / 30"]);
    }
  }
  const text = "\ufeff" + out.map(r => r.map(cv).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = "SalesCal_Monthly_" + SCK.year + ".csv"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/* ---------- เหตุการณ์ ---------- */
const tabs = LV.tabs("tabs", t => {
  if (t === "week" && !weekLoaded) loadWeek().catch(e => { $("err").textContent = e.message; });
  if (t === "mod" && !modLoaded) loadMods().catch(e => { $("err").textContent = e.message; });
  if (t === "sck" && !sckLoaded) loadSck().catch(e => { $("err").textContent = e.message; });
});
function repaintPeriod() {
  const u = new URL(location.href);
  ["p", "from", "to"].forEach(k => u.searchParams.delete(k));
  if (period !== "year") u.searchParams.set("p", period);
  if (period === "custom") { u.searchParams.set("from", cFrom); u.searchParams.set("to", cTo); }
  history.replaceState(null, "", u);
  loadAr().then(() => { paintStory(); return loadScores(); }).catch(err => { $("err").textContent = err.message; });
  if (modLoaded) loadMods().catch(err => { $("err").textContent = err.message; });
}
$("period").onclick = e => {
  const b = e.target.closest("[data-p]"); if (!b) return;
  if (b.dataset.p === "custom") {
    const cur = currentRange(asofOf());
    $("pFrom").value = cFrom || cur.from;
    $("pTo").value = cTo || cur.to;
    $("customRange").classList.add("show");
    $("pFrom").focus();
    return;
  }
  if (b.dataset.p === period) return;
  period = b.dataset.p;
  repaintPeriod();
};
$("pApply").onclick = () => {
  const f = $("pFrom").value, t = $("pTo").value;
  if (!f || !t || f > t) { $("err").textContent = "เลือกวันเริ่มและวันสิ้นสุด โดยวันเริ่มต้องไม่หลังวันสิ้นสุด"; return; }
  $("err").textContent = "";
  period = "custom"; cFrom = f; cTo = t;
  repaintPeriod();
};
$("items").parentElement.onclick = e => {
  if (e.target.closest("[data-close-month]")) openClose().catch(err => dlg.err(err.message));
};
$("deptPills").onclick = e => {
  const b = e.target.closest("[data-dept]"); if (!b) return;
  dept = b.dataset.dept;
  renderInbox();
};
$("status").onclick = e => {
  if (e.target.closest("[data-reload]")) load().catch(err => { $("err").textContent = err.message; });
};
$("cmGo").onclick = () => closeMonth();
$("weekPrint").onclick = () => print();

/* โหมดนำเสนอ : เต็มจอ แสดงภาพรวม อัปเดตเองทุก 5 นาที */
function setPresent(on) {
  document.body.classList.toggle("present", on);
  $("btnShow").classList.toggle("on", on);
  clearInterval(timer);
  timer = null;
  if (on) {
    tabs.show("ov");
    timer = setInterval(() => load().catch(err => { $("err").textContent = err.message; }), REFRESH_MS);
  }
}
$("btnShow").onclick = async () => {
  const on = !document.body.classList.contains("present");
  setPresent(on);
  try {
    if (on) await document.documentElement.requestFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
  } catch (e) { /* เบราว์เซอร์ไม่ให้เต็มจอ ก็ยังเป็นโหมดนำเสนอ */ }
};
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && document.body.classList.contains("present")) setPresent(false);
});

paintPeriod();
load().catch(e => { $("err").textContent = e.message; $("asof").textContent = ""; $("status").innerHTML = "<b>จัดสรุปไม่ได้</b>"; });
})();
