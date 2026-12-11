/* โมดูล finance : ลูกหนี้ รับเงิน เครดิต ภาษี ค่าใช้จ่าย และงบประมาณ
   เส้นทางอ่านเพิ่มอยู่ที่ paths.js ให้ตรงกับ /api/finance  บันทึกการทวงหนี้อยู่ที่ collect.js (/api/collect) */
const express = require('express');
const api = require('./account');
const paths = express.Router();
require('./paths')(paths);

module.exports = { api, paths, collect: require('./collect') };
