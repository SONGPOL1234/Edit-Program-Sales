/* Predictive Insights เบา ๆ (การเงิน) ใต้ /api/account
   GET /insights : พยากรณ์รายได้ / รับเงินเดือนถัดไป: เส้นแนวโน้ม 11 เดือนที่จบแล้ว เฉลี่ยกับค่าเฉลี่ย 3 เดือนล่าสุด
                   + DSO (ระยะเวลาเก็บหนี้) + หนี้เกินกำหนดปัจจุบัน  อ่านจากวิวเดิม ไม่เขียนฐาน */
const express = require('express');
const { pool } = require('../../db');
const { wrap } = require('../../routes/util');

const router = express.Router();
const round = v => Math.round((Number(v) || 0) * 100) / 100;
const text = v => v == null ? null : String(v);

router.get('/', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @start DATE = DATEADD(MONTH, -12, DATEFROMPARTS(YEAR(@today), MONTH(@today), 1));
    SELECT AsOf = CONVERT(CHAR(10), @today, 23);

    /* ใบแจ้งหนี้รายเดือน 12 เดือน (โมเมนต์ออกใบ = รายได้ที่จะรับรู้) */
    SELECT Month = CONVERT(CHAR(7), InvoiceDate, 23), Amt = SUM(Grand)
    FROM dbo.v_CL_Invoice
    WHERE InvoiceDate >= @start AND InvoiceDate <= @today
    GROUP BY CONVERT(CHAR(7), InvoiceDate, 23);

    /* รับเงินรายเดือน 12 เดือน (โมเมนต์เก็บเงินจริง) */
    SELECT Month = CONVERT(CHAR(7), PaidDate, 23), Amt = SUM(Amount)
    FROM dbo.v_Ac_Receipt
    WHERE PaidDate >= @start AND PaidDate <= @today
    GROUP BY CONVERT(CHAR(7), PaidDate, 23);

    /* ลูกหนี้คงค้าง + เกินกำหนด (ปัจจุบัน) */
    SELECT OpenAmt = ISNULL(SUM(Amount), 0),
           OverAmt = ISNULL(SUM(CASE WHEN ExpectDate < @today THEN Amount ELSE 0 END), 0),
           DeepAmt = ISNULL(SUM(CASE WHEN ExpectDate < DATEADD(DAY, -30, @today) THEN Amount ELSE 0 END), 0)
    FROM dbo.v_Ac_OpenInvoice;
  `);

  const asof = text(q.recordsets[0][0].AsOf);
  const toMap = rs => {
    const m = new Map();
    for (const r of rs) m.set(text(r.Month), round(r.Amt));
    return m;
  };

  /* เติมเดือนที่ว่างเป็น 0 ให้ครบ 12 เดือน (เก่าสุด → ใหม่สุด) */
  function fill(map) {
    const [y, m] = asof.split('-').map(Number);
    const out = [];
    for (let i = 11; i >= 0; i--) {
      let yy = y, mm = m - i;
      while (mm <= 0) { mm += 12; yy -= 1; }
      out.push({ month: `${yy}-${String(mm).padStart(2, '0')}`, amt: map.get(`${yy}-${String(mm).padStart(2, '0')}`) || 0 });
    }
    return out;
  }

  /* linear regression (least squares) บนค่าเดือนสุดท้าย → พยากรณ์เดือนถัดไป */
  /* เดือนสุดท้ายคือเดือนปัจจุบันที่ยังไม่จบ : ไม่เอามาคำนวณ ไม่งั้นเส้นแนวโน้มดิ่งลงเสมอ
     ค่าที่ทำนาย = เดือนถัดจากเดือนปัจจุบัน (index n + 1 ของชุดที่จบแล้ว) */
  function forecast(all) {
    const series = all.slice(0, -1);
    const n = series.length;
    if (n < 3) return null;
    const ys = series.map(s => s.amt);
    const mx = (n - 1) / 2, my = ys.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0;
    ys.forEach((y, i) => { num += (i - mx) * (y - my); den += (i - mx) ** 2; });
    const slope = den ? num / den : 0;
    const intercept = my - slope * mx;
    /* เส้นตรงล้วนพาค่าติดลบได้ง่ายเมื่อยอดลดลงแรง : เฉลี่ยกับค่าเฉลี่ย 3 เดือนล่าสุดที่จบแล้ว แล้วไม่ให้ต่ำกว่า 0 */
    const avg3 = ys.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, n);
    const blend = k => Math.max(0, round((intercept + slope * k + avg3) / 2));
    const next = blend(n + 1);
    const next3 = blend(n + 3);
    const trend = Math.abs(slope) < Math.max(1, my * 0.01) ? 'FLAT' : slope > 0 ? 'UP' : 'DOWN';
    return { slope: round(slope), next, next3, trend };
  }

  const revenue = fill(toMap(q.recordsets[1]));
  const collections = fill(toMap(q.recordsets[2]));
  const ar = q.recordsets[3][0] || {};
  /* DSO = ลูกหนี้คงค้าง / (ยอดใบแจ้งหนี้ 90 วันล่าสุด / 90) */
  const rev90 = revenue.slice(-3).reduce((a, x) => a + x.amt, 0);
  const dso = rev90 > 0 ? Math.round(round(ar.OpenAmt) / (rev90 / 90)) : null;

  res.json({
    ok: true,
    asof,
    revenue: { months: revenue, ...forecast(revenue) },
    collections: { months: collections, ...forecast(collections) },
    dso,
    overdue: { open: round(ar.OpenAmt), now: round(ar.OverAmt), deep: round(ar.DeepAmt) },
  });
}));

module.exports = router;