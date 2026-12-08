/* โมดูล procurement : ผู้ขาย ใบสั่งซื้อ รับของ และเส้นทางอ่านตาม /api/procurement */
const express = require('express');
const { wrap } = require('../../routes/util');
const { deprecate } = require('../../routes/deprecate');
const { snapshot, saveSupplier, createPo, receivePo } = require('./data');
const { PURCHASE, RECEIVE } = require('./perm');

const legacy = express.Router();
legacy.use(deprecate('/api/procurement'));   /* เลิกใช้ 30 มิ.ย. 2027 */
legacy.get('/purchase', wrap(async (req, res) => { res.json(await snapshot()); }));
legacy.post('/supplier', PURCHASE, wrap(async (req, res) => { res.json({ ok: true, code: await saveSupplier(req) }); }));
legacy.post('/po', PURCHASE, wrap(async (req, res) => { res.json({ ok: true, no: await createPo(req) }); }));
legacy.post('/receive-po', RECEIVE, wrap(async (req, res) => { res.json({ ok: true, id: await receivePo(req) }); }));

const api = express.Router();
require('./paths')(api);

module.exports = { api, legacy };
