/* โมดูล repair : ใบซ่อม สถานะงาน และเส้นทางอ่านตาม /api/scheduling/repair */
const express = require('express');
const { wrap } = require('../../routes/util');
const { deprecate } = require('../../routes/deprecate');
const { need, MANAGERS } = require('../../routes/auth');
const { snapshot, setStage } = require('./data');

const legacy = express.Router();
/* ติดวันเลิกใช้เฉพาะสองเส้นนี้ อย่าใช้ router.use เพราะตัวนี้ถูกต่อที่ /api/crm */
legacy.get('/repair', deprecate('/repair/'), wrap(async (req, res) => {
  const rows = await snapshot(req);
  res.json({
    rows: rows.map(r => ({
      no: r.no, cid: r.cid, cust: r.cust, st: r.st, stText: r.stText, subject: r.subject,
      amount: r.amount, sale: r.sale, due: r.due, po: r.po, inq: r.inq,
      shop: r.shop === 'NONE' ? null : r.shop, shopNote: r.shopNote,
    })),
  });
}));
legacy.post('/repair-stage', deprecate('/repair/'), need('STAFF', ...MANAGERS), wrap(async (req, res) => {
  await setStage(req);
  res.json({ ok: true });
}));

const api = express.Router();
require('./paths')(api);

module.exports = { api, legacy };
