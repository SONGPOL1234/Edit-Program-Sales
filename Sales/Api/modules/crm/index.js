/* โมดูล crm : ลูกค้า งานของฉัน ไปป์ไลน์ Recall สถานะงาน สินค้า และ KPI
   เส้นทางอ่านเพิ่มอยู่ที่ paths.js ให้ตรงกับ /api/crm ของระบบ CRM */
const api = require('./crm');
require('./paths')(api);
module.exports = {
  api,
  recall: require('./recall'),
  status: require('./status'),
  product: require('./product'),
  pipeline: require('./pipeline'),
  customer: require('./customer'),
};
