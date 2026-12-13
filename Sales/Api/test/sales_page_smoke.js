/* ตรวจว่าหน้า sales ที่เสิร์ฟอยู่มีโครงที่ตกลงไว้
   ถ้ามี Microsoft Edge จะเปิด headless เพิ่มอีกรอบ แล้วดูว่าหน้าตอบเป็น HTML */
const fs = require('fs');
const { execFile } = require('child_process');
require('./_auth');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
let fail = 0;
function ok(cond, name) {
  if (cond) console.log('  PASS', name);
  else { fail++; console.log('  FAIL', name); }
}
async function get(path) {
  const r = await fetch(BASE + path);
  return { status: r.status, headers: r.headers, body: await r.text() };
}
function edge() {
  const paths = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return paths.find(p => fs.existsSync(p)) || '';
}
function dump(exe, url) {
  return new Promise(resolve => {
    execFile(exe, ['--headless=new', '--disable-gpu', '--dump-dom', url], { timeout: 25000, windowsHide: true }, (err, stdout) => {
      resolve(err ? '' : String(stdout || ''));
    });
  });
}

(async () => {
  const list = await get('/quotation/');
  ok(list.status === 200 && list.body.includes('รายการใบเสนอราคา'), 'หน้ารายการเป็นภาษาไทย');
  ok(list.body.includes('ตัวกรองเพิ่ม') && list.body.includes('id="fFind"'), 'เหลือช่องค้นหาเดียว และพับตัวกรองที่เหลือ');
  ok(!list.body.includes('id="uSel"'), 'ไม่มีช่องผู้ใช้งานที่ซ่อนไว้');
  ok(list.body.includes('src="../shared/nav.js"') && !list.body.includes('ระบบขาย ·'), 'ทางกลับเมนู sales มาจากแถบนำทางกลาง (nav.js)');

  const edit = await get('/quotation-calibration/');
  ok(edit.status === 200 && edit.body.includes('เขียนใบเสนอราคา'), 'หน้าเขียนใบใช้ชื่อใหม่');
  ok(edit.body.includes('class="dochead"') && edit.body.includes('class="docgrid"') && edit.body.includes('activitylog.js'), 'หน้าเขียนใบใช้โครงหน้าเอกสารของธีม (หัวเอกสาร + แถบขวา)');

  const home = await get('/sales/');
  ok(home.status === 200 && home.body.includes('<h2>งานที่ค้าง</h2>') && !home.body.includes('<h2>ภาพรวม</h2>') && home.body.includes('../kpi/dashboard.html'), 'งานค้างอยู่ และตัวเลขรวมชี้ไปแดชบอร์ด kpi');
  ok(!home.body.includes('ใช้ข้อมูลจริง'), 'ไม่มีป้ายสมัยต้นแบบ');

  const legacy = await get('/api/sales/');
  ok(String(legacy.headers.get('sunset') || '').includes('2027'), 'เส้นทาง /api/sales ติดวันเลิกใช้');

  const exe = edge();
  if (!exe) console.log('  ข้าม Edge headless เพราะไม่พบ msedge');
  else {
    const dom = await dump(exe, BASE + '/quotation/');
    ok(dom.includes('รายการใบเสนอราคา') || dom.includes('เข้าระบบ'), 'Edge headless เปิดหน้ารายการได้');
  }
  console.log(fail ? `ผล: ไม่ผ่าน ${fail}` : 'ผล: ผ่าน');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
