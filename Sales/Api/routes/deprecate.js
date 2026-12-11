/* วันเลิกใช้ที่อยู่เดิม : 30 มิ.ย. 2027
   หลังวันนี้ให้ลบ /api/sales, /api/sales-quotation, /ops/dashboard.html, /ops/events.html,
   /sales-quotation/ และเส้นทาง repair.legacy กับ procurement.legacy
   /api/sales และเส้นทางอ่านใน modules/crm/paths.js ไม่มีหน้าจอเรียก จึงไม่ทำหน้าใหม่
   /api/repair/phase3/api และ /api/crm/repair เป็นเส้นเก่าของงานซ่อม ไม่มีหน้าจอเรียก
   เส้นจัดซื้อที่ตอบว่างหรือเลียนแบบระบบเก่า (/supplier-contracts, /outsource-request, /api/chain-verify, /request-quotation) มีวันเลิกใช้เดียวกัน */
const SUNSET = 'Wed, 30 Jun 2027 00:00:00 GMT';

function deprecate(successor) {
  return (req, res, next) => {
    res.set('Deprecation', 'true');
    res.set('Sunset', SUNSET);
    if (successor) res.set('Link', `<${successor}>; rel="successor-version"`);
    next();
  };
}

module.exports = { deprecate, SUNSET };
