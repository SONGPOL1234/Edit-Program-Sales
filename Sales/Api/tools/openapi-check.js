/* ตรวจว่า openapi.yaml มีทุกเส้นทาง /api/... ที่หน้าจอเรียก
   npm run docs:check            รายการที่ยังไม่มี (exit 1 ถ้ามี)
   npm run docs:check -- --write เพิ่มรายการขั้นต่ำ (method, tag, คำอธิบายจาก comment เหนือ route) ต่อท้าย paths
   รายการที่เพิ่มอัตโนมัติไม่มี schema ของ body / query : เติมเองเมื่อแก้เส้นทางนั้น */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SPEC = path.join(ROOT, 'openapi.yaml');
const write = process.argv.includes('--write');

function walk(dir, re, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, re, out); } else if (re.test(e.name)) out.push(p);
  }
  return out;
}

/* เส้นทางที่หน้าจอเรียก : ข้อความ "/api/..." ในไฟล์หน้าเว็บ (ตัดตัวที่เป็นแค่ฐานของโมดูล เช่น "/api/crm/" + x) */
const pages = [path.join(ROOT, 'public'), ...fs.readdirSync(path.join(ROOT, 'modules')).map(m => path.join(ROOT, 'modules', m, 'public'))]
  .flatMap(d => walk(d, /\.(html|js)$/));
const called = new Set();
for (const f of pages) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/["'`](\/api\/[a-z0-9/_-]+)/g)) {
    const p = m[1].replace(/\/$/, '');
    if (p.split('/').length > 3 || ['/api/health', '/api/notify', '/api/logs', '/api/outbox', '/api/audit', '/api/ops', '/api/pipeline', '/api/quotation', '/api/kpi'].includes(p)) called.add(p);
  }
}

/* เส้นทางในเอกสาร : {param} ตรงกับส่วนใดก็ได้ */
const spec = fs.readFileSync(SPEC, 'utf8');
const documented = [...spec.matchAll(/^ {2}(\/api\/[^:]+):\s*$/gm)].map(m => m[1]);
/* หน้าจอต่อท้ายพารามิเตอร์เอง ("/api/x/" + id) : ส่วนหน้าที่ตรงกับเส้นที่มี {param} ต่อท้ายถือว่ามีแล้ว */
const reOf = p => new RegExp('^' + p.replace(/[.+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]+\}/g, '[^/]+').replace(/(\/\[\^\/\]\+)+$/, m => m.match(/\/\[\^\/\]\+/g).map(x => '(' + x + ')?').join('')) + '$');
const docRe = documented.map(reOf);
const missing = [...called].filter(c => !docRe.some(r => r.test(c))).sort();

if (!missing.length) { console.log(`openapi.yaml ครบ : ${called.size} เส้นทางที่หน้าจอเรียก`); process.exit(0); }
if (!write) {
  console.log(`openapi.yaml ยังไม่มี ${missing.length} จาก ${called.size} เส้นทางที่หน้าจอเรียก :`);
  missing.forEach(p => console.log('  ' + p));
  console.log('\nเพิ่มรายการขั้นต่ำ : npm run docs:check -- --write');
  process.exit(1);
}

/* หา method และคำอธิบายจากโค้ดฝั่งเซิร์ฟเวอร์ : ลองส่วนท้ายของเส้นทางจากยาวไปสั้น */
const server = [...walk(path.join(ROOT, 'routes'), /\.js$/), ...walk(path.join(ROOT, 'modules'), /\.js$/).filter(f => !f.includes(path.sep + 'public' + path.sep))];
const src = server.map(f => ({ f, text: fs.readFileSync(f, 'utf8') }));
function commentAbove(text, idx) {
  const before = text.slice(0, idx).trimEnd();
  const m = before.match(/\/\*([^]*?)\*\/$/) || before.match(/\/\/([^\n]*)$/);
  if (!m) return null;
  return m[1].split('\n').map(s => s.replace(/^[\s*-]+/, '').trim()).filter(s => s && !/^-{3,}$/.test(s))[0] || null;
}
function find(apiPath) {
  const segs = apiPath.split('/').slice(2);
  for (let i = 0; i < segs.length; i++) {
    const suffix = '/' + segs.slice(i).join('/');
    const re = new RegExp(`\\.(get|post|put|delete)\\(\\s*(?:\\[[^\\]]*)?['\`]${suffix.replace(/[.+?^$()|[\]\\]/g, '\\$&')}['\`]`, 'g');
    const hits = [];
    for (const { text } of src) for (const m of text.matchAll(re)) hits.push({ method: m[1], note: commentAbove(text, m.index) });
    if (hits.length) return hits;
  }
  return [];
}
const TAG = { account: 'finance', collect: 'finance', crm: 'crm', recall: 'crm', status: 'crm', customer: 'crm', product: 'crm', portal: 'crm',
  kpi: 'kpi', ops: 'ops', logs: 'ops', outbox: 'ops', quotation: 'sales', repair: 'repair', procurement: 'procurement', training: 'training', auth: 'auth', rental: 'rental' };
const q = s => JSON.stringify(s);
let yaml = '\n  # ---------------- เพิ่มโดย tools/openapi-check.js (ยังไม่มี schema ของ body / query) ----------------\n';
const unknown = [];
for (const p of missing) {
  const hits = find(p);
  const methods = [...new Map(hits.map(h => [h.method, h])).values()];
  if (!methods.length) { unknown.push(p); methods.push({ method: 'get', note: null }); }
  const tag = TAG[p.split('/')[2]] || 'ops';
  const pub = p.startsWith('/api/portal/') || /-public$/.test(p);
  yaml += `  ${p}:\n`;
  for (const h of methods) {
    yaml += `    ${h.method}:\n      tags: [${tag}]\n${pub ? '      security: []\n' : ''}      summary: ${q(h.note || p.split('/').slice(2).join(' '))}\n`
      + `      responses:\n        "200": { $ref: "#/components/responses/Ok" }\n        "400": { $ref: "#/components/responses/Error" }\n`;
  }
}
const at = spec.indexOf('\ncomponents:');
fs.writeFileSync(SPEC, spec.slice(0, at).trimEnd() + '\n' + yaml + spec.slice(at));
console.log(`เพิ่ม ${missing.length} เส้นทางใน openapi.yaml` + (unknown.length ? ` · หา method ไม่เจอ (ใส่ get ไว้ ตรวจเอง) : ${unknown.join(', ')}` : ''));
