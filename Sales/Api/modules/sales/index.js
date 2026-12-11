/* โมดูล sales : ใบเสนอราคา รายการ ฉบับสอบเทียบ ทบทวนสัญญา และอนุมัติก่อนส่ง
   เส้นทางอ่านเพิ่มอยู่ที่ paths.js ที่ /api/sales (ชื่อเดิม /api/sales-quotation ยังใช้ได้) */
const express = require('express');
const api = require('./quotation');
const paths = express.Router();
require('./paths')(paths);

module.exports = { api, paths };
