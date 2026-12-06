/* โมดูล procurement : ผู้ขาย ใบสั่งซื้อ รับของ และเส้นทางอ่านตาม /api/procurement */
const express = require('express');
const { wrap } = require('../../routes/util');
const { snapshot, saveSupplier, createPo, receivePo } = require('./data');

const legacy = express.Router();
legacy.get('/purchase', wrap(async (req, res) => { res.json(await snapshot()); }));
legacy.post('/supplier', wrap(async (req, res) => { res.json({ ok: true, code: await saveSupplier(req) }); }));
legacy.post('/po', wrap(async (req, res) => { res.json({ ok: true, no: await createPo(req) }); }));
legacy.post('/receive-po', wrap(async (req, res) => { await receivePo(req); res.json({ ok: true }); }));

const api = express.Router();
require('./paths')(api);

module.exports = { api, legacy };
