/* Workflow Automation · Phase 3
   บันทึกเหตุการณ์ข้ามแผนก + เข้าคิว outbox (ถ้ามี) + ซิงก์จองสต็อกเมื่อได้ PO */
const { sql, pool } = require('../../db');
const outbox = require('../../tools/outbox');

async function logEvent(eventType, refNo, payload, userName) {
  try {
    await (await pool()).request()
      .input('EventType', sql.NVarChar(50), eventType)
      .input('RefNo', sql.NVarChar(100), String(refNo || '').slice(0, 100))
      .input('Payload', sql.NVarChar(sql.MAX), payload ? JSON.stringify(payload) : null)
      .input('UserName', sql.NVarChar(100), userName || null)
      .execute('dbo.sp_Sys_WorkflowLog');
  } catch (e) {
    if (!/sp_Sys_WorkflowLog|Sys_WorkflowEvent/i.test(String(e.message || e))) throw e;
  }
}

async function syncReserved() {
  try {
    const r = await (await pool()).request().execute('dbo.sp_Pd_SyncReserved');
    return r.recordset && r.recordset[0] ? r.recordset[0] : { Updated: 0 };
  } catch (e) {
    if (!/sp_Pd_SyncReserved|v_Pd_SalesDemand/i.test(String(e.message || e))) throw e;
    return { Updated: 0, skipped: true };
  }
}

async function afterQuoteStatus(no, st, user, extra) {
  const payload = Object.assign({ st, at: new Date().toISOString() }, extra || {});
  await logEvent('QUOTE_' + st, no, payload, user);
  try {
    await outbox.enqueue('WORKFLOW', no, { type: 'QUOTE_' + st, ...payload });
  } catch (e) {
    if (!/sp_Sys_OutboxEnqueue|Sys_Outbox/i.test(String(e.message || e))) throw e;
  }
  if (st === 'PO' || st === 'PARTIAL' || st === 'INV' || st === 'LOST' || st === 'CANCEL' || st === 'JOB') {
    await syncReserved();
  }
  /* ส่งลิงก์พอร์ทัลเมื่อส่งลูกค้า / ได้ PO / รับงาน */
  if (st === 'WAIT' || st === 'PO' || st === 'JOB' || st === 'INV') {
    try {
      const { ensureQuoteLink, portalHref, notifyPortalLink } = require('./portal');
      const purpose = st === 'WAIT' ? 'QUOTE' : 'TRACK';
      const token = purpose === 'QUOTE'
        ? await ensureQuoteLink(no, user, 14)
        : await require('./portal').createLink({ purpose: 'TRACK', qn: no, days: 30, userName: user });
      const href = portalHref(purpose, token, null);
      await notifyPortalLink({ qn: no, purpose, token, href, req: null });
      await logEvent('PORTAL_LINK_' + purpose, no, { token, href }, user);
    } catch (e) {
      if (!/Cust_PortalLink|sp_Cust_PortalLink|Sys_Outbox/i.test(String(e.message || e))) {
        /* ไม่ให้พอร์ทัลทำให้เปลี่ยนสถานะล้ม — บันทึกอย่างเดียวถ้าเป็น error อื่น */
      }
    }
  }
}

function mount(router, ctx) {
  const { wrap, str, scopeOf, t } = ctx;

  router.get('/workflow', wrap(async (req, res) => {
    const ref = str(req.query.ref, 100);
    const top = Math.min(200, Math.max(1, Number(req.query.top) || 50));
    const sc = scopeOf(req);
    try {
      const r = await (await pool()).request()
        .input('Ref', sql.NVarChar(100), ref || null)
        .input('Top', sql.Int, top)
        .query(`
          SELECT TOP (@Top) EventId, EventType, RefNo, PayloadJson,
                 At = CONVERT(CHAR(16), CreatedAt, 120), CreatedBy
          FROM dbo.Sys_WorkflowEvent
          WHERE @Ref IS NULL OR RefNo = @Ref OR RefNo LIKE @Ref + N'%'
          ORDER BY EventId DESC`);
      res.json({
        seeAll: sc.seeAll,
        rows: r.recordset.map(x => ({
          id: Number(x.EventId), type: t(x.EventType), ref: t(x.RefNo),
          at: t(x.At), by: t(x.CreatedBy),
          payload: (() => { try { return x.PayloadJson ? JSON.parse(x.PayloadJson) : null; } catch (_) { return null; } })(),
        })),
      });
    } catch (e) {
      if (/Sys_WorkflowEvent/i.test(String(e.message || e))) return res.json({ rows: [], needInstall: true });
      throw e;
    }
  }));
}

module.exports = { mount, afterQuoteStatus, syncReserved, logEvent };
