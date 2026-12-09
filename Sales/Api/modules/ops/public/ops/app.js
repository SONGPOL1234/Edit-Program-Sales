(async function () {
"use strict";
/* สรุปผู้บริหาร : แท็บภาพรวม (เงิน ขาย คะแนนทีม + เรื่องที่ต้องทำ) สุขภาพระบบ สรุปรายสัปดาห์ ประวัติการตรวจ */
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
  ["G2", "Sales กลุ่ม 2", "สินค้า ซ่อม อบรม"],
  ["AD", "Admin กลุ่ม 1", "Calibration Fee"],
  ["A2", "Admin กลุ่ม 2", "สินค้า ซ่อม อบรม"],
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
let work = null, checks = [], failed = [], dept = "all", weekLoaded = false, timer = null;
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
  const score = acc.score || {};
  const prevCollect = accPrev && accPrev.collect;
  const prevScore = accPrev && accPrev.score;
  const linked = arMatches();
  $("moneyNote").textContent = linked ? "ลูกหนี้เทียบยอด ณ " + LV.date(arPrior.date) : "ลูกหนี้เป็นยอด ณ วันนี้";
  const pct = collect.pct;
  const gap = pct == null ? "" : pct >= 90 ? "ถึงเป้าแล้ว" : "ขาดอีก " + Math.ceil(90 - pct) + " จุด";
  $("money").innerHTML = [
    tile({ href: "../account/", label: "ลูกหนี้ค้าง", scope: "ณ วันนี้", value: money(open.amount), tone: open.n ? "warning" : "success",
      sub: join([open.n + " ใบ", linked ? delta(open.amount, arPrior.open.amount, false) : ""]) }),
    tile({ href: "../finance/collect.html", label: "เกินกำหนด", scope: "ณ วันนี้", value: money(over.amount), tone: over.n ? "danger" : "success", cls: over.n ? "hot" : "",
      sub: join([over.n + " ใบ", over.maxDays ? "นานสุด " + over.maxDays + " วัน" : "", linked ? delta(over.amount, arPrior.overdue.amount, false) : ""]) }),
    tile({ href: "../kpi/dashboard.html?v=acc", label: "เก็บเงินทันกำหนด", scope: "ทั้งปี", value: pct == null ? "–" : pct + "%", tone: pct >= 90 ? "success" : "warning",
      extra: pct == null ? "" : `<div class="meter wide"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i><b style="left:90%"></b></div>`,
      sub: join(["เป้า 90%", gap, delta(pct, prevCollect && prevCollect.pct, true, "pt")]) }),
    tile({ href: "../kpi/dashboard.html?v=acc", label: "KPI account", scope: "ทั้งปี", tone: GRADE[score.grade] || "brand",
      value: esc(score.grade || "–") + (score.pct == null ? "" : ` <small>คะแนน ${esc(score.pct)}</small>`),
      sub: score.pct == null ? "ยังไม่ให้เกรด" : join([delta(score.pct, prevScore && prevScore.pct, true, "pt"), prevScore && prevScore.pct != null ? "เทียบปีก่อน" : ""]) }),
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
    const d = deptOf(code, pack);
    const prev = scorePrev && scorePrev.allowed !== false ? deptOf(code, scorePrev) : null;
    const miss = code === "AD" || code === "A2" ? gapCount(code, pack) : 0;
    const label = name + " · " + fees;
    if (d.score == null || miss) {
      return tile({ href: miss ? "../kpi/events.html" : "../kpi/dashboard.html?v=kpi&g=" + code + "&" + q, label, tone: "neutral", cls: "na",
        value: d.score == null ? "ยังให้คะแนนไม่ได้" : "ข้อมูลยังไม่ครบ",
        sub: miss ? join(["ขาดข้อมูล " + miss + " หัวข้อ", d.score == null ? "" : "คะแนนชั่วคราว " + Math.round(d.score), "กดเพื่อบันทึกเหตุการณ์"]) : "ยังไม่มีข้อมูลในช่วงนี้" });
    }
    const grade = d.grade ? ` <span class="badge t-${GRADE[d.grade]}">${d.grade}</span>` : "";
    return tile({ href: "../kpi/dashboard.html?v=kpi&g=" + code + "&" + q, label, tone: GRADE[d.grade] || "neutral",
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
  add("warn", short, "ลูกค้ารอของไม่พอส่ง", "", "จัดซื้อ", "../product/purchase.html#dm");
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
    src("ลูกหนี้", api("/api/kpi/account-kpi")),
    api("/api/kpi/account-kpi?year=" + (year - 1)).catch(() => null),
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
    { l: "ลูกหนี้ค้าง", v: d.ar.openAmt, money: true, s: d.ar.openN + " ใบ", tone: d.ar.openN ? "warning" : "success" },
    { l: "เกินกำหนด", v: d.ar.overAmt, money: true, s: d.ar.overN + " ใบ", tone: d.ar.overN ? "danger" : "success" },
    { l: "รออนุมัติใบเสนอราคา", v: d.approvals, s: "ใบ", tone: d.approvals ? "warning" : "success" },
    { l: "ใบรอ PO", v: d.waitPo, s: "ใบ", tone: "brand" },
    { l: "ใกล้หมดอายุยืนราคา", v: d.soon, s: "ภายใน 7 วัน", tone: d.soon ? "amber" : "success" },
    { l: "เลยวันนัดจ่าย", v: d.payLate, s: "ใบ", tone: d.payLate ? "danger" : "success" },
  ]);
  weekLate.set((d.overdue || []).map(x => ({ ...x, days: x.due ? Math.max(0, daySpan(x.due, d.asof)) : null })));
}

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
  info(base.concat([["หัวข้อที่ยังขาด", "กำลังตรวจ…"]]));
  dlg.open();
  const pack = await scoreFor(lm.from, lm.to);
  const gaps = [["AD", "Admin กลุ่ม 1"], ["A2", "Admin กลุ่ม 2"]].map(([g, t]) => [t, gapCount(g, pack)]).filter(x => x[1]);
  info(base.concat([["หัวข้อที่ยังขาด", pack.allowed === false ? "ตรวจไม่ได้" : gaps.length ? gaps.map(([t, n]) => t + " ขาด " + n + " หัวข้อ").join(", ") : "ครบทุกกลุ่ม"]]));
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

/* ---------- เหตุการณ์ ---------- */
const tabs = LV.tabs("tabs", t => { if (t === "week" && !weekLoaded) loadWeek().catch(e => { $("err").textContent = e.message; }); });
function repaintPeriod() {
  const u = new URL(location.href);
  ["p", "from", "to"].forEach(k => u.searchParams.delete(k));
  if (period !== "year") u.searchParams.set("p", period);
  if (period === "custom") { u.searchParams.set("from", cFrom); u.searchParams.set("to", cTo); }
  history.replaceState(null, "", u);
  loadAr().then(() => { paintStory(); return loadScores(); }).catch(err => { $("err").textContent = err.message; });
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
