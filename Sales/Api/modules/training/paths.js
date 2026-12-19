/* เส้นทางอ่านชุดเดียวกับ /api/training ของระบบอบรม
   /  /dashboard  /courses  /sessions  /calendar  /registration  /registrations
   /results  /evaluations  /documents  /document  /instructors
   การบันทึกของระบบขายยังอยู่ที่ /course /class /register /trainer /result /certificates /evaluation /lead /pay /target */
const { wrap } = require('../../routes/util');
const { onlyAll } = require('../../routes/scope');

function miss(res) {
  res.status(404).json({ ok: false, error: 'ไม่พบรายการ' });
}
function same(a, b) { return String(a) === String(b); }
function today() {
  const n = new Date();
  return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
}

/* ทุกเส้นทางในไฟล์นี้อ่านข้อมูลทุกลูกค้ารวมต้นทุน : เปิดเฉพาะผู้ที่เห็นทั้งหมด (ไม่ใช่ Sale) หน้าจอของระบบขายใช้ /data ที่กรองตามสิทธิ์ */
module.exports = function mount(appRouter) {
  const router = { get: (p, ...h) => appRouter.get(p, onlyAll, ...h), snapshot: () => appRouter.snapshot() };
  const snap = () => router.snapshot();

  router.get(['/', '/dashboard'], wrap(async (req, res) => {
    const d = await snap();
    const day = today();
    const open = d.classes.filter(c => c.st !== 'CANCEL' && c.st !== 'DONE');
    res.json({
      ok: true,
      courses: d.courses.length,
      classes: d.classes.length,
      open: open.length,
      trainers: d.trainers.filter(t => t.active).length,
      unpaid: d.unpaid,
      upcoming: open.filter(c => c.start && c.start >= day).slice(0, 8),
      settings: d.settings,
    });
  }));

  router.get('/courses', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snap()).courses });
  }));
  router.get('/courses/:id', wrap(async (req, res) => {
    const d = await snap();
    const row = d.courses.find(c => same(c.id, req.params.id) || c.code === req.params.id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row, classes: d.classes.filter(c => c.courseId === row.id) });
  }));

  router.get('/sessions', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snap()).classes });
  }));
  router.get('/sessions/:id', wrap(async (req, res) => {
    const d = await snap();
    const row = d.classes.find(c => c.no === req.params.id);
    if (!row) return miss(res);
    res.json({
      ok: true, ...row,
      regs: d.regs.filter(r => r.classNo === row.no),
      attendees: d.attendees.filter(a => a.classNo === row.no),
    });
  }));

  router.get('/calendar', wrap(async (req, res) => {
    const d = await snap();
    const from = String(req.query.from || '');
    const to = String(req.query.to || '');
    const rows = d.classes.filter(c => (!from || (c.start && c.start >= from)) && (!to || (c.start && c.start <= to)));
    res.json({ ok: true, rows });
  }));

  router.get('/registration', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snap()).regs });
  }));
  router.get('/registrations/:id', wrap(async (req, res) => {
    const d = await snap();
    const row = d.regs.find(r => same(r.id, req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row, attendees: d.attendees.filter(a => a.regId === row.id) });
  }));

  router.get('/results', wrap(async (req, res) => {
    const d = await snap();
    res.json({ ok: true, rows: d.attendees, evals: d.evals });
  }));
  router.get('/evaluations/:id', wrap(async (req, res) => {
    const d = await snap();
    const person = d.attendees.find(a => same(a.id, req.params.id));
    const row = d.evals.find(e => same(e.id, req.params.id));
    if (!person && !row) return miss(res);
    res.json({ ok: true, ...(person || {}), evaluation: row || null });
  }));

  router.get('/documents', wrap(async (req, res) => {
    const d = await snap();
    res.json({
      ok: true,
      rows: d.attendees.filter(a => a.cert).map(a => ({
        id: a.id, type: 'CERT', no: a.cert, name: a.name, classNo: a.classNo, course: a.course, expire: a.expire, status: a.certSt,
      })),
    });
  }));
  router.get(['/document/:id', '/documents/:id'], wrap(async (req, res) => {
    const d = await snap();
    const a = d.attendees.find(x => same(x.id, req.params.id) && x.cert);
    if (!a) return miss(res);
    res.json({ ok: true, id: a.id, type: 'CERT', no: a.cert, name: a.name, classNo: a.classNo, course: a.course, expire: a.expire, status: a.certSt });
  }));

  router.get('/instructors', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snap()).trainers });
  }));
  router.get('/instructors/:id', wrap(async (req, res) => {
    const d = await snap();
    const row = d.trainers.find(t => same(t.id, req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row, classes: d.classes.filter(c => c.trainerId === row.id) });
  }));
};
