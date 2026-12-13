/* =====================================================================
   Repair_Edit.sql : ปิดช่องแก้ / ยกเลิกงานซ่อมที่ทำให้ราคา สต็อก ต้นทุน และค่าบริการไม่ตรงกัน
   ลำดับติดตั้ง 40 (ต้องมี Quotation_Calibration, Repair_Workflow, Repair_Counter, Procurement_Rules, Quotation_Lock ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   หลักเดียวกับ Quotation_Lock / Crm_Edit / Account_Edit / Training_Edit : ค่าเดิมเก็บใน Qt_RepairEditHist (OldJson)

   1. ลบใบร่างงานซ่อม : ถ้ามีอะไหล่ที่ยังไม่ยกเลิก (สต็อกถูกตัด) หรืองานส่งผู้รับเหมาที่ยังไม่ยกเลิก ลบไม่ได้
   2. ผลตรวจเช็ค (sp_Qt_RepairAssess) แก้ราคาผ่านกติกาเดียวกับใบเสนอราคา (sp_Qt_AssertEdit DOC) : ส่งลูกค้าแล้วต้องออก Revision ก่อน
      ซ่อมฟรีในประกันตั้งราคาเป็น 0 เฉพาะใบที่ยังแก้ได้ ราคาเดิมเก็บประวัติ PRICE
   3. ค่าฝากเครื่อง : คิดเฉพาะเดือนที่ยังไม่เคยคิด (กดซ้ำไม่คิดซ้ำ) เป็นยอดเรียกเก็บลูกค้า (StorageCharge) ไม่ใช่ต้นทุน
      v_Qt_RepairJob : กำไรจริงรวมค่าฝาก
   4. (API) ช่างที่ไม่มีบทบาทอื่น บันทึกได้เฉพาะใบของตัวเองหรือใบที่ยังไม่มีช่าง และตั้งช่างเป็นตัวเองเท่านั้น
   5. ยกเลิกงานส่งผู้รับเหมา (สถานะ CANCEL) ใบสั่งร่างที่เปิดให้อัตโนมัติถูกยกเลิกด้วย ส่งผู้ขายแล้วต้องยกเลิกที่จัดซื้อก่อน
      ค่าซ่อมผู้รับเหมาแก้ไม่ได้หลังวางบิล และเก็บค่าเดิม · งานที่ยกเลิกไม่นับต้นทุน / งานเปิด / สถิติผู้ขาย
   6. ประวัติข้อมูลรับเครื่อง (INTAKE) ข้อมูลเครื่อง (DEVICE) ชั่วโมงช่าง (HOURS) รูป / ลายเซ็น (PHOTO / SIGN)
      รูปใหม่ไม่ทับไฟล์เดิม · แนบรูปได้เมื่อรับเครื่องแล้ว
   8. ตั้งค่างานซ่อม (เกณฑ์วัน ค่าแรงต่อชั่วโมง ค่าฝากต่อ 30 วัน) ผ่าน sp_Qt_SaveRepairSetting เก็บค่าเดิม
   9. ค่าฝากรอเรียกเก็บ : ใบแจ้งหนี้ยังออกที่โปรแกรมเดิม ระบบจึงเพิ่มบรรทัดเองไม่ได้ ใช้ v_Qt_StorageToBill (หน้า finance/storagebill.html
      + แจ้งเตือน STORAGE_BILL ให้บัญชี) แล้วบัญชีบันทึกเลขใบแจ้งหนี้ที่เรียกเก็บด้วย sp_Qt_MarkStorageBilled
      บันทึกแล้วคิดค่าฝากเพิ่มไม่ได้ (ต้องล้างเลขก่อน ผู้จัดการ + เหตุผล)

   THROW 51600–51618
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'dbo.Qt_RepairEditHist') IS NULL
CREATE TABLE dbo.Qt_RepairEditHist (
    HistId    INT IDENTITY(1,1) CONSTRAINT PK_Qt_RepairEditHist PRIMARY KEY,
    QNNo      NVARCHAR(30) NULL,
    Tbl       VARCHAR(10) NOT NULL,       -- JOB / SEND / SETTING
    RowId     NVARCHAR(30) NOT NULL,
    Action    VARCHAR(10) NOT NULL,       -- DEVICE INTAKE HOURS PHOTO SIGN PRICE STORAGE COST CANCEL EDIT
    OldJson   NVARCHAR(MAX) NULL,
    Reason    NVARCHAR(400) NULL,
    ChangedBy NVARCHAR(100) NULL,
    ChangedAt DATETIME2(0) NOT NULL CONSTRAINT DF_Qt_RepairEditHist_At DEFAULT SYSDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_RepairEditHist_QN' AND object_id = OBJECT_ID('dbo.Qt_RepairEditHist'))
    CREATE INDEX IX_Qt_RepairEditHist_QN ON dbo.Qt_RepairEditHist (QNNo, HistId);
GO

IF COL_LENGTH('dbo.Qt_RepairStage', 'StorageMonths') IS NULL
    ALTER TABLE dbo.Qt_RepairStage ADD StorageMonths INT NOT NULL CONSTRAINT DF_Qt_RepairStage_StorageMonths DEFAULT 0;
IF COL_LENGTH('dbo.Qt_RepairStage', 'StorageCharge') IS NULL
    ALTER TABLE dbo.Qt_RepairStage ADD StorageCharge DECIMAL(18,2) NOT NULL CONSTRAINT DF_Qt_RepairStage_StorageCharge DEFAULT 0;
/* ค่าฝากเรียกเก็บแล้วในใบแจ้งหนี้เลขใด (ใบแจ้งหนี้ออกที่โปรแกรมเดิม) */
IF COL_LENGTH('dbo.Qt_RepairStage', 'StorageBilledInv') IS NULL
    ALTER TABLE dbo.Qt_RepairStage ADD StorageBilledInv NVARCHAR(30) NULL, StorageBilledAt DATETIME2(0) NULL, StorageBilledBy NVARCHAR(100) NULL;
GO

/* สถานะงานผู้รับเหมาเพิ่ม CANCEL (ข้อจำกัดเดิมไม่มีชื่อ) */
DECLARE @ck SYSNAME, @sql NVARCHAR(400);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR
    SELECT name FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID('dbo.Qt_RepairSend') AND definition LIKE '%BACK%' AND definition NOT LIKE '%CANCEL%';
OPEN c; FETCH NEXT FROM c INTO @ck;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = N'ALTER TABLE dbo.Qt_RepairSend DROP CONSTRAINT ' + QUOTENAME(@ck);
    EXEC sys.sp_executesql @sql;
    FETCH NEXT FROM c INTO @ck;
END
CLOSE c; DEALLOCATE c;
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID('dbo.Qt_RepairSend') AND definition LIKE '%CANCEL%')
    ALTER TABLE dbo.Qt_RepairSend ADD CONSTRAINT CK_Qt_RepairSend_Status CHECK (Status IN ('WAIT','SENT','REPAIR','READY','BACK','CANCEL'));
GO

/* ---------------------------------------------------------------------
   v_Qt_RepairJob : งานส่งผู้รับเหมาที่ยกเลิกไม่นับ · ค่าฝากเครื่องเป็นรายได้ (กำไรจริง = ราคา + ค่าฝาก − ต้นทุน)
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_Qt_RepairJob
AS
SELECT q.QNNo, q.CustomerID, q.CustomerName, q.QStatus, q.Subject, q.QuoPrice, q.ControlBy, q.ReferSaleName,
       q.DueDate, q.PONo, q.InvoiceNo, q.InquiryDate,
       RecStage = g.Stage,
       Stage = s.Stage,
       IsOpen = CASE WHEN s.Stage IN ('BACK','BILL','CANCEL') THEN 0 ELSE 1 END,
       Approved = CASE WHEN q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END,
       g.Note, g.Tech, g.UpdatedBy, g.UpdatedAt, g.StageSince, g.ReceivedDate, g.BackDate,
       g.SerialNo, g.CalID, g.Model, g.ReturnDue,
       g.Symptom, g.Accessories, g.ConditionNote, g.PhotoNote, g.PhotoFile, g.SenderName, g.SignFile,
       g.FoundNote, g.LaborHours, g.WarrantyMode, g.WarrantyReason, g.QuoteKind, g.CalQuote,
       StorageMonths = ISNULL(g.StorageMonths, 0), StorageCharge = ISNULL(g.StorageCharge, 0),
       StageDays = CASE WHEN g.StageSince IS NULL OR s.Stage IN ('BILL','CANCEL') THEN NULL
                        ELSE DATEDIFF(DAY, CAST(g.StageSince AS DATE), CAST(GETDATE() AS DATE)) END,
       StageLimit = lim.Days,
       IsLate = CASE WHEN g.StageSince IS NOT NULL AND lim.Days IS NOT NULL
                      AND DATEDIFF(DAY, CAST(g.StageSince AS DATE), CAST(GETDATE() AS DATE)) > lim.Days THEN 1 ELSE 0 END,
       ReturnLate = CASE WHEN g.ReturnDue < CAST(GETDATE() AS DATE) AND s.Stage NOT IN ('BACK','BILL','CANCEL') THEN 1 ELSE 0 END,
       TatDays = CASE WHEN g.ReceivedDate IS NULL THEN NULL ELSE DATEDIFF(DAY, g.ReceivedDate, ISNULL(g.BackDate, CAST(GETDATE() AS DATE))) END,
       SendCost = ISNULL(sc.Cost, 0), PartCost = ISNULL(pc.Cost, 0),
       LaborCost = ROUND(ISNULL(g.LaborHours, 0) * ISNULL(st.LaborRate, 0), 2),
       ActualCost = ISNULL(sc.Cost, 0) + ISNULL(pc.Cost, 0) + ROUND(ISNULL(g.LaborHours, 0) * ISNULL(st.LaborRate, 0), 2),
       HasActual = CASE WHEN sc.N > 0 OR pc.N > 0 OR ISNULL(g.LaborHours, 0) > 0 THEN 1 ELSE 0 END,
       ActualGP = ISNULL(q.QuoPrice, 0) + ISNULL(g.StorageCharge, 0) - ISNULL(sc.Cost, 0) - ISNULL(pc.Cost, 0)
                  - ROUND(ISNULL(g.LaborHours, 0) * ISNULL(st.LaborRate, 0), 2),
       OnSiteDate = c.OnSiteDate, OnSiteArea = c.OnSiteArea,
       RepeatOf = rp.QNNo, RepeatBack = rp.BackDate,
       OpenSend = CASE WHEN os.N > 0 THEN 1 ELSE 0 END
FROM dbo.Qt_Quotation q
LEFT JOIN dbo.Qt_RepairStage g ON g.QNNo = q.QNNo
LEFT JOIN dbo.Qt_CostDetail c ON c.QNNo = q.QNNo
CROSS JOIN dbo.Qt_RepairSetting st
CROSS APPLY (SELECT Stage = CASE
    WHEN g.Stage = 'BACK' AND (q.QStatus = 'INVOICED' OR NULLIF(LTRIM(RTRIM(q.InvoiceNo)), N'') IS NOT NULL) THEN 'BILL'
    WHEN g.Stage IS NOT NULL THEN g.Stage
    WHEN q.QStatus IN ('LOST','CANCELLED') THEN 'CANCEL'
    WHEN q.QStatus = 'INVOICED' THEN 'BILL'
    ELSE 'NONE' END) s
OUTER APPLY (SELECT Days = CASE s.Stage WHEN 'RECV' THEN st.RecvDays WHEN 'CHECK' THEN st.CheckDays WHEN 'QUOTE' THEN st.QuoteDays
    WHEN 'FIX' THEN st.FixDays WHEN 'PART' THEN st.PartDays WHEN 'DONE' THEN st.DoneDays
    WHEN 'BACK' THEN CASE WHEN q.QStatus = 'INVOICED' OR NULLIF(LTRIM(RTRIM(q.InvoiceNo)), N'') IS NOT NULL THEN NULL ELSE st.BillDays END END) lim
OUTER APPLY (SELECT Cost = SUM(ISNULL(x.Cost, 0)), N = COUNT(x.Cost) FROM dbo.Qt_RepairSend x WHERE x.QNNo = q.QNNo AND x.Status <> 'CANCEL') sc
OUTER APPLY (SELECT Cost = SUM(x.Qty * x.UnitCost), N = COUNT(*) FROM dbo.Qt_RepairPart x WHERE x.QNNo = q.QNNo AND x.VoidAt IS NULL) pc
OUTER APPLY (SELECT N = COUNT(*) FROM dbo.Qt_RepairSend x WHERE x.QNNo = q.QNNo AND x.Status NOT IN ('BACK','CANCEL')) os
OUTER APPLY (
    SELECT TOP (1) p.QNNo, p2.BackDate
    FROM dbo.Qt_RepairStage p2
    JOIN dbo.Qt_Quotation p ON p.QNNo = p2.QNNo
    WHERE p2.QNNo <> q.QNNo AND p.CustomerID = q.CustomerID AND p2.BackDate IS NOT NULL
      AND ((NULLIF(g.SerialNo, N'') IS NOT NULL AND p2.SerialNo = g.SerialNo) OR (NULLIF(g.CalID, N'') IS NOT NULL AND p2.CalID = g.CalID))
      AND p2.BackDate <= ISNULL(g.ReceivedDate, CAST(GETDATE() AS DATE))
      AND p2.BackDate >= DATEADD(DAY, -st.WarrantyDays, ISNULL(g.ReceivedDate, CAST(GETDATE() AS DATE)))
    ORDER BY p2.BackDate DESC) rp
WHERE q.QuotationType = N'Repair';
GO

/* ---------------------------------------------------------------------
   v_Pd_SupplierScore (Procurement_Rules) : งานซ่อมที่ยกเลิกไม่นับในสถิติผู้รับเหมา
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_Pd_SupplierScore AS
WITH po AS (
  SELECT h.SupplierCode,
         Done = SUM(CASE WHEN h.Status IN ('RECEIVED','CLOSED') THEN 1 ELSE 0 END),
         OnTime = SUM(CASE WHEN h.Status IN ('RECEIVED','CLOSED') AND h.ETA IS NOT NULL AND p.LastReceipt <= h.ETA THEN 1 ELSE 0 END),
         LeadSum = SUM(CASE WHEN h.Status IN ('RECEIVED','CLOSED') THEN DATEDIFF(DAY, ISNULL(h.SentDate, h.PODate), p.LastReceipt) END),
         OpenPO = SUM(CASE WHEN h.Status IN ('SENT','PARTIAL') THEN 1 ELSE 0 END),
         LatePO = SUM(p.IsLate),
         Spend = SUM(CASE WHEN h.Status IN ('PARTIAL','RECEIVED','CLOSED') OR (h.Status = 'CANCEL' AND p.Receipts > 0) THEN p.Landed ELSE 0 END),
         LastPO = MAX(h.PODate)
  FROM dbo.Pd_PurchaseOrder h JOIN dbo.v_Pd_POStatus p ON p.VendorPONo = h.VendorPONo
  WHERE h.Status <> 'CANCEL' OR p.Receipts > 0
  GROUP BY h.SupplierCode),
pv AS (
  SELECT h.SupplierCode, OrderAmt = SUM(rl.Qty * rl.OrderCost), PaidAmt = SUM(rl.Qty * rl.Cost)
  FROM dbo.Pd_PoReceiptLine rl
  JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = rl.ReceiptId
  JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
  WHERE rl.OrderCost IS NOT NULL AND r.Status = 'OK'
  GROUP BY h.SupplierCode),
rp AS (
  SELECT s.SupplierCode, Sends = COUNT(*),
         Back = SUM(CASE WHEN s.ReceivedDate IS NOT NULL THEN 1 ELSE 0 END),
         DaysSum = SUM(CASE WHEN s.ReceivedDate IS NOT NULL THEN DATEDIFF(DAY, s.SentDate, s.ReceivedDate) END),
         OnTime = SUM(CASE WHEN s.ReceivedDate IS NOT NULL AND DATEDIFF(DAY, s.SentDate, s.ReceivedDate) <= sp.LeadDays THEN 1 ELSE 0 END),
         OpenLate = SUM(CASE WHEN s.ReceivedDate IS NULL AND DATEADD(DAY, sp.LeadDays, s.SentDate) < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END),
         Cost = SUM(ISNULL(s.Cost, 0))
  FROM dbo.Qt_RepairSend s JOIN dbo.Pd_Supplier sp ON sp.SupplierCode = s.SupplierCode
  WHERE s.SentDate IS NOT NULL AND s.Status <> 'CANCEL'
  GROUP BY s.SupplierCode)
SELECT s.SupplierCode, s.SupplierName, s.LeadDays, s.PaymentDays, s.Active,
       PODone = ISNULL(po.Done, 0), POOnTime = ISNULL(po.OnTime, 0),
       OnTimePct = CAST(CASE WHEN po.Done > 0 THEN 100.0 * po.OnTime / po.Done END AS DECIMAL(5,1)),
       AvgLead = CAST(CASE WHEN po.Done > 0 THEN 1.0 * po.LeadSum / po.Done END AS DECIMAL(6,1)),
       OpenPO = ISNULL(po.OpenPO, 0), LatePO = ISNULL(po.LatePO, 0), Spend = ISNULL(po.Spend, 0), po.LastPO,
       PriceVarPct = CAST(CASE WHEN pv.OrderAmt > 0 THEN 100.0 * (pv.PaidAmt - pv.OrderAmt) / pv.OrderAmt END AS DECIMAL(7,2)),
       RepairSends = ISNULL(rp.Sends, 0), RepairBack = ISNULL(rp.Back, 0),
       RepairAvgDays = CAST(CASE WHEN rp.Back > 0 THEN 1.0 * rp.DaysSum / rp.Back END AS DECIMAL(6,1)),
       RepairOnTimePct = CAST(CASE WHEN rp.Back > 0 THEN 100.0 * rp.OnTime / rp.Back END AS DECIMAL(5,1)),
       RepairOpenLate = ISNULL(rp.OpenLate, 0), RepairCost = ISNULL(rp.Cost, 0)
FROM dbo.Pd_Supplier s
LEFT JOIN po ON po.SupplierCode = s.SupplierCode
LEFT JOIN pv ON pv.SupplierCode = s.SupplierCode
LEFT JOIN rp ON rp.SupplierCode = s.SupplierCode;
GO

/* ---------------------------------------------------------------------
   1) ลบใบร่าง : งานซ่อมที่มีอะไหล่ (ตัดสต็อกแล้ว) หรืองานผู้รับเหมาที่ยังไม่ยกเลิก ลบไม่ได้
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_DeleteDraft @QNNo NVARCHAR(30), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @st VARCHAR(12), @sub DATE, @by NVARCHAR(100);
    SELECT @st = QStatus, @sub = SubmitDate, @by = CreatedBy FROM dbo.Qt_Quotation WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo;
    IF @st IS NULL THROW 50020, N'ไม่พบใบเสนอราคา', 1;
    IF @st <> 'DRAFT' OR @sub IS NOT NULL OR @by = N'CalLAB'
        THROW 50310, N'ลบได้เฉพาะใบร่างที่ยังไม่ส่งลูกค้าและสร้างในระบบใหม่ ใบอื่นให้เปลี่ยนสถานะเป็น "ยกเลิก" แทน', 1;
    IF EXISTS (SELECT 1 FROM dbo.Qt_RepairPart WHERE QNNo = @QNNo AND VoidAt IS NULL)
        THROW 51601, N'ใบซ่อมนี้มีอะไหล่ / ค่าใช้จ่ายที่บันทึกแล้ว ยกเลิกรายการ (คืนสต็อก) ก่อน หรือเปลี่ยนสถานะใบเป็น "ยกเลิก" แทน', 1;
    IF EXISTS (SELECT 1 FROM dbo.Qt_RepairSend WHERE QNNo = @QNNo AND Status <> 'CANCEL')
        THROW 51601, N'ใบซ่อมนี้มีงานส่งผู้รับเหมา ยกเลิกงานส่งก่อน หรือเปลี่ยนสถานะใบเป็น "ยกเลิก" แทน', 1;

    UPDATE dbo.Rc_RecallTask SET NewQNNo = NULL, UpdatedAt = SYSDATETIME() WHERE NewQNNo = @QNNo;
    DELETE dbo.Qt_FollowUpLog       WHERE QNNo = @QNNo;
    DELETE dbo.Qt_QuotationRevision WHERE QNNo = @QNNo;
    DELETE dbo.Qt_CostDetail        WHERE QNNo = @QNNo;
    DELETE dbo.Qt_QuotationItem     WHERE QNNo = @QNNo;
    DELETE dbo.Qt_QuotationRN       WHERE QNNo = @QNNo;
    DELETE dbo.Qt_StatusHist        WHERE QNNo = @QNNo;
    IF OBJECT_ID('dbo.Kpi_QuotationBizSplit') IS NOT NULL
        EXEC sys.sp_executesql N'DELETE dbo.Kpi_QuotationBizSplit WHERE QNNo = @no', N'@no NVARCHAR(30)', @no = @QNNo;
    IF OBJECT_ID('dbo.Qt_ContractReview') IS NOT NULL
        EXEC sys.sp_executesql N'DELETE dbo.Qt_ContractReview WHERE QNNo = @no', N'@no NVARCHAR(30)', @no = @QNNo;
    DELETE dbo.Qt_RepairEditHist WHERE QNNo = @QNNo;
    DELETE dbo.Qt_RepairStageLog WHERE QNNo = @QNNo;
    DELETE dbo.Qt_RepairSend     WHERE QNNo = @QNNo;
    DELETE dbo.Qt_RepairStage    WHERE QNNo = @QNNo;
    DELETE dbo.Qt_Quotation WHERE QNNo = @QNNo;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   ขั้นงาน : ของเดิม (Repair_Counter) + งานผู้รับเหมาที่ยกเลิกไม่นับว่าค้าง
   ซ่อมฟรีตั้งราคา 0 เฉพาะใบที่ยังแก้ได้ (fn_Qt_EditLock) · เก็บค่าเดิมข้อมูลเครื่อง / รับเครื่อง / ราคา
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SetRepairStage
    @QNNo NVARCHAR(30), @Stage VARCHAR(10), @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL,
    @Tech NVARCHAR(100) = NULL, @SetTech BIT = 0,
    @SerialNo NVARCHAR(60) = NULL, @CalID NVARCHAR(30) = NULL, @Model NVARCHAR(120) = NULL, @ReturnDue DATE = NULL, @SetDevice BIT = 0,
    @ReceivedDate DATE = NULL,
    @Symptom NVARCHAR(400) = NULL, @Accessories NVARCHAR(400) = NULL, @ConditionNote NVARCHAR(200) = NULL,
    @PhotoNote NVARCHAR(400) = NULL, @SenderName NVARCHAR(100) = NULL, @SetIntake BIT = 0,
    @WarrantyMode CHAR(1) = NULL, @WarrantyReason NVARCHAR(200) = NULL, @SetWarranty BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Stage NOT IN ('RECV','CHECK','QUOTE','FIX','PART','DONE','BACK','BILL') THROW 50420, N'สถานะงานซ่อมไม่ถูกต้อง', 1;
    DECLARE @qs VARCHAR(12), @inq DATE, @cid NVARCHAR(20), @inv NVARCHAR(30), @sale NVARCHAR(100);
    SELECT @qs = QStatus, @inq = InquiryDate, @cid = CustomerID, @inv = NULLIF(LTRIM(RTRIM(InvoiceNo)), N''), @sale = ControlBy
    FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND QuotationType = N'Repair';
    IF @qs IS NULL THROW 50421, N'ตั้งสถานะซ่อมได้เฉพาะใบเสนอราคาชนิด Repair', 1;
    SET @Note = NULLIF(LTRIM(RTRIM(@Note)), N'');
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    IF @ReceivedDate > @today THROW 50585, N'วันรับเครื่องเป็นวันในอนาคตไม่ได้', 1;
    IF @ReceivedDate IS NOT NULL AND @ReceivedDate < @inq THROW 50585, N'วันรับเครื่องต้องไม่ก่อนวันรับเรื่อง', 1;

    BEGIN TRAN;
    DECLARE @cur VARCHAR(10), @curTech NVARCHAR(100), @curSn NVARCHAR(60), @curCal NVARCHAR(30), @curMode CHAR(1), @curSym NVARCHAR(400), @curSender NVARCHAR(100), @curRecv DATE;
    SELECT @cur = Stage, @curTech = Tech, @curSn = SerialNo, @curCal = CalID, @curMode = WarrantyMode,
           @curSym = Symptom, @curSender = SenderName, @curRecv = ReceivedDate
    FROM dbo.Qt_RepairStage WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo;
    DECLARE @oldDev NVARCHAR(MAX) = (SELECT SerialNo, CalID, Model, ReturnDue FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo
                                     FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES);
    DECLARE @oldIn NVARCHAR(MAX) = (SELECT ReceivedDate, Symptom, Accessories, ConditionNote, PhotoNote, SenderName FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo
                                    FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES);
    DECLARE @useTech NVARCHAR(100) = CASE WHEN @SetTech = 1 THEN NULLIF(LTRIM(RTRIM(@Tech)), N'') ELSE @curTech END;
    DECLARE @sn NVARCHAR(60) = CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@SerialNo)), N'') ELSE @curSn END;
    DECLARE @cal NVARCHAR(30) = CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@CalID)), N'') ELSE @curCal END;
    DECLARE @sym NVARCHAR(400) = CASE WHEN @SetIntake = 1 THEN NULLIF(LTRIM(RTRIM(@Symptom)), N'') ELSE @curSym END;
    DECLARE @sender NVARCHAR(100) = CASE WHEN @SetIntake = 1 THEN NULLIF(LTRIM(RTRIM(@SenderName)), N'') ELSE @curSender END;
    DECLARE @mode CHAR(1) = CASE WHEN @SetWarranty = 1 THEN NULLIF(UPPER(LTRIM(RTRIM(@WarrantyMode))), '') ELSE @curMode END;
    IF @SetWarranty = 1 AND @mode IS NOT NULL AND @mode NOT IN ('F','C') THROW 50586, N'เลือกได้เฉพาะซ่อมฟรีในประกันหรือคิดเงิน', 1;
    IF @mode = 'C' AND NULLIF(LTRIM(RTRIM(ISNULL(@WarrantyReason, ''))), N'') IS NULL AND @SetWarranty = 1
        THROW 50587, N'คิดเงินซ่อมซ้ำต้องใส่เหตุผล', 1;

    IF @qs IN ('LOST','CANCELLED') AND @Stage <> 'BACK'
        THROW 50428, N'ใบนี้แพ้งานหรือยกเลิกแล้ว บันทึกได้เฉพาะ "ส่งคืน" (คืนเครื่องให้ลูกค้า)', 1;
    IF @Stage IN ('FIX','PART','DONE','BILL') AND @qs NOT IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')
        THROW 50429, N'ลูกค้ายังไม่อนุมัติราคา (ยังไม่ได้ PO / รับงาน) เริ่มซ่อมไม่ได้ ใช้ขั้น "รอลูกค้าอนุมัติ" ก่อน', 1;
    IF dbo.fn_Qt_RepairOrd(@Stage) < dbo.fn_Qt_RepairOrd(@cur) AND @Note IS NULL
        THROW 50430, N'ถอยสถานะงานต้องใส่เหตุผลในหมายเหตุ', 1;
    IF @qs NOT IN ('LOST','CANCELLED') AND dbo.fn_Qt_RepairOrd(@Stage) > ISNULL(dbo.fn_Qt_RepairOrd(@cur), 0) + 1
        THROW 50582, N'ข้ามขั้นไม่ได้ เดินทีละขั้น และส่งคืนลูกค้าได้หลังซ่อมเสร็จเท่านั้น', 1;
    IF @Stage IN ('DONE','BACK') AND EXISTS (SELECT 1 FROM dbo.Qt_RepairSend WHERE QNNo = @QNNo AND Status NOT IN ('BACK','CANCEL'))
        THROW 50583, N'ยังมีเครื่องอยู่ที่ผู้รับเหมา รับคืนก่อนส่งคืนลูกค้าหรือปิดงานซ่อม', 1;
    IF @Stage = 'BILL' AND @qs <> 'INVOICED'
       AND NOT (@inv IS NOT NULL AND (
            EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = @inv AND t.CustomerID = @cid)
         OR EXISTS (SELECT 1 FROM dbo.Pd_SaleLine s WHERE s.InvoiceNo = @inv AND s.CustomerId = @cid)))
        THROW 50584, N'วางบิลได้เมื่อออก Invoice แล้ว หรือมีเลข Invoice ของลูกค้านี้', 1;
    IF @Stage IN ('RECV','CHECK','QUOTE','FIX','PART','DONE') AND @useTech IS NULL
        THROW 50431, N'กรุณาใส่ชื่อช่างที่รับผิดชอบ', 1;
    IF @useTech IS NOT NULL AND EXISTS (
            SELECT 1 FROM dbo.Sys_UserRole ur JOIN dbo.Sys_User u ON u.LoginName = ur.LoginName
            WHERE ur.RoleCode = 'TECH' AND ur.IsActive = 1 AND u.IsActive = 1)
       AND NOT EXISTS (
            SELECT 1 FROM dbo.Sys_UserRole ur JOIN dbo.Sys_User u ON u.LoginName = ur.LoginName
            WHERE ur.RoleCode = 'TECH' AND ur.IsActive = 1 AND u.IsActive = 1 AND u.DisplayName = @useTech)
        THROW 50595, N'ชื่อช่างต้องเป็นผู้ใช้ที่มีบทบาทช่างซ่อม', 1;
    IF @SetDevice = 1 AND @ReturnDue IS NOT NULL AND @ReturnDue < @inq
        THROW 50432, N'วันนัดส่งคืนต้องไม่ก่อนวันรับเรื่อง', 1;
    IF @Stage IN ('RECV','CHECK','QUOTE','FIX','PART','DONE') AND @qs NOT IN ('LOST','CANCELLED') AND @sn IS NULL AND @cal IS NULL
        THROW 50581, N'ต้องมี S/N หรือ Cal. ID อย่างน้อยหนึ่งช่อง', 1;
    IF @Stage = 'RECV' AND @qs NOT IN ('LOST','CANCELLED') AND (@sym IS NULL OR @sender IS NULL)
        THROW 50580, N'รับเครื่องต้องบันทึกอาการที่ลูกค้าแจ้งและชื่อผู้ส่งเครื่อง', 1;

    DECLARE @recv DATE = COALESCE(@ReceivedDate, @curRecv, CASE WHEN dbo.fn_Qt_RepairOrd(@Stage) BETWEEN 1 AND 5 THEN @today END);
    IF @Stage IN ('QUOTE','FIX','PART','DONE') AND @mode IS NULL AND EXISTS (
        SELECT 1 FROM dbo.Qt_RepairStage p2
        JOIN dbo.Qt_Quotation p ON p.QNNo = p2.QNNo
        CROSS JOIN dbo.Qt_RepairSetting st
        WHERE p2.QNNo <> @QNNo AND p.CustomerID = @cid AND p2.BackDate IS NOT NULL
          AND ((@sn IS NOT NULL AND p2.SerialNo = @sn) OR (@cal IS NOT NULL AND p2.CalID = @cal))
          AND p2.BackDate <= ISNULL(@recv, @today)
          AND p2.BackDate >= DATEADD(DAY, -st.WarrantyDays, ISNULL(@recv, @today)))
        THROW 50586, N'เครื่องนี้ซ่อมซ้ำในประกัน ต้องเลือกซ่อมฟรีหรือคิดเงินพร้อมเหตุผลก่อนส่งราคา', 1;

    DECLARE @ord INT = dbo.fn_Qt_RepairOrd(@Stage);
    DECLARE @reason NVARCHAR(200) = NULLIF(LTRIM(RTRIM(@WarrantyReason)), N'');
    MERGE dbo.Qt_RepairStage AS t
    USING (SELECT QNNo = @QNNo) AS s ON t.QNNo = s.QNNo
    WHEN MATCHED THEN UPDATE SET
        Stage = @Stage, Note = @Note, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME(), Tech = @useTech,
        StageSince = CASE WHEN t.Stage = @Stage AND t.StageSince IS NOT NULL THEN t.StageSince ELSE SYSDATETIME() END,
        ReceivedDate = CASE WHEN @ord BETWEEN 1 AND 5 THEN ISNULL(@recv, t.ReceivedDate) ELSE t.ReceivedDate END,
        BackDate = CASE WHEN @ord >= 6 THEN ISNULL(t.BackDate, @today) ELSE NULL END,
        SerialNo = CASE WHEN @SetDevice = 1 THEN @sn ELSE t.SerialNo END,
        CalID = CASE WHEN @SetDevice = 1 THEN @cal ELSE t.CalID END,
        Model = CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@Model)), N'') ELSE t.Model END,
        ReturnDue = CASE WHEN @SetDevice = 1 THEN @ReturnDue ELSE t.ReturnDue END,
        Symptom = CASE WHEN @SetIntake = 1 THEN @sym ELSE t.Symptom END,
        Accessories = CASE WHEN @SetIntake = 1 THEN NULLIF(LTRIM(RTRIM(@Accessories)), N'') ELSE t.Accessories END,
        ConditionNote = CASE WHEN @SetIntake = 1 THEN NULLIF(LTRIM(RTRIM(@ConditionNote)), N'') ELSE t.ConditionNote END,
        PhotoNote = CASE WHEN @SetIntake = 1 THEN NULLIF(LTRIM(RTRIM(@PhotoNote)), N'') ELSE t.PhotoNote END,
        SenderName = CASE WHEN @SetIntake = 1 THEN @sender ELSE t.SenderName END,
        WarrantyMode = CASE WHEN @SetWarranty = 1 THEN @mode ELSE t.WarrantyMode END,
        WarrantyReason = CASE WHEN @SetWarranty = 1 THEN @reason ELSE t.WarrantyReason END
    WHEN NOT MATCHED THEN INSERT (QNNo, Stage, Note, Tech, UpdatedBy, StageSince, ReceivedDate, BackDate, SerialNo, CalID, Model, ReturnDue,
        Symptom, Accessories, ConditionNote, PhotoNote, SenderName, WarrantyMode, WarrantyReason)
        VALUES (@QNNo, @Stage, @Note, @useTech, @UserName, SYSDATETIME(),
                CASE WHEN @ord BETWEEN 1 AND 5 THEN @recv END, CASE WHEN @ord >= 6 THEN @today END,
                CASE WHEN @SetDevice = 1 THEN @sn END, CASE WHEN @SetDevice = 1 THEN @cal END,
                CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@Model)), N'') END,
                CASE WHEN @SetDevice = 1 THEN @ReturnDue END,
                CASE WHEN @SetIntake = 1 THEN @sym END,
                CASE WHEN @SetIntake = 1 THEN NULLIF(LTRIM(RTRIM(@Accessories)), N'') END,
                CASE WHEN @SetIntake = 1 THEN NULLIF(LTRIM(RTRIM(@ConditionNote)), N'') END,
                CASE WHEN @SetIntake = 1 THEN NULLIF(LTRIM(RTRIM(@PhotoNote)), N'') END,
                CASE WHEN @SetIntake = 1 THEN @sender END,
                CASE WHEN @SetWarranty = 1 THEN @mode END,
                CASE WHEN @SetWarranty = 1 THEN @reason END);
    INSERT dbo.Qt_RepairStageLog (QNNo, Stage, Note, Tech, UpdatedBy) VALUES (@QNNo, @Stage, @Note, @useTech, @UserName);

    /* ค่าเดิมข้อมูลเครื่อง / รับเครื่อง (เฉพาะใบที่เคยบันทึกแล้วและค่าเปลี่ยน) */
    IF @cur IS NOT NULL
    BEGIN
        DECLARE @newDev NVARCHAR(MAX) = (SELECT SerialNo, CalID, Model, ReturnDue FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo
                                         FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES);
        DECLARE @newIn NVARCHAR(MAX) = (SELECT ReceivedDate, Symptom, Accessories, ConditionNote, PhotoNote, SenderName FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo
                                        FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES);
        IF ISNULL(@oldDev, N'') <> ISNULL(@newDev, N'')
            INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
            VALUES (@QNNo, 'JOB', @QNNo, 'DEVICE', @oldDev, @Note, @UserName);
        IF ISNULL(@oldIn, N'') <> ISNULL(@newIn, N'')
            INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
            VALUES (@QNNo, 'JOB', @QNNo, 'INTAKE', @oldIn, @Note, @UserName);
    END

    IF @Stage IN ('QUOTE','DONE') AND ISNULL(@cur, '') <> @Stage AND OBJECT_ID('dbo.Crm_Activity') IS NOT NULL AND @cid IS NOT NULL
        INSERT dbo.Crm_Activity (CustomerNo, Kind, ActDate, Subject, Detail, NextDate, NextAction, SaleName, CreatedBy)
        VALUES (@cid, 'NOTE', @today,
                CASE WHEN @Stage = 'QUOTE' THEN N'ซ่อมรออนุมัติราคา ' ELSE N'ซ่อมเสร็จรอส่งคืน ' END + @QNNo,
                LEFT(ISNULL(@Note, N''), 2000), @today,
                CASE WHEN @Stage = 'QUOTE' THEN N'โทรแจ้งราคาซ่อม' ELSE N'โทรแจ้งซ่อมเสร็จให้มารับเครื่อง' END,
                @sale, ISNULL(@UserName, N'ระบบ'));

    /* ซ่อมฟรี : ราคา 0 เฉพาะใบที่ยังแก้ได้ (ร่าง หรือรอ PO ที่ออก Revision ใหม่แล้ว) ใบที่ส่งแล้วต้องออก Revision เอง */
    IF @mode = 'F' AND dbo.fn_Qt_EditLock(@QNNo) IS NULL
       AND EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND ISNULL(QuoPrice, 0) <> 0)
    BEGIN
        INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT @QNNo, 'JOB', @QNNo, 'PRICE', (SELECT QuoPrice, Subject FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
               N'ซ่อมฟรีในประกัน', @UserName
        FROM dbo.Qt_Quotation WHERE QNNo = @QNNo;
        UPDATE dbo.Qt_Quotation SET QuoPrice = 0, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE QNNo = @QNNo;
    END
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   5) ส่งผู้รับเหมา : งานที่ยกเลิกแล้วไม่นับว่าค้าง
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveRepairSend
    @QNNo NVARCHAR(30), @SupplierCode VARCHAR(10), @SentDate DATE = NULL, @Note NVARCHAR(400) = NULL,
    @UserName NVARCHAR(100) = NULL, @SendId INT = NULL OUTPUT, @Cost DECIMAL(18,2) = NULL, @PoNo VARCHAR(20) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND QuotationType = N'Repair')
        THROW 50422, N'ส่งผู้รับเหมาได้เฉพาะใบซ่อม', 1;
    DECLARE @sup NVARCHAR(200) = (SELECT SupplierName FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode AND Active = 1);
    IF @sup IS NULL THROW 50423, N'ไม่พบผู้ขาย', 1;
    IF @Cost < 0 THROW 50434, N'ค่าซ่อมติดลบไม่ได้', 1;
    IF @SentDate > CAST(GETDATE() AS DATE) THROW 50435, N'วันที่ส่งเป็นวันในอนาคตไม่ได้', 1;
    SET @PoNo = NULLIF(LTRIM(RTRIM(@PoNo)), '');
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM dbo.Qt_RepairSend WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo AND Status NOT IN ('BACK','CANCEL'))
        THROW 50424, N'ใบนี้มีงานที่ยังไม่รับคืนจากผู้รับเหมา', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.v_Qt_RepairJob WHERE QNNo = @QNNo AND Approved = 1 AND Stage IN ('FIX','PART'))
        THROW 50433, N'ส่งผู้รับเหมาได้เมื่อลูกค้าอนุมัติแล้วและงานอยู่ขั้น "กำลังซ่อม" หรือ "รออะไหล่"', 1;
    IF @PoNo IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM dbo.Pd_PurchaseOrder WHERE VendorPONo = @PoNo AND SupplierCode = @SupplierCode AND Status <> 'CANCEL')
        THROW 50590, N'ไม่พบใบสั่งซื้อที่ยังไม่ยกเลิกของผู้ขายนี้', 1;
    IF @PoNo IS NULL
    BEGIN
        DECLARE @yy CHAR(2) = RIGHT(CONVERT(CHAR(4), YEAR(GETDATE())), 2), @pid INT;
        SELECT @pid = ProductId FROM dbo.Pd_Product WHERE Sku = 'SVC-REPAIR';
        IF @pid IS NULL THROW 50590, N'ยังไม่มีรหัสสินค้า SVC-REPAIR สำหรับเปิดใบสั่งค่าซ่อม', 1;
        SELECT @PoNo = 'PO-V' + @yy + RIGHT('0000' + CAST(ISNULL(MAX(TRY_CAST(RIGHT(VendorPONo, 4) AS INT)), 0) + 1 AS VARCHAR(4)), 4)
        FROM dbo.Pd_PurchaseOrder WITH (TABLOCKX) WHERE VendorPONo LIKE 'PO-V' + @yy + '%';
        IF @PoNo IS NULL SET @PoNo = 'PO-V' + @yy + '0001';
        INSERT dbo.Pd_PurchaseOrder (VendorPONo, SupplierCode, PODate, ETA, Status, Remark, CreatedBy)
        SELECT @PoNo, @SupplierCode, CAST(GETDATE() AS DATE), DATEADD(DAY, LeadDays, CAST(GETDATE() AS DATE)), 'DRAFT',
               LEFT(N'ค่าซ่อมผู้รับเหมา ' + @QNNo, 300), LEFT(@UserName, 50)
        FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode;
        INSERT dbo.Pd_PurchaseOrderLine (VendorPONo, [LineNo], ProductId, Qty, UnitCost, OrderCost)
        VALUES (@PoNo, 1, @pid, 1, ISNULL(@Cost, 0), ISNULL(@Cost, 0));
    END
    INSERT dbo.Qt_RepairSend (QNNo, SupplierCode, SentDate, Status, Note, UpdatedBy, Cost, PoNo)
    VALUES (@QNNo, @SupplierCode, ISNULL(@SentDate, CAST(GETDATE() AS DATE)), 'SENT', NULLIF(LTRIM(@Note), N''), @UserName, @Cost, @PoNo);
    SET @SendId = SCOPE_IDENTITY();
    DECLARE @msg NVARCHAR(400) = LEFT(N'ส่งผู้รับเหมา ' + @sup + N' · ใบสั่ง ' + @PoNo + ISNULL(N' · ' + NULLIF(LTRIM(@Note), N''), N''), 400);
    UPDATE dbo.Qt_RepairStage
    SET Stage = 'PART', Note = @msg, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME(),
        StageSince = CASE WHEN Stage = 'PART' THEN StageSince ELSE SYSDATETIME() END
    WHERE QNNo = @QNNo;
    INSERT dbo.Qt_RepairStageLog (QNNo, Stage, Note, Tech, UpdatedBy)
    SELECT QNNo, 'PART', @msg, Tech, @UserName FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo;
    COMMIT;
END;
GO

/* สถานะ / ค่าซ่อมผู้รับเหมา : งานที่ยกเลิกแก้ไม่ได้ · วางบิลแล้วแก้ค่าซ่อมไม่ได้ · ค่าซ่อมเดิมเก็บประวัติ COST */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SetRepairSend
    @SendId INT, @Status VARCHAR(10), @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL,
    @Cost DECIMAL(18,2) = NULL, @SetCost BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Status = 'CANCEL' THROW 51607, N'ยกเลิกงานส่งผู้รับเหมาใช้ปุ่ม "ยกเลิกงานส่ง" (ต้องใส่เหตุผล)', 1;
    IF @Status NOT IN ('WAIT','SENT','REPAIR','READY','BACK') THROW 50425, N'สถานะงานผู้รับเหมาไม่ถูกต้อง', 1;
    IF @SetCost = 1 AND @Cost < 0 THROW 50434, N'ค่าซ่อมติดลบไม่ได้', 1;
    BEGIN TRAN;
    DECLARE @old VARCHAR(10), @qn NVARCHAR(30), @sup NVARCHAR(200), @po VARCHAR(20), @oldCost DECIMAL(18,2);
    SELECT @old = s.Status, @qn = s.QNNo, @sup = p.SupplierName, @po = s.PoNo, @oldCost = s.Cost
    FROM dbo.Qt_RepairSend s WITH (UPDLOCK, HOLDLOCK) JOIN dbo.Pd_Supplier p ON p.SupplierCode = s.SupplierCode
    WHERE s.SendId = @SendId;
    IF @old IS NULL THROW 50426, N'ไม่พบงานที่ส่งผู้รับเหมา', 1;
    IF @old = 'CANCEL' THROW 51607, N'งานส่งนี้ยกเลิกแล้ว แก้ไม่ได้', 1;
    IF @old = 'BACK' AND NOT (@Status = 'BACK' AND @SetCost = 1)
        THROW 50427, N'รับคืนแล้ว แก้สถานะไม่ได้ (แก้ได้เฉพาะค่าซ่อม)', 1;
    DECLARE @costChanged BIT = CASE WHEN @SetCost = 1 AND (@oldCost IS NULL AND @Cost IS NOT NULL OR @oldCost IS NOT NULL AND @Cost IS NULL OR @oldCost <> @Cost) THEN 1 ELSE 0 END;
    IF @costChanged = 1 AND EXISTS (SELECT 1 FROM dbo.v_Qt_RepairJob WHERE QNNo = @qn AND (Stage = 'BILL' OR QStatus = 'INVOICED'))
        THROW 51606, N'วางบิลแล้ว แก้ค่าซ่อมผู้รับเหมาไม่ได้', 1;
    IF @costChanged = 1
        INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        VALUES (@qn, 'SEND', CONVERT(NVARCHAR(30), @SendId), 'COST',
                (SELECT Cost = @oldCost, Status = @old FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
                NULLIF(LTRIM(@Note), N''), @UserName);
    UPDATE dbo.Qt_RepairSend
    SET Status = @Status,
        Note = COALESCE(NULLIF(LTRIM(@Note), N''), Note),
        Cost = CASE WHEN @SetCost = 1 THEN @Cost ELSE Cost END,
        ReceivedDate = CASE WHEN @Status = 'BACK' THEN ISNULL(ReceivedDate, CAST(GETDATE() AS DATE)) ELSE ReceivedDate END,
        UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE SendId = @SendId;
    IF @SetCost = 1 AND @po IS NOT NULL
        UPDATE l SET UnitCost = ISNULL(@Cost, 0), OrderCost = ISNULL(@Cost, 0)
        FROM dbo.Pd_PurchaseOrderLine l
        JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = l.VendorPONo
        JOIN dbo.Pd_Product p ON p.ProductId = l.ProductId AND p.Sku = 'SVC-REPAIR'
        WHERE h.VendorPONo = @po AND h.Status = 'DRAFT';
    IF @Status = 'BACK' AND @old <> 'BACK' AND EXISTS (SELECT 1 FROM dbo.Qt_RepairStage WHERE QNNo = @qn AND Stage = 'PART')
    BEGIN
        DECLARE @msg NVARCHAR(400) = LEFT(N'รับคืนจากผู้รับเหมา ' + @sup, 400);
        UPDATE dbo.Qt_RepairStage SET Stage = 'FIX', Note = @msg, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME(), StageSince = SYSDATETIME()
        WHERE QNNo = @qn;
        INSERT dbo.Qt_RepairStageLog (QNNo, Stage, Note, Tech, UpdatedBy)
        SELECT QNNo, 'FIX', @msg, Tech, @UserName FROM dbo.Qt_RepairStage WHERE QNNo = @qn;
    END
    COMMIT;
END;
GO

/* ยกเลิกงานส่งผู้รับเหมา (ส่งผิดเจ้า / ไม่ได้ส่งจริง) : ต้องมีเหตุผล รับคืนแล้วยกเลิกไม่ได้
   ใบสั่งร่างที่ระบบเปิดให้ถูกยกเลิกด้วย ถ้าส่งใบสั่งให้ผู้ขายแล้วต้องยกเลิกที่จัดซื้อก่อน
   ขั้นงานรออะไหล่กลับเป็นกำลังซ่อม */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_CancelRepairSend
    @SendId INT, @Reason NVARCHAR(300) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @Reason IS NULL THROW 51602, N'ยกเลิกงานส่งผู้รับเหมาต้องใส่เหตุผล', 1;
    BEGIN TRAN;
    DECLARE @st VARCHAR(10), @qn NVARCHAR(30), @po VARCHAR(20), @sup NVARCHAR(200), @old NVARCHAR(MAX);
    SELECT @st = s.Status, @qn = s.QNNo, @po = s.PoNo, @sup = p.SupplierName,
           @old = (SELECT s.Status, s.Cost, s.PoNo, s.SentDate, s.Note FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES)
    FROM dbo.Qt_RepairSend s WITH (UPDLOCK, HOLDLOCK) JOIN dbo.Pd_Supplier p ON p.SupplierCode = s.SupplierCode
    WHERE s.SendId = @SendId;
    IF @st IS NULL THROW 51603, N'ไม่พบงานที่ส่งผู้รับเหมา', 1;
    IF @st = 'CANCEL' THROW 51604, N'งานส่งนี้ยกเลิกแล้ว', 1;
    IF @st = 'BACK' THROW 51604, N'รับเครื่องคืนจากผู้รับเหมาแล้ว ยกเลิกไม่ได้ (แก้ค่าซ่อมได้)', 1;
    IF EXISTS (SELECT 1 FROM dbo.v_Qt_RepairJob WHERE QNNo = @qn AND (Stage = 'BILL' OR QStatus = 'INVOICED'))
        THROW 51606, N'วางบิลแล้ว ยกเลิกงานส่งผู้รับเหมาไม่ได้', 1;

    /* ใบสั่งร่างที่ระบบเปิดให้เฉพาะงานนี้ */
    DECLARE @poSt VARCHAR(10), @auto BIT = 0;
    IF @po IS NOT NULL
        SELECT @poSt = Status, @auto = CASE WHEN Remark = LEFT(N'ค่าซ่อมผู้รับเหมา ' + @qn, 300) THEN 1 ELSE 0 END
        FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK) WHERE VendorPONo = @po;
    IF @auto = 1 AND @poSt NOT IN ('DRAFT','CANCEL')
        THROW 51605, N'ใบสั่งค่าซ่อมส่งให้ผู้ขายแล้ว ยกเลิกใบสั่งที่หน้าจัดซื้อก่อน แล้วค่อยยกเลิกงานส่ง', 1;
    IF @auto = 1 AND @poSt = 'DRAFT'
    BEGIN
        DECLARE @who NVARCHAR(50) = LEFT(@UserName, 50), @why NVARCHAR(300) = LEFT(N'ยกเลิกงานส่งซ่อม ' + @qn + N' · ' + @Reason, 300);
        EXEC dbo.sp_Pd_CancelPO @VendorPONo = @po, @User = @who, @Reason = @why;
    END

    INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    VALUES (@qn, 'SEND', CONVERT(NVARCHAR(30), @SendId), 'CANCEL', @old, @Reason, @UserName);
    UPDATE dbo.Qt_RepairSend
    SET Status = 'CANCEL', Note = LEFT(N'ยกเลิก : ' + @Reason + ISNULL(N' · ' + Note, N''), 400), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE SendId = @SendId;

    IF EXISTS (SELECT 1 FROM dbo.Qt_RepairStage WHERE QNNo = @qn AND Stage = 'PART')
       AND NOT EXISTS (SELECT 1 FROM dbo.Qt_RepairSend WHERE QNNo = @qn AND Status NOT IN ('BACK','CANCEL'))
    BEGIN
        DECLARE @msg NVARCHAR(400) = LEFT(N'ยกเลิกงานส่ง ' + @sup + N' · ' + @Reason, 400);
        UPDATE dbo.Qt_RepairStage SET Stage = 'FIX', Note = @msg, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME(), StageSince = SYSDATETIME()
        WHERE QNNo = @qn;
        INSERT dbo.Qt_RepairStageLog (QNNo, Stage, Note, Tech, UpdatedBy)
        SELECT QNNo, 'FIX', @msg, Tech, @UserName FROM dbo.Qt_RepairStage WHERE QNNo = @qn;
    END
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   6) ชั่วโมงช่าง : เก็บค่าเดิม
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveRepairHours
    @QNNo NVARCHAR(30), @Hours DECIMAL(8,2), @UserName NVARCHAR(100) = NULL, @Reason NVARCHAR(400) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Hours IS NULL OR @Hours < 0 OR @Hours > 999 THROW 50591, N'ชั่วโมงช่างต้องอยู่ระหว่าง 0 ถึง 999', 1;
    BEGIN TRAN;
    DECLARE @old DECIMAL(8,2), @has BIT = 0;
    SELECT @old = LaborHours, @has = 1 FROM dbo.Qt_RepairStage WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo;
    IF @has = 0 THROW 50421, N'ยังไม่ได้รับเครื่อง', 1;
    IF EXISTS (SELECT 1 FROM dbo.v_Qt_RepairJob WHERE QNNo = @QNNo AND (Stage = 'BILL' OR QStatus = 'INVOICED'))
        THROW 50588, N'วางบิลแล้ว แก้ชั่วโมงไม่ได้', 1;
    IF @old IS NOT NULL AND @old <> @Hours
        INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        VALUES (@QNNo, 'JOB', @QNNo, 'HOURS', (SELECT LaborHours = @old FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
                NULLIF(LTRIM(RTRIM(@Reason)), N''), @UserName);
    UPDATE dbo.Qt_RepairStage SET LaborHours = @Hours, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE QNNo = @QNNo;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   2) ผลตรวจเช็ค : แก้ราคาผ่านกติกาใบเสนอราคา (ส่งลูกค้าแล้วต้องออก Revision ก่อน) ราคาเดิมเก็บประวัติ
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_RepairAssess
    @QNNo NVARCHAR(30), @Kind VARCHAR(10), @Found NVARCHAR(400) = NULL, @Labor DECIMAL(18,2) = 0, @Fee DECIMAL(18,2) = 0,
    @WarrantyMode CHAR(1) = NULL, @WarrantyReason NVARCHAR(200) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Kind NOT IN ('REPAIR','CHECK','RETURN') THROW 50592, N'เลือกเสนอราคาซ่อม หรือค่าตรวจเช็ค หรือค่าคืนเครื่อง', 1;
    IF ISNULL(@Labor, 0) < 0 OR ISNULL(@Fee, 0) < 0 THROW 50593, N'ราคาติดลบไม่ได้', 1;
    DECLARE @qs VARCHAR(12), @price DECIMAL(18,2), @cid NVARCHAR(20), @old DECIMAL(18,2), @subj NVARCHAR(255);
    SELECT @qs = QStatus, @cid = CustomerID, @old = QuoPrice, @subj = Subject FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND QuotationType = N'Repair';
    IF @qs IS NULL THROW 50421, N'เสนอราคาได้เฉพาะใบซ่อม', 1;
    IF @qs NOT IN ('DRAFT','WAIT_PO') THROW 50593, N'ลูกค้าอนุมัติใบนี้แล้ว แก้ราคาที่ใบเสนอราคา', 1;
    EXEC dbo.sp_Qt_AssertEdit @QNNo = @QNNo, @Part = 'DOC';
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo AND Stage = 'CHECK')
        THROW 50592, N'ผลตรวจเช็คบันทึกได้เมื่ออยู่ขั้นตรวจเช็ค', 1;
    DECLARE @parts DECIMAL(18,2) = ISNULL((SELECT SUM(Qty * UnitCost) FROM dbo.Qt_RepairPart WHERE QNNo = @QNNo AND VoidAt IS NULL), 0);
    SET @price = CASE
        WHEN @WarrantyMode = 'F' THEN 0
        WHEN @Kind = 'REPAIR' THEN ISNULL(@Labor, 0) + @parts
        ELSE ISNULL(@Fee, 0) END;
    IF EXISTS (SELECT 1 FROM dbo.Cus_Party WHERE CustomerNo = @cid AND IsActive = 0)
        THROW 50593, N'ลูกค้ารหัสนี้ปิดแล้ว เสนอราคาไม่ได้', 1;
    IF @price > ISNULL(@old, 0)
        EXEC dbo.sp_Cus_AssertCredit @CustomerNo = @cid, @Extra = @price, @Action = N'เสนอราคาซ่อมไม่ได้';
    BEGIN TRAN;
    DECLARE @newSubj NVARCHAR(255) = CASE @Kind WHEN 'CHECK' THEN N'ค่าตรวจเช็ค' WHEN 'RETURN' THEN N'ค่าคืนเครื่อง' ELSE @subj END;
    IF ISNULL(@old, -1) <> @price OR ISNULL(@subj, N'') <> ISNULL(@newSubj, N'')
        INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        VALUES (@QNNo, 'JOB', @QNNo, 'PRICE', (SELECT QuoPrice = @old, Subject = @subj FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
                LEFT(N'ผลตรวจเช็ค ' + @Kind + ISNULL(N' · ' + NULLIF(LTRIM(RTRIM(@Found)), N''), N''), 400), @UserName);
    UPDATE dbo.Qt_RepairStage SET FoundNote = NULLIF(LTRIM(RTRIM(@Found)), N''), QuoteKind = @Kind, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE QNNo = @QNNo;
    UPDATE dbo.Qt_Quotation
    SET QuoPrice = @price, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME(), Subject = @newSubj
    WHERE QNNo = @QNNo;
    DECLARE @setW BIT = CASE WHEN NULLIF(LTRIM(RTRIM(@WarrantyMode)), '') IS NULL THEN 0 ELSE 1 END;
    EXEC dbo.sp_Qt_SetRepairStage @QNNo = @QNNo, @Stage = 'QUOTE', @Note = @Found, @UserName = @UserName,
        @WarrantyMode = @WarrantyMode, @WarrantyReason = @WarrantyReason, @SetWarranty = @setW;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   3) ค่าฝากเครื่อง : ยอดเรียกเก็บลูกค้า (ไม่ใช่ต้นทุน) คิดเฉพาะช่วง 30 วันที่ยังไม่เคยคิด
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_AddStorageFee
    @QNNo NVARCHAR(30), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @months INT, @charge DECIMAL(18,2);
    SELECT @months = StorageMonths, @charge = StorageCharge FROM dbo.Qt_RepairStage WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo;
    DECLARE @days INT, @fee DECIMAL(18,2), @stage VARCHAR(10), @qs VARCHAR(12);
    SELECT @stage = Stage, @days = StageDays, @qs = QStatus FROM dbo.v_Qt_RepairJob WHERE QNNo = @QNNo;
    SELECT @fee = StorageFee FROM dbo.Qt_RepairSetting WHERE Id = 1;
    IF @qs = 'INVOICED' THROW 51609, N'ออก Invoice แล้ว คิดค่าฝากเพิ่มไม่ได้', 1;
    IF ISNULL(@stage, '') <> 'DONE' THROW 50594, N'คิดค่าฝากได้เมื่อซ่อมเสร็จแล้วยังไม่ส่งคืน', 1;
    IF ISNULL(@days, 0) < 30 THROW 50594, N'ยังไม่ถึง 30 วันหลังซ่อมเสร็จ', 1;
    IF ISNULL(@fee, 0) <= 0 THROW 50594, N'ยังไม่ได้ตั้งค่าฝากต่อ 30 วัน (ตั้งค่างานซ่อม)', 1;
    DECLARE @n INT = @days / 30 - ISNULL(@months, 0);
    IF @n <= 0 THROW 51608, N'คิดค่าฝากครบตามจำนวนวันแล้ว ยังไม่ถึงรอบ 30 วันถัดไป', 1;
    IF EXISTS (SELECT 1 FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo AND StorageBilledInv IS NOT NULL)
        THROW 51616, N'ค่าฝากเรียกเก็บในใบแจ้งหนี้แล้ว ล้างเลขใบแจ้งหนี้ก่อนจึงคิดเพิ่มได้', 1;
    INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    VALUES (@QNNo, 'JOB', @QNNo, 'STORAGE', (SELECT StorageMonths = @months, StorageCharge = @charge FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
            N'ค่าฝาก ' + CONVERT(NVARCHAR(10), @n) + N' รอบ × ' + CONVERT(NVARCHAR(30), @fee), @UserName);
    UPDATE dbo.Qt_RepairStage
    SET StorageMonths = ISNULL(StorageMonths, 0) + @n, StorageCharge = ISNULL(StorageCharge, 0) + @n * @fee,
        UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE QNNo = @QNNo;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   6) รูป / ลายเซ็น : บันทึกชื่อไฟล์ใหม่ (ไฟล์เดิมยังอยู่) ชื่อเดิมเก็บประวัติ  แนบได้เมื่อรับเครื่องแล้ว
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SetRepairPhoto
    @QNNo NVARCHAR(30), @Kind VARCHAR(5), @File NVARCHAR(80), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Kind NOT IN ('photo','sign') THROW 51612, N'ชนิดรูปไม่ถูกต้อง', 1;
    BEGIN TRAN;
    DECLARE @old NVARCHAR(80), @has BIT = 0;
    SELECT @has = 1, @old = CASE WHEN @Kind = 'sign' THEN SignFile ELSE PhotoFile END
    FROM dbo.Qt_RepairStage WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo;
    IF @has = 0 THROW 51611, N'ยังไม่ได้รับเครื่อง บันทึกขั้น "รับเครื่อง" ก่อนแนบรูป', 1;
    IF @old IS NOT NULL
        INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, ChangedBy)
        VALUES (@QNNo, 'JOB', @QNNo, CASE WHEN @Kind = 'sign' THEN 'SIGN' ELSE 'PHOTO' END,
                (SELECT [File] = @old FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @UserName);
    IF @Kind = 'sign'
        UPDATE dbo.Qt_RepairStage SET SignFile = @File, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE QNNo = @QNNo;
    ELSE
        UPDATE dbo.Qt_RepairStage SET PhotoFile = @File, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE QNNo = @QNNo;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   8) ตั้งค่างานซ่อม : เกณฑ์วันแต่ละขั้น ระยะประกันซ่อมซ้ำ ค่าแรงต่อชั่วโมง ค่าฝากต่อ 30 วัน
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveRepairSetting
    @RecvDays INT, @CheckDays INT, @QuoteDays INT, @FixDays INT, @PartDays INT, @DoneDays INT, @BillDays INT,
    @WarrantyDays INT, @LaborRate DECIMAL(18,2), @StorageFee DECIMAL(18,2), @Reason NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @RecvDays IS NULL OR @CheckDays IS NULL OR @QuoteDays IS NULL OR @FixDays IS NULL OR @PartDays IS NULL
       OR @DoneDays IS NULL OR @BillDays IS NULL OR @WarrantyDays IS NULL OR @LaborRate IS NULL OR @StorageFee IS NULL
        THROW 51610, N'กรอกค่าให้ครบทุกช่อง', 1;
    IF @RecvDays < 0 OR @CheckDays < 0 OR @QuoteDays < 0 OR @FixDays < 0 OR @PartDays < 0 OR @DoneDays < 0 OR @BillDays < 0
       OR @RecvDays > 365 OR @CheckDays > 365 OR @QuoteDays > 365 OR @FixDays > 365 OR @PartDays > 365 OR @DoneDays > 365 OR @BillDays > 365
        THROW 51610, N'เกณฑ์วันต้องอยู่ระหว่าง 0 ถึง 365', 1;
    IF @WarrantyDays < 0 OR @WarrantyDays > 3650 THROW 51610, N'ระยะประกันซ่อมซ้ำต้องอยู่ระหว่าง 0 ถึง 3650 วัน', 1;
    IF @LaborRate < 0 OR @StorageFee < 0 THROW 51610, N'ค่าแรงและค่าฝากติดลบไม่ได้', 1;
    BEGIN TRAN;
    DECLARE @old NVARCHAR(MAX) = (SELECT RecvDays, CheckDays, QuoteDays, FixDays, PartDays, DoneDays, BillDays, WarrantyDays, LaborRate, StorageFee
                                  FROM dbo.Qt_RepairSetting WITH (UPDLOCK, HOLDLOCK) WHERE Id = 1 FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
    INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    VALUES (NULL, 'SETTING', N'1', 'EDIT', @old, NULLIF(LTRIM(RTRIM(@Reason)), N''), @UserName);
    UPDATE dbo.Qt_RepairSetting
    SET RecvDays = @RecvDays, CheckDays = @CheckDays, QuoteDays = @QuoteDays, FixDays = @FixDays, PartDays = @PartDays,
        DoneDays = @DoneDays, BillDays = @BillDays, WarrantyDays = @WarrantyDays, LaborRate = @LaborRate, StorageFee = @StorageFee
    WHERE Id = 1;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   9) ค่าฝากรอเรียกเก็บ : เครื่องส่งคืนแล้ว (หรือออก Invoice งานซ่อมแล้ว) แต่ค่าฝากยังไม่ได้อยู่ในใบแจ้งหนี้ใด
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_Qt_StorageToBill
AS
SELECT j.QNNo, j.CustomerID, j.CustomerName, j.ControlBy, j.Stage, j.InvoiceNo, j.BackDate,
       g.StorageMonths, g.StorageCharge, g.StorageBilledInv, g.StorageBilledAt, g.StorageBilledBy,
       Due = CASE WHEN j.Stage IN ('BACK', 'BILL') THEN 1 ELSE 0 END   -- 1 = ส่งคืนแล้ว ต้องเรียกเก็บตอนนี้
FROM dbo.Qt_RepairStage g
JOIN dbo.v_Qt_RepairJob j ON j.QNNo = g.QNNo
WHERE g.StorageCharge > 0 AND j.Stage <> 'CANCEL';
GO

CREATE OR ALTER PROCEDURE dbo.sp_Qt_MarkStorageBilled
    @QNNo NVARCHAR(30), @InvoiceNo NVARCHAR(30) = NULL, @Reason NVARCHAR(400) = NULL,
    @UserName NVARCHAR(100) = NULL, @IsManager BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @InvoiceNo = NULLIF(LTRIM(RTRIM(@InvoiceNo)), N'');
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    BEGIN TRAN;
    DECLARE @old NVARCHAR(30), @charge DECIMAL(18,2);
    SELECT @old = StorageBilledInv, @charge = StorageCharge FROM dbo.Qt_RepairStage WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo;
    IF @charge IS NULL THROW 51617, N'ไม่พบงานซ่อม', 1;
    IF @charge <= 0 THROW 51617, N'งานนี้ไม่มีค่าฝาก', 1;
    IF @InvoiceNo IS NULL
    BEGIN
        IF @old IS NULL THROW 51618, N'ยังไม่ได้บันทึกเลขใบแจ้งหนี้', 1;
        IF @IsManager = 0 OR @Reason IS NULL THROW 51618, N'ล้างเลขใบแจ้งหนี้ต้องเป็นผู้จัดการและมีเหตุผล', 1;
    END
    ELSE IF @old IS NOT NULL AND @old <> @InvoiceNo AND (@IsManager = 0 OR @Reason IS NULL)
        THROW 51618, N'บันทึกเลขใบแจ้งหนี้ไว้แล้ว เปลี่ยนต้องเป็นผู้จัดการและมีเหตุผล', 1;
    IF @old IS NOT NULL OR @InvoiceNo IS NULL
        INSERT dbo.Qt_RepairEditHist (QNNo, Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT @QNNo, 'JOB', @QNNo, 'STORBILL',
               (SELECT StorageBilledInv, StorageBilledAt, StorageBilledBy FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
               @Reason, @UserName;
    UPDATE dbo.Qt_RepairStage
    SET StorageBilledInv = @InvoiceNo,
        StorageBilledAt = CASE WHEN @InvoiceNo IS NULL THEN NULL ELSE SYSDATETIME() END,
        StorageBilledBy = CASE WHEN @InvoiceNo IS NULL THEN NULL ELSE @UserName END
    WHERE QNNo = @QNNo;
    COMMIT;
END;
GO
