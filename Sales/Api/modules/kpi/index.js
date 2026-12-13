/* โมดูล kpi : สกอร์การ์ด แดชบอร์ดขาย KPI เซลล์สอบเทียบ และตั้งค่า
   เส้นทาง /api/kpi  และที่อยู่เดิม /api/ops ยังชี้มาที่เราเตอร์นี้
   input = หน้ากรอกข้อมูล KPI เซลล์สอบเทียบ ต่อที่ /api/crm เพราะ Sale ต้องบันทึกได้
   หน้างานรอ PO ของ crm ย้ายไป /pipeline/waitpo.html  ที่อยู่เดิม /kpi/ ส่งต่อไปหน้านั้น */
const express = require('express');
const score = require('./score');
const api = express.Router();
api.use(require('./dashboard'));
api.use(require('./analytics'));
api.use(require('./accountKpi'));
api.use(require('./processLog'));
api.use(require('./saleGroup'));
api.use(require('./salescal'));
api.use(score.router);
api.use(require('./setup'));

module.exports = { api, mine: score.mine, input: require('./salescalInput') };
