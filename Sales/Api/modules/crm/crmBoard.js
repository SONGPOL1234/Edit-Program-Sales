/* หน้าแรก crm : ลูกค้า ไปป์ไลน์ งานค้าง และสรุปราย Sale
   ตัวเลขรวมของใบเสนอราคาอยู่ที่แดชบอร์ดของโมดูล kpi */
function mount(router, ctx) {
  const { wrap, sql, pool, scopeOf, saleKey, str, n, t, MYQ, mine, SK, custRows } = ctx;
  const STALE_DAYS = 30;
  router.get('/board', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const pick = sc.seeAll ? str(req.query.sale, 100) : null;
    const me = sc.seeAll ? (pick ? saleKey(pick) : null) : sc.me;
    const [cust, q] = await Promise.all([custRows(me), (await pool()).request()
      .input('Me', sql.NVarChar(100), me).input('Stale', sql.Int, STALE_DAYS).query(`
      SET NOCOUNT ON;
      DECLARE @today DATE = CAST(GETDATE() AS DATE);
      SELECT AsOf = CONVERT(CHAR(10), @today, 23);
      SELECT K = ${SK('Owner')}, n = COUNT(*), Val = SUM(ISNULL(ExpectedValue, 0)), W = SUM(ISNULL(Weighted, 0)),
             Stale = SUM(CASE WHEN ISNULL(UpdatedAt, CreatedAt) < DATEADD(DAY, -@Stale, @today) THEN 1 ELSE 0 END)
      FROM dbo.v_Crm_Pipeline
      WHERE IsClosed = 0 AND (@Me IS NULL OR ${SK('Owner')} = @Me)
      GROUP BY ${SK('Owner')};
      SELECT K = ${SK('ControlBy')}, n = COUNT(*), Amt = SUM(ISNULL(QuoPrice, 0))
      FROM dbo.Qt_Quotation
      WHERE QStatus IN ('WAIT_PO','PARTIAL_PO') AND ${MYQ('')}
      GROUP BY ${SK('ControlBy')};
      SELECT Late = ISNULL(SUM(CASE WHEN t.DueDate < @today THEN 1 ELSE 0 END), 0),
             Soon = ISNULL(SUM(CASE WHEN t.DueDate >= @today AND t.DueDate < DATEADD(DAY, 30, @today) THEN 1 ELSE 0 END), 0)
      FROM dbo.Rc_RecallTask t JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
      WHERE t.RecallStatus IN ('OPEN','OVERDUE') AND ${mine('e.CustomerID')};
      SELECT n = COUNT(*) FROM dbo.Kpi_Complaint WHERE Status IN ('OPEN','INVEST') AND ${mine('CustomerID')};
      SELECT Late = ISNULL(SUM(CASE WHEN NextQuote < @today THEN 1 ELSE 0 END), 0), Soon = ISNULL(SUM(CASE WHEN NextQuote >= @today THEN 1 ELSE 0 END), 0)
      FROM dbo.Cus_ServiceContract WHERE IsActive = 1 AND NextQuote <= DATEADD(DAY, 30, @today) AND ${mine('CustomerNo')};
      SELECT n = COUNT(*), Amt = ISNULL(SUM(CommAmount), 0) FROM dbo.Cus_Commission c JOIN dbo.Cus_Party u ON u.PartyID = c.EndUserID
      WHERE c.Status IN ('PENDING','APPROVED') AND ${mine('u.CustomerNo')};
      SELECT SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 AND NULLIF(SaleName, N'') IS NOT NULL ORDER BY SaleName;
    `)]);
    const [[h], deals, waits, [rc], [cmp], [ctr], [comm], sales] = q.recordsets;
    const r2 = v => Math.round(n(v) * 100) / 100;
    const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
    const by = new Map();
    const row = k => by.get(k) || by.set(k, { sale: '', key: k, cust: 0, care: 0, overAr: 0, deals: 0, weighted: 0, stale: 0, wait: 0, waitAmt: 0 }).get(k);
    for (const s of sales) { const o = row(saleKey(s.SaleName)); o.sale = o.sale || t(s.SaleName); }
    for (const c of cust) {
      for (const k of new Set([saleKey(c.saleG1), saleKey(c.saleG2)].filter(Boolean))) {
        const o = row(k); o.cust++; if (c.segment === 'ต้องดูแล') o.care++; o.overAr += c.overAr;
      }
    }
    for (const d of deals) { const o = row(t(d.K) || ''); o.deals += n(d.n); o.weighted += n(d.W); o.stale += n(d.Stale); }
    for (const w of waits) { const o = row(t(w.K) || ''); o.wait += n(w.n); o.waitAmt += n(w.Amt); }
    const bySale = [...by.values()]
      .filter(o => (me ? o.key === me : true) && (o.cust || o.deals || o.wait))
      .map(o => ({ ...o, sale: o.sale || (o.key ? o.key : '(ไม่ระบุ)'), overAr: r2(o.overAr), weighted: r2(o.weighted), waitAmt: r2(o.waitAmt) }));
    const care = cust.filter(c => c.segment === 'ต้องดูแล' || c.overAr > 0)
      .sort((a, b) => a.score - b.score || b.overAr - a.overAr).slice(0, 10);
    res.json({
      asof: h.AsOf, seeAll: sc.seeAll, sale: sc.seeAll ? (pick || '') : sc.sale, staleDays: STALE_DAYS,
      sales: sc.seeAll ? sales.map(s => t(s.SaleName)) : [],
      customers: {
        n: cust.length, care: cust.filter(c => c.segment === 'ต้องดูแล').length,
        openAr: r2(sum(cust, c => c.openAr)), overAr: r2(sum(cust, c => c.overAr)), overArN: cust.filter(c => c.overAr > 0).length,
      },
      pipeline: { n: sum(deals, d => n(d.n)), value: r2(sum(deals, d => n(d.Val))), weighted: r2(sum(deals, d => n(d.W))), stale: sum(deals, d => n(d.Stale)) },
      wait: { n: sum(waits, w => n(w.n)), amount: r2(sum(waits, w => n(w.Amt))) },
      recall: { late: n(rc.Late), soon: n(rc.Soon) },
      complaints: n(cmp.n),
      contracts: { late: n(ctr.Late), soon: n(ctr.Soon) },
      commission: sc.seeAll ? { n: n(comm.n), amount: r2(comm.Amt) } : null,
      bySale,
      care: care.map(c => ({ cid: c.cid, name: c.name, score: c.score, segment: c.segment, overAr: c.overAr, openAr: c.openAr, late: c.late, sale: c.saleG1 || c.saleG2 || '' })),
    });
  }));
}

module.exports = { mount };
