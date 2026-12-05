/* Sales API : หน้าจอใหม่ของระบบขาย อ่าน/เขียนฐาน CalLAB ผ่าน view และ stored procedure ของระบบขาย
   รัน : npm start   แล้วเปิด http://localhost:3000/   (Quotation / Status / Account / Product)  */
const path = require('path');
const express = require('express');
const { pool, DB_SERVER, DB_NAME } = require('./db');
const recall = require('./routes/recall');
const quotation = require('./routes/quotation');
const statusRoute = require('./routes/status');
const account = require('./routes/account');
const product = require('./routes/product');
const crm = require('./routes/crm');
const training = require('./routes/training');
const { BadRequest } = require('./routes/util');

const PORT = +process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1';   // ตั้ง HOST=0.0.0.0 เมื่อให้เครื่องอื่นในวงแลนเข้าได้

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '4mb' }));      // 4mb : โลโก้ในแบบฟอร์มใบเสนอราคา

app.get('/api/health', async (req, res) => {
  try {
    const r = await (await pool()).request().query('SELECT Db = DB_NAME(), Login = SUSER_SNAME(), Now = SYSDATETIME()');
    res.json({ ok: true, ...r.recordset[0] });
  } catch (e) { res.status(503).json({ ok: false, error: e.message }); }
});
app.use('/api/recall', recall);
app.use('/api/quotation', quotation);
app.use('/api/status', statusRoute);
app.use('/api/account', account);
app.use('/api/product', product);
app.use('/api/crm', crm);
app.use('/api/training', training);

app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => res.redirect('/quotation/'));
app.get('/favicon.ico', (req, res) => res.status(204).end());

/* ข้อผิดพลาด : ข้อความจาก THROW 50000+ ใน proc และการตรวจข้อมูล = 400 อย่างอื่น = 500 */
app.use((err, req, res, next) => {
  const userErr = err instanceof BadRequest || (err.number >= 50000 && err.number < 60000) || err.type === 'entity.parse.failed';
  if (!userErr) console.error(new Date().toISOString(), req.method, req.originalUrl, err);
  res.status(userErr ? 400 : 500).json({ ok: false, error: userErr ? err.message : 'ข้อผิดพลาดของระบบ: ' + err.message });
});

app.listen(PORT, HOST, () => {
  const base = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`;
  console.log(`Sales API  ${base}/home/  ${base}/quotation/  ${base}/account/  ${base}/finance/  ${base}/product/   ฐาน ${DB_NAME} @ ${DB_SERVER}`);
  pool().then(() => console.log('เชื่อมต่อฐานข้อมูลแล้ว'), e => console.error('เชื่อมต่อฐานข้อมูลไม่ได้:', e.message));
});
