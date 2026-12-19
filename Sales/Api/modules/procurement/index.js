/* โมดูล procurement : ผู้ขาย ใบสั่งซื้อ รับของ ต้นทุนนำเข้า และเส้นทางอ่านตาม /api/procurement
   สต็อก GP และรอบซื้อซ้ำอยู่ที่ modules/product (เส้นทาง /api/product และหน้า /product/)
   เส้นทางเดิม /api/product/supplier|/po|/receive-po|/purchase ยังชี้มาที่ legacy นี้ */
const express = require('express');
const { wrap } = require('../../routes/util');
const { deprecate } = require('../../routes/deprecate');
const { snapshot, present, saveSupplier, createPo, receivePo } = require('./data');
const { PURCHASE, RECEIVE } = require('./perm');

const legacy = express.Router();
/* ติดวันเลิกใช้เฉพาะเส้นทางเดิม อย่าใช้ router.use เพราะตัวนี้ถูกต่อที่ /api/product */
const old = deprecate('/procurement/');
legacy.get('/purchase', old, wrap(async (req, res) => { res.json(present(req, await snapshot())); }));
legacy.post('/supplier', old, PURCHASE, wrap(async (req, res) => { res.json({ ok: true, code: await saveSupplier(req, 'auto') }); }));
legacy.post('/po', old, PURCHASE, wrap(async (req, res) => { res.json({ ok: true, no: await createPo(req) }); }));
legacy.post('/receive-po', old, RECEIVE, wrap(async (req, res) => {
  const out = await receivePo(req);
  res.json({ ok: true, id: out.id, hold: !!out.hold });
}));

const api = express.Router();
require('./paths')(api);

module.exports = { api, legacy };
