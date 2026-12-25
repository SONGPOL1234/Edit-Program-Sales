/* ทดสอบส่วนที่ไม่ต้องเปิด server และไม่ต้องมีฐาน */
const assert = require('assert');
const { homeDesk } = require('../public/home/desk');
const { saleKey, scopeOf } = require('../routes/scope');
const { checkNewPassword, hashPassword, verifyPassword } = require('../routes/auth');
const { BadRequest } = require('../routes/util');
const { taxIdOk } = require('../lib/taxId');
const { peopleOf, markForm, gapsOf } = require('../modules/kpi/score');

let fail = 0;
function ok(cond, name) {
  if (cond) console.log('  PASS', name);
  else { fail++; console.log('  FAIL', name); }
}
function thrown(fn) {
  try { fn(); return null; } catch (e) { return e; }
}

console.log('หน้าแรกตามบทบาท');
ok(homeDesk(['SALE']).go === '/my-work/' && homeDesk(['SALE']).cards.length === 2, 'Sale ไปงานของฉัน และมีหน้าออกพบลูกค้า');
ok(homeDesk(['ACCOUNT']).go === '/finance/', 'บัญชีไปการเงิน');
ok(homeDesk(['SALES_MGR']).go === '/ops/', 'ผู้จัดการไปเฝ้าระบบ');
ok(homeDesk(['ADMIN', 'SALE']).go === '/ops/', 'มีทั้งผู้ดูแลและ Sale ไปเฝ้าระบบ');
ok(homeDesk(['STAFF']).go === null && homeDesk(['STAFF']).cards.length === 2, 'เจ้าหน้าที่ไม่ถูกส่งไปที่เดียว');
ok(homeDesk([]).cards.length === 0, 'ไม่มีบทบาท ไม่มีแถบงาน');

console.log('คะแนน KPI ตามแบบประเมิน');
{
  const lines = markForm([
    { sale: 'ก', group: 'G1', code: 'SC_REV', score: 37.16, weight: 37.16 }, { sale: 'ก', group: 'G1', code: 'SC_NEW', score: 11.43, weight: 14.29 },
    { sale: 'ก', group: 'G1', code: 'SC_CERT', score: null, weight: 5.71 },
    { sale: 'ข', group: 'G2', code: 'RV_PROD', score: 30, weight: 40 },
  ], new Set(['G1']));
  const [a, b] = peopleOf(lines);
  ok(lines[0].level === 5 && lines[1].level === 4 && lines[2].level === null, 'ได้ระดับ A B และไม่มีผลเมื่อไม่มีข้อมูล');
  ok(a.score === 94.44 && a.weight === 51.45 && a.grade === 'B', 'หัวข้อที่ไม่มีข้อมูลไม่นับเป็น 0');
  ok(b.score === 30 && b.form === false, 'กลุ่มอื่นรวมคะแนนแบบเดิม');
  const g = gapsOf([{ name: 'เสียลูกค้า', unit: '%', dir: 'L', target: 5, actual: 8, weight: 14 }, { name: 'Cert ผิด', unit: '%', dir: 'L', target: 0.25, actual: 0.1, weight: 5 }, { name: 'โต', unit: '%', dir: 'H', target: 20, actual: 15, weight: 37 }]);
  ok(g.length === 2 && g[0].text === 'เสียลูกค้า เกินเป้า 3%' && g[1].text === 'โต ขาด 5.0%', 'หัวข้อที่ยิ่งน้อยยิ่งดี เตือนเมื่อเกินเป้าเท่านั้น');
}

console.log('ขอบเขต Sale');
ok(saleKey('Ms. Sirilak') === 'mssirilak', 'เทียบชื่อ Sale ตัดช่องว่างและจุด');
const sale = scopeOf({ user: { roles: ['SALE'], saleName: 'Ms. Sirilak' } });
ok(sale.seeAll === false && sale.me === 'mssirilak', 'Sale เห็นเฉพาะของตัวเอง');
const mgr = scopeOf({ user: { roles: ['SALES_MGR', 'SALE'], saleName: 'Ms. Sirilak' } });
ok(mgr.seeAll === true && mgr.me === null, 'ผู้จัดการที่มอบทบาท Sale ด้วยยังเห็นทั้งหมด');
ok(scopeOf({ user: { roles: ['STAFF'] } }).seeAll === true, 'เจ้าหน้าที่เห็นทั้งหมด');

console.log('รหัสผ่าน');
ok(thrown(() => checkNewPassword('short1')) instanceof BadRequest, 'สั้นกว่า 8 ตัวไม่ผ่าน');
ok(thrown(() => checkNewPassword('onlyletters')) instanceof BadRequest, 'ไม่มีตัวเลขไม่ผ่าน');
ok(thrown(() => checkNewPassword('NewPass2026x', 'newpass')) instanceof BadRequest, 'มีชื่อเข้าระบบอยู่ในรหัสไม่ผ่าน');
ok(checkNewPassword('NewPass2026x', 'somchai') === 'NewPass2026x', 'รหัสที่ผ่านเกณฑ์คืนค่าเดิม');
const stored = hashPassword('NewPass2026x');
ok(verifyPassword('NewPass2026x', stored) === true, 'ตรวจรหัสที่ตรงกันได้');
ok(verifyPassword('NewPass2026y', stored) === false, 'รหัสที่ไม่ตรงไม่ผ่าน');
assert.ok(stored.startsWith('scrypt$'));

console.log('เลขผู้เสียภาษี 13 หลัก');
ok(taxIdOk('0105540086316') === true, 'เลขที่ถูกต้องผ่าน');
ok(taxIdOk('0105540086315') === false, 'หลักตรวจสุดท้ายผิดไม่ผ่าน');
ok(taxIdOk('1234') === false, 'สั้นเกินไม่ผ่าน');
ok(taxIdOk('abcdefghijklm') === false, 'ไม่ใช่ตัวเลขไม่ผ่าน');
ok(taxIdOk(null) === false && taxIdOk('') === false, 'ค่าว่างไม่ผ่าน');

console.log('ตรวจหัวใบก่อนบันทึก');
const { checkSave } = require('../modules/sales/quoteSave');
ok(thrown(() => checkSave({})) instanceof BadRequest, 'ไม่ระบุลูกค้าไม่ผ่าน');
const saved = checkSave({ custName: 'ลูกค้าทดสอบ', amount: '100.5', st: 'WAIT', reqNo: 'RN1, RN1' });
ok(saved.f.CustomerName === 'ลูกค้าทดสอบ' && saved.f.QuoPrice === 100.5 && saved.rns.length === 1, 'ได้ค่าหัวใบและรวมเลข RN ที่ซ้ำ');
ok(String(thrown(() => checkSave({ custName: 'ก', st: 'PO' })).message).includes('PO'), 'ได้ PO ต้องมีเลข PO');

require('../modules/sales');
require('../modules/crm');
ok(true, 'โหลดโมดูล sales และ crm หลังแยกไฟล์ได้');

console.log(fail ? `ผล: ไม่ผ่าน ${fail}` : 'ผล: ผ่าน');
process.exit(fail ? 1 : 0);
