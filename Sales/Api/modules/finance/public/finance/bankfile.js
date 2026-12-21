/* อ่านไฟล์ statement ธนาคาร (CSV) ตามคอลัมน์ที่ผู้ใช้จับ : ใช้ในหน้า กระทบยอดธนาคาร และทดสอบใน Node (test/account_usability_test.js)
   BankFile.split(text, sep)            → แถวของช่อง (รองรับ "…" ที่มีตัวคั่นหรือขึ้นบรรทัดข้างใน)
   BankFile.date(text, "DMY"|"MDY"|"YMD") → "YYYY-MM-DD" หรือ null  (ปี พ.ศ. / ปี 2 หลักทั้ง พ.ศ. และ ค.ศ. / ชื่อเดือนไทยและอังกฤษ)
   BankFile.amount(text)                → ตัวเลข หรือ null  (1,234.50  (500.00)  500.00-  ฿ THB)
   BankFile.rows(cells, map)            → { ok: [{ date, amount, detail, ref, line }], bad: [{ line, why }] }
   BankFile.guessSep(text)              → ตัวคั่นที่พบมากที่สุดในบรรทัดแรก ๆ */
(function (root) {
"use strict";
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const EN_MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function split(text, sep) {
  const out = []; let row = [], cell = "", q = false;
  const s = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell.trim() === "") { q = true; cell = ""; }
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some(x => x !== "")) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some(x => x !== "")) out.push(row);
  return out;
}
function guessSep(text) {
  const head = String(text || "").split(/\r?\n/).slice(0, 8).join("\n");
  let best = ",", n = 0;
  for (const c of [",", ";", "\t", "|"]) { const k = head.split(c).length; if (k > n) { n = k; best = c; } }
  return best;
}
const pad = n => String(n).padStart(2, "0");
function ymd(y, m, d) {
  y = Number(y); m = Number(m); d = Number(d);
  /* ปี 2 หลัก : เกินปีนี้ + 10 = พ.ศ. (69 → 2569 → 2026) ไม่งั้นเป็น ค.ศ. (26 → 2026) */
  if (y < 100) y = y > (new Date().getFullYear() % 100) + 10 ? y + 2500 - 543 : y + 2000;
  if (y > 2400) y -= 543;
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
function monthName(w) {
  const s = String(w || "").trim().toLowerCase().replace(/\s+/g, "");
  let i = TH_MON.findIndex(x => x.replace(/\./g, "") === s.replace(/\./g, ""));
  if (i < 0) i = TH_FULL.indexOf(s);
  if (i < 0) i = EN_MON.indexOf(s.slice(0, 3));
  return i < 0 ? null : i + 1;
}
function date(text, fmt) {
  const s = String(text || "").trim().replace(/\s+\d{1,2}:\d{2}(:\d{2})?.*$/, "");
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return ymd(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return fmt === "MDY" ? ymd(m[3], m[1], m[2]) : ymd(m[3], m[2], m[1]);
  m = s.match(/^(\d{1,2})[\s-]*([^\d\s-]+)[\s-]*(\d{2,4})$/);
  if (m) { const mo = monthName(m[2]); return mo ? ymd(m[3], mo, m[1]) : null; }
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return ymd(m[1], m[2], m[3]);
  return null;
}
function amount(text) {
  let s = String(text == null ? "" : text).trim();
  if (!s || s === "-") return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  if (/^-/.test(s)) { neg = !neg; s = s.slice(1); }
  s = s.replace(/[,\s฿]|THB|บาท/gi, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = Math.round(Number(s) * 100) / 100;
  return neg ? -v : v;
}
/* map : { skip, date, detail, amount, debit, credit, ref, dateFmt }  (เลขคอลัมน์เริ่มที่ 0, null = ไม่ใช้) */
function rows(cells, map) {
  const ok = [], bad = [];
  const at = (r, k) => map[k] == null || map[k] === "" ? "" : (r[Number(map[k])] || "");
  cells.slice(Number(map.skip) || 0).forEach((r, i) => {
    const line = (Number(map.skip) || 0) + i + 1;
    const raw = at(r, "date");
    const d = date(raw, map.dateFmt);
    let amt = null;
    if (map.amount != null && map.amount !== "") amt = amount(at(r, "amount"));
    else {
      const dr = amount(at(r, "debit")), cr = amount(at(r, "credit"));
      if (dr != null || cr != null) amt = Math.round(((cr || 0) - Math.abs(dr || 0)) * 100) / 100;
    }
    const detail = at(r, "detail").replace(/\s+/g, " ").trim();
    if (!d) { if (raw || amt) bad.push({ line, why: "วันที่อ่านไม่ได้ : " + (raw || "(ว่าง)") }); return; }
    if (amt == null || amt === 0) { bad.push({ line, why: "ไม่มียอด" }); return; }
    ok.push({ date: d, amount: amt, detail: detail || (amt > 0 ? "เงินเข้า" : "เงินออก"), ref: at(r, "ref").slice(0, 60), line });
  });
  return { ok, bad };
}
const api = { split, guessSep, date, amount, rows };
if (typeof module === "object" && module.exports) module.exports = api; else root.BankFile = api;
})(typeof window !== "undefined" ? window : this);
