/* Sales API : แปดโมดูล sales, crm, finance, training, repair, procurement, kpi, ops
   รัน : npm start   แล้วเปิด http://localhost:3000/home/ */
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { pool, DB_SERVER, DB_NAME } = require('./db');
const sales = require('./modules/sales');
const crm = require('./modules/crm');
const finance = require('./modules/finance');
const training = require('./modules/training');
const repair = require('./modules/repair');
const procurement = require('./modules/procurement');
const ops = require('./modules/ops');
const kpi = require('./modules/kpi');
const { BadRequest, wrap } = require('./routes/util');
const { Forbidden } = require('./modules/crm/scope');
const auth = require('./routes/auth');
const { homeDesk } = require('./public/home/desk');
const log = require('./routes/log');
const audit = require('./routes/audit');
const outbox = require('./routes/outbox');
const logapi = require('./routes/logs');
const notify = require('./routes/notify');
const { deprecate } = require('./routes/deprecate');

const PORT = +process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1';   // ตั้ง HOST=0.0.0.0 เมื่อให้เครื่องอื่นในวงแลนเข้าได้

const app = express();
app.disable('x-powered-by');
/* TRUST_PROXY=1 เมื่อมี reverse proxy (IIS / Caddy) ที่มี TLS อยู่หน้า server  cookie Secure จึงทำงาน */
const trust = String(process.env.TRUST_PROXY || '');
app.set('trust proxy', trust === '1' || trust === 'true' ? 1 : false);
/* request id : ใช้เชื่อม error ที่แสดงกับ log ใช้ ID ที่ proxy/หน้าบ้านส่งมาถ้ามี */
app.use((req, res, next) => {
  const fromHeader = String(req.get('X-Request-Id') || '').slice(0, 64);
  req.id = fromHeader || crypto.randomBytes(8).toString('hex');
  res.set('X-Request-Id', req.id);
  next();
});
app.use(express.json({ limit: '4mb' }));      // 4mb : โลโก้ในแบบฟอร์มใบเสนอราคา
app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' }); next(); });
app.use(auth.authenticate);                    // ทุกหน้าและทุก API ต้องเข้าระบบ (ยกเว้นหน้า login)
app.use(audit.capture);                         // บันทึก POST ที่สำเร็จ (ข้ามเองถ้ายังไม่มีตาราง)

app.get('/api/health', async (req, res) => {
  try {
    const r = await (await pool()).request().query('SELECT Db = DB_NAME(), Login = SUSER_SNAME(), Now = SYSDATETIME()');
    res.json({ ok: true, ...r.recordset[0] });
  } catch (e) {
    const id = log.ref();
    log.line('health', id, e);
    res.status(503).json({ ok: false, error: 'เชื่อมต่อฐานข้อมูลไม่ได้', ref: id });
  }
});
app.use('/api/auth', auth.router);
/* สิทธิ์ตามบทบาท (ดูตารางใน README) : อ่านได้ทุกคนที่เข้าระบบ ส่วนการบันทึกบางอย่างจำกัดบทบาท */
app.post('/api/quotation/form', auth.need(...auth.MANAGERS));
/* ใบเสนอราคา : บันทึกได้เฉพาะ Sale และผู้จัดการ (ใบของลูกค้าคนอื่นตรวจใน quotation.js)  ทบทวนสัญญา / ใบไม่ตรงสัญญา ให้เจ้าหน้าที่ด้วย  ตัดสินอนุมัติ = ผู้จัดการ */
app.post(['/api/quotation/save', '/api/quotation/status', '/api/quotation/followup', '/api/quotation/from-recall', '/api/quotation/import-recall-drafts',
  '/api/quotation/doc', '/api/quotation/lines', '/api/quotation/revision', '/api/quotation/copy', '/api/quotation/delete', '/api/quotation/file',
  '/api/quotation/approve-request', '/api/quotation/expire', '/api/quotation/send', '/api/quotation/renew'], auth.need('SALE', ...auth.MANAGERS));
app.post(['/api/quotation/review', '/api/quotation/discrepancy', '/api/quotation/discrepancy-close'], auth.need('SALE', 'STAFF', ...auth.MANAGERS));
app.post('/api/quotation/approve', auth.need(...auth.MANAGERS));
app.post(['/api/crm/transfer', '/api/crm/group-sale'], auth.need(...auth.MANAGERS));
app.use(['/api/crm/commission', '/api/crm/commission-status'], auth.need('ACCOUNT', ...auth.MANAGERS));
app.post('/api/product/gp-decide', auth.needStrict(...auth.MANAGERS));
/* สต็อก : เพิ่ม / แก้สินค้า รับเข้าตรง ตัดขาย ปรับยอด = เจ้าหน้าที่และผู้จัดการ (รับของตามใบสั่งใช้สิทธิ์ของจัดซื้อ)  เกณฑ์ GP และภาษีของหมวด = ผู้จัดการ */
app.post(['/api/product/product', '/api/product/receive', '/api/product/issue', '/api/product/adjust'], auth.need('STAFF', ...auth.MANAGERS));
app.post('/api/product/category', auth.need(...auth.MANAGERS));
app.post('/api/customer/merge', auth.need(...auth.MANAGERS));
/* เปลี่ยนนิติบุคคล (รวมถึงโอนหนี้ค้างไปรหัสใหม่) : บัญชีและผู้จัดการ */
app.post('/api/customer/succeed', auth.need('ACCOUNT', ...auth.MANAGERS));
/* การเงินทั้งชุด (อ่านและบันทึก) : บัญชี ผู้จัดการ และผู้ดูแลระบบ  Sale เห็นหนี้ของลูกค้าตัวเองผ่าน crm งานของฉัน และ /api/collect */
app.post(['/api/account/writeoff-approve', '/api/account/expense-approve'], auth.need(...auth.MANAGERS));
/* เปลี่ยนผู้ออกเอกสารบัญชี (โปรแกรมเดิม / ระบบนี้) : ผู้จัดการเท่านั้น ผู้ดูแลระบบไม่ผ่าน */
app.post('/api/account/series', auth.needStrict(...auth.MANAGERS));
app.use(['/api/account', '/api/finance'], auth.need('ACCOUNT', ...auth.MANAGERS));
app.use('/api/quotation', sales.api);
/* เส้นทางอ่านเพิ่มของ sales คืนทุกใบ : เฉพาะผู้ที่เห็นทั้งหมด (เหมือน crm / training) */
/* /api/sales และชื่อเดิมไม่มีหน้าจอเรียก เลิกใช้ 30 มิ.ย. 2027 คู่กับเส้นทางเดิมอื่น */
app.use(['/api/sales', '/api/sales-quotation'], deprecate('/quotation/'));
app.use(['/api/sales', '/api/sales-quotation'], require('./modules/crm/scope').onlyAll, sales.paths);
app.use('/api/recall', crm.recall);
app.use('/api/status', crm.status);
app.use('/api/product', procurement.legacy);
app.use('/api/product', crm.product);
app.use('/api/procurement', procurement.api);
app.use('/api/crm', repair.legacy);
app.use('/api/crm', crm.api);
app.use('/api/training', training.api);
app.use('/api/repair', repair.api);
app.use('/api/scheduling/repair', repair.api);
app.use('/api/pipeline', crm.pipeline);
app.use('/api/customer', crm.customer);
app.use('/api/account', finance.api);
app.use('/api/finance', finance.paths);
app.use('/api/collect', finance.collect);
app.use('/api/notify', notify.router);
app.use('/api/audit', auth.need(...auth.MANAGERS), audit.router);
app.use('/api/outbox', auth.need(...auth.MANAGERS), outbox.router);
app.use('/api/logs', auth.need(...auth.MANAGERS), logapi.router);
/* Sale เห็นสกอร์การ์ดของตัวเองได้ ที่เหลือของ /api/kpi ยังเป็นของผู้จัดการ */
app.get('/api/kpi/mine', auth.need('SALE', ...auth.MANAGERS), wrap(kpi.mine));
app.use('/api/kpi', auth.need(...auth.MANAGERS), kpi.api);
/* ที่อยู่เดิมของสกอร์การ์ดยังชี้มาที่โมดูล kpi ไม่ได้ย้ายออก */
app.use('/api/ops', auth.need(...auth.MANAGERS), kpi.api);
app.use('/api/ops', auth.need(...auth.MANAGERS), ops.api);
app.get('/ops/dashboard.html', deprecate('/kpi/dashboard.html'), (req, res) => {
  const q = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  res.redirect(302, '/kpi/dashboard.html' + q);
});
app.get('/ops/events.html', deprecate('/kpi/events.html'), (req, res) => res.redirect(302, '/kpi/events.html'));

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.static(path.join(__dirname, 'modules', 'sales', 'public')));
app.use(express.static(path.join(__dirname, 'modules', 'crm', 'public')));
app.use(express.static(path.join(__dirname, 'modules', 'finance', 'public')));
app.use(express.static(path.join(__dirname, 'modules', 'training', 'public')));
app.use(express.static(path.join(__dirname, 'modules', 'repair', 'public')));
app.use(express.static(path.join(__dirname, 'modules', 'procurement', 'public')));
app.use(express.static(path.join(__dirname, 'modules', 'ops', 'public')));
app.use(express.static(path.join(__dirname, 'modules', 'kpi', 'public')));
/* เปิดเว็บ : ส่งไปคิวของบทบาท  เมนูทั้งแปดอยู่ที่ /home/ */
app.get('/', (req, res) => {
  const go = homeDesk(req.user && req.user.roles).go;
  res.redirect(go || '/home/');
});
/* ชื่อโมดูลเดิม : ลิงก์ที่บันทึกไว้ไปหน้าใหม่ */
app.get(/^\/sales-quotation(\/.*)?$/, deprecate('/sales/'), (req, res) => res.redirect(301, '/sales' + (req.params[0] || '/')));
app.get('/favicon.ico', (req, res) => res.status(204).end());

/* ข้อผิดพลาด : ข้อความจาก THROW 50000+ ใน proc และการตรวจข้อมูล = 400 อย่างอื่น = 500 */
app.use((err, req, res, next) => {
  if (err instanceof Forbidden) { res.status(403).json({ ok: false, error: err.message }); return; }
  if (err.type === 'entity.too.large') { res.status(413).json({ ok: false, error: 'ไฟล์หรือข้อมูลใหญ่เกินกำหนด (ไฟล์แนบไม่เกิน 10 MB)' }); return; }
  const userErr = err instanceof BadRequest || (err.number >= 50000 && err.number < 60000) || err.type === 'entity.parse.failed';
  if (userErr) { res.status(400).json({ ok: false, error: err.message }); return; }
  const id = log.ref();
  log.json({ level: 'error', ref: id, requestId: req.id, method: req.method, path: req.originalUrl, error: err.stack || err.message });
  res.status(500).json({ ok: false, error: 'ข้อผิดพลาดของระบบ', ref: id, requestId: req.id });
});

app.listen(PORT, HOST, () => {
  const base = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`;
  console.log(`Sales API  ${base}/home/  ${base}/sales/  ${base}/crm/  ${base}/finance/menu.html  ${base}/training/menu.html  ${base}/repair/menu.html  ${base}/procurement/menu.html  ${base}/kpi/menu.html  ${base}/ops/   ฐาน ${DB_NAME} @ ${DB_SERVER}`);
  if (HOST === '0.0.0.0' && !app.get('trust proxy')) {
    log.line('เริ่มที่ 0.0.0.0 โดยยังไม่ตั้ง TRUST_PROXY  ถ้าไม่มี TLS อยู่หน้า server รหัสผ่านวิ่งเป็นข้อความธรรมดา');
  }
  pool().then(() => console.log('เชื่อมต่อฐานข้อมูลแล้ว'), e => log.line('เชื่อมต่อฐานข้อมูลไม่ได้', e));
});
