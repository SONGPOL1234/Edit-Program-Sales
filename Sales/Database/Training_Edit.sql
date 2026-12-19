/* =====================================================================
   Training_Edit.sql : ปิดช่องที่ทำให้ยอดอบรม ลูกหนี้ และรายได้ไม่ตรงกับบัญชี และเพิ่มการแก้ที่ยังขาด
   ลำดับติดตั้ง 39 (ต้องมี Training_Management, Finance_Collect, Finance_Books, Training_Ops, Crm_Edit, Account_Edit ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   หลักเดียวกับ Quotation_Lock / Crm_Edit / Account_Edit : ค่าเดิมเก็บใน Tr_EditHist (OldJson) ต้องมีเหตุผล
   เดือนที่ปิดบัญชีแล้ว (sp_Ac_AssertOpen) แก้วางบิล / รับเงินไม่ได้  เดือนที่ปิด KPI แล้ว (fn_Kpi_MonthClosed) เปลี่ยนผู้แนะนำไม่ได้

   1. ยอดลงทะเบียนล็อกเมื่อวางบิลแล้ว : ขอ / อนุมัติส่วนลด ย้ายรุ่น ถอนตัว เพิ่มคน ยกเลิกใบ ต้องล้างการวางบิลก่อน
   2. ล้างการวางบิล / ถอยจากรับเงิน : ต้องมีเหตุผล ถอยจากรับเงินต้องเป็นผู้จัดการ ตรวจเดือนปิด
      มีรับเงินบางส่วน (Ac_CashIn) ต้องยกเลิกที่หน้าบัญชีก่อน · วางบิล / รับเงินย้อนเข้าเดือนที่ปิดไม่ได้
   3. ยกเลิกรุ่นไม่ได้ถ้าจะมีใบที่วางบิลหรือรับเงินแล้วค้างอยู่ในรุ่นที่ยกเลิก
   4. ยกเลิกใบประกาศไม่เปิดรุ่นกลับเป็น OPEN : แก้ผล / ชื่อ / เช็คชื่อ ได้เฉพาะคนที่ใบถูกยกเลิก แล้วออกใบใหม่
   5. แก้การลงทะเบียน (ลูกค้าก่อนวางบิล ผู้แนะนำ ที่มา) · เพิ่มคนในใบเดิม · ยกเลิกทั้งใบ
   6. ปฏิเสธ (ผู้จัดการ) หรือถอนคำขอส่วนลด (ผู้ขอ)
   7. v_Ac_Receipt : รับเงินบางส่วนของอบรม (Ac_CashIn) นับเป็นรายรับตามวันที่รับ ส่วนที่เหลือนับเมื่อรับครบ
   9. ต้นทุนรุ่นเก็บประวัติ (รุ่นที่จบ / ยกเลิกต้องมีเหตุผล) · ผลอบรมเก็บประวัติ · วิทยากรสอนซ้อนวันไม่ได้
      sp_Tr_SetPay (ของเดิม ไม่มีหน้าจอใช้) ปิด ให้ใช้ sp_Tr_SetBilling

   THROW 51500–51517
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Tr_EditHist') IS NULL
CREATE TABLE dbo.Tr_EditHist (
    HistId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Tr_EditHist PRIMARY KEY,
    Tbl       VARCHAR(8)    NOT NULL,          -- REG CLASS ATT BILL COST RESULT
    RowId     NVARCHAR(30)  NOT NULL,
    Action    VARCHAR(10)   NOT NULL,          -- EDIT CANCEL CLEAR DISC_OK DISC_NO ADD MOVE NAME
    OldJson   NVARCHAR(MAX) NULL,
    Reason    NVARCHAR(300) NULL,
    ChangedBy NVARCHAR(100) NULL,
    ChangedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Tr_EditHist_At DEFAULT SYSDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Tr_EditHist_Row' AND object_id = OBJECT_ID('dbo.Tr_EditHist'))
    CREATE INDEX IX_Tr_EditHist_Row ON dbo.Tr_EditHist (Tbl, RowId);
GO

/* ผู้เรียนที่ใบประกาศถูกยกเลิกและยังไม่ได้ใบใหม่ : แก้ผลได้แม้รุ่นจบแล้ว */
CREATE OR ALTER FUNCTION dbo.fn_Tr_Reopened (@AttendeeId INT)
RETURNS BIT
AS
BEGIN
    RETURN CASE WHEN EXISTS (SELECT 1 FROM dbo.Tr_Attendee x WHERE x.AttendeeId = @AttendeeId AND x.CertNo IS NULL)
                 AND EXISTS (SELECT 1 FROM dbo.Tr_CertVoid v WHERE v.AttendeeId = @AttendeeId) THEN 1 ELSE 0 END;
END;
GO

/* เลขใบในลูกหนี้ / รับเงินของการลงทะเบียน (เหมือนใน v_Ac_OpenInvoice) */
CREATE OR ALTER FUNCTION dbo.fn_Tr_InvKey (@RegId INT, @InvoiceNo VARCHAR(30))
RETURNS NVARCHAR(30)
AS
BEGIN
    RETURN CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(@InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), @RegId)));
END;
GO

/* ---------- 1 / 6. ส่วนลด ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_AskDiscount
    @RegId INT, @Amount DECIMAL(12,2), @Reason NVARCHAR(200), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @now DECIMAL(12,2), @pay VARCHAR(5);
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50161, N'กรุณาระบุเหตุผลส่วนลด', 1;
    SELECT @now = Amount, @pay = PayStatus FROM dbo.Tr_Registration WHERE RegId = @RegId;
    IF @now IS NULL THROW 50611, N'ไม่พบการลงทะเบียน', 1;
    IF @pay = 'PAID' THROW 50162, N'รับเงินแล้ว ลดราคาไม่ได้', 1;
    IF @pay <> '' THROW 51502, N'วางบิลแล้ว ยอดล็อกตามใบแจ้งหนี้ ต้องล้างการวางบิลก่อน', 1;
    IF @Amount IS NULL OR @Amount < 0 OR @Amount >= @now THROW 50163, N'ยอดส่วนลดต้องน้อยกว่าราคาตามรุ่น', 1;
    UPDATE dbo.Tr_Registration
       SET AskAmount = @Amount, DiscountStatus = 'P', DiscountReason = LEFT(LTRIM(@Reason), 200), DiscountBy = @User
     WHERE RegId = @RegId;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_ApproveDiscount
    @RegId INT, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @ask DECIMAL(12,2), @by NVARCHAR(100), @st CHAR(1), @pay VARCHAR(5);
    SELECT @ask = AskAmount, @by = DiscountBy, @st = DiscountStatus, @pay = PayStatus FROM dbo.Tr_Registration WHERE RegId = @RegId;
    IF ISNULL(@st, '') <> 'P' OR @ask IS NULL THROW 50164, N'ไม่มีคำขอลดราคาที่รออนุมัติ', 1;
    IF @by IS NOT NULL AND @User IS NOT NULL
       AND REPLACE(REPLACE(LOWER(@by), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@User), N' ', N''), N'.', N'')
        THROW 50165, N'อนุมัติส่วนลดของตัวเองไม่ได้', 1;
    IF @pay <> '' THROW 51502, N'วางบิลแล้ว ยอดล็อกตามใบแจ้งหนี้ ต้องล้างการวางบิลก่อน', 1;
    BEGIN TRAN;
        INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, ChangedBy)
        SELECT 'REG', CONVERT(NVARCHAR(30), @RegId), 'DISC_OK',
               (SELECT g.* FROM dbo.Tr_Registration g WHERE g.RegId = @RegId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @User;
        UPDATE dbo.Tr_Registration SET Amount = @ask, DiscountStatus = 'A' WHERE RegId = @RegId AND DiscountStatus = 'P';
    COMMIT;
END
GO

/* ผู้จัดการปฏิเสธ (R) หรือผู้ขอถอนคำขอ (X)  ขอใหม่ได้ภายหลัง */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_RejectDiscount
    @RegId INT, @Reason NVARCHAR(300), @IsMgr BIT = 0, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51500, N'กรุณาใส่เหตุผล', 1;
    DECLARE @st CHAR(1), @by NVARCHAR(100), @own BIT;
    SELECT @st = DiscountStatus, @by = DiscountBy FROM dbo.Tr_Registration WHERE RegId = @RegId;
    IF @@ROWCOUNT = 0 THROW 50611, N'ไม่พบการลงทะเบียน', 1;
    IF ISNULL(@st, '') <> 'P' THROW 51506, N'ไม่มีคำขอส่วนลดที่รออนุมัติ', 1;
    SET @own = CASE WHEN @by IS NOT NULL AND @User IS NOT NULL
                     AND REPLACE(REPLACE(LOWER(@by), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@User), N' ', N''), N'.', N'') THEN 1 ELSE 0 END;
    IF @own = 0 AND ISNULL(@IsMgr, 0) = 0 THROW 51507, N'ถอนคำขอได้เฉพาะผู้ขอ ปฏิเสธได้เฉพาะผู้จัดการ', 1;
    BEGIN TRAN;
        INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT 'REG', CONVERT(NVARCHAR(30), @RegId), 'DISC_NO',
               (SELECT g.* FROM dbo.Tr_Registration g WHERE g.RegId = @RegId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @User;
        UPDATE dbo.Tr_Registration SET DiscountStatus = CASE WHEN @own = 1 THEN 'X' ELSE 'R' END WHERE RegId = @RegId;
    COMMIT;
END
GO

/* ---------- 1 / 4. ผู้เรียน : เปลี่ยนชื่อ ย้ายรุ่น ถอนตัว ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_ChangeAttendee
    @AttendeeId INT, @Action VARCHAR(10), @FullName NVARCHAR(150) = NULL, @Position NVARCHAR(100) = NULL,
    @Email VARCHAR(150) = NULL, @ToClass VARCHAR(20) = NULL, @Reason NVARCHAR(200) = NULL, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @reg INT, @class VARCHAR(20), @course INT, @start DATE, @st CHAR(1), @cert VARCHAR(20), @clsSt VARCHAR(10), @pay VARCHAR(5);
    SELECT @reg = x.RegId, @class = g.ClassNo, @course = c.CourseId, @start = c.StartDate, @st = x.Status,
           @cert = x.CertNo, @clsSt = c.Status, @pay = g.PayStatus
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    WHERE x.AttendeeId = @AttendeeId;
    IF @reg IS NULL THROW 50113, N'ไม่พบผู้เข้าอบรม', 1;
    IF @st <> 'A' THROW 50166, N'ผู้เรียนคนนี้ถอนตัวไปแล้ว', 1;
    IF @cert IS NOT NULL THROW 50167, N'ออกใบประกาศแล้ว ต้องยกเลิกใบประกาศก่อน', 1;
    SET @Action = UPPER(@Action);
    /* รุ่นที่จบแล้ว : เปลี่ยนชื่อได้เฉพาะคนที่ใบประกาศถูกยกเลิก (เพื่อออกใบใหม่ที่ชื่อถูก) */
    IF @clsSt = 'DONE' AND NOT (@Action = 'NAME' AND dbo.fn_Tr_Reopened(@AttendeeId) = 1)
        THROW 50142, N'ปิดรุ่นแล้ว ต้องยกเลิกใบประกาศก่อนแก้ผล', 1;
    IF @clsSt = 'CANCEL' THROW 50174, N'รุ่นนี้ยกเลิกแล้ว', 1;
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50168, N'กรุณาระบุเหตุผล', 1;

    IF @Action = 'NAME'
    BEGIN
        IF NULLIF(LTRIM(@FullName), N'') IS NULL THROW 50169, N'กรุณาระบุชื่อ', 1;
        BEGIN TRAN;
            INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
            SELECT 'ATT', CONVERT(NVARCHAR(30), @AttendeeId), 'NAME',
                   (SELECT x.AttendeeId, x.RegId, x.FullName, x.Position, x.Email FROM dbo.Tr_Attendee x WHERE x.AttendeeId = @AttendeeId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
                   LTRIM(@Reason), @User;
            UPDATE dbo.Tr_Attendee
               SET FullName = LEFT(LTRIM(@FullName), 150),
                   Position = COALESCE(LEFT(NULLIF(LTRIM(@Position), N''), 100), Position),
                   Email = COALESCE(NULLIF(LTRIM(@Email), ''), Email),
                   ChangeNote = LEFT(LTRIM(@Reason), 200)
             WHERE AttendeeId = @AttendeeId;
        COMMIT;
        RETURN;
    END

    /* ย้ายรุ่น / ถอนตัวเปลี่ยนยอดของใบ : ใบที่วางบิลแล้วต้องล้างการวางบิลก่อน */
    IF @Action IN ('MOVE', 'CANCEL') AND @pay <> ''
        THROW 51502, N'วางบิลแล้ว ยอดล็อกตามใบแจ้งหนี้ ต้องล้างการวางบิลก่อน', 1;

    IF @Action = 'MOVE'
    BEGIN
        DECLARE @toCourse INT, @toSt VARCHAR(10), @toType CHAR(1), @seats SMALLINT, @used INT, @share DECIMAL(12,2), @alive INT, @price DECIMAL(12,2);
        SELECT @toCourse = CourseId, @toSt = Status, @toType = ClassType, @seats = Seats, @price = Price
        FROM dbo.Tr_Class WHERE ClassNo = @ToClass;
        IF @toSt IS NULL OR @toSt <> 'OPEN' THROW 50170, N'รุ่นปลายทางไม่เปิดรับ', 1;
        IF @toCourse <> @course THROW 50171, N'ย้ายได้เฉพาะรุ่นหลักสูตรเดียวกัน', 1;
        IF @ToClass = @class THROW 50172, N'เป็นรุ่นเดิม', 1;
        SELECT @used = COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
        WHERE g.ClassNo = @ToClass AND x.Status = 'A';
        IF @toType = 'P' AND @used + 1 > @seats THROW 50102, N'ที่นั่งไม่พอ', 1;
        SELECT @alive = COUNT(*) FROM dbo.Tr_Attendee WHERE RegId = @reg AND Status = 'A';
        SELECT @share = CASE WHEN @alive > 0 THEN Amount / @alive ELSE 0 END FROM dbo.Tr_Registration WHERE RegId = @reg;
        BEGIN TRAN;
            INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
            SELECT 'REG', CONVERT(NVARCHAR(30), @reg), 'MOVE',
                   (SELECT g.*, Mover = @AttendeeId, ToClass = @ToClass FROM dbo.Tr_Registration g WHERE g.RegId = @reg FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
                   LTRIM(@Reason), @User;
            IF @alive = 1
                UPDATE dbo.Tr_Registration SET ClassNo = @ToClass WHERE RegId = @reg;
            ELSE
            BEGIN
                DECLARE @cid VARCHAR(20), @src VARCHAR(5), @ref NVARCHAR(100), @new INT;
                SELECT @cid = CustomerId, @src = Source, @ref = ReferSaleName FROM dbo.Tr_Registration WHERE RegId = @reg;
                INSERT dbo.Tr_Registration (ClassNo, CustomerId, Source, ReferSaleName, Amount, ListAmount)
                VALUES (@ToClass, @cid, @src, @ref, CASE WHEN @toType = 'P' THEN @price ELSE @share END, CASE WHEN @toType = 'P' THEN @price ELSE @share END);
                SET @new = SCOPE_IDENTITY();
                UPDATE dbo.Tr_Attendee SET RegId = @new WHERE AttendeeId = @AttendeeId;
                UPDATE dbo.Tr_Registration SET Amount = Amount - @share, ListAmount = ISNULL(ListAmount, Amount) - @share WHERE RegId = @reg;
            END
            UPDATE dbo.Tr_Attendee SET ChangeNote = LEFT(N'ย้ายรุ่น: ' + LTRIM(@Reason), 200) WHERE AttendeeId = @AttendeeId;
        COMMIT;
        RETURN;
    END

    IF @Action = 'CANCEL'
    BEGIN
        DECLARE @free INT = ISNULL((SELECT TRY_CAST(SettingValue AS INT) FROM dbo.Tr_Setting WHERE SettingKey = 'CancelFreeDays'), 7);
        DECLARE @days INT = DATEDIFF(DAY, CAST(GETDATE() AS DATE), @start);
        DECLARE @head DECIMAL(12,2), @n INT, @refund DECIMAL(12,2);
        SELECT @n = COUNT(*) FROM dbo.Tr_Attendee WHERE RegId = @reg AND Status = 'A';
        SELECT @head = CASE WHEN @n > 0 THEN Amount / @n ELSE 0 END FROM dbo.Tr_Registration WHERE RegId = @reg;
        SET @refund = CASE WHEN @days >= @free THEN @head ELSE 0 END;
        BEGIN TRAN;
            INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
            SELECT 'REG', CONVERT(NVARCHAR(30), @reg), 'CANCEL',
                   (SELECT g.*, Leaver = @AttendeeId FROM dbo.Tr_Registration g WHERE g.RegId = @reg FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
                   LTRIM(@Reason), @User;
            UPDATE dbo.Tr_Attendee SET Status = 'W', ChangeNote = LEFT(LTRIM(@Reason), 200) WHERE AttendeeId = @AttendeeId;
            UPDATE dbo.Tr_Registration SET Amount = CASE WHEN Amount - @refund < 0 THEN 0 ELSE Amount - @refund END WHERE RegId = @reg;
        COMMIT;
        RETURN;
    END
    ;THROW 50173, N'ไม่รู้จักรายการที่ขอแก้', 1;
END
GO

/* ---------- 5. แก้ / เพิ่มคน / ยกเลิกการลงทะเบียน ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_EditReg
    @RegId INT, @CustomerId VARCHAR(20) = NULL, @Source VARCHAR(5) = NULL,
    @ReferSaleName NVARCHAR(100) = NULL, @SetRefer BIT = 0, @Reason NVARCHAR(300) = NULL, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51500, N'กรุณาใส่เหตุผล', 1;
    DECLARE @cid VARCHAR(20), @src VARCHAR(5), @ref NVARCHAR(100), @pay VARCHAR(5), @amt DECIMAL(12,2),
            @paid DATE, @inv DATE, @start DATE, @clsSt VARCHAR(10);
    SELECT @cid = g.CustomerId, @src = g.Source, @ref = g.ReferSaleName, @pay = g.PayStatus, @amt = g.Amount,
           @paid = g.PaidDate, @inv = g.InvoiceDate, @start = c.StartDate, @clsSt = c.Status
    FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo WHERE g.RegId = @RegId;
    IF @cid IS NULL THROW 50611, N'ไม่พบการลงทะเบียน', 1;
    SET @CustomerId = NULLIF(LTRIM(RTRIM(@CustomerId)), '');
    SET @Source = NULLIF(LTRIM(RTRIM(@Source)), '');
    SET @ReferSaleName = NULLIF(LTRIM(RTRIM(@ReferSaleName)), N'');
    IF @Source IS NOT NULL AND @Source NOT IN ('SALE', 'TEAM', 'WEB') THROW 51515, N'ที่มาของผู้สมัครไม่ถูกต้อง', 1;
    IF @CustomerId IS NOT NULL AND @CustomerId <> @cid
    BEGIN
        IF @pay <> '' THROW 51509, N'วางบิลแล้ว เปลี่ยนลูกค้าไม่ได้ (ต้องล้างการวางบิลก่อน)', 1;
        IF @clsSt = 'CANCEL' THROW 50174, N'รุ่นนี้ยกเลิกแล้ว', 1;
        IF NOT EXISTS (SELECT 1 FROM dbo.Cus_Party WHERE CustomerNo = @CustomerId AND IsActive = 1)
            THROW 50158, N'ไม่พบลูกค้า หรือรหัสนี้ปิดไปแล้ว', 1;
        EXEC dbo.sp_Cus_AssertCredit @CustomerId, @amt, NULL;
    END
    IF ISNULL(@SetRefer, 0) = 1 AND ISNULL(@ReferSaleName, N'') <> ISNULL(@ref, N'')
    BEGIN
        IF @ReferSaleName IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM dbo.Kpi_SalesPerson s WHERE s.IsActive = 1
              AND REPLACE(REPLACE(LOWER(s.SaleName), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@ReferSaleName), N' ', N''), N'.', N''))
            THROW 50159, N'ผู้แนะนำต้องเป็นชื่อ Sale ในระบบ', 1;
        /* เครดิตผู้แนะนำนับใน KPI : เดือนที่ปิด KPI แล้วเปลี่ยนไม่ได้ */
        IF dbo.fn_Kpi_MonthClosed(@start) = 1 OR dbo.fn_Kpi_MonthClosed(@inv) = 1 OR dbo.fn_Kpi_MonthClosed(@paid) = 1
            THROW 51516, N'เดือนนี้ปิด KPI แล้ว เปลี่ยนผู้แนะนำไม่ได้', 1;
    END
    BEGIN TRAN;
        INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT 'REG', CONVERT(NVARCHAR(30), @RegId), 'EDIT',
               (SELECT g.* FROM dbo.Tr_Registration g WHERE g.RegId = @RegId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @User;
        UPDATE dbo.Tr_Registration
           SET CustomerId = ISNULL(@CustomerId, CustomerId),
               Source = ISNULL(@Source, Source),
               ReferSaleName = CASE WHEN ISNULL(@SetRefer, 0) = 1 THEN @ReferSaleName ELSE ReferSaleName END
         WHERE RegId = @RegId;
    COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_AddAttendees
    @RegId INT, @Names NVARCHAR(MAX), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISJSON(@Names) <> 1 THROW 50157, N'ต้องมีชื่อผู้เข้าอบรม', 1;
    DECLARE @n INT = (SELECT COUNT(*) FROM OPENJSON(@Names) WITH (name NVARCHAR(150)) j WHERE NULLIF(LTRIM(j.name), N'') IS NOT NULL);
    IF @n < 1 THROW 50157, N'ต้องมีชื่อผู้เข้าอบรม', 1;
    DECLARE @class VARCHAR(20), @pay VARCHAR(5), @st VARCHAR(10), @type CHAR(1), @seats SMALLINT, @price DECIMAL(12,2), @pax INT;
    BEGIN TRAN;
        SELECT @class = g.ClassNo, @pay = g.PayStatus, @st = c.Status, @type = c.ClassType, @seats = c.Seats, @price = c.Price
        FROM dbo.Tr_Registration g WITH (UPDLOCK) JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo WHERE g.RegId = @RegId;
        IF @class IS NULL THROW 50611, N'ไม่พบการลงทะเบียน', 1;
        IF @st <> 'OPEN' THROW 50101, N'รอบอบรมไม่เปิดรับ', 1;
        IF @pay <> '' THROW 51502, N'วางบิลแล้ว ยอดล็อกตามใบแจ้งหนี้ ต้องล้างการวางบิลก่อน', 1;
        SELECT @pax = COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
        WHERE g.ClassNo = @class AND x.Status = 'A';
        IF @type = 'P' AND @pax + @n > @seats THROW 50102, N'ที่นั่งไม่พอ', 1;
        INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, ChangedBy)
        SELECT 'REG', CONVERT(NVARCHAR(30), @RegId), 'ADD',
               (SELECT g.*, Added = @n FROM dbo.Tr_Registration g WHERE g.RegId = @RegId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @User;
        INSERT dbo.Tr_Attendee (RegId, FullName, Position, Email)
        SELECT @RegId, LEFT(LTRIM(j.name), 150), j.position, j.email
        FROM OPENJSON(@Names) WITH (name NVARCHAR(150), position NVARCHAR(100), email VARCHAR(150)) j
        WHERE NULLIF(LTRIM(j.name), N'') IS NOT NULL;
        /* Public คิดรายหัว  In-house เหมาต่อรอบ (ยอดไม่เปลี่ยน) */
        IF @type = 'P'
            UPDATE dbo.Tr_Registration SET Amount = Amount + @price * @n, ListAmount = ISNULL(ListAmount, Amount) + @price * @n WHERE RegId = @RegId;
    COMMIT;
END
GO

/* ยกเลิกทั้งใบ (ยังไม่วางบิล) : ทุกคนเป็นถอนตัว ถอนก่อนเริ่มตาม CancelFreeDays ยอดเป็น 0 ไม่อย่างนั้นคงค่าอบรมไว้ */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_CancelReg
    @RegId INT, @Reason NVARCHAR(300), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51500, N'กรุณาใส่เหตุผล', 1;
    DECLARE @pay VARCHAR(5), @st VARCHAR(10), @start DATE, @alive INT;
    SELECT @pay = g.PayStatus, @st = c.Status, @start = c.StartDate
    FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo WHERE g.RegId = @RegId;
    IF @st IS NULL THROW 50611, N'ไม่พบการลงทะเบียน', 1;
    IF @st = 'DONE' THROW 50142, N'ปิดรุ่นแล้ว ต้องยกเลิกใบประกาศก่อนแก้ผล', 1;
    IF @st = 'CANCEL' THROW 50174, N'รุ่นนี้ยกเลิกแล้ว', 1;
    IF @pay <> '' THROW 51502, N'วางบิลแล้ว ยอดล็อกตามใบแจ้งหนี้ ต้องล้างการวางบิลก่อน', 1;
    IF EXISTS (SELECT 1 FROM dbo.Tr_Attendee WHERE RegId = @RegId AND CertNo IS NOT NULL)
        THROW 50167, N'ออกใบประกาศแล้ว ต้องยกเลิกใบประกาศก่อน', 1;
    SELECT @alive = COUNT(*) FROM dbo.Tr_Attendee WHERE RegId = @RegId AND Status = 'A';
    IF @alive = 0 THROW 51512, N'ใบนี้ไม่มีผู้เรียนที่ยังไม่ถอนตัว', 1;
    DECLARE @free INT = ISNULL((SELECT TRY_CAST(SettingValue AS INT) FROM dbo.Tr_Setting WHERE SettingKey = 'CancelFreeDays'), 7);
    BEGIN TRAN;
        INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT 'REG', CONVERT(NVARCHAR(30), @RegId), 'CANCEL',
               (SELECT g.* FROM dbo.Tr_Registration g WHERE g.RegId = @RegId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @User;
        UPDATE dbo.Tr_Attendee SET Status = 'W', ChangeNote = LEFT(LTRIM(@Reason), 200) WHERE RegId = @RegId AND Status = 'A';
        IF DATEDIFF(DAY, CAST(GETDATE() AS DATE), @start) >= @free
            UPDATE dbo.Tr_Registration SET Amount = 0 WHERE RegId = @RegId;
    COMMIT;
END
GO

/* ---------- 2. วางบิล / รับเงิน / ล้าง ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_SetBilling
    @RegId INT, @PayStatus VARCHAR(5), @InvoiceNo VARCHAR(30) = NULL, @InvoiceDate DATE = NULL,
    @PaidDate DATE = NULL, @ReceiptNo NVARCHAR(30) = NULL, @UserName NVARCHAR(100) = NULL,
    @VatAmt DECIMAL(12,2) = NULL, @WhtAmt DECIMAL(12,2) = NULL, @Reason NVARCHAR(300) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE), @cid VARCHAR(20), @cls VARCHAR(10), @oldNo VARCHAR(30), @oldDate DATE, @amt DECIMAL(12,2),
            @old VARCHAR(5), @oldPaid DATE, @oldKey NVARCHAR(30), @newKey NVARCHAR(30), @back BIT = 0;
    SET @PayStatus = ISNULL(@PayStatus, '');
    SET @InvoiceNo = NULLIF(LTRIM(RTRIM(@InvoiceNo)), '');
    SET @ReceiptNo = NULLIF(LTRIM(RTRIM(@ReceiptNo)), N'');
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    SELECT @cid = g.CustomerId, @cls = c.Status, @oldNo = g.InvoiceNo, @oldDate = g.InvoiceDate, @amt = g.Amount,
           @old = g.PayStatus, @oldPaid = g.PaidDate
    FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo WHERE g.RegId = @RegId;
    IF @cls IS NULL THROW 50611, N'ไม่พบการลงทะเบียน', 1;
    IF @PayStatus NOT IN ('', 'INV', 'PAID') THROW 50612, N'สถานะการชำระไม่ถูกต้อง', 1;
    IF @VatAmt < 0 OR @WhtAmt < 0 THROW 50178, N'ภาษีติดลบไม่ได้', 1;
    IF @WhtAmt IS NOT NULL AND @WhtAmt > @amt THROW 50179, N'หัก ณ ที่จ่ายมากกว่ายอดใบ', 1;
    IF @cls = 'CANCEL' AND @PayStatus <> '' THROW 50613, N'รุ่นนี้ยกเลิกแล้ว วางบิลหรือรับเงินไม่ได้', 1;
    IF @PayStatus = 'PAID' AND @InvoiceNo IS NULL SELECT @InvoiceNo = @oldNo, @InvoiceDate = ISNULL(@InvoiceDate, @oldDate);
    SET @oldKey = dbo.fn_Tr_InvKey(@RegId, @oldNo);
    SET @newKey = dbo.fn_Tr_InvKey(@RegId, CASE WHEN @PayStatus = '' THEN NULL ELSE @InvoiceNo END);

    /* ถอยสถานะ (รับเงินแล้ว → วางบิล / ยังไม่วางบิล, วางบิล → ยังไม่วางบิล) : ต้องมีเหตุผล ถอยจากรับเงินต้องเป็นผู้จัดการ */
    IF (@old = 'PAID' AND @PayStatus <> 'PAID') OR (@old = 'INV' AND @PayStatus = '') SET @back = 1;
    IF @back = 1
    BEGIN
        IF @Reason IS NULL THROW 51500, N'ล้างการวางบิลหรือถอยจากรับเงิน ต้องใส่เหตุผล', 1;
        IF @old = 'PAID' AND ISNULL(@IsMgr, 0) = 0 THROW 51503, N'ถอยจากรับเงินแล้วต้องเป็นผู้จัดการ', 1;
        IF @old = 'PAID' EXEC dbo.sp_Ac_AssertOpen @oldPaid;
        IF @PayStatus = '' EXEC dbo.sp_Ac_AssertOpen @oldDate;
    END
    /* มีรับเงินบางส่วนผูกกับเลขใบเดิม : เปลี่ยนเลขหรือล้างใบไม่ได้ ต้องยกเลิกรายการรับเงินที่หน้าบัญชีก่อน */
    IF @old <> '' AND @oldKey <> @newKey
       AND EXISTS (SELECT 1 FROM dbo.Ac_CashIn WHERE IsActive = 1 AND Biz = 'TRN' AND InvoiceNo = @oldKey)
       AND NOT EXISTS (SELECT 1 FROM dbo.Tr_Registration WHERE RegId <> @RegId AND PayStatus <> ''
                       AND dbo.fn_Tr_InvKey(RegId, InvoiceNo) = @oldKey)
        THROW 51504, N'ใบนี้มีรายการรับเงินบางส่วน ต้องยกเลิกรายการรับเงินที่หน้าบัญชีก่อน', 1;

    IF @PayStatus = 'INV' AND (@InvoiceNo IS NULL OR @InvoiceDate IS NULL)
        THROW 50614, N'วางบิลต้องใส่เลขและวันที่ใบแจ้งหนี้', 1;
    IF @PayStatus = 'PAID' AND @PaidDate IS NULL THROW 50615, N'รับเงินต้องใส่วันที่รับเงิน', 1;
    IF @InvoiceDate > @today OR @PaidDate > @today THROW 50616, N'วันที่ใบแจ้งหนี้ / วันรับเงินต้องไม่เกินวันนี้', 1;
    IF @PaidDate < @InvoiceDate THROW 50616, N'วันรับเงินต้องไม่ก่อนวันที่ใบแจ้งหนี้', 1;
    /* วันที่ใหม่ที่เพิ่งใส่ ต้องไม่อยู่ในเดือนที่ปิดบัญชีแล้ว */
    IF @PayStatus <> '' AND (@InvoiceDate <> @oldDate OR @oldDate IS NULL) EXEC dbo.sp_Ac_AssertOpen @InvoiceDate;
    IF @PayStatus = 'PAID' AND (@PaidDate <> @oldPaid OR @oldPaid IS NULL) EXEC dbo.sp_Ac_AssertOpen @PaidDate;
    IF @InvoiceNo IS NOT NULL AND @PayStatus <> '' AND (
         EXISTS (SELECT 1 FROM dbo.St_ItemTrack WHERE InvoiceNo = @InvoiceNo)
      OR EXISTS (SELECT 1 FROM dbo.Pd_SaleLine WHERE InvoiceNo = @InvoiceNo)
      OR EXISTS (SELECT 1 FROM dbo.Tr_Registration WHERE InvoiceNo = @InvoiceNo AND RegId <> @RegId AND CustomerId <> @cid))
        THROW 50617, N'เลขใบแจ้งหนี้นี้ใช้กับงานอื่นหรือลูกค้ารายอื่นแล้ว', 1;

    BEGIN TRAN;
        IF @old <> ''
            INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
            SELECT 'BILL', CONVERT(NVARCHAR(30), @RegId), CASE WHEN @back = 1 THEN 'CLEAR' ELSE 'EDIT' END,
                   (SELECT g.RegId, g.PayStatus, g.InvoiceNo, g.InvoiceDate, g.PaidDate, g.ReceiptNo, g.VatAmt, g.WhtAmt, g.BilledBy, g.Amount
                    FROM dbo.Tr_Registration g WHERE g.RegId = @RegId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @Reason, @UserName;
        IF @PayStatus = ''
            UPDATE dbo.Tr_Registration
               SET PayStatus = '', InvoiceNo = NULL, InvoiceDate = NULL, PaidDate = NULL, ReceiptNo = NULL, BilledBy = @UserName,
                   VatAmt = 0, WhtAmt = 0
             WHERE RegId = @RegId;
        ELSE
            UPDATE dbo.Tr_Registration
               SET PayStatus = @PayStatus, InvoiceNo = @InvoiceNo, InvoiceDate = @InvoiceDate,
                   PaidDate = CASE WHEN @PayStatus = 'PAID' THEN @PaidDate END,
                   ReceiptNo = CASE WHEN @PayStatus = 'PAID' THEN @ReceiptNo END,
                   BilledBy = @UserName,
                   VatAmt = COALESCE(@VatAmt, VatAmt), WhtAmt = COALESCE(@WhtAmt, WhtAmt)
             WHERE RegId = @RegId;
    COMMIT;
END
GO

/* ของเดิมจาก Training_Management : เปลี่ยนสถานะโดยไม่ตรวจอะไร ไม่มีหน้าจอใช้แล้ว */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_SetPay @RegId INT, @PayStatus VARCHAR(5)
AS
BEGIN
    SET NOCOUNT ON;
    THROW 51517, N'ใช้ sp_Tr_SetBilling (วางบิล / รับเงิน / ล้าง พร้อมตรวจเหตุผลและเดือนปิด)', 1;
END
GO

/* ---------- 3. ยกเลิกรุ่น ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_CancelClass
    @ClassNo VARCHAR(20), @Reason NVARCHAR(200), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50154, N'กรุณาระบุเหตุผลที่ยกเลิก', 1;
    DECLARE @st VARCHAR(10), @course INT, @type CHAR(1), @next VARCHAR(20), @moved INT = 0, @left INT = 0;
    SELECT @st = Status, @course = CourseId, @type = ClassType FROM dbo.Tr_Class WHERE ClassNo = @ClassNo;
    IF @st IS NULL THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    IF @st <> 'OPEN' THROW 50155, N'ยกเลิกได้เฉพาะรุ่นที่ยังเปิดรับ', 1;
    IF EXISTS (SELECT 1 FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
               WHERE g.ClassNo = @ClassNo AND x.CertNo IS NOT NULL)
        THROW 50156, N'มีใบประกาศแล้ว ยกเลิกรุ่นไม่ได้', 1;

    SELECT TOP (1) @next = n.ClassNo
    FROM dbo.Tr_Class n
    WHERE n.CourseId = @course AND n.Status = 'OPEN' AND n.ClassType = 'P' AND n.ClassNo <> @ClassNo
      AND n.StartDate >= CAST(GETDATE() AS DATE)
    ORDER BY n.StartDate;

    /* ใบที่วางบิล / รับเงินแล้วและไม่มีผู้เรียนเหลือ (ย้ายไม่ได้) จะค้างในรุ่นที่ยกเลิก แล้วหายจากลูกหนี้และรายได้ */
    IF EXISTS (SELECT 1 FROM dbo.Tr_Registration g WHERE g.ClassNo = @ClassNo AND g.PayStatus <> ''
               AND (@type <> 'P' OR @next IS NULL
                    OR NOT EXISTS (SELECT 1 FROM dbo.Tr_Attendee x WHERE x.RegId = g.RegId AND x.Status = 'A')))
        THROW 51505, N'มีใบที่วางบิลหรือรับเงินแล้วในรุ่นนี้ ต้องล้างการวางบิล (หรือย้ายผู้เรียน) ก่อนยกเลิกรุ่น', 1;

    BEGIN TRAN;
        INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT 'CLASS', @ClassNo, 'CANCEL',
               (SELECT c.ClassNo, c.Status, c.StartDate, c.Days, c.TrainerId, c.Seats, c.Price,
                       Regs = (SELECT g.RegId, g.CustomerId, g.Amount, g.PayStatus FROM dbo.Tr_Registration g WHERE g.ClassNo = c.ClassNo FOR JSON PATH)
                FROM dbo.Tr_Class c WHERE c.ClassNo = @ClassNo FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
               LTRIM(@Reason), @User;
        DECLARE @reg INT, @pax INT, @used INT, @seats SMALLINT, @pay VARCHAR(5);
        DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
            SELECT g.RegId, COUNT(*), MAX(g.PayStatus) FROM dbo.Tr_Registration g
            JOIN dbo.Tr_Attendee x ON x.RegId = g.RegId AND x.Status = 'A'
            WHERE g.ClassNo = @ClassNo GROUP BY g.RegId;
        OPEN cur;
        FETCH NEXT FROM cur INTO @reg, @pax, @pay;
        WHILE @@FETCH_STATUS = 0
        BEGIN
            SET @used = 0; SET @seats = NULL;
            IF @type = 'P' AND @next IS NOT NULL
                SELECT @seats = Seats,
                       @used = (SELECT COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
                                WHERE g.ClassNo = @next AND x.Status = 'A')
                FROM dbo.Tr_Class WHERE ClassNo = @next;
            IF @type = 'P' AND @next IS NOT NULL AND @used + @pax <= @seats
            BEGIN
                UPDATE dbo.Tr_Registration SET ClassNo = @next WHERE RegId = @reg;
                SET @moved += @pax;
            END
            ELSE
            BEGIN
                IF @pay <> '' THROW 51505, N'ที่นั่งรุ่นถัดไปไม่พอสำหรับใบที่วางบิลแล้ว ต้องล้างการวางบิล (หรือย้ายผู้เรียน) ก่อนยกเลิกรุ่น', 1;
                SET @left += @pax;
            END
            FETCH NEXT FROM cur INTO @reg, @pax, @pay;
        END
        CLOSE cur; DEALLOCATE cur;

        UPDATE dbo.Tr_Class SET Status = 'CANCEL', CancelReason = LEFT(LTRIM(@Reason), 200) WHERE ClassNo = @ClassNo;

        IF OBJECT_ID('dbo.Crm_Activity') IS NOT NULL
            INSERT dbo.Crm_Activity (CustomerNo, Kind, ActDate, Subject, Detail, NextDate, NextAction, SaleName, CreatedBy)
            SELECT DISTINCT g.CustomerId, 'NOTE', CAST(GETDATE() AS DATE),
                   N'รุ่นอบรม ' + @ClassNo + N' ยกเลิก',
                   LEFT(LTRIM(@Reason) + CASE WHEN @next IS NULL THEN N' ยังไม่มีรุ่นถัดไป'
                        WHEN g.ClassNo = @next THEN N' ย้ายไปรุ่น ' + @next ELSE N' ที่นั่งรุ่นถัดไปไม่พอ' END, 2000),
                   CAST(GETDATE() AS DATE), N'แจ้งลูกค้าเรื่องการยกเลิกหรือเลื่อนรุ่น',
                   sp.SaleName, ISNULL(@User, N'ระบบ')
            FROM dbo.Tr_Registration g
            LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
            LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID
            WHERE g.ClassNo IN (@ClassNo, @next) AND (g.ClassNo = @ClassNo OR @moved > 0);

        IF OBJECT_ID('dbo.Sys_Notify') IS NOT NULL
            INSERT dbo.Sys_Notify (LoginName, Kind, Title, Body, Href, DocRef, Source)
            SELECT DISTINCT u.LoginName, 'TRAIN_CANCEL',
                   N'รุ่นอบรมยกเลิก ' + @ClassNo,
                   LEFT(LTRIM(@Reason), 500),
                   N'/training/today.html',
                   @ClassNo + N':' + g.CustomerId,
                   'SYS'
            FROM dbo.Tr_Registration g
            JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
            JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID
            JOIN dbo.Sys_User u ON u.IsActive = 1
             AND REPLACE(REPLACE(LOWER(u.SaleName), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(s.SaleName), N' ', N''), N'.', N'')
            WHERE g.ClassNo IN (@ClassNo, @next);
    COMMIT;
    SELECT Moved = @moved, LeftBehind = @left, NextClass = @next;
END
GO

/* ---------- 4. ใบประกาศ / ผลอบรม ---------- */
/* ยกเลิกใบประกาศ : รุ่นยังจบอยู่ คนที่ใบถูกยกเลิกแก้ผล / ชื่อได้ แล้วออกใบใหม่ (sp_Tr_IssueCertificates ออกให้เฉพาะคนที่ยังไม่มีใบ) */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_VoidCertificate
    @AttendeeId INT, @Reason NVARCHAR(200), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50176, N'กรุณาระบุเหตุผลที่ยกเลิกใบประกาศ', 1;
    DECLARE @no VARCHAR(20);
    SELECT @no = x.CertNo FROM dbo.Tr_Attendee x WHERE x.AttendeeId = @AttendeeId;
    IF @no IS NULL THROW 50177, N'ผู้เรียนคนนี้ยังไม่มีใบประกาศ', 1;
    BEGIN TRAN;
        INSERT dbo.Tr_CertVoid (AttendeeId, CertNo, Reason, VoidBy) VALUES (@AttendeeId, @no, LEFT(LTRIM(@Reason), 200), @User);
        UPDATE dbo.Tr_Attendee SET CertNo = NULL, CertIssueDate = NULL, CertExpireDate = NULL WHERE AttendeeId = @AttendeeId;
    COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_SetResult
    @AttendeeId INT, @Attended BIT, @Score DECIMAL(5,1) = NULL, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @st VARCHAR(10), @cert VARCHAR(20), @a BIT, @s DECIMAL(5,1);
    SELECT @st = c.Status, @cert = x.CertNo, @a = x.Attended, @s = x.Score
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    WHERE x.AttendeeId = @AttendeeId AND x.Status = 'A';
    IF @st IS NULL THROW 50113, N'ไม่พบผู้เข้าอบรม', 1;
    IF @cert IS NOT NULL OR (@st = 'DONE' AND dbo.fn_Tr_Reopened(@AttendeeId) = 0)
        THROW 50142, N'ปิดรุ่นแล้ว ต้องยกเลิกใบประกาศก่อนแก้ผล', 1;
    IF @st = 'CANCEL' THROW 50174, N'รุ่นนี้ยกเลิกแล้ว', 1;
    IF EXISTS (SELECT @a, @s EXCEPT SELECT @Attended, @Score)
    BEGIN
        BEGIN TRAN;
            IF @a IS NOT NULL OR @s IS NOT NULL
                INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, ChangedBy)
                VALUES ('RESULT', CONVERT(NVARCHAR(30), @AttendeeId), 'EDIT',
                        (SELECT Attended = @a, Score = @s FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @User);
            UPDATE dbo.Tr_Attendee SET Attended = @Attended, Score = @Score WHERE AttendeeId = @AttendeeId;
        COMMIT;
    END
END
GO

/* บันทึกผลทั้งรุ่น : แถวที่ไม่เปลี่ยนข้ามไป  แถวที่เปลี่ยนต้องยังไม่มีใบประกาศ (รุ่นที่จบแล้วแก้ได้เฉพาะคนที่ใบถูกยกเลิก) */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_SaveResults
    @ClassNo VARCHAR(20), @Rows NVARCHAR(MAX), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @st VARCHAR(10) = (SELECT Status FROM dbo.Tr_Class WHERE ClassNo = @ClassNo);
    IF @st IS NULL THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    IF @st = 'CANCEL' THROW 50174, N'รุ่นนี้ยกเลิกแล้ว', 1;
    IF ISJSON(@Rows) <> 1 THROW 50125, N'ผลอบรมไม่ถูกต้อง', 1;
    DECLARE @chg TABLE (AttendeeId INT PRIMARY KEY, Attended BIT NULL, Score DECIMAL(5,1) NULL, Position NVARCHAR(100) NULL, Locked BIT, HasCert BIT);
    INSERT @chg
    SELECT x.AttendeeId,
           CASE WHEN EXISTS (SELECT 1 FROM dbo.Tr_AttendDay d WHERE d.AttendeeId = x.AttendeeId) THEN x.Attended
                ELSE CASE j.attended WHEN '' THEN NULL WHEN '1' THEN 1 WHEN '0' THEN 0 ELSE x.Attended END END,
           TRY_CONVERT(DECIMAL(5, 1), NULLIF(j.score, '')),
           LEFT(NULLIF(LTRIM(RTRIM(j.position)), ''), 100),
           CASE WHEN @st = 'DONE' AND dbo.fn_Tr_Reopened(x.AttendeeId) = 0 THEN 1 ELSE 0 END,
           CASE WHEN x.CertNo IS NOT NULL THEN 1 ELSE 0 END
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    JOIN OPENJSON(@Rows) WITH (id INT '$.id', attended NVARCHAR(5) '$.attended', score NVARCHAR(20) '$.score', position NVARCHAR(100) '$.position') j
      ON j.id = x.AttendeeId
    WHERE g.ClassNo = @ClassNo AND x.Status = 'A';
    /* เหลือเฉพาะแถวที่ค่าเปลี่ยน */
    DELETE c FROM @chg c JOIN dbo.Tr_Attendee x ON x.AttendeeId = c.AttendeeId
    WHERE NOT EXISTS (SELECT c.Attended, c.Score, c.Position EXCEPT SELECT x.Attended, x.Score, x.Position);
    IF EXISTS (SELECT 1 FROM @chg WHERE HasCert = 1)
        THROW 50143, N'ผู้เรียนคนนี้มีใบประกาศแล้ว ต้องยกเลิกใบประกาศก่อนแก้คะแนน', 1;
    IF EXISTS (SELECT 1 FROM @chg WHERE Locked = 1)
        THROW 50142, N'ปิดรุ่นแล้ว ต้องยกเลิกใบประกาศก่อนแก้ผล', 1;
    IF NOT EXISTS (SELECT 1 FROM @chg) RETURN;
    BEGIN TRAN;
        INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, ChangedBy)
        SELECT 'RESULT', CONVERT(NVARCHAR(30), x.AttendeeId), 'EDIT',
               (SELECT x.Attended, x.Score, x.Position FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @User
        FROM dbo.Tr_Attendee x JOIN @chg c ON c.AttendeeId = x.AttendeeId
        WHERE x.Attended IS NOT NULL OR x.Score IS NOT NULL;
        UPDATE x SET Attended = c.Attended, Score = c.Score, Position = c.Position
        FROM dbo.Tr_Attendee x JOIN @chg c ON c.AttendeeId = x.AttendeeId;
    COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_SaveAttendance
    @ClassNo VARCHAR(20), @DayNo TINYINT, @Rows NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @days TINYINT, @st VARCHAR(10), @pct INT;
    SELECT @days = Days, @st = Status FROM dbo.Tr_Class WHERE ClassNo = @ClassNo;
    IF @st IS NULL THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    IF @st = 'CANCEL' THROW 50174, N'รุ่นนี้ยกเลิกแล้ว', 1;
    IF @st = 'DONE' AND NOT EXISTS (
        SELECT 1 FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
        WHERE g.ClassNo = @ClassNo AND x.Status = 'A' AND dbo.fn_Tr_Reopened(x.AttendeeId) = 1)
        THROW 50142, N'ปิดรุ่นแล้ว ต้องยกเลิกใบประกาศก่อนแก้ผล', 1;
    IF @DayNo IS NULL OR @DayNo < 1 OR @DayNo > @days THROW 50175, N'วันที่เข้าเรียนไม่อยู่ในช่วงของรุ่น', 1;
    IF ISJSON(@Rows) <> 1 THROW 50125, N'ผลอบรมไม่ถูกต้อง', 1;
    SET @pct = ISNULL((SELECT TRY_CAST(SettingValue AS INT) FROM dbo.Tr_Setting WHERE SettingKey = 'AttendPct'), 80);
    /* รุ่นที่จบแล้ว : เฉพาะคนที่ใบประกาศถูกยกเลิก */
    MERGE dbo.Tr_AttendDay AS t
    USING (
        SELECT j.id AttendeeId, CASE WHEN j.present IN ('1', 'true') THEN 1 ELSE 0 END Present
        FROM OPENJSON(@Rows) WITH (id INT '$.id', present NVARCHAR(5) '$.present') j
        JOIN dbo.Tr_Attendee x ON x.AttendeeId = j.id
        JOIN dbo.Tr_Registration g ON g.RegId = x.RegId AND g.ClassNo = @ClassNo
        WHERE x.Status = 'A' AND x.CertNo IS NULL AND (@st = 'OPEN' OR dbo.fn_Tr_Reopened(x.AttendeeId) = 1)
    ) s ON t.AttendeeId = s.AttendeeId AND t.DayNo = @DayNo
    WHEN MATCHED THEN UPDATE SET Present = s.Present
    WHEN NOT MATCHED THEN INSERT (AttendeeId, DayNo, Present) VALUES (s.AttendeeId, @DayNo, s.Present);

    UPDATE x
       SET Attended = CASE WHEN d.N * 100 >= @days * @pct THEN 1 ELSE 0 END
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId AND g.ClassNo = @ClassNo
    JOIN (SELECT AttendeeId, N = SUM(CASE WHEN Present = 1 THEN 1 ELSE 0 END) FROM dbo.Tr_AttendDay GROUP BY AttendeeId) d
      ON d.AttendeeId = x.AttendeeId
    WHERE x.Status = 'A' AND x.CertNo IS NULL AND (@st = 'OPEN' OR dbo.fn_Tr_Reopened(x.AttendeeId) = 1);
END
GO

/* ---------- 9. ต้นทุนรุ่น / วิทยากรซ้อนวัน ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_SetClassCost
    @ClassNo VARCHAR(20), @Trainer DECIMAL(12,2) = 0, @Venue DECIMAL(12,2) = 0,
    @Food DECIMAL(12,2) = 0, @Doc DECIMAL(12,2) = 0, @Other DECIMAL(12,2) = 0,
    @Reason NVARCHAR(300) = NULL, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Trainer < 0 OR @Venue < 0 OR @Food < 0 OR @Doc < 0 OR @Other < 0 THROW 50126, N'ต้นทุนติดลบไม่ได้', 1;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    DECLARE @st VARCHAR(10), @t DECIMAL(12,2), @v DECIMAL(12,2), @f DECIMAL(12,2), @d DECIMAL(12,2), @o DECIMAL(12,2);
    SELECT @st = Status, @t = CostTrainer, @v = CostVenue, @f = CostFoodPPD, @d = CostDocPP, @o = CostOther
    FROM dbo.Tr_Class WHERE ClassNo = @ClassNo;
    IF @st IS NULL THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    SELECT @Trainer = ISNULL(@Trainer, 0), @Venue = ISNULL(@Venue, 0), @Food = ISNULL(@Food, 0), @Doc = ISNULL(@Doc, 0), @Other = ISNULL(@Other, 0);
    IF @t = @Trainer AND @v = @Venue AND @f = @Food AND @d = @Doc AND @o = @Other RETURN;
    IF @st <> 'OPEN' AND @Reason IS NULL THROW 51513, N'แก้ต้นทุนรุ่นที่จบหรือยกเลิกแล้วต้องใส่เหตุผล', 1;
    BEGIN TRAN;
        INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT 'COST', @ClassNo, 'EDIT',
               (SELECT Status = @st, CostTrainer = @t, CostVenue = @v, CostFoodPPD = @f, CostDocPP = @d, CostOther = @o FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
               @Reason, @User;
        UPDATE dbo.Tr_Class
           SET CostTrainer = @Trainer, CostVenue = @Venue, CostFoodPPD = @Food, CostDocPP = @Doc, CostOther = @Other
         WHERE ClassNo = @ClassNo;
    COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_AssertTrainerFree
    @TrainerId INT, @StartDate DATE, @Days TINYINT, @ClassNo VARCHAR(20) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @TrainerId IS NULL RETURN;
    DECLARE @end DATE = DATEADD(DAY, ISNULL(@Days, 1) - 1, @StartDate), @other VARCHAR(20), @msg NVARCHAR(200);
    SELECT TOP (1) @other = c.ClassNo FROM dbo.Tr_Class c
    WHERE c.TrainerId = @TrainerId AND c.Status <> 'CANCEL' AND c.ClassNo <> ISNULL(@ClassNo, '')
      AND c.StartDate <= @end AND @StartDate <= c.EndDate
    ORDER BY c.StartDate;
    IF @other IS NOT NULL
    BEGIN
        SET @msg = N'วิทยากรคนนี้สอนรุ่น ' + @other + N' ในช่วงวันเดียวกันแล้ว';
        THROW 51508, @msg, 1;
    END
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_OpenClass
  @CourseId INT, @ClassType CHAR(1), @StartDate DATE, @Days TINYINT=1, @Venue NVARCHAR(200)=NULL,
  @TrainerId INT=NULL, @Seats SMALLINT=NULL, @Price DECIMAL(12,2)=NULL, @CustomerId VARCHAR(20)=NULL,
  @User NVARCHAR(50)=NULL, @ClassNo VARCHAR(20)=NULL OUTPUT
AS
BEGIN
  SET XACT_ABORT ON;
  DECLARE @act BIT = (SELECT Active FROM dbo.Tr_Course WHERE CourseId = @CourseId);
  IF @act IS NULL THROW 50136, N'ไม่พบหลักสูตร', 1;
  IF @act = 0 THROW 50136, N'หลักสูตรนี้เลิกใช้แล้ว เปิดรุ่นใหม่ไม่ได้', 1;
  IF @TrainerId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Tr_Trainer WHERE TrainerId = @TrainerId)
      THROW 50117, N'ไม่พบวิทยากร', 1;
  DECLARE @yy CHAR(2)=RIGHT(CAST(YEAR(@StartDate) AS VARCHAR),2);
  BEGIN TRAN;
    EXEC dbo.sp_Tr_AssertTrainerFree @TrainerId, @StartDate, @Days, NULL;
    SELECT @ClassNo='TR'+@yy+'-'+RIGHT('000'+CAST(ISNULL(MAX(CAST(SUBSTRING(ClassNo,6,3) AS INT)),0)+1 AS VARCHAR),3)
      FROM dbo.Tr_Class WITH (TABLOCKX) WHERE ClassNo LIKE 'TR'+@yy+'-%';
    IF @ClassNo IS NULL SET @ClassNo = 'TR' + @yy + '-001';
    INSERT dbo.Tr_Class(ClassNo,CourseId,ClassType,StartDate,Days,Venue,TrainerId,Seats,Price,CustomerId,CreatedBy)
    SELECT @ClassNo,@CourseId,@ClassType,@StartDate,@Days,@Venue,@TrainerId,ISNULL(@Seats,DefaultSeats),
           ISNULL(@Price,CASE WHEN @ClassType='I' THEN InhousePrice ELSE PublicPrice END),@CustomerId,@User
      FROM dbo.Tr_Course WHERE CourseId=@CourseId;
  COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_SaveClass
    @ClassNo VARCHAR(20), @StartDate DATE, @Days TINYINT, @Venue NVARCHAR(200) = NULL,
    @TrainerId INT = NULL, @Seats SMALLINT = NULL, @Price DECIMAL(12,2) = NULL, @User NVARCHAR(50) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @st VARCHAR(10), @pax INT;
    SELECT @st = Status FROM dbo.Tr_Class WHERE ClassNo = @ClassNo;
    IF @st IS NULL THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    IF @st <> 'OPEN' THROW 50150, N'แก้ได้เฉพาะรุ่นที่ยังเปิดรับ', 1;
    IF @StartDate IS NULL OR @Days IS NULL OR @Days < 1 OR @Days > 30 THROW 50151, N'วันเริ่มหรือจำนวนวันไม่ถูกต้อง', 1;
    SELECT @pax = COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    WHERE g.ClassNo = @ClassNo AND x.Status = 'A';
    IF @Seats IS NOT NULL AND @Seats < @pax THROW 50152, N'ที่นั่งน้อยกว่าผู้เรียนที่ลงไว้แล้ว', 1;
    IF @Price IS NOT NULL AND @Price < 0 THROW 50153, N'ราคาติดลบไม่ได้', 1;
    IF @TrainerId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Tr_Trainer WHERE TrainerId = @TrainerId)
        THROW 50117, N'ไม่พบวิทยากร', 1;
    BEGIN TRAN;
        EXEC dbo.sp_Tr_AssertTrainerFree @TrainerId, @StartDate, @Days, @ClassNo;
        INSERT dbo.Tr_EditHist (Tbl, RowId, Action, OldJson, ChangedBy)
        SELECT 'CLASS', @ClassNo, 'EDIT',
               (SELECT c.ClassNo, c.StartDate, c.Days, c.Venue, c.TrainerId, c.Seats, c.Price FROM dbo.Tr_Class c WHERE c.ClassNo = @ClassNo FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
               @User;
        UPDATE dbo.Tr_Class
           SET StartDate = @StartDate, Days = @Days, Venue = NULLIF(LTRIM(@Venue), N''),
               TrainerId = @TrainerId, Seats = ISNULL(@Seats, Seats), Price = ISNULL(@Price, Price)
         WHERE ClassNo = @ClassNo;
    COMMIT;
END
GO

/* ---------- 7. รายรับอบรมนับรับบางส่วน ---------- */
/* เงินที่รับแล้ว : ทุกหน้ารายได้ งบ และธนาคารอ่านจากที่นี่
   สอบเทียบใช้เลข RV ที่ซิงก์  สินค้าใช้ Ac_CashIn
   อบรม : รับบางส่วน (Ac_CashIn TRN) นับตามวันที่รับ  ใบที่รับครบแล้ว (PAID) นับส่วนที่เหลือตามวันรับเงินของใบ
   รับบางส่วนของสอบเทียบก่อนมีเลข RV นับจาก Ac_CashIn และตัดออกเมื่อเลข RV มาแล้ว เพื่อไม่นับสองครั้ง */
CREATE OR ALTER VIEW dbo.v_Ac_Receipt
AS
SELECT Biz = CONVERT(CHAR(3), 'CAL'), InvoiceNo = t.InvoiceNo, ReceiptNo = MIN(t.TaxInvoiceNo),
       PaidDate = MIN(t.TaxInvoiceDate), Amount = CAST(SUM(ISNULL(t.UnitPrice, 0)) AS DECIMAL(18,2)),
       Wht = CAST(ISNULL(MAX(w.Wht), 0) AS DECIMAL(18,2)),
       Discount = CAST(0 AS DECIMAL(18,2)), Fee = CAST(ISNULL(MAX(w.Fee), 0) AS DECIMAL(18,2)),
       CustomerID = MIN(t.CustomerID),
       Kind = CASE WHEN MAX(CASE WHEN qn.QuotationType = 'Repair' THEN 1 ELSE 0 END) = 1 THEN 'repair'
                   WHEN MAX(CASE WHEN cd.OnSiteDate IS NOT NULL THEN 1 ELSE 0 END) = 1 THEN 'onSite'
                   ELSE 'inLab' END
FROM dbo.St_ItemTrack t
OUTER APPLY (SELECT TOP (1) qn.QuotationType FROM dbo.Qt_Quotation qn WHERE qn.QNNo = t.QNNo) qn
OUTER APPLY (SELECT TOP (1) cd.OnSiteDate FROM dbo.Qt_CostDetail cd WHERE cd.QNNo = t.QNNo AND cd.OnSiteDate IS NOT NULL) cd
LEFT JOIN (
    SELECT InvoiceNo, Wht = SUM(Wht), Fee = SUM(Fee) FROM dbo.Ac_CashIn WHERE IsActive = 1 AND Biz = 'CAL' GROUP BY InvoiceNo
) w ON w.InvoiceNo = t.InvoiceNo
WHERE NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NOT NULL AND t.TaxInvoiceDate IS NOT NULL
GROUP BY t.InvoiceNo
UNION ALL
SELECT Biz, InvoiceNo, ReceiptNo, PaidDate, Amount, Wht, Discount, Fee, NULL, 'product'
FROM dbo.Ac_CashIn
WHERE IsActive = 1 AND Biz = 'PRD'
UNION ALL
SELECT 'CAL', InvoiceNo, ReceiptNo, PaidDate, Amount, Wht, Discount, Fee, NULL, 'inLab'
FROM dbo.Ac_CashIn c
WHERE c.IsActive = 1 AND c.Biz = 'CAL'
  AND NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = c.InvoiceNo AND NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NOT NULL)
UNION ALL
SELECT 'TRN', c.InvoiceNo, c.ReceiptNo, c.PaidDate, c.Amount, c.Wht, c.Discount, c.Fee,
       CONVERT(NVARCHAR(20), (SELECT TOP (1) g.CustomerId FROM dbo.Tr_Registration g
                              WHERE dbo.fn_Tr_InvKey(g.RegId, g.InvoiceNo) = c.InvoiceNo ORDER BY g.RegId)), 'training'
FROM dbo.Ac_CashIn c
WHERE c.IsActive = 1 AND c.Biz = 'TRN'
UNION ALL
SELECT 'TRN', k.InvoiceNo,
       MIN(CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.ReceiptNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))),
       MIN(g.PaidDate), CAST(SUM(ISNULL(g.Amount, 0)) - ISNULL(MAX(w.Settle), 0) AS DECIMAL(18,2)),
       CAST(0 AS DECIMAL(18,2)), CAST(0 AS DECIMAL(18,2)), CAST(0 AS DECIMAL(18,2)),
       CONVERT(NVARCHAR(20), MIN(g.CustomerId)), 'training'
FROM dbo.Tr_Registration g
CROSS APPLY (SELECT InvoiceNo = dbo.fn_Tr_InvKey(g.RegId, g.InvoiceNo)) k
LEFT JOIN (
    SELECT InvoiceNo, Settle = SUM(Amount + Discount) FROM dbo.Ac_CashIn WHERE IsActive = 1 AND Biz = 'TRN' GROUP BY InvoiceNo
) w ON w.InvoiceNo = k.InvoiceNo
WHERE g.PayStatus = 'PAID' AND g.PaidDate IS NOT NULL
GROUP BY k.InvoiceNo
HAVING SUM(ISNULL(g.Amount, 0)) - ISNULL(MAX(w.Settle), 0) > 0.009;
GO
