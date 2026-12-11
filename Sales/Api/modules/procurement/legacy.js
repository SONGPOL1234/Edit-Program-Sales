/* ใบขอซื้อ (PR) และใบสั่งซื้อ (PO) ของโปรแกรมเดิม : อ่านอย่างเดียว จาก v_CL_PurchaseRequest / v_CL_PurchaseOrder (Procurement_Bridge.sql)
   GET /api/procurement/legacy/pr  และ  /legacy/po   ?from=&to= (ค่าเริ่มต้น 1 ปีล่าสุด ไม่เกิน 3 ปี)  &q= ค้นเลขที่ / ผู้ขาย / PR / QN ทุกช่วงวัน
   มีราคาทุน จึงเปิดให้เฉพาะเจ้าหน้าที่ บัญชี และผู้จัดการ (สิทธิ์ชุดเดียวกับรับของ) */
const { wrap, str, date, bad } = require('../../routes/util');
const { sql, pool } = require('../../db');
const { RECEIVE } = require('./perm');

const r2 = v => Math.round(Number(v || 0) * 100) / 100;
const t = v => v == null ? null : String(v).trim() || null;
const d = v => v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const iso = x => x.toISOString().slice(0, 10);

function range(req) {
  const to = date(req.query.to, 'ถึง') || iso(new Date());
  const from = date(req.query.from, 'ตั้งแต่') || iso(new Date(Date.parse(to) - 365 * 864e5));
  if (from > to) bad('วันที่เริ่มอยู่หลังวันที่สิ้นสุด');
  if (Date.parse(to) - Date.parse(from) > 3 * 366 * 864e5) bad('ช่วงวันที่ยาวเกิน 3 ปี');
  const raw = str(req.query.q, 60);
  return { from, to, q: raw ? '%' + raw.replace(/[[%_]/g, c => '[' + c + ']') + '%' : null };
}
const line = x => ({ item: x.ItemNo, desc: t(x.Description), manuf: t(x.Manuf), qty: Number(x.Qty || 0), unit: t(x.Unit), price: r2(x.Price), total: r2(x.Total), expCode: t(x.ExpCode) });

module.exports = function mount(router) {
  router.get('/legacy/:kind', RECEIVE, wrap(async (req, res) => {
    if (!['pr', 'po'].includes(req.params.kind)) bad('ไม่รู้จักชนิดเอกสาร');
    const { from, to, q } = range(req), po = req.params.kind === 'po';
    const where = po
      ? `(@Q IS NULL AND PODate BETWEEN @F AND @T) OR (@Q IS NOT NULL AND (PONo LIKE @Q OR ISNULL(PRNo,N'') LIKE @Q OR ISNULL(SuppName,N'') LIKE @Q OR ISNULL(SuppID,N'') LIKE @Q OR ISNULL(QNNo,N'') LIKE @Q OR ISNULL(APNo,N'') LIKE @Q))`
      : `(@Q IS NULL AND PRDate BETWEEN @F AND @T) OR (@Q IS NOT NULL AND (PRNo LIKE @Q OR ISNULL(PONo,N'') LIKE @Q OR ISNULL(SuppName,N'') LIKE @Q OR ISNULL(RequestBy,N'') LIKE @Q OR ISNULL(QNNo,N'') LIKE @Q))`;
    const [head, lines] = po ? ['v_CL_PurchaseOrder', 'v_CL_PurchaseOrderLine'] : ['v_CL_PurchaseRequest', 'v_CL_PurchaseRequestLine'];
    const key = po ? 'PONo' : 'PRNo';
    const r = await (await pool()).request().input('F', sql.Date, from).input('T', sql.Date, to).input('Q', sql.NVarChar(70), q).query(`
      SET NOCOUNT ON;
      SELECT TOP (2000) * INTO #h FROM dbo.${head} WHERE ${where};
      SELECT * FROM #h ORDER BY ${po ? 'PODate' : 'PRDate'} DESC, ${key} DESC;
      SELECT l.* FROM dbo.${lines} l JOIN #h h ON h.${key} = l.${key} ORDER BY l.${key}, l.ItemNo;
      DROP TABLE #h;`);
    const by = new Map();
    for (const x of r.recordsets[1]) { const k = t(x[key]); if (!by.has(k)) by.set(k, []); by.get(k).push(line(x)); }
    const rows = r.recordsets[0].map(x => po ? {
      no: t(x.PONo), date: d(x.PODate), sid: t(x.SuppID), supp: t(x.SuppName), pr: t(x.PRNo), qn: t(x.QNNo),
      total: r2(x.Total), discount: r2(x.Discount), vatPct: x.VatPct == null ? null : Number(x.VatPct), vat: r2(x.Vat), grand: r2(x.Grand),
      payTerm: t(x.PayTerm), approvedBy: t(x.ApprovedBy), approvedAt: d(x.ApprovedAt),
      ap: t(x.APNo), apDate: d(x.APDate), apGrand: x.APGrand == null ? null : r2(x.APGrand), pm: t(x.PaymentNo), paidDate: d(x.PaidDate),
      status: t(x.Status), lines: by.get(t(x.PONo)) || [],
    } : {
      no: t(x.PRNo), date: d(x.PRDate), sid: t(x.SuppID), supp: t(x.SuppName), kind: t(x.Kind), dept: t(x.Department),
      by: t(x.RequestBy), to: t(x.RequestTo), expCode: t(x.ExpCode), expName: t(x.ExpName), qn: t(x.QNNo), po: t(x.PONo),
      total: r2(x.Total), discount: r2(x.Discount), vat: r2(x.Vat), grand: r2(x.Grand),
      steps: [['หัวหน้าแผนก', x.DeptOk, x.DeptBy, x.DeptAt], ['แล็บ', x.LabOk, x.LabBy, x.LabAt], ['จัดซื้อ', x.BuyOk, x.BuyBy, x.BuyAt]]
        .concat(x.NeedMD ? [['MD / GM', x.MDOk, x.MDBy, x.MDAt]] : [])
        .map(([name, ok, who, at]) => ({ name, ok: !!ok, by: t(who), at: d(at) })),
      status: t(x.Status), lines: by.get(t(x.PRNo)) || [],
    });
    res.json({ ok: true, from, to, rows });
  }));
};
