/* โมดูล crm : ลูกค้า งานของฉัน ไปป์ไลน์ Recall สถานะงาน ซ่อม สินค้า อบรม และ KPI */
module.exports = {
  api: require('./crm'),
  recall: require('./recall'),
  status: require('./status'),
  product: require('./product'),
  training: require('./training'),
  pipeline: require('./pipeline'),
  customer: require('./customer'),
};
