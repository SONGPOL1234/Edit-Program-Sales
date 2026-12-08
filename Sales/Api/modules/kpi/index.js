/* โมดูล kpi : แดชบอร์ดขาย สกอร์การ์ด sales และ account และบันทึกเหตุการณ์
   เส้นทาง /api/kpi  หน้า /kpi/menu.html  /kpi/ ยังเป็น KPI ไปป์ไลน์ของ crm */
const express = require('express');
const api = express.Router();
api.use(require('./dashboard'));
api.use(require('./accountKpi'));
api.use(require('./processLog'));
api.use(require('./saleGroup'));

module.exports = { api };
