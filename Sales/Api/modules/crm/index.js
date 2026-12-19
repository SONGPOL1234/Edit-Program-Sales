/* โมดูล crm : ลูกค้า งานของฉัน ไปป์ไลน์ งานรอ PO Recall สถานะงาน ความพึงพอใจและข้อร้องเรียน
   สต็อกสินค้าอยู่ที่โมดูล procurement  ข้อมูล KPI เซลล์สอบเทียบอยู่ที่โมดูล kpi
   เส้นทางอ่านเพิ่มอยู่ที่ paths.js ให้ตรงกับ /api/crm ของระบบ CRM */
const api = require('./crm');
require('./paths')(api);
module.exports = {
  api,
  recall: require('./recall'),
  status: require('./status'),
  pipeline: require('./pipeline'),
  customer: require('./customer'),
  portal: require('./portal').publicRouter,
};
