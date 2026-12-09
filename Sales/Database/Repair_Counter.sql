/* =====================================================================
   Repair_Counter.sql : กฎงานซ่อมที่หน้าจอทำข้ามได้ ใบรับเครื่อง ผลตรวจ ชั่วโมงช่าง
   ลำดับติดตั้ง 29 (ต้องมี Repair_Workflow จัดซื้อ Crm_Activity)
   รันซ้ำได้  รัน Repair_Workflow.sql ซ้ำภายหลังจะทับ proc ชุดนี้ ต้องรันไฟล์นี้อีกครั้ง
   THROW 50580–50599
   ===================================================================== */
SET NOCOUNT ON;
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Sys_Role WHERE RoleCode = 'TECH')
    INSERT dbo.Sys_Role (RoleCode, RoleText, SortNo) VALUES ('TECH', N'ช่างซ่อม', 8);
GO

IF COL_LENGTH('dbo.Qt_RepairStage', 'Symptom') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD Symptom NVARCHAR(400) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'Accessories') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD Accessories NVARCHAR(400) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'ConditionNote') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD ConditionNote NVARCHAR(200) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'PhotoNote') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD PhotoNote NVARCHAR(400) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'PhotoFile') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD PhotoFile NVARCHAR(80) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'SenderName') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD SenderName NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'SignFile') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD SignFile NVARCHAR(80) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'FoundNote') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD FoundNote NVARCHAR(400) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'LaborHours') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD LaborHours DECIMAL(8,2) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'WarrantyMode') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD WarrantyMode CHAR(1) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'WarrantyReason') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD WarrantyReason NVARCHAR(200) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'QuoteKind') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD QuoteKind VARCHAR(10) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'CalQuote') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD CalQuote NVARCHAR(30) NULL;
IF COL_LENGTH('dbo.Qt_RepairSend', 'PoNo') IS NULL ALTER TABLE dbo.Qt_RepairSend ADD PoNo VARCHAR(20) NULL;
GO
IF COL_LENGTH('dbo.Qt_RepairPart', 'VoidAt') IS NULL ALTER TABLE dbo.Qt_RepairPart ADD VoidAt DATETIME2(0) NULL;
IF COL_LENGTH('dbo.Qt_RepairPart', 'VoidBy') IS NULL ALTER TABLE dbo.Qt_RepairPart ADD VoidBy NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.Qt_RepairPart', 'VoidReason') IS NULL ALTER TABLE dbo.Qt_RepairPart ADD VoidReason NVARCHAR(200) NULL;
IF COL_LENGTH('dbo.Qt_RepairPart', 'ProductId') IS NULL ALTER TABLE dbo.Qt_RepairPart ADD ProductId INT NULL;
GO
IF COL_LENGTH('dbo.Qt_RepairSetting', 'LaborRate') IS NULL
    ALTER TABLE dbo.Qt_RepairSetting ADD LaborRate DECIMAL(18,2) NOT NULL CONSTRAINT DF_Qt_Repair_Labor DEFAULT 0;
IF COL_LENGTH('dbo.Qt_RepairSetting', 'StorageFee') IS NULL
    ALTER TABLE dbo.Qt_RepairSetting ADD StorageFee DECIMAL(18,2) NOT NULL CONSTRAINT DF_Qt_Repair_Store DEFAULT 0;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_RepairStage_Serial' AND object_id = OBJECT_ID('dbo.Qt_RepairStage'))
    CREATE INDEX IX_Qt_RepairStage_Serial ON dbo.Qt_RepairStage (SerialNo, QNNo) INCLUDE (BackDate, CalID);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_RepairStage_Cal' AND object_id = OBJECT_ID('dbo.Qt_RepairStage'))
    CREATE INDEX IX_Qt_RepairStage_Cal ON dbo.Qt_RepairStage (CalID, QNNo) INCLUDE (BackDate, SerialNo);
GO
/* สินค้าบริการสำหรับใบสั่งค่าซ่อมผู้รับเหมา (ไม่มีสต็อก) */
IF NOT EXISTS (SELECT 1 FROM dbo.Pd_Product WHERE Sku = 'SVC-REPAIR')
    INSERT dbo.Pd_Product (Sku, ProductName, CategoryId, Unit, ListPrice, AvgCost, OnHand, Active)
    VALUES ('SVC-REPAIR', N'ค่าซ่อมผู้รับเหมา', 3, N'งาน', 0, 0, 0, 1);
GO

/* ต้นทุนจริงรวมชั่วโมงช่าง อะไหล่ที่ยกเลิกไม่นับ วางบิลที่ออก Invoice แล้วไม่โชว์เป็นงานเปิด */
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
       ActualGP = ISNULL(q.QuoPrice, 0) - ISNULL(sc.Cost, 0) - ISNULL(pc.Cost, 0) - ROUND(ISNULL(g.LaborHours, 0) * ISNULL(st.LaborRate, 0), 2),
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
OUTER APPLY (SELECT Cost = SUM(ISNULL(x.Cost, 0)), N = COUNT(x.Cost) FROM dbo.Qt_RepairSend x WHERE x.QNNo = q.QNNo) sc
OUTER APPLY (SELECT Cost = SUM(x.Qty * x.UnitCost), N = COUNT(*) FROM dbo.Qt_RepairPart x WHERE x.QNNo = q.QNNo AND x.VoidAt IS NULL) pc
OUTER APPLY (SELECT N = COUNT(*) FROM dbo.Qt_RepairSend x WHERE x.QNNo = q.QNNo AND x.Status <> 'BACK') os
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
    IF @Stage IN ('DONE','BACK') AND EXISTS (SELECT 1 FROM dbo.Qt_RepairSend WHERE QNNo = @QNNo AND Status <> 'BACK')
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

    IF @Stage IN ('QUOTE','DONE') AND ISNULL(@cur, '') <> @Stage AND OBJECT_ID('dbo.Crm_Activity') IS NOT NULL AND @cid IS NOT NULL
        INSERT dbo.Crm_Activity (CustomerNo, Kind, ActDate, Subject, Detail, NextDate, NextAction, SaleName, CreatedBy)
        VALUES (@cid, 'NOTE', @today,
                CASE WHEN @Stage = 'QUOTE' THEN N'ซ่อมรออนุมัติราคา ' ELSE N'ซ่อมเสร็จรอส่งคืน ' END + @QNNo,
                LEFT(ISNULL(@Note, N''), 2000), @today,
                CASE WHEN @Stage = 'QUOTE' THEN N'โทรแจ้งราคาซ่อม' ELSE N'โทรแจ้งซ่อมเสร็จให้มารับเครื่อง' END,
                @sale, ISNULL(@UserName, N'ระบบ'));
    IF @mode = 'F'
        UPDATE dbo.Qt_Quotation SET QuoPrice = 0, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
        WHERE QNNo = @QNNo AND QStatus IN ('DRAFT','WAIT_PO');
    COMMIT;
END;
GO

/* ส่งผู้รับเหมา : ไม่มีเลขใบสั่งจะเปิดใบสั่งร่างค่าซ่อมให้เอง */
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
    IF EXISTS (SELECT 1 FROM dbo.Qt_RepairSend WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo AND Status <> 'BACK')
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

CREATE OR ALTER PROCEDURE dbo.sp_Qt_SetRepairSend
    @SendId INT, @Status VARCHAR(10), @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL,
    @Cost DECIMAL(18,2) = NULL, @SetCost BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Status NOT IN ('WAIT','SENT','REPAIR','READY','BACK') THROW 50425, N'สถานะงานผู้รับเหมาไม่ถูกต้อง', 1;
    IF @SetCost = 1 AND @Cost < 0 THROW 50434, N'ค่าซ่อมติดลบไม่ได้', 1;
    BEGIN TRAN;
    DECLARE @old VARCHAR(10), @qn NVARCHAR(30), @sup NVARCHAR(200), @po VARCHAR(20);
    SELECT @old = s.Status, @qn = s.QNNo, @sup = p.SupplierName, @po = s.PoNo
    FROM dbo.Qt_RepairSend s WITH (UPDLOCK, HOLDLOCK) JOIN dbo.Pd_Supplier p ON p.SupplierCode = s.SupplierCode
    WHERE s.SendId = @SendId;
    IF @old IS NULL THROW 50426, N'ไม่พบงานที่ส่งผู้รับเหมา', 1;
    IF @old = 'BACK' AND NOT (@Status = 'BACK' AND @SetCost = 1)
        THROW 50427, N'รับคืนแล้ว แก้สถานะไม่ได้ (แก้ได้เฉพาะค่าซ่อม)', 1;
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

CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveRepairPart
    @QNNo NVARCHAR(30), @Description NVARCHAR(200), @Qty DECIMAL(12,2), @UnitCost DECIMAL(18,2),
    @UserName NVARCHAR(100) = NULL, @PartId INT = NULL OUTPUT, @ProductId INT = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND QuotationType = N'Repair')
        THROW 50436, N'บันทึกอะไหล่ได้เฉพาะใบซ่อม', 1;
    IF EXISTS (SELECT 1 FROM dbo.v_Qt_RepairJob WHERE QNNo = @QNNo AND (Stage = 'BILL' OR QStatus = 'INVOICED'))
        THROW 50588, N'วางบิลแล้ว แก้อะไหล่ไม่ได้ ถ้าต้องแก้ให้ยกเลิกใบแจ้งหนี้ก่อน', 1;
    IF ISNULL(@Qty, 0) <= 0 THROW 50438, N'จำนวนต้องมากกว่า 0', 1;
    DECLARE @cid NVARCHAR(20) = (SELECT CustomerID FROM dbo.Qt_Quotation WHERE QNNo = @QNNo);
    BEGIN TRAN;
    IF @ProductId IS NOT NULL
    BEGIN
        DECLARE @cost DECIMAL(14,4), @oh DECIMAL(12,2), @name NVARCHAR(200);
        SELECT @cost = AvgCost, @oh = OnHand, @name = ProductName FROM dbo.Pd_Product WITH (UPDLOCK) WHERE ProductId = @ProductId AND Active = 1;
        IF @name IS NULL THROW 50437, N'ไม่พบสินค้าในคลัง', 1;
        IF @oh < @Qty THROW 50596, N'สต็อกไม่พอ', 1;
        SET @Description = ISNULL(NULLIF(LTRIM(RTRIM(@Description)), N''), @name);
        SET @UnitCost = @cost;
        UPDATE dbo.Pd_Product SET OnHand = OnHand - @Qty, UpdatedAt = SYSDATETIME() WHERE ProductId = @ProductId;
        INSERT dbo.Pd_StockMove (MoveDate, MoveType, ProductId, Qty, UnitCost, DocNo, CustomerId, Note, CreatedBy)
        VALUES (CAST(GETDATE() AS DATE), 'IS', @ProductId, -@Qty, @cost, LEFT(@QNNo, 30), LEFT(@cid, 20), N'อะไหล่ซ่อม ' + @QNNo, LEFT(@UserName, 50));
    END
    IF NULLIF(LTRIM(RTRIM(@Description)), N'') IS NULL THROW 50437, N'กรุณาใส่รายการอะไหล่', 1;
    IF @UnitCost IS NULL OR @UnitCost < 0 THROW 50439, N'ราคาต่อหน่วยติดลบไม่ได้', 1;
    INSERT dbo.Qt_RepairPart (QNNo, Description, Qty, UnitCost, CreatedBy, ProductId)
    VALUES (@QNNo, LTRIM(RTRIM(@Description)), @Qty, @UnitCost, @UserName, @ProductId);
    SET @PartId = SCOPE_IDENTITY();
    COMMIT;
END;
GO

/* ยกเลิกรายการแทนการลบ และคืนสต็อกถ้าตัดจากคลัง */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_DeleteRepairPart
    @PartId INT, @Reason NVARCHAR(200) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @Reason IS NULL THROW 50589, N'ยกเลิกอะไหล่ต้องใส่เหตุผล', 1;
    BEGIN TRAN;
    DECLARE @qn NVARCHAR(30), @qty DECIMAL(12,2), @pid INT, @void DATETIME2(0);
    SELECT @qn = QNNo, @qty = Qty, @pid = ProductId, @void = VoidAt FROM dbo.Qt_RepairPart WITH (UPDLOCK, HOLDLOCK) WHERE PartId = @PartId;
    IF @qn IS NULL THROW 50440, N'ไม่พบรายการอะไหล่', 1;
    IF @void IS NOT NULL THROW 50440, N'รายการนี้ถูกยกเลิกแล้ว', 1;
    IF EXISTS (SELECT 1 FROM dbo.v_Qt_RepairJob WHERE QNNo = @qn AND (Stage = 'BILL' OR QStatus = 'INVOICED'))
        THROW 50588, N'วางบิลแล้ว แก้อะไหล่ไม่ได้', 1;
    IF @pid IS NOT NULL
    BEGIN
        DECLARE @who NVARCHAR(50) = LEFT(@UserName, 50);
        EXEC dbo.sp_Pd_Adjust @ProductId = @pid, @Qty = @qty, @Note = @Reason, @User = @who;
    END
    UPDATE dbo.Qt_RepairPart SET VoidAt = SYSDATETIME(), VoidBy = @UserName, VoidReason = @Reason WHERE PartId = @PartId;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveRepairHours
    @QNNo NVARCHAR(30), @Hours DECIMAL(8,2), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @Hours IS NULL OR @Hours < 0 OR @Hours > 999 THROW 50591, N'ชั่วโมงช่างต้องอยู่ระหว่าง 0 ถึง 999', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo) THROW 50421, N'ยังไม่ได้รับเครื่อง', 1;
    IF EXISTS (SELECT 1 FROM dbo.v_Qt_RepairJob WHERE QNNo = @QNNo AND (Stage = 'BILL' OR QStatus = 'INVOICED'))
        THROW 50588, N'วางบิลแล้ว แก้ชั่วโมงไม่ได้', 1;
    UPDATE dbo.Qt_RepairStage SET LaborHours = @Hours, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE QNNo = @QNNo;
END;
GO

/* ผลตรวจเช็ค : ใส่ราคาแล้วขยับเป็นรอลูกค้าอนุมัติในครั้งเดียว */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_RepairAssess
    @QNNo NVARCHAR(30), @Kind VARCHAR(10), @Found NVARCHAR(400) = NULL, @Labor DECIMAL(18,2) = 0, @Fee DECIMAL(18,2) = 0,
    @WarrantyMode CHAR(1) = NULL, @WarrantyReason NVARCHAR(200) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Kind NOT IN ('REPAIR','CHECK','RETURN') THROW 50592, N'เลือกเสนอราคาซ่อม หรือค่าตรวจเช็ค หรือค่าคืนเครื่อง', 1;
    IF ISNULL(@Labor, 0) < 0 OR ISNULL(@Fee, 0) < 0 THROW 50593, N'ราคาติดลบไม่ได้', 1;
    DECLARE @qs VARCHAR(12), @price DECIMAL(18,2), @cid NVARCHAR(20), @old DECIMAL(18,2);
    SELECT @qs = QStatus, @cid = CustomerID, @old = QuoPrice FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND QuotationType = N'Repair';
    IF @qs IS NULL THROW 50421, N'เสนอราคาได้เฉพาะใบซ่อม', 1;
    IF @qs NOT IN ('DRAFT','WAIT_PO') THROW 50593, N'ลูกค้าอนุมัติใบนี้แล้ว แก้ราคาที่ใบเสนอราคา', 1;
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
    UPDATE dbo.Qt_RepairStage SET FoundNote = NULLIF(LTRIM(RTRIM(@Found)), N''), QuoteKind = @Kind, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE QNNo = @QNNo;
    UPDATE dbo.Qt_Quotation
    SET QuoPrice = @price, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME(),
        Subject = CASE @Kind WHEN 'CHECK' THEN N'ค่าตรวจเช็ค' WHEN 'RETURN' THEN N'ค่าคืนเครื่อง' ELSE Subject END
    WHERE QNNo = @QNNo;
    DECLARE @setW BIT = CASE WHEN NULLIF(LTRIM(RTRIM(@WarrantyMode)), '') IS NULL THEN 0 ELSE 1 END;
    EXEC dbo.sp_Qt_SetRepairStage @QNNo = @QNNo, @Stage = 'QUOTE', @Note = @Found, @UserName = @UserName,
        @WarrantyMode = @WarrantyMode, @WarrantyReason = @WarrantyReason, @SetWarranty = @setW;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Qt_AddStorageFee
    @QNNo NVARCHAR(30), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @days INT, @fee DECIMAL(18,2), @stage VARCHAR(10);
    SELECT @stage = Stage, @days = StageDays FROM dbo.v_Qt_RepairJob WHERE QNNo = @QNNo;
    SELECT @fee = StorageFee FROM dbo.Qt_RepairSetting WHERE Id = 1;
    IF @stage <> 'DONE' THROW 50594, N'คิดค่าฝากได้เมื่อซ่อมเสร็จแล้วยังไม่ส่งคืน', 1;
    IF ISNULL(@days, 0) < 30 THROW 50594, N'ยังไม่ถึง 30 วันหลังซ่อมเสร็จ', 1;
    IF ISNULL(@fee, 0) <= 0 THROW 50594, N'ยังไม่ได้ตั้งค่าฝากต่อ 30 วัน ที่ Qt_RepairSetting.StorageFee', 1;
    DECLARE @n INT = @days / 30, @id INT;
    EXEC dbo.sp_Qt_SaveRepairPart @QNNo = @QNNo, @Description = N'ค่าฝากเครื่อง', @Qty = @n, @UnitCost = @fee,
        @UserName = @UserName, @PartId = @id OUTPUT;
END;
GO
