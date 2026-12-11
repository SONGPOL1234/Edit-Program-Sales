/* =====================================================================
   CalLAB Bridge : ต่อหน้าจอใหม่ (Recall / Quotation / Status / Sales Dashboard)
   เข้ากับฐานข้อมูลจริง CalLAB  ·  SQL Server 2016 SP1 ขึ้นไป
   ---------------------------------------------------------------------
   หลักการ
   1) ไม่แก้ตารางเดิมของ CalLAB เลย (โปรแกรมเดิมยังใช้งานอยู่) อ่านผ่าน View v_CL_* เท่านั้น
   2) ตารางเสริมของระบบใหม่ (Rc_ / Qt_ / St_) เติมข้อมูลจาก View เหล่านี้ด้วย proc sp_*_SyncFromCalLAB
   3) จุดที่ "เดา" จากชื่อคอลัมน์ มีหมายเหตุ  -- ตรวจสอบ  กำกับไว้ แก้ที่ View จุดเดียว ทุกระบบเปลี่ยนตาม

   ลำดับการรัน (ครั้งแรก)
     Recall_System.sql -> Quotation_List.sql -> Quotation_Calibration.sql -> Status_Checking.sql
     -> CalLAB_Bridge.sql (ไฟล์นี้)
   แล้วตั้ง SQL Agent Job รันทุกคืน
     EXEC dbo.sp_CL_SyncAll;
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ---------------------------------------------------------------------
   0) แปลงวันที่ที่เก็บเป็นข้อความ (ยืนยันแล้วว่าเป็นปี ค.ศ.)
      รองรับ dd/MM/yyyy, yyyy-MM-dd, yyyyMMdd  และกันพลาด ถ้าปี > 2400 ถือเป็น พ.ศ. แล้วลบ 543
   --------------------------------------------------------------------- */
CREATE OR ALTER FUNCTION dbo.fn_CL_Date (@s NVARCHAR(30))
RETURNS DATE
WITH SCHEMABINDING
AS
BEGIN
    DECLARE @t NVARCHAR(30) = NULLIF(LTRIM(RTRIM(@s)), N'');
    DECLARE @d DATE = COALESCE(TRY_CONVERT(DATE, @t, 103), TRY_CONVERT(DATE, @t, 23), TRY_CONVERT(DATE, @t, 112));
    IF YEAR(@d) > 2400 SET @d = DATEADD(YEAR, -543, @d);
    RETURN @d;
END;
GO

/* ---------------------------------------------------------------------
   1) ลูกค้า / ผู้ติดต่อ / พนักงาน
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_CL_Customer
AS
SELECT c.CustomerID, c.CustomerNo, c.CustomerName, c.CustomerNameEng, c.Address, c.AddressEng,
       c.PhoneNo, c.FaxNo, c.CustomerEmail, c.TaxNo, c.BranchName, c.CustomerType, c.ClientType,
       c.CustomerStatus, SaleID = c.TechId, SaleName = t.TechName
FROM dbo.Customer c
LEFT JOIN dbo.Technical t ON t.TechId = c.TechId;
GO

/* Contact ผูกกับลูกค้าด้วย IDnumber (ยืนยันแล้ว) */
CREATE OR ALTER VIEW dbo.v_CL_Contact
AS
SELECT ct.ContactID, CustomerID = ct.IDnumber,
       ContactName = LTRIM(RTRIM(CONCAT(ct.PrefixC, ct.FirstName, N' ', ct.LastName))),
       ct.PositionC, ct.PhoneC, ct.FaxC, ct.EmailC, IsDefault = ct.DefaultC
FROM dbo.Contact ct;
GO

/* ---------------------------------------------------------------------
   2) เครื่องมือลูกค้า : 1 แถว = 1 รายการรับเข้า (Instrument.OrderNo)
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_CL_Instrument
AS
SELECT i.OrderNo,
       CalID        = UPPER(LTRIM(RTRIM(i.CalLab))),          -- ตรวจสอบ: Cal. ID (PCAL...) อยู่ใน CalLab (ยาว <= 10 ตัวตามข้อมูล Recall)
       i.ReceiveNo,
       ReceiveDate  = dbo.fn_CL_Date(i.ReceiveDate),
       i.CustomerID,
       SenderName   = cs.CustomerName,
       EndUserID    = COALESCE(NULLIF(i.CustomerIDCert, N''), i.CustomerID),
       EndUserName  = COALESCE(ce.CustomerName, cs.CustomerName),
       DescriptionId = i.DescriptionName,
       Description  = COALESCE(d.DescriptionName, i.DescriptionName),
       i.Model, i.Manuf,
       SerialNo     = NULLIF(NULLIF(NULLIF(LTRIM(RTRIM(i.SerialNo)), N''), N'-'), N'N/A'),
       i.AssetNo, i.Servicetype, i.Type, i.Rang,
       SaleID       = cs.TechId, SaleName = sl.TechName,
       QNNo         = NULLIF(i.QuotationNo, N''),
       NewQNNo      = NULLIF(i.QuotationNoNew, N''),
       i.CertNo, i.IssueNo, i.ReportNo, i.LabNo,
       FinishDate   = dbo.fn_CL_Date(i.FinishDate),
       NextDate     = dbo.fn_CL_Date(i.NextDate),
       IssueDate    = dbo.fn_CL_Date(i.IssueDate),
       InactiveDate = dbo.fn_CL_Date(i.InactiveDate),
       i.CalInterval, i.CalCost, i.Status, i.Status1, i.Compleate, i.UrgentCase,
       i.PoNo, PoDate = dbo.fn_CL_Date(i.PoDate), i.Invoice, InvoiceDate = dbo.fn_CL_Date(i.InvoiceDate)
FROM dbo.Instrument i
LEFT JOIN dbo.Customer    cs ON cs.CustomerID = i.CustomerID
LEFT JOIN dbo.Customer    ce ON ce.CustomerID = NULLIF(i.CustomerIDCert, N'')
LEFT JOIN dbo.Description d  ON d.DescriptionId = i.DescriptionName
LEFT JOIN dbo.Technical   sl ON sl.TechId = cs.TechId;
GO

/* ใบ Cert : 1 แถว = 1 การสอบเทียบ */
CREATE OR ALTER VIEW dbo.v_CL_CalEvent
AS
SELECT v.*,
       CalDate  = COALESCE(dbo.fn_CL_Date(h.CalDate), v.FinishDate),
       DueDate  = COALESCE(dbo.fn_CL_Date(h.NextDate), v.NextDate),
       CertIssueDate = dbo.fn_CL_Date(h.DateIssue),
       CalTechID = h.TechID, h.CalResult, CertLab = h.LabName
FROM dbo.v_CL_Instrument v
JOIN dbo.History h ON h.CertNo = v.CertNo
WHERE NULLIF(v.CertNo, N'') IS NOT NULL;
GO

/* หน้าตาเดียวกับชีต "Recall Detail" -> ใช้ sp_Rc_LoadFromStaging เดิมได้ทันที */
CREATE OR ALTER VIEW dbo.v_CL_RecallDetail
AS
SELECT ReceiveNo   = e.ReceiveNo,
       RecDate     = CONVERT(NVARCHAR(30), e.ReceiveDate, 120),
       SenderName  = e.SenderName,
       EndUserName = e.EndUserName,
       SaleName    = e.SaleName,
       Status      = e.Type,                                  -- ตรวจสอบ: IN-LAB / ON-SITE / SUB-CONT อยู่ใน Instrument.Type หรือไม่
       QNNo        = e.QNNo,
       Qty         = N'1',
       QuoCost     = CONVERT(NVARCHAR(50), q.Qprice),
       CalID       = e.CalID,
       Description = e.Description,
       Model       = e.Model,
       Manuf       = e.Manuf,
       SerialNo    = e.SerialNo,
       CertNo      = e.CertNo,
       CalDate     = CONVERT(NVARCHAR(30), e.CalDate, 120),
       DueDate     = CONVERT(NVARCHAR(30), e.DueDate, 120),
       RecallMonth = CONVERT(NVARCHAR(10), e.DueDate, 126),
       NewQNNo     = e.NewQNNo,
       SourceFile  = N'CalLAB'
FROM dbo.v_CL_CalEvent e
LEFT JOIN dbo.Quotation q ON q.QuotationNo = e.QNNo
WHERE NULLIF(e.CalID, N'') IS NOT NULL AND e.CalDate IS NOT NULL;
GO

/* ---------------------------------------------------------------------
   3) ใบเสนอราคา
   --------------------------------------------------------------------- */

/* Subject ที่นับเป็นยอดขาย (4 ค่า) ไม่นับ Rental Fee  -- ตรวจสอบตัวสะกดกับข้อมูลจริง */
IF OBJECT_ID('dbo.CL_SalesSubject') IS NULL
BEGIN
    CREATE TABLE dbo.CL_SalesSubject (Subject NVARCHAR(150) NOT NULL PRIMARY KEY, SortNo TINYINT NOT NULL);
    INSERT dbo.CL_SalesSubject VALUES (N'Calibration Fee',1),(N'Repair Fee',2),(N'Training Fee',3),(N'Product Sale',4);
END;
GO

CREATE OR ALTER VIEW dbo.v_CL_Quotation
AS
SELECT q.QuotationID, QNNo = q.QuotationNo, q.Revision,
       CustomerID   = q.Company,
       CustomerName = COALESCE(NULLIF(q.NameCustomer, N''), c.CustomerName, N'(ไม่ระบุ)'),
       ContactName  = q.Name,
       InquiryDate  = CAST(q.InquiryDate AS DATE),
       ReceiveDate  = dbo.fn_CL_Date(q.ReceiveDate),
       SubmitDate   = dbo.fn_CL_Date(q.SubmitDate),
       /* ชนิดงานยึด Subject ของโปรแกรมเดิมก่อน (ยอดซ่อม = Subject งานซ่อม) ไม่ตรงคำไหนจึงใช้ QuotationType เดิม */
       QuotationType = COALESCE(CASE WHEN q.Subject LIKE N'%Repair%' OR q.Subject LIKE N'%ซ่อม%' THEN N'Repair'
                                     WHEN q.Subject LIKE N'%Training%' OR q.Subject LIKE N'%อบรม%' THEN N'Training'
                                     WHEN q.Subject LIKE N'%Rental%' OR q.Subject LIKE N'%เช่า%' THEN N'Rental'
                                     WHEN q.Subject LIKE N'%Product%' OR q.Subject LIKE N'%ขายสินค้า%' THEN N'Product'
                                     WHEN q.Subject LIKE N'%Calibration%' OR q.Subject LIKE N'%สอบเทียบ%' THEN N'Calibration' END,
                                NULLIF(LTRIM(RTRIM(q.QuotationType)), N'')),
       q.Subject,
       IsSalesSubject = CAST(CASE WHEN s.Subject IS NULL THEN 0 ELSE 1 END AS BIT),
       QuoPrice     = CAST(ISNULL(q.Qprice, 0) AS DECIMAL(18,2)),
       CurrencyCode = CASE WHEN NULLIF(q.Currency, N'') IS NULL OR q.Currency IN (N'Baht', N'บาท') THEN 'THB' ELSE LEFT(UPPER(q.Currency), 3) END,
       SaleID       = q.CommercialID,
       ControlBy    = COALESCE(sl.TechName, q.EngBy),
       TechnicalID  = q.TechnicalID,
       PONo         = NULLIF(q.PONo, N''), PODate = CAST(q.PODate AS DATE),
       OrderNo      = NULLIF(q.OrderNo, N''), q.OrderReceive,
       q.StatusQ, q.Remark, q.Project, q.Payment, q.PriceValidity, q.DeliveryDate, q.DeliveryTo,
       q.Reference, q.ChkDiscount, q.Discount, q.Commission, q.ComName, q.ComRate,
       IsRecall = q.chkRecall, q.INVList
FROM dbo.Quotation q
LEFT JOIN dbo.Customer        c  ON c.CustomerID = q.Company
LEFT JOIN dbo.Technical       sl ON sl.TechId = q.CommercialID
LEFT JOIN dbo.CL_SalesSubject s  ON s.Subject = q.Subject;
GO

CREATE OR ALTER VIEW dbo.v_CL_QuotationItem
AS
SELECT QNNo = qi.QuotationNo, qi.QuotationID,
       LineNum = ROW_NUMBER() OVER (PARTITION BY qi.QuotationNo ORDER BY TRY_CONVERT(INT, qi.Item), qi.Item),
       qi.Item, qi.DescriptionId, qi.Description, qi.Manuf, qi.Model, qi.Range,
       SerialNo = NULLIF(LTRIM(RTRIM(qi.SerialNo)), N''),
       Qty = ISNULL(qi.Qty, 1), UnitPrice = CAST(ISNULL(qi.UPrice, 0) AS DECIMAL(18,2)),
       UDiscount = CAST(ISNULL(qi.UDiscount, 0) AS DECIMAL(18,2)), TotalPrice = CAST(ISNULL(qi.TPrice, 0) AS DECIMAL(18,2)),
       qi.Chk17025, qi.Chk17025_ANAB, qi.Status,
       PONo = NULLIF(qi.PONo, N''), PODate = CAST(qi.PODate AS DATE),
       InvoiceNo = NULLIF(qi.INVNo, N''), InvoiceDate = CAST(qi.INVDate AS DATE),
       ForecastDate = CAST(qi.Forcast AS DATE),
       /* สถานะรายบรรทัดแบบระบบใหม่  -- ตรวจสอบคำที่ใช้ใน QuotationItem.Status */
       LineStatus = CAST(CASE
            WHEN qi.Status LIKE N'%cancel%' OR qi.Status LIKE N'%ยกเลิก%'           THEN 'CANCEL'
            WHEN qi.Status LIKE N'%lost%'   OR qi.Status LIKE N'%ไม่ได้%'            THEN 'LOST'
            WHEN NULLIF(qi.INVNo, N'') IS NOT NULL                                  THEN 'INV'
            WHEN qi.Status LIKE N'%job%'    OR qi.Status LIKE N'%รับงาน%'           THEN 'JOB'
            WHEN NULLIF(qi.PONo, N'') IS NOT NULL                                   THEN 'PO'
            ELSE 'SUBMIT' END AS VARCHAR(10))
FROM dbo.QuotationItem qi;
GO

/* ---------------------------------------------------------------------
   4) สถานะเครื่องรายตัว (สำหรับ Status Checking)
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_CL_ItemStatus
AS
/* เอกสารการเงิน (จากภาพหน้าจอ Status Checking และรายงาน Tax. Invoice Status ของระบบเดิม)
     IV = ใบแจ้งหนี้  : Instrument.Invoice / InvoiceDate  (สำรอง: tblDelivery.IssueNo ที่ขึ้นต้น IV)
     RV = ใบกำกับภาษี/ใบเสร็จ : tblInvoice ที่ InvoiceNo ขึ้นต้น RV  และ RefNo อ้าง IV
          (ช่องในรายงาน Tax. Invoice Status ตรงกับ tblInvoice: % of WT, Cash/Chq/Tran/Oth, Description, Pay., Total, Grand Total, Ref. No.)
   สถานะ PAID = มี RV แล้ว */
SELECT v.CalID, v.ReceiveNo, v.ReceiveDate, v.CustomerID, CustomerName = v.SenderName,
       CertName = v.EndUserName, v.Description, v.Model, v.Manuf, v.SerialNo, v.AssetNo,
       ServiceType = v.Servicetype, ControlBy = v.SaleName,
       CustReqNo = rq.CRNo, v.QNNo, UnitPrice = CAST(v.CalCost AS DECIMAL(18,2)),
       WONo = w.WorkOrder, WODate = w.WODate,
       CalDate = dbo.fn_CL_Date(h.CalDate), v.CertNo, IssueDate = dbo.fn_CL_Date(h.DateIssue),
       ReturnDate = COALESCE(v.IssueDate, CASE WHEN dl.IssueNo NOT LIKE N'IV%' THEN CAST(dl.IssueDate AS DATE) END),
       InvoiceNo = ivn.InvoiceNo,
       InvoiceDate = COALESCE(v.InvoiceDate, CASE WHEN dl.IssueNo LIKE N'IV%' THEN CAST(dl.IssueDate AS DATE) END),
       TaxInvoiceNo = rv.InvoiceNo, TaxInvoiceDate = rv.InvoiceDate, TaxInvoicePaid = rv.PayMoney,
       v.OrderNo
FROM dbo.v_CL_Instrument v
LEFT JOIN dbo.History     h  ON h.CertNo = v.CertNo
LEFT JOIN dbo.tblDelivery dl ON dl.IssueNo = v.IssueNo
CROSS APPLY (SELECT InvoiceNo = COALESCE(NULLIF(LTRIM(RTRIM(v.Invoice)), N''), CASE WHEN dl.IssueNo LIKE N'IV%' THEN dl.IssueNo END)) ivn
OUTER APPLY (SELECT TOP (1) wo.WorkOrder, WODate = dbo.fn_CL_Date(COALESCE(NULLIF(wo.DateIssue, N''), wo.StartDate))
             FROM dbo.Workorder wo WHERE wo.OrderNo = v.OrderNo ORDER BY wo.ItemOrder) w
OUTER APPLY (SELECT TOP (1) x.InvoiceNo, InvoiceDate = CAST(x.Date_out AS DATE), x.PayMoney
             FROM (SELECT i.InvoiceNo, i.Date_out, i.PayMoney, i.DisableInv, pr = 1
                   FROM dbo.tblInvoiceList l JOIN dbo.tblInvoice i ON i.InvoiceNo = l.InvoiceNo
                   WHERE l.OrderNo = v.OrderNo
                   UNION ALL
                   SELECT i.InvoiceNo, i.Date_out, i.PayMoney, i.DisableInv, pr = 2
                   FROM dbo.tblInvoice i
                   WHERE ivn.InvoiceNo IS NOT NULL AND i.RefNo LIKE N'%' + ivn.InvoiceNo + N'%') x
             WHERE ISNULL(x.DisableInv, 0) = 0
             ORDER BY x.pr, x.Date_out DESC) rv
OUTER APPLY (SELECT TOP (1) r.CRNo FROM dbo.tblCustomerRQ r WHERE r.QuotationNo = v.QNNo ORDER BY r.CRDate DESC) rq
WHERE NULLIF(v.CalID, N'') IS NOT NULL;
GO

/* ---------------------------------------------------------------------
   5) SYNC : Recall
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Rc_SyncFromCalLAB @SinceDays INT = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @since DATE = CASE WHEN @SinceDays IS NULL THEN '19000101' ELSE DATEADD(DAY, -@SinceDays, CAST(GETDATE() AS DATE)) END;

    BEGIN TRAN;
    TRUNCATE TABLE dbo.stg_RecallDetail;
    INSERT dbo.stg_RecallDetail (ReceiveNo, RecDate, SenderName, EndUserName, SaleName, Status, QNNo, Qty, QuoCost,
                                 CalID, Description, Model, Manuf, SerialNo, CertNo, CalDate, DueDate, RecallMonth, NewQNNo, SourceFile)
    SELECT ReceiveNo, RecDate, SenderName, EndUserName, SaleName, Status, QNNo, Qty, QuoCost,
           CalID, Description, Model, Manuf, SerialNo, CertNo, CalDate, DueDate, RecallMonth, NewQNNo, SourceFile
    FROM dbo.v_CL_RecallDetail
    WHERE TRY_CONVERT(DATE, CalDate, 120) >= @since;

    EXEC dbo.sp_Rc_LoadFromStaging;

    /* รหัสลูกค้าเจ้าของเครื่อง (End User) จากการรับเข้าครั้งล่าสุด */
    UPDATE e SET CustomerID = x.EndUserID
    FROM dbo.Rc_Equipment e
    CROSS APPLY (SELECT TOP (1) c.EndUserID FROM dbo.v_CL_CalEvent c
                 WHERE c.CalID = e.CalID ORDER BY c.CalDate DESC, c.ReceiveNo DESC) x
    WHERE e.IsWeakKey = 0 AND ISNULL(e.CustomerID, N'') <> ISNULL(x.EndUserID, N'');

    /* ราคาจริงต่อเครื่องจาก QuotationItem (จับคู่ QN + Serial) */
    UPDATE ce SET ItemPrice = qi.UnitPrice
    FROM dbo.Rc_CalEvent ce
    JOIN dbo.Rc_Equipment e ON e.EquipmentID = ce.EquipmentID
    CROSS APPLY (SELECT TOP (1) UnitPrice FROM dbo.v_CL_QuotationItem qi
                 WHERE qi.QNNo = ce.QNNo AND qi.SerialNo = e.SerialNo AND qi.UnitPrice > 0) qi
    WHERE ce.ItemPrice IS NULL;

    /* เครื่องที่ตั้ง InactiveDate ในระบบเดิม -> ไม่ต้อง recall */
    UPDATE e SET IsActive = 0, InactiveReason = N'CalLAB: InactiveDate ' + CONVERT(NVARCHAR(10), x.InactiveDate, 120)
    FROM dbo.Rc_Equipment e
    CROSS APPLY (SELECT TOP (1) InactiveDate FROM dbo.v_CL_Instrument i
                 WHERE i.CalID = e.CalID AND i.InactiveDate IS NOT NULL ORDER BY i.InactiveDate DESC) x
    WHERE e.IsActive = 1 AND e.IsWeakKey = 0;
    COMMIT;

    EXEC dbo.sp_Rc_RunDaily;
END;
GO

/* ---------------------------------------------------------------------
   6) SYNC : Quotation (ตาราง Quotation / QuotationItem เดิมเป็นต้นฉบับ)
      ข้อมูลที่มีเฉพาะระบบใหม่ (เหตุผลไม่ได้งาน, SourceType, ตัวเชื่อม Recall, follow-up) ไม่ถูกเขียนทับ
   --------------------------------------------------------------------- */
/* ผลการติดตามสำหรับบันทึกที่มาจาก QuotationRemark (ไม่มีผล) : ไม่อยู่ในตัวเลือกของหน้าจอ (FRESULTS ใน quotation.js) */
IF OBJECT_ID('dbo.Qt_FollowUpResult') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Qt_FollowUpResult WHERE ResultCode = 'CALLAB')
    INSERT dbo.Qt_FollowUpResult (ResultCode, ResultText, NextStatus) VALUES ('CALLAB', N'บันทึกจากโปรแกรมเดิม', NULL);
GO

CREATE OR ALTER PROCEDURE dbo.sp_Qt_SyncFromCalLAB @SinceDays INT = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @since DATE = CASE WHEN @SinceDays IS NULL THEN '19000101' ELSE DATEADD(DAY, -@SinceDays, CAST(GETDATE() AS DATE)) END;

    IF OBJECT_ID('tempdb..#q') IS NOT NULL DROP TABLE #q;
    SELECT * INTO #q FROM dbo.v_CL_Quotation
    WHERE NULLIF(QNNo, N'') IS NOT NULL AND COALESCE(SubmitDate, InquiryDate, '19000101') >= @since;

    BEGIN TRAN;
    MERGE dbo.Qt_Quotation AS t
    USING #q AS s ON t.QNNo = s.QNNo
    WHEN MATCHED THEN UPDATE SET
        CustomerID = s.CustomerID, CustomerName = s.CustomerName, InquiryDate = s.InquiryDate, SubmitDate = s.SubmitDate,
        QuotationType = ISNULL(s.QuotationType, t.QuotationType), Subject = s.Subject, QuoPrice = s.QuoPrice,
        CurrencyCode = s.CurrencyCode, ControlBy = s.ControlBy, PONo = s.PONo, PODate = s.PODate, OrderNo = s.OrderNo,
        ContactName = s.ContactName, Revision = ISNULL(s.Revision, 0), UpdatedBy = N'CalLAB', UpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT
        (QNNo, CustomerID, CustomerName, InquiryDate, SubmitDate, QuotationType, Subject, QuoPrice, CurrencyCode,
         ControlBy, PONo, PODate, OrderNo, ContactName, Revision, QStatus, SourceType, CreatedBy)
        VALUES (s.QNNo, s.CustomerID, s.CustomerName, s.InquiryDate, s.SubmitDate, ISNULL(s.QuotationType, N'Calibration'), s.Subject,
         s.QuoPrice, s.CurrencyCode, s.ControlBy, s.PONo, s.PODate, s.OrderNo, s.ContactName, ISNULL(s.Revision, 0),
         CASE WHEN s.SubmitDate IS NULL THEN 'DRAFT' ELSE 'WAIT_PO' END,
         CASE WHEN s.IsRecall = 1 THEN 'R' ELSE 'M' END, N'CalLAB');

    /* รายการ : อัปเดตตามบรรทัด ไม่ลบบรรทัดที่ผูกกับ Recall แล้ว */
    MERGE dbo.Qt_QuotationItem AS t
    USING (SELECT i.* FROM dbo.v_CL_QuotationItem i JOIN #q q ON q.QNNo = i.QNNo) AS s
       ON t.QNNo = s.QNNo AND t.LineNum = s.LineNum
    WHEN MATCHED THEN UPDATE SET
        Description = s.Description, SerialNo = s.SerialNo, Manufacturer = s.Manuf, Model = s.Model,
        Qty = s.Qty, UnitPrice = s.UnitPrice,
        DiscountPct = CASE WHEN s.UnitPrice > 0 THEN CAST(ROUND(100.0 * s.UDiscount / s.UnitPrice, 2) AS DECIMAL(5,2)) ELSE 0 END,
        PONo = s.PONo, PODate = s.PODate, InvoiceNo = s.InvoiceNo, InvoiceDate = s.InvoiceDate, ForecastDate = s.ForecastDate,
        LineStatus = CASE WHEN t.LineStatus IN ('LOST','CANCEL') AND s.LineStatus = 'SUBMIT' THEN t.LineStatus ELSE s.LineStatus END,
        LineUpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT
        (QNNo, LineNum, Description, SerialNo, Manufacturer, Model, Qty, UnitPrice, DiscountPct,
         PONo, PODate, InvoiceNo, InvoiceDate, ForecastDate, LineStatus)
        VALUES (s.QNNo, s.LineNum, s.Description, s.SerialNo, s.Manuf, s.Model, s.Qty, s.UnitPrice,
         CASE WHEN s.UnitPrice > 0 THEN CAST(ROUND(100.0 * s.UDiscount / s.UnitPrice, 2) AS DECIMAL(5,2)) ELSE 0 END,
         s.PONo, s.PODate, s.InvoiceNo, s.InvoiceDate, s.ForecastDate, s.LineStatus);

    /* ต้นทุน (QuotationCost 1:1) -> Qt_CostDetail : เพิ่มเฉพาะใบที่ยังไม่มี ไม่ทับที่แก้ในระบบนี้
       CDComm / PDComm = COM % (หน้าจอ Cost Details) จึงตัดให้อยู่ 0..100 ; ช่องอื่นชื่อตรงกันทีละช่อง */
    INSERT dbo.Qt_CostDetail (QNNo, OnSiteDate, OnSiteArea, EngCostPerDay, EngStaff, LeadCostPerDay, LeadStaff, OilPerKm, Km,
        Transport, TransCostPerTrip, Trips, Hotel, HotelCostPerNight, Rooms, ComPct, SubContract, OthersCal, RemarkCal,
        ProdCost, ProdComPct, ProdTaxVat, ProdOthers, RemarkProd)
    SELECT q.QNNo, CAST(c.CDOnsiteDate AS DATE), NULLIF(LTRIM(RTRIM(c.CDOnsiteArea)), N''),
        ISNULL(c.CDEngineerCostDay, 0), ISNULL(c.CDEngineerStaff, 0), ISNULL(c.CDLeadCostDay, 0), ISNULL(c.CDLeadStaff, 0),
        ISNULL(c.CDOilCostKm, 0), ISNULL(c.CDOilKm, 0), NULLIF(LTRIM(RTRIM(c.CDTransport)), N''), ISNULL(c.CDTransCostTrip, 0), ISNULL(c.CDTransTrip, 0),
        NULLIF(LTRIM(RTRIM(c.CDHotel)), N''), ISNULL(c.CDHotelCostDay, 0), ISNULL(c.CDHotelDay, 0),
        CASE WHEN c.CDComm BETWEEN 0 AND 100 THEN c.CDComm ELSE 0 END, ISNULL(c.CDSubContract, 0), ISNULL(c.CDOthers, 0), NULLIF(LTRIM(RTRIM(c.CDRemarks)), N''),
        ISNULL(c.PDCost, 0), CASE WHEN c.PDComm BETWEEN 0 AND 100 THEN c.PDComm ELSE 0 END, ISNULL(c.PDVat, 0), ISNULL(c.PDOhers, 0), NULLIF(LTRIM(RTRIM(c.PDRemarks)), N'')
    FROM #q q
    JOIN dbo.QuotationCost c ON LTRIM(RTRIM(c.QuotationNo)) = q.QNNo
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Qt_CostDetail d WHERE d.QNNo = q.QNNo);

    /* บันทึกติดตาม (QuotationRemark) -> Qt_FollowUpLog ช่องทาง OTHER ผล CALLAB : ไม่เพิ่มซ้ำ (QN + วันที่ + ข้อความ) */
    INSERT dbo.Qt_FollowUpLog (QNNo, ContactDate, Channel, ResultCode, Note, CreatedBy)
    SELECT q.QNNo, r.D, 'OTHER', 'CALLAB', r.Note, r.ByName
    FROM #q q
    CROSS APPLY (SELECT D = CAST(x.DateRemark AS DATE), Note = LEFT(LTRIM(RTRIM(CONVERT(NVARCHAR(MAX), x.NoteRemark))), 500),
                        ByName = LEFT(NULLIF(LTRIM(RTRIM(x.ByRemark)), N''), 100)
                 FROM dbo.QuotationRemark x WHERE LTRIM(RTRIM(x.QuotationNo)) = q.QNNo AND x.DateRemark IS NOT NULL) r
    WHERE NULLIF(r.Note, N'') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.Qt_FollowUpLog f WHERE f.QNNo = q.QNNo AND f.ResultCode = 'CALLAB' AND f.ContactDate = r.D AND f.Note = r.Note);
    COMMIT;

    /* สถานะหัวใบคำนวณจากบรรทัด (proc เดิมจาก Quotation_Calibration.sql) */
    DECLARE @qn NVARCHAR(30);
    DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT QNNo FROM #q;
    OPEN c; FETCH NEXT FROM c INTO @qn;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        EXEC dbo.sp_Qt_SyncHeaderStatus @QNNo = @qn, @UserName = N'CalLAB';
        FETCH NEXT FROM c INTO @qn;
    END;
    CLOSE c; DEALLOCATE c;

    /* RN ที่รับเข้าจาก QN -> JOB_RECEIVED (proc เดิมจาก Quotation_List.sql) */
    EXEC dbo.sp_Qt_SyncFromCalEvent;
END;
GO

/* ---------------------------------------------------------------------
   7) SYNC : Status Checking (แทนชื่อตารางสมมติใน sp_St_SyncFromSources เดิม)
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_St_SyncFromSources @SinceDays INT = 120
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @since DATE = DATEADD(DAY, -@SinceDays, CAST(GETDATE() AS DATE));

    MERGE dbo.St_ItemTrack AS t
    USING (SELECT * FROM dbo.v_CL_ItemStatus WHERE ReceiveDate >= @since AND ReceiveNo IS NOT NULL) AS s
    ON t.CalID = s.CalID AND t.ReceiveNo = s.ReceiveNo
    WHEN MATCHED THEN UPDATE SET
        CustomerID = s.CustomerID, CustomerName = s.CustomerName, CertName = s.CertName, Description = s.Description, Model = s.Model, Manufacturer = s.Manuf,
        SerialNo = s.SerialNo, AssetNo = s.AssetNo, ServiceType = s.ServiceType, ControlBy = s.ControlBy, CustomerReqNo = s.CustReqNo, QNNo = s.QNNo, UnitPrice = s.UnitPrice,
        ReceivedDate = s.ReceiveDate, WONo = s.WONo, WODate = s.WODate, CalDate = s.CalDate, CertNo = s.CertNo, CertDate = s.IssueDate, ReturnedDate = s.ReturnDate,
        InvoiceNo = s.InvoiceNo, InvoiceDate = s.InvoiceDate, TaxInvoiceNo = s.TaxInvoiceNo, TaxInvoiceDate = s.TaxInvoiceDate, UpdatedAt = SYSDATETIME(),
        HoldCode = CASE WHEN s.ReturnDate IS NOT NULL THEN NULL ELSE t.HoldCode END
    WHEN NOT MATCHED BY TARGET THEN INSERT
        (CalID, ReceiveNo, CustomerID, CustomerName, CertName, Description, Model, Manufacturer, SerialNo, AssetNo, ServiceType, ControlBy, CustomerReqNo, QNNo, UnitPrice,
         ReceivedDate, WONo, WODate, CalDate, CertNo, CertDate, ReturnedDate, InvoiceNo, InvoiceDate, TaxInvoiceNo, TaxInvoiceDate)
        VALUES (s.CalID, s.ReceiveNo, s.CustomerID, s.CustomerName, s.CertName, s.Description, s.Model, s.Manuf, s.SerialNo, s.AssetNo, s.ServiceType, s.ControlBy, s.CustReqNo, s.QNNo, s.UnitPrice,
         s.ReceiveDate, s.WONo, s.WODate, s.CalDate, s.CertNo, s.IssueDate, s.ReturnDate, s.InvoiceNo, s.InvoiceDate, s.TaxInvoiceNo, s.TaxInvoiceDate);
END;
GO

/* ---------------------------------------------------------------------
   8) Sales Dashboard : นับเฉพาะ Subject 4 ค่า (ไม่นับ Rental)
      สิทธิ์ยังใช้ Sys_UserRole (Sales Manager / GM / MD) ส่วนนี้เติมรายชื่อจาก Technical ให้
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_Qt_SalesQuotation
AS
SELECT l.* FROM dbo.v_Qt_QuotationList l
WHERE EXISTS (SELECT 1 FROM dbo.CL_SalesSubject s WHERE s.Subject = l.Subject);
GO

/* ---------------------------------------------------------------------
   9) รันทั้งหมด (ตั้ง SQL Agent Job ทุกคืน)
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_CL_SyncAll @SinceDays INT = 400
AS
BEGIN
    SET NOCOUNT ON;
    EXEC dbo.sp_Rc_SyncFromCalLAB;                       -- recall ต้องดูประวัติทั้งหมด
    /* ครั้งแรก (ยังไม่มี QN) ดึงตั้งแต่ 1 ม.ค. ปีก่อน : เป้ายอดขายปีนี้ = ยอดปีก่อน x อัตราเติบโต ต้องมีข้อมูลทั้งปีก่อน */
    DECLARE @qtDays INT = @SinceDays;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation)
        SET @qtDays = (SELECT MAX(d) FROM (VALUES (@SinceDays), (DATEDIFF(DAY, DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1), GETDATE()))) v(d));
    EXEC dbo.sp_Qt_SyncFromCalLAB @SinceDays = @qtDays;
    EXEC dbo.sp_St_SyncFromSources @SinceDays = @SinceDays;
END;
GO

/* ---------------------------------------------------------------------
   10) ตรวจข้อมูลก่อนใช้งานจริง (รันทีละชุดแล้วดูผล)
   --------------------------------------------------------------------- */
/*
-- รูปแบบวันที่ที่แปลงไม่ได้ (ควรเป็น 0 แถว)
SELECT TOP 50 OrderNo, ReceiveDate, NextDate FROM dbo.Instrument
WHERE (NULLIF(ReceiveDate,'') IS NOT NULL AND dbo.fn_CL_Date(ReceiveDate) IS NULL)
   OR (NULLIF(NextDate,'')    IS NOT NULL AND dbo.fn_CL_Date(NextDate)    IS NULL);

-- Cal. ID อยู่คอลัมน์ไหน (ควรเห็น PCAL... ในคอลัมน์ CalLab)
SELECT TOP 20 OrderNo, ReceiveNo, CalLab, AssetNo, SerialNo FROM dbo.Instrument ORDER BY OrderNo DESC;

-- ค่า Subject ทั้งหมด เทียบกับ 4 ค่าที่นับยอดขาย
SELECT q.Subject, n = COUNT(*), InSales = MAX(CASE WHEN s.Subject IS NULL THEN 0 ELSE 1 END)
FROM dbo.Quotation q LEFT JOIN dbo.CL_SalesSubject s ON s.Subject = q.Subject
GROUP BY q.Subject ORDER BY n DESC;

-- เลข IV / RV อยู่ที่ไหน (คาดว่า tblInvoice = RV และ RefNo = IV)
SELECT TOP 10 InvoiceNo, Date_out, RefNo, Subject, PayMoney FROM dbo.tblInvoice ORDER BY Date_out DESC;
SELECT TOP 10 IssueNo, IssueDate, Subject FROM dbo.tblDelivery ORDER BY IssueDate DESC;
SELECT TOP 10 OrderNo, CalLab, Invoice, InvoiceDate, IssueNo, IssueDate FROM dbo.Instrument WHERE NULLIF(Invoice,'') IS NOT NULL ORDER BY OrderNo DESC;

-- คำที่ใช้ในสถานะรายบรรทัด และค่า Instrument.Type
SELECT Status, n = COUNT(*) FROM dbo.QuotationItem GROUP BY Status ORDER BY n DESC;
SELECT Type,   n = COUNT(*) FROM dbo.Instrument    GROUP BY Type   ORDER BY n DESC;

SELECT @@VERSION;
*/
