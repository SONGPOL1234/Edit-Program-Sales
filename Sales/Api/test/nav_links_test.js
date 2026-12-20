/* แถบนำทางกลางและลิงก์ระหว่างหน้า (อ่านอย่างเดียว ไม่แตะข้อมูล)
   1. ตาราง MODS ใน public/shared/nav.js ตรงกับโฟลเดอร์จริง : โฟลเดอร์หน้าจอของโมดูลไหนอยู่ใน modules/<โมดูลนั้น>/public
   2. ลิงก์ไปหน้าจอทุกลิงก์ในไฟล์ HTML / JS ของหน้าจอเปิดได้ (ไม่มีลิงก์ตายหลังย้ายหน้า)
   3. ที่อยู่เดิมของหน้าที่ย้ายพาไปที่ใหม่และติดวันเลิกใช้  API ที่ย้ายโมดูลยังอยู่ที่เส้นทางเดิม
   รัน : npm run test:nav */
const fs = require('fs'), path = require('path'), vm = require('vm');
require('./_auth');

const ROOT = path.join(__dirname, '..');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 600)); } };

function mods() {
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public/shared/nav.js'), 'utf8'),
    { window: win, document: { readyState: 'loading', addEventListener() {} }, location: { pathname: '/' } });
  return win.SalesNav;
}
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(html|js)$/.test(e.name)) out.push(p);
  }
  return out;
}
const modDirs = fs.readdirSync(path.join(ROOT, 'modules')).filter(m => fs.existsSync(path.join(ROOT, 'modules', m, 'public')));
/* ชื่อแสดงของผู้ใช้ซ้ำกันไม่ได้ : บทบาทละชื่อ  ไม่ระบุบทบาท = "ทดสอบระบบ" ที่มีทุกบทบาท */
/* หน้าของลูกค้า (เข้าด้วยลิงก์ ไม่ใช้แถบนำทางของพนักงาน) จึงไม่อยู่ใน MODS */
const OUTSIDE = ['portal'];
const WHO = { SALE: 'ทดสอบนำทาง เซลล์', SALES_MGR: 'ทดสอบนำทาง ผู้จัดการ' };
const get = (p, role) => fetch(BASE + p, { redirect: 'manual', headers: role ? { 'X-Roles': role, 'X-User': encodeURIComponent(WHO[role]) } : {} });

(async () => {
  console.log('ตารางโมดูลของแถบนำทาง');
  const { MODS, HOME } = mods();
  ok(MODS.length === 9 && HOME === '/home/', 'แถบนำทางมีเก้าโมดูล', MODS.map(m => m.id));
  const wrong = [];
  for (const folder of modDirs) {
    for (const dir of fs.readdirSync(path.join(ROOT, 'modules', folder, 'public'))) {
      if (OUTSIDE.includes(dir)) continue;
      const owner = MODS.filter(m => m.dirs.includes(dir));
      if (owner.length !== 1) wrong.push(`${folder}/public/${dir}: อยู่ใน MODS ${owner.length} โมดูล`);
      else if (owner[0].hub.split('/')[1] !== folder) wrong.push(`${folder}/public/${dir}: MODS บอกว่าเป็นของ ${owner[0].id}`);
    }
  }
  ok(!wrong.length, 'โฟลเดอร์หน้าจอทุกโฟลเดอร์อยู่ในโมดูลเดียวกับที่แถบนำทางบอก', wrong);
  const ghost = MODS.flatMap(m => m.dirs.filter(d => !fs.existsSync(path.join(ROOT, 'modules', m.hub.split('/')[1], 'public', d)) && !fs.existsSync(path.join(ROOT, 'public', d))).map(d => m.id + ':' + d));
  ok(!ghost.length, 'MODS ไม่มีโฟลเดอร์ที่ไม่มีจริง', ghost);

  console.log('ลิงก์ระหว่างหน้า');
  const files = [path.join(ROOT, 'public')].concat(modDirs.map(m => path.join(ROOT, 'modules', m, 'public'))).flatMap(d => walk(d, []));
  const links = new Map();   // ที่อยู่ -> ไฟล์แรกที่อ้าง
  for (const f of files) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    const url = '/' + rel.slice(rel.indexOf('public/') + 7);
    const src = fs.readFileSync(f, 'utf8');
    const found = rel.endsWith('.html')
      ? [...src.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(m => m[1])
      : [...src.matchAll(/["'`](\.\.\/[a-z0-9-]+\/[\w.-]*(?:[?#][^"'`]*)?)["'`]/g)].map(m => m[1]);
    for (const h of found) {
      if (/^(#|https?:|mailto:|tel:|javascript:)/.test(h) || /[${}+]/.test(h)) continue;
      const u = new URL(h, 'http://x' + url);
      if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/shared/') && !u.pathname.endsWith('.html')) continue;
      const key = u.pathname + u.search;
      if (!links.has(key)) links.set(key, rel);
    }
  }
  const dead = [];
  for (const [key, from] of links) {
    const r = await get(key);
    if (r.status !== 200) dead.push(`${key} (${r.status}) จาก ${from}`);
  }
  ok(links.size > 60 && !dead.length, `ลิงก์ไปหน้าจอ ${links.size} ที่อยู่เปิดได้ทั้งหมด`, dead);
  for (const m of MODS) {
    const r = await get(m.hub);
    const body = await r.text();
    ok(r.status === 200 && /nav\.js"/.test(body) && /<span class="nav">/.test(body), `เมนู ${m.id} เปิดได้และใช้แถบนำทางกลาง`, r.status);
  }

  console.log('ที่อยู่เดิมของหน้าที่ย้าย');
  let r = await get('/kpi/');
  ok(r.status === 302 && r.headers.get('location') === '/pipeline/waitpo.html' && String(r.headers.get('sunset') || '').includes('2027'), '/kpi/ พาไปงานรอ PO และติดวันเลิกใช้', [r.status, r.headers.get('location')]);
  r = await get('/kpi/index.html');
  ok(r.status === 302 && r.headers.get('location') === '/pipeline/waitpo.html', '/kpi/index.html พาไปงานรอ PO', [r.status, r.headers.get('location')]);
  r = await get('/kpi/quality.html?c=C00003');
  ok(r.status === 302 && r.headers.get('location') === '/customers/quality.html?c=C00003', '/kpi/quality.html พาไปที่ใหม่พร้อมตัวกรองเดิม', [r.status, r.headers.get('location')]);
  r = await get('/kpi/menu.html');
  ok(r.status === 200, 'เมนู kpi ไม่ถูกพาไปที่อื่น', r.status);
  r = await get('/product/purchase.html');
  ok(r.status === 302 && r.headers.get('location') === '/procurement/purchase.html', '/product/purchase.html พาไปจัดซื้อ', [r.status, r.headers.get('location')]);
  r = await get('/product/po-print.html?no=PO-V1');
  ok(r.status === 302 && r.headers.get('location') === '/procurement/po-print.html?no=PO-V1', '/product/po-print.html พาไปที่ใหม่พร้อมเลขใบ', [r.status, r.headers.get('location')]);
  r = await get('/product/menu.html');
  ok(r.status === 200, 'เมนู product ไม่ถูกพาไปที่อื่น', r.status);

  console.log('API ที่ย้ายโมดูลยังอยู่ที่เส้นทางเดิม');
  r = await get('/api/crm/hr?year=2023', 'SALES_MGR');
  ok(r.status === 200, '/api/crm/hr (kpi/salescalInput.js) ผู้จัดการเปิดได้', r.status);
  r = await get('/api/crm/salescal', 'SALE');
  ok(r.status === 200, '/api/crm/salescal Sale เปิดได้', r.status);
  r = await get('/api/kpi/salescal', 'SALES_MGR');
  ok(r.status === 200, '/api/kpi/salescal (kpi/salescal.js) ผู้จัดการเปิดได้', r.status);
  r = await get('/api/ops/salescal', 'SALES_MGR');
  ok(r.status === 200, 'ที่อยู่เดิม /api/ops/salescal ยังเปิดได้', r.status);
  r = await get('/api/kpi/salescal', 'SALE');
  ok(r.status === 403, 'Sale เปิดรายงาน KPI เซลล์สอบเทียบไม่ได้', r.status);
  r = await get('/api/product/data');
  ok(r.status === 200, '/api/product/data (modules/product) เปิดได้', r.status);
  r = await get('/api/product/purchase');
  ok(r.status === 200, 'ที่อยู่เดิม /api/product/purchase (procurement.legacy) ยังเปิดได้', r.status);
  r = await get('/api/crm/overview');
  ok(r.status === 200, '/api/crm ของ crm เองยังเปิดได้', r.status);

  console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
