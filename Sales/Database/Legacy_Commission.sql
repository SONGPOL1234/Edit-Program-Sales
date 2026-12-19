/* ขั้น 45 · ค่าคอมผู้ติดต่อฝั่งลูกค้าของ CalLAB (tblCommission / tblCommissionList / tblCommmissionCond) อ่านอย่างเดียว · รันซ้ำได้
   โครงไม่ตรงกับ Cus_Commission ของระบบนี้ จึงไม่ย้ายข้อมูล :
     tblCommission    = ใบจ่ายค่าคอมให้บุคคล (ชื่อ เบอร์ บัญชีธนาคาร) ต่อลูกค้า ต่อเดือน + รายการใน tblCommissionList
     Cus_Commission   = ค่าคอมตัวแทน (นายหน้า / ฟรีแลนซ์ ที่เป็นคู่ค้าในทะเบียน) ต่อเอกสารขาย มีขั้นอนุมัติและจ่าย
   หน้า customers/commission.html แสดงสองแหล่งแยกกัน · ชื่อตาราง tblCommmissionCond สะกด m 3 ตัวตามจริง */
SET NOCOUNT ON;
GO

CREATE OR ALTER VIEW dbo.v_CL_Commission
AS
SELECT CommNo      = LTRIM(RTRIM(c.CommNo)),
       CustomerNo  = NULLIF(LTRIM(RTRIM(c.CustomerNo)), N''),
       CustomerName = cu.CustomerName,
       ContactName = NULLIF(LTRIM(RTRIM(c.ContactName)), N''),
       ContactMobile = NULLIF(LTRIM(RTRIM(c.ContactMobile)), N''),
       DocDate     = CAST(c.Date_Out AS DATE),
       CommMonth   = NULLIF(LTRIM(RTRIM(c.CommMonth)), N''),
       Condition   = cd.ConditionName,
       CommPct     = c.CommPercent,
       Total       = CAST(ISNULL(c.TotalPrice, 0) AS DECIMAL(18,2)),
       CommAmount  = CAST(ISNULL(c.CommPrice, 0) AS DECIMAL(18,2)),
       Vat         = CAST(ISNULL(c.VatPrice, 0) AS DECIMAL(18,2)),
       Grand       = CAST(ISNULL(c.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       BankName    = NULLIF(LTRIM(RTRIM(c.BankName)), N''),
       AccountName = NULLIF(LTRIM(RTRIM(c.AccountName)), N'')
FROM dbo.tblCommission c
OUTER APPLY (SELECT TOP 1 x.CustomerName FROM dbo.Customer x WHERE x.CustomerNo = c.CustomerNo ORDER BY x.CustomerID) cu   -- CustomerNo อาจซ้ำ
LEFT JOIN dbo.tblCommmissionCond cd ON cd.CondTypeNo = c.CondTypeNo
WHERE NULLIF(LTRIM(RTRIM(c.CommNo)), N'') IS NOT NULL;
GO

CREATE OR ALTER VIEW dbo.v_CL_CommissionLine
AS
SELECT CommNo = LTRIM(RTRIM(l.CommNo)), l.ItemNo, LineDate = CAST(l.ListDate_Out AS DATE),
       Description = NULLIF(LTRIM(RTRIM(l.Description)), N''), Amount = CAST(ISNULL(l.ListPrice, 0) AS DECIMAL(18,2))
FROM dbo.tblCommissionList l;
GO
