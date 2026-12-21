// ตรวจว่าทุกหน้าจอใช้ธีมกลาง (public/shared/sales.css) : ทุกหน้า HTML ต้อง link ธีม โหลดแถบนำทางกลาง (nav.js) และห้ามเขียนรหัสสีเอง
// ยกเว้น sales.css (ที่กำหนดสี) และ pcal.js (แบบฟอร์มใบเสนอราคาที่พิมพ์ ขาวดำตามแบบเดิม)
// ใช้ : npm run lint:ui   (ไม่ต้องเปิดเซิร์ฟเวอร์)
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const ALLOW = new Set(["public/shared/sales.css", "public/shared/pcal.js"]);
const COLOR = /(?<![\w&$.-])#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?![\w-])|\brgba?\(\s*\d/g;
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(html|js|css)$/.test(e.name)) out.push(p);
  }
  return out;
}
const files = [path.join(ROOT, "public")].concat(
  fs.readdirSync(path.join(ROOT, "modules")).map(m => path.join(ROOT, "modules", m, "public")).filter(fs.existsSync)
).flatMap(d => walk(d, []));
const bad = [];
for (const f of files) {
  const rel = path.relative(ROOT, f).split(path.sep).join("/");
  if (ALLOW.has(rel)) continue;
  const src = fs.readFileSync(f, "utf8");
  if (rel.endsWith(".html") && !/href="(?:[^"]*\/)?sales\.css"/.test(src)) bad.push(`${rel}: ไม่ได้ link ../shared/sales.css`);
  /* แบบประเมินและหน้าตรวจใบประกาศเปิดจาก QR โดยผู้เรียนหรือผู้ตรวจที่ไม่ได้เข้าระบบ */
  const publicPage = rel === "public/login.html" || rel === "modules/training/public/training/eval.html" || rel === "modules/training/public/training/cert.html" || rel === "modules/training/public/training/checkin.html"
    || /^modules\/crm\/public\/portal\/(quote|track|csat|print|home)\.html$/.test(rel);
  if (rel.endsWith(".html") && !publicPage && !/src="(?:[^"]*\/)?auth\.js"/.test(src)) bad.push(`${rel}: ไม่ได้โหลด ../shared/auth.js (ทุกหน้าต้องเข้าระบบ)`);
  /* แถบนำทางกลาง : nav.js เติม "เมนู · โมดูล" ให้ทุกหน้า ในหน้าเขียนเฉพาะลิงก์ของหน้านั้นเอง */
  if (rel.endsWith(".html") && !publicPage) {
    if (!/src="(?:[^"]*\/)?nav\.js"/.test(src)) bad.push(`${rel}: ไม่ได้โหลด ../shared/nav.js (แถบนำทางกลาง)`);
    const nav = (src.match(/<span class="nav">([\s\S]*?)<\/span>/) || [])[1] || "";
    if (/ระบบขาย ·|href="\.\.\/home\/"/.test(nav)) bad.push(`${rel}: แถบ nav เขียนลิงก์เมนูหลักเอง  → ลบออก nav.js เติมให้`);
  }
  src.split("\n").forEach((line, i) => {
    const m = line.match(COLOR);
    if (m) bad.push(`${rel}:${i + 1}: ${m.join(" ")}  → ใช้ตัวแปรสีจาก sales.css เช่น var(--danger)`);
  });
}
console.log(`ตรวจ ${files.length} ไฟล์`);
if (bad.length) { console.log(bad.join("\n")); console.log(`\nไม่ผ่าน ${bad.length} จุด`); process.exit(1); }
console.log("ผ่าน : ทุกหน้าใช้ธีมกลาง ไม่มีรหัสสีเขียนเอง");
