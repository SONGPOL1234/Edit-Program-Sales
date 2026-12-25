/* ตั้งค่า KPI : น้ำหนักต้องรวม 100, เป้าเก็บว่าใครแก้, GM หรือ MD เท่านั้นที่บันทึก */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, bad, wrap } = require('../../routes/util');

const router = express.Router();
const t = v => v == null ? '' : String(v).trim();

function editor(req) {
  const roles = (req.user && req.user.roles) || [];
  if (!roles.includes('GM') && !roles.includes('MD') && !roles.includes('ADMIN')) bad('ตั้งค่าได้เฉพาะ GM หรือ MD');
  return userOf(req);
}

router.get('/setup', wrap(async (req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const db = await pool();
  const q = await db.request().input('Y', sql.SmallInt, year).query(`
    SET NOCOUNT ON;
    SELECT GroupCode = RTRIM(GroupCode), KpiCode, Weight, TargetValue, FromYear, ByLevel FROM dbo.fn_Kpi_GroupKpiAt(@Y) WHERE GroupCode = 'G1' ORDER BY GroupCode, KpiCode;
    SELECT KpiCode, KpiName, Unit, Category, SortNo FROM dbo.Kpi_Definition WHERE IsActive = 1 ORDER BY SortNo;
    SELECT SaleName, IsActive FROM dbo.Kpi_SalesPerson ORDER BY SaleName;
    SELECT AliasName, SaleName FROM dbo.Kpi_SaleAlias ORDER BY AliasName;
    SELECT KpiYear, SaleName, KpiCode, TargetValue, Weight, UpdatedBy, UpdatedAt = CONVERT(CHAR(19), UpdatedAt, 120)
    FROM dbo.Kpi_Target WHERE KpiYear = @Y ORDER BY SaleName, KpiCode;
    SELECT RuleId, Pattern, DeptNo, SortNo FROM dbo.Kpi_DeptRule ORDER BY SortNo, RuleId;
    SELECT TOP 40 HistId, KpiYear, SaleName, KpiCode, OldTarget, NewTarget, OldWeight, NewWeight, ChangedBy,
           ChangedAt = CONVERT(CHAR(19), ChangedAt, 120), Reason
    FROM dbo.Kpi_TargetHist ORDER BY HistId DESC;
    SELECT TOP 20 LogId, Action, Detail, ByName, At = CONVERT(CHAR(19), At, 120) FROM dbo.Kpi_SetupLog ORDER BY LogId DESC;
    SELECT TOP 30 QNNo, BizNo, Amount FROM dbo.Kpi_QuotationBizSplit ORDER BY QNNo;
  `);
  const set = q.recordsets;
  const roles = (req.user && req.user.roles) || [];
  res.json({
    ok: true, year,
    canEdit: roles.includes('GM') || roles.includes('MD') || roles.includes('ADMIN'),
    weights: set[0].map(r => ({ group: t(r.GroupCode), code: t(r.KpiCode), weight: Number(r.Weight), target: r.TargetValue == null ? null : Number(r.TargetValue), fromYear: r.FromYear, form: !!r.ByLevel })),
    defs: set[1].map(r => ({ code: t(r.KpiCode), name: t(r.KpiName), unit: t(r.Unit), cat: t(r.Category), sort: Number(r.SortNo) || 0 })),
    people: set[2].map(r => ({ name: t(r.SaleName), active: !!r.IsActive })),
    aliases: set[3].map(r => ({ alias: t(r.AliasName), sale: t(r.SaleName) })),
    targets: set[4].map(r => ({ year: r.KpiYear, sale: t(r.SaleName), code: t(r.KpiCode), target: r.TargetValue == null ? null : Number(r.TargetValue), weight: r.Weight == null ? null : Number(r.Weight), by: t(r.UpdatedBy), at: t(r.UpdatedAt) })),
    depts: set[5].map(r => ({ id: r.RuleId, pattern: t(r.Pattern), dept: r.DeptNo, sort: r.SortNo })),
    history: set[6].map(r => ({ id: r.HistId, year: r.KpiYear, sale: t(r.SaleName), code: t(r.KpiCode), oldTarget: r.OldTarget, target: r.NewTarget, oldWeight: r.OldWeight, weight: r.NewWeight, by: t(r.ChangedBy), at: t(r.ChangedAt), reason: t(r.Reason) })),
    log: set[7].map(r => ({ id: r.LogId, action: t(r.Action), detail: t(r.Detail), by: t(r.ByName), at: t(r.At) })),
    splits: set[8].map(r => ({ no: t(r.QNNo), biz: r.BizNo, amount: Number(r.Amount) })),
  });
}));

router.post('/setup/weights', wrap(async (req, res) => {
  const who = editor(req);
  const group = str(req.body && req.body.group, 2);
  if (group !== 'G1') bad('KPI มีเฉพาะ Sales กลุ่ม 1');
  const lines = Array.isArray(req.body && req.body.lines) ? req.body.lines : [];
  const clean = lines.map(r => ({
    code: str(r && r.code, 20),
    weight: Number(r && r.weight),
    target: r && r.target === '' || r.target == null ? null : Number(r.target),
  })).filter(r => r.code);
  if (!clean.length) bad('ไม่มีหัวข้อ');
  if (clean.some(r => !Number.isFinite(r.weight))) bad('น้ำหนักไม่ถูกต้อง');
  const year = Number(req.body && req.body.year) || new Date().getFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 2100) bad('ปีไม่ถูกต้อง');
  await (await pool()).request()
    .input('Year', sql.SmallInt, year)
    .input('GroupCode', sql.Char(2), group)
    .input('Json', sql.NVarChar(sql.MAX), JSON.stringify(clean))
    .input('UserName', sql.NVarChar(100), who)
    .execute('dbo.sp_Kpi_SaveGroupWeightsYear');
  res.json({ ok: true });
}));

router.post('/setup/target', wrap(async (req, res) => {
  const who = editor(req);
  const year = Number(req.body && req.body.year);
  const sale = str(req.body && req.body.sale, 100) || bad('ระบุชื่อ');
  const code = str(req.body && req.body.code, 20) || bad('ระบุหัวข้อ');
  const rawT = req.body.target, rawW = req.body.weight;
  const target = rawT === '' || rawT == null ? null : Number(rawT);
  const weight = rawW === '' || rawW == null ? null : Number(rawW);
  if (!Number.isInteger(year)) bad('ระบุปี');
  if (target != null && !Number.isFinite(target)) bad('เป้าไม่ถูกต้อง');
  if (weight != null && !Number.isFinite(weight)) bad('น้ำหนักไม่ถูกต้อง');
  await (await pool()).request()
    .input('Year', sql.SmallInt, year).input('SaleName', sql.NVarChar(100), sale).input('KpiCode', sql.VarChar(20), code)
    .input('Target', sql.Decimal(18, 2), target).input('Weight', sql.Decimal(5, 2), weight)
    .input('UserName', sql.NVarChar(100), who).input('Reason', sql.NVarChar(300), str(req.body.reason, 300))
    .execute('dbo.sp_Kpi_SaveSaleTarget');
  res.json({ ok: true });
}));

router.post('/setup/generate', wrap(async (req, res) => {
  const who = editor(req);
  const year = Number(req.body && req.body.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) bad('ปีไม่ถูกต้อง');
  const overwrite = req.body && req.body.overwrite ? 1 : 0;
  if (overwrite && !str(req.body.reason, 300)) bad('ทับเป้าที่มีอยู่แล้วต้องใส่เหตุผล');
  const db = await pool();
  await db.request()
    .input('Year', sql.SmallInt, year).input('Overwrite', sql.Bit, overwrite).input('UserName', sql.NVarChar(100), who)
    .execute('dbo.sp_Kpi_GenerateSalesTarget');
  await db.request().input('By', sql.NVarChar(100), who).input('Detail', sql.NVarChar(300), String(year) + (overwrite ? ' ทับของเดิม' : ''))
    .query(`INSERT dbo.Kpi_SetupLog (Action, Detail, ByName) VALUES ('GENERATE', @Detail, @By)`);
  res.json({ ok: true, year });
}));

router.post('/setup/alias', wrap(async (req, res) => {
  const who = editor(req);
  const alias = str(req.body && req.body.alias, 200) || bad('ระบุชื่อที่พิมพ์ในใบ');
  const sale = str(req.body && req.body.sale, 100) || bad('ระบุชื่อในทะเบียน');
  const db = await pool();
  const ok = await db.request().input('Sale', sql.NVarChar(100), sale)
    .query(`SELECT 1 AS x FROM dbo.Kpi_SalesPerson WHERE SaleName = @Sale AND IsActive = 1`);
  if (!ok.recordset.length) bad('ไม่พบชื่อนี้ในทะเบียนเซลล์');
  await db.request().input('Alias', sql.NVarChar(200), alias).input('Sale', sql.NVarChar(100), sale).input('By', sql.NVarChar(100), who)
    .query(`MERGE dbo.Kpi_SaleAlias AS a USING (SELECT @Alias AS AliasName) s ON a.AliasName = s.AliasName
            WHEN MATCHED THEN UPDATE SET SaleName = @Sale
            WHEN NOT MATCHED THEN INSERT (AliasName, SaleName) VALUES (@Alias, @Sale);
            INSERT dbo.Kpi_SetupLog (Action, Detail, ByName) VALUES ('ALIAS', @Alias + N' -> ' + @Sale, @By)`);
  res.json({ ok: true });
}));

router.post('/setup/person', wrap(async (req, res) => {
  const who = editor(req);
  const sale = str(req.body && req.body.sale, 100) || bad('ระบุชื่อ');
  const group = str(req.body && req.body.group, 2);
  const active = req.body && req.body.active === false ? 0 : 1;
  if (group && !['G1', 'G2', 'AD', 'A2'].includes(group)) bad('กลุ่มไม่ถูกต้อง');
  const db = await pool();
  await db.request().input('Sale', sql.NVarChar(100), sale).input('On', sql.Bit, active).input('By', sql.NVarChar(100), who)
    .query(`IF EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = @Sale)
              UPDATE dbo.Kpi_SalesPerson SET IsActive = @On WHERE SaleName = @Sale;
            ELSE
              INSERT dbo.Kpi_SalesPerson (SaleName, IsActive) VALUES (@Sale, @On);
            INSERT dbo.Kpi_SetupLog (Action, Detail, ByName) VALUES ('PERSON', @Sale, @By)`);
  if (group) {
    const reason = str(req.body.reason, 300) || bad('ย้ายกลุ่มต้องใส่เหตุผล');
    const from = str(req.body.from, 10) || new Date().toISOString().slice(0, 10);
    await db.request().input('Sale', sql.NVarChar(100), sale).input('Group', sql.Char(2), group)
      .input('From', sql.Date, from).input('Reason', sql.NVarChar(300), reason).input('By', sql.NVarChar(100), who)
      .query(`INSERT dbo.Kpi_GroupMoveLog (SaleName, FromGroup, ToGroup, ValidFrom, Reason, ByName)
              SELECT @Sale, g.GroupCode, @Group, @From, @Reason, @By
              FROM (SELECT GroupCode FROM dbo.fn_Kpi_SaleGroupAt(@Sale, @From)) g`);
    await db.request().input('SaleName', sql.NVarChar(100), sale).input('GroupCode', sql.Char(2), group).input('From', sql.Date, from)
      .execute('dbo.sp_Kpi_MoveSaleGroup');
  }
  res.json({ ok: true });
}));

router.post('/setup/dept', wrap(async (req, res) => {
  editor(req);
  const pattern = str(req.body && req.body.pattern, 80);
  const dept = Number(req.body && req.body.dept);
  const sort = Number(req.body && req.body.sort) || 0;
  const id = Number(req.body && req.body.id);
  if (req.body && req.body.remove) {
    if (!Number.isInteger(id)) bad('ไม่พบกฎ');
    await (await pool()).request().input('Id', sql.Int, id).query('DELETE dbo.Kpi_DeptRule WHERE RuleId = @Id');
    return res.json({ ok: true });
  }
  if (!pattern) bad('ระบุคำในชื่อเครื่องมือ');
  if (!Number.isInteger(dept) || dept < 0 || dept > 9) bad('แผนกไม่ถูกต้อง');
  await (await pool()).request().input('P', sql.NVarChar(80), pattern).input('D', sql.TinyInt, dept).input('S', sql.Int, sort)
    .query(`IF EXISTS (SELECT 1 FROM dbo.Kpi_DeptRule WHERE Pattern = @P)
              UPDATE dbo.Kpi_DeptRule SET DeptNo = @D, SortNo = @S WHERE Pattern = @P;
            ELSE
              INSERT dbo.Kpi_DeptRule (Pattern, DeptNo, SortNo) VALUES (@P, @D, @S)`);
  res.json({ ok: true });
}));

router.post('/setup/split', wrap(async (req, res) => {
  const who = editor(req);
  const no = str(req.body && req.body.no, 30) || bad('ระบุเลขที่ใบ');
  const biz = Number(req.body && req.body.biz);
  const amount = Number(req.body && req.body.amount);
  if (![1, 2, 3, 4].includes(biz)) bad('ธุรกิจต้องเป็น 1 สอบเทียบ 2 ซ่อม 3 อบรม 4 สินค้า');
  if (!Number.isFinite(amount) || amount < 0) bad('ยอดไม่ถูกต้อง');
  const db = await pool();
  const qn = await db.request().input('No', sql.NVarChar(30), no).query('SELECT 1 AS x FROM dbo.Qt_Quotation WHERE QNNo = @No');
  if (!qn.recordset.length) bad('ไม่พบใบเสนอราคานี้');
  await db.request().input('No', sql.NVarChar(30), no).input('Biz', sql.TinyInt, biz).input('Amt', sql.Decimal(18, 2), amount).input('By', sql.NVarChar(100), who)
    .query(`MERGE dbo.Kpi_QuotationBizSplit AS s USING (SELECT @No AS QNNo, @Biz AS BizNo) x ON s.QNNo = x.QNNo AND s.BizNo = x.BizNo
            WHEN MATCHED THEN UPDATE SET Amount = @Amt
            WHEN NOT MATCHED THEN INSERT (QNNo, BizNo, Amount) VALUES (@No, @Biz, @Amt);
            INSERT dbo.Kpi_SetupLog (Action, Detail, ByName) VALUES ('SPLIT', @No, @By)`);
  res.json({ ok: true });
}));

module.exports = router;
