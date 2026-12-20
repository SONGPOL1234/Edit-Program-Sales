/* วันเลิกใช้ที่อยู่เดิม : 30 มิ.ย. 2027
   หลังวันนี้ให้ลบ /api/sales, /api/sales-quotation, /ops/dashboard.html, /ops/events.html,
   /sales-quotation/ และเส้นทาง repair.legacy กับ procurement.legacy
   /api/sales ไม่มีหน้าจอเรียก จึงไม่ทำหน้าใหม่ (เส้นทางอ่านเพิ่มของ /api/crm ใน modules/crm/paths.js ปิดก่อนกำหนดแล้ว 20 ธ.ค. 2026)
   /api/repair/phase3/api และ /api/crm/repair เป็นเส้นเก่าของงานซ่อม ไม่มีหน้าจอเรียก
   เส้นจัดซื้อที่ตอบว่างหรือเลียนแบบระบบเก่า (/supplier-contracts, /outsource-request, /api/chain-verify, /request-quotation) มีวันเลิกใช้เดียวกัน */
const SUNSET = 'Wed, 30 Jun 2027 00:00:00 GMT';
const log = require('./log');

/* นับการเรียกเส้นทางเก่า (ตั้งแต่เปิดเซิร์ฟเวอร์) และเขียน log "deprecated" ไม่เกินชั่วโมงละครั้งต่อเส้นทาง
   ใช้ดูก่อนวันเลิกใช้ว่ายังมีใคร / เครื่องมือไหนเรียกอยู่ : GET /api/logs/deprecated และหน้า ผู้ดูแลระบบ > Log */
const seen = new Map();
const HOUR = 3600e3;
function note(req, successor) {
  const route = (req.baseUrl || '') + (req.route && req.route.path ? String(req.route.path) : req.path);
  const key = req.method + ' ' + route;
  const now = Date.now();
  const x = seen.get(key) || { key, method: req.method, route, successor: successor || null, n: 0, first: new Date(now).toISOString(), logged: 0 };
  x.n++;
  x.last = new Date(now).toISOString();
  x.user = (req.user && (req.user.login || req.user.name)) || null;
  x.agent = String(req.get('user-agent') || '').slice(0, 120);
  if (now - x.logged > HOUR) {
    x.logged = now;
    log.json({ level: 'warn', kind: 'deprecated', msg: 'เรียกเส้นทางเก่า ' + key, path: req.originalUrl.split('?')[0], user: x.user, successor: x.successor, requestId: req.id });
  }
  seen.set(key, x);
}
const usage = () => [...seen.values()].map(({ logged: _logged, ...x }) => x).sort((a, b) => b.n - a.n);

function deprecate(successor) {
  return (req, res, next) => {
    res.set('Deprecation', 'true');
    res.set('Sunset', SUNSET);
    if (successor) res.set('Link', `<${successor}>; rel="successor-version"`);
    try { note(req, successor); } catch (_) { /* การนับไม่ให้กระทบคำขอ */ }
    next();
  };
}

module.exports = { deprecate, SUNSET, usage };
