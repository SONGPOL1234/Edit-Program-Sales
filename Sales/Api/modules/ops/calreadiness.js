/* ความพร้อมย้ายข้อมูลจาก CalLAB : GET /api/ops/calreadiness
   รวม 2 แหล่ง : คุณภาพข้อมูลหลัง sync (v_CL_DataQuality) + ความพร้อมเอกสารบัญชี (v_Ac_DocReadiness)
   ใช้หน้า ผู้บริหาร > ความพร้อมย้าย CalLAB  ตัดสินว่ายังมี gap ก่อนเลิกใช้โปรแกรมเดิมหรือไม่ */
const express = require('express');
const { pool } = require('../../db');
const { wrap } = require('../../routes/util');

const router = express.Router();
const n = v => (v == null ? 0 : Number(v));

/* สถานะความพร้อมเอกสาร (นิยามเดียวกับหน้า ผู้ออกเอกสารบัญชี issuer.js) */
function readyOf(x) {
  if (x.issuer === 'SALES') return x.legacyAfter > 0 ? 'CLASH' : 'MOVED';
  if (!x.canMove) return 'NA';
  return x.legacy30 > 0 ? 'USED' : 'READY';
}

router.get('/calreadiness', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT Seq, Area, Title, N FROM dbo.v_CL_DataQuality ORDER BY Seq;
    SELECT s.Kind, s.NameTh, s.Issuer, s.CanMove, s.NewN, s.LegacyAfter, r.LegacyLast, r.Legacy30, r.Legacy365
    FROM dbo.v_Ac_DocSeries s LEFT JOIN dbo.v_Ac_DocReadiness r ON r.Kind = s.Kind ORDER BY s.CanMove DESC, s.Kind;`);

  const quality = q.recordsets[0].map(r => ({ area: r.Area, title: r.Title, n: n(r.N), ready: n(r.N) === 0 }));
  const docs = q.recordsets[1].map(r => {
    const x = {
      kind: r.Kind, name: r.NameTh, issuer: r.Issuer, canMove: !!r.CanMove, newN: n(r.NewN),
      legacyAfter: n(r.LegacyAfter), legacyLast: r.LegacyLast, legacy30: n(r.Legacy30), legacy365: n(r.Legacy365),
    };
    x.ready = readyOf(x);
    return x;
  });

  const qualityGaps = quality.filter(x => !x.ready).length;
  const by = k => docs.filter(x => x.ready === k).length;
  const docClash = by('CLASH');
  const verdict = qualityGaps === 0 && docClash === 0 ? 'READY' : 'GAP';

  res.json({
    ok: true,
    at: new Date().toISOString(),
    verdict,
    quality,
    qualitySummary: { total: quality.length, ok: quality.length - qualityGaps, gap: qualityGaps },
    docs,
    docSummary: { total: docs.length, moved: by('MOVED'), ready: by('READY'), used: by('USED'), na: by('NA'), clash: docClash },
  });
}));

module.exports = router;