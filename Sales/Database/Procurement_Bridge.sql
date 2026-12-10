/* ใบขอซื้อ (PR) และใบสั่งซื้อ (PO) ของโปรแกรมเดิม CalLAB : อ่านอย่างเดียว
   ลำดับติดตั้ง 35 (ต้องมี Account_Bridge.sql 33 ที่สร้าง v_CL_Payable และ v_CL_ExpCode ก่อน)  รันซ้ำได้  ไม่แก้ตารางเดิม
   - tblPR / tblPRList   : ใบขอซื้อ อนุมัติ 4 ขั้น (หัวหน้าแผนก แล็บ จัดซื้อ MD/GM เมื่อต้องเซ็น)
   - tblPO / tblPOList   : ใบสั่งซื้อ อ้าง PR และผู้ขาย tblSupplier
   - ตั้งหนี้ของ PO      : tblPayable.PoNo -> v_CL_Payable (จ่ายแล้วเมื่อมีใบสำคัญจ่าย)
   ใบสั่งซื้อที่ระบบนี้ออกอยู่ใน Pd_PurchaseOrder (เลข PO-Vyy####) ไม่ชนกับเลขเดิม (PO####/yy) */
SET NOCOUNT ON;
GO

CREATE OR ALTER VIEW dbo.v_CL_PurchaseRequest
AS
SELECT PRNo        = LTRIM(RTRIM(r.PRNo)),
       PRDate      = CAST(r.Date_out AS DATE),
       SuppID      = NULLIF(LTRIM(RTRIM(r.SuppID)), N''), s.SuppName,
       Kind        = CASE WHEN r.FixAsset = 1 THEN N'ทรัพย์สิน' WHEN r.Expense = 1 THEN N'ค่าใช้จ่าย'
                          WHEN r.Others = 1 THEN COALESCE(NULLIF(LTRIM(RTRIM(r.OtherName)), N''), N'อื่น ๆ') END,
       Department  = NULLIF(LTRIM(RTRIM(r.Department)), N''),
       RequestBy   = NULLIF(LTRIM(RTRIM(r.PRFrom)), N''), RequestTo = NULLIF(LTRIM(RTRIM(r.PRTo)), N''),
       RequestID   = NULLIF(LTRIM(RTRIM(r.RequestID)), N''),
       ExpCode     = NULLIF(LTRIM(RTRIM(r.ExpCode)), N''), e.ExpName,
       QNNo        = NULLIF(LTRIM(RTRIM(r.QuantationNo)), N''),
       PONo        = NULLIF(LTRIM(RTRIM(r.PONo)), N''),
       Total       = CAST(ISNULL(r.TotalPrice, 0) AS DECIMAL(18,2)),
       Discount    = CAST(ISNULL(r.Discount, 0) AS DECIMAL(18,2)),
       VatPct      = r.Vat,
       Vat         = CAST(ISNULL(r.VatPrice, 0) AS DECIMAL(18,2)),
       Grand       = CAST(ISNULL(r.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       DeptOk      = CAST(ISNULL(r.DepartmentAppv, 0) AS BIT), DeptBy = NULLIF(LTRIM(RTRIM(r.DepartmentAppvID)), N''), DeptAt = CAST(r.Date_TMAppv AS DATE),
       LabOk       = CAST(ISNULL(r.LabAppv, 0) AS BIT),        LabBy  = NULLIF(LTRIM(RTRIM(r.LabAppvID)), N''),        LabAt  = CAST(r.Date_LMAppv AS DATE),
       BuyOk       = CAST(ISNULL(r.PurchaseAppv, 0) AS BIT),   BuyBy  = NULLIF(LTRIM(RTRIM(r.PurchaseAppvID)), N''),   BuyAt  = CAST(r.Date_PMAppv AS DATE),
       NeedMD      = CAST(ISNULL(r.MDGM_Sign, 0) AS BIT),
       MDOk        = CAST(ISNULL(r.MDAppv, 0) AS BIT),         MDBy   = NULLIF(LTRIM(RTRIM(r.MDAppvID)), N''),         MDAt   = CAST(r.Date_MDAppv AS DATE),
       /* PO = ออกใบสั่งแล้ว · APPROVED = ผ่านจัดซื้อ (และ MD/GM ถ้าต้องเซ็น) · WAIT = ยังรออนุมัติ */
       Status      = CASE WHEN NULLIF(LTRIM(RTRIM(r.PONo)), N'') IS NOT NULL THEN 'PO'
                          WHEN ISNULL(r.PurchaseAppv, 0) = 1 AND (ISNULL(r.MDGM_Sign, 0) = 0 OR ISNULL(r.MDAppv, 0) = 1) THEN 'APPROVED'
                          ELSE 'WAIT' END
FROM dbo.tblPR r
LEFT JOIN dbo.tblSupplier s ON LTRIM(RTRIM(s.SuppID)) = LTRIM(RTRIM(r.SuppID))
LEFT JOIN dbo.v_CL_ExpCode e ON e.ExpCode = LTRIM(RTRIM(r.ExpCode))
WHERE NULLIF(LTRIM(RTRIM(r.PRNo)), N'') IS NOT NULL;
GO

CREATE OR ALTER VIEW dbo.v_CL_PurchaseRequestLine
AS
SELECT PRNo = LTRIM(RTRIM(l.PRNo)), l.ItemNo, Description = LTRIM(RTRIM(l.Description)), Manuf = NULLIF(LTRIM(RTRIM(l.Manuf)), N''),
       l.Qty, l.Unit, Price = CAST(ISNULL(l.Price, 0) AS DECIMAL(18,2)), Discount = CAST(ISNULL(l.Discount, 0) AS DECIMAL(18,2)),
       Total = CAST(ISNULL(l.TotalPrice, ISNULL(l.Qty, 0) * ISNULL(l.Price, 0)) AS DECIMAL(18,2)),
       ExpCode = NULLIF(LTRIM(RTRIM(l.ExpCode)), N'')
FROM dbo.tblPRList l;
GO

CREATE OR ALTER VIEW dbo.v_CL_PurchaseOrder
AS
SELECT PONo        = LTRIM(RTRIM(o.PONo)),
       PODate      = CAST(o.Date_out AS DATE),
       SuppID      = NULLIF(LTRIM(RTRIM(o.SuppID)), N''), s.SuppName,
       PRNo        = NULLIF(LTRIM(RTRIM(o.PRNo)), N''),
       QNNo        = NULLIF(LTRIM(RTRIM(o.QuantationNo)), N''),
       Total       = CAST(ISNULL(o.TotalPrice, 0) AS DECIMAL(18,2)),
       Discount    = CAST(ISNULL(o.Discount, 0) AS DECIMAL(18,2)),
       VatPct      = o.Vat,
       Vat         = CAST(ISNULL(o.VatPrice, 0) AS DECIMAL(18,2)),
       Grand       = CAST(ISNULL(o.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       PayTerm     = CASE WHEN o.PaymentCash = 1 THEN N'เงินสด' ELSE COALESCE(NULLIF(LTRIM(RTRIM(o.PaymentTerm)), N''), CASE WHEN o.PaymentCredit = 1 THEN N'เครดิต' END) END,
       ApprovedBy  = NULLIF(LTRIM(RTRIM(o.ManagementID)), N''),
       ApprovedAt  = CAST(o.Date_Management AS DATE),
       Lines       = (SELECT COUNT(*) FROM dbo.tblPOList l WHERE LTRIM(RTRIM(l.PONo)) = LTRIM(RTRIM(o.PONo))),
       ap.APNo, ap.APDate, APGrand = ap.Grand, ap.PaymentNo, ap.PaidDate,
       /* PAID = ตั้งหนี้และจ่ายแล้ว · BILLED = ตั้งหนี้แล้วยังไม่จ่าย · OPEN = ยังไม่มีตั้งหนี้ (รอของ / ใบกำกับ) */
       Status      = CASE WHEN ap.APNo IS NULL THEN 'OPEN' WHEN ap.IsPaid = 1 THEN 'PAID' ELSE 'BILLED' END
FROM dbo.tblPO o
LEFT JOIN dbo.tblSupplier s ON LTRIM(RTRIM(s.SuppID)) = LTRIM(RTRIM(o.SuppID))
OUTER APPLY (SELECT TOP (1) p.APNo, p.APDate, p.Grand, p.PaymentNo, p.PaidDate, p.IsPaid
             FROM dbo.v_CL_Payable p WHERE p.PONo = LTRIM(RTRIM(o.PONo)) ORDER BY p.APDate DESC) ap
WHERE NULLIF(LTRIM(RTRIM(o.PONo)), N'') IS NOT NULL;
GO

CREATE OR ALTER VIEW dbo.v_CL_PurchaseOrderLine
AS
SELECT PONo = LTRIM(RTRIM(l.PONo)), l.ItemNo, Description = LTRIM(RTRIM(l.Description)), Manuf = NULLIF(LTRIM(RTRIM(l.Manuf)), N''),
       l.Qty, l.Unit, Price = CAST(ISNULL(l.Price, 0) AS DECIMAL(18,2)),
       Total = CAST(ISNULL(l.Qty, 0) * ISNULL(l.Price, 0) AS DECIMAL(18,2)),
       ExpCode = NULLIF(LTRIM(RTRIM(l.ExpCode)), N'')
FROM dbo.tblPOList l;
GO
