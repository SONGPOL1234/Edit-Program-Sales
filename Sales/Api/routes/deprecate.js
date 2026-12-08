/* วันเลิกใช้ที่อยู่เดิม : 30 มิ.ย. 2027
   หลังวันนี้ให้ลบ /api/sales-quotation, /ops/dashboard.html, /ops/events.html,
   /sales-quotation/ และเส้นทาง repair.legacy กับ procurement.legacy */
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
