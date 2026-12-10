/* โมดูล kpi : สกอร์การ์ด แดชบอร์ดขาย และตั้งค่า
   เส้นทาง /api/kpi  และที่อยู่เดิม /api/ops ยังชี้มาที่เราเตอร์นี้
   หน้า /kpi/ ยังเป็นไปป์ไลน์ของ crm ไม่ใช่สกอร์การ์ด */
const express = require('express');
const score = require('./score');
const api = express.Router();
api.use(require('./dashboard'));
api.use(require('./analytics'));
api.use(require('./accountKpi'));
api.use(require('./processLog'));
api.use(require('./saleGroup'));
api.use(score.router);
api.use(require('./setup'));

module.exports = { api, mine: score.mine };
