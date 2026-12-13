/* =====================================================================
   Account_Edit.sql : แก้ / ยกเลิกรายการบัญชีที่บันทึกผิด และปิดช่องย้อนการอนุมัติ
   ลำดับติดตั้ง 38 (ต้องมี Status_Checking, Finance_Collect, Finance_Books, Account_Issue ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   หลักเดียวกับ Quotation_Lock / Crm_Edit : ค่าเดิมเก็บใน Ac_EditHist (OldJson) ทุกครั้ง ต้องมีเหตุผล
   เดือนที่ปิดแล้ว (Ac_KpiClose, sp_Ac_AssertOpen) แก้ / ยกเลิกไม่ได้ ทั้งวันที่เดิมและวันที่ใหม่
   แถวที่ยกเลิก : ตารางที่มี IsActive ปิดเป็น 0 (วิวกรองอยู่แล้ว)  บันทึกทวงหนี้ลบออก

   A. รับเงิน Ac_CashIn       แก้ยอด / วันที่ / เลขใบเสร็จ / 50 ทวิ (ใบเดิม) · ยกเลิก · ล็อกรายใบกันรับเกินยอดเมื่อบันทึกพร้อมกัน
   B. รายจ่าย Ac_Expense     แก้ได้เมื่อยังไม่ออกเลขเอกสาร (แก้แล้วยอดตั้งแต่ 20,000 กลับไปรออนุมัติ)
                              ยกเลิกรายการที่ผู้จัดการอนุมัติแล้ว / ออกเลขแล้ว ต้องเป็นผู้จัดการ · อนุมัติตรวจเดือนปิด
   C. เดินบัญชี Ac_BankLine   แก้ · ยกเลิกต้องมีเหตุผล · จับคู่ตรวจเดือนปิด
   D. ตัดหนี้ St_WriteOff      ยกเลิกต้องมีเหตุผล ถอนการอนุมัติต้องเป็นผู้จัดการ เก็บผู้ยกเลิก · เสนอตัดใบอบรมได้ ใบสินค้าใช้ชื่อลูกค้าจริง
   E. ทวงหนี้ Ac_CollectLog    แก้ / ยกเลิก (ผู้บันทึกหรือผู้จัดการ)
   F. งบประมาณ                  เก็บค่าเดิมเมื่อแก้

   THROW 51400–51412
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Ac_EditHist') IS NULL
CREATE TABLE dbo.Ac_EditHist (
    HistId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_EditHist PRIMARY KEY,
    Tbl       VARCHAR(20)   NOT NULL,          -- CASH EXPENSE BANK WRITEOFF COLLECT BUDGET BUDGETCAT
    RowId     INT           NOT NULL,
    Action    VARCHAR(8)    NOT NULL CONSTRAINT CK_Ac_EditHist_Act CHECK (Action IN ('EDIT', 'VOID', 'CANCEL')),
    OldJson   NVARCHAR(MAX) NOT NULL,
    Reason    NVARCHAR(300) NULL,
    ChangedBy NVARCHAR(100) NULL,
    ChangedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Ac_EditHist_At DEFAULT SYSDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Ac_EditHist_Row' AND object_id = OBJECT_ID('dbo.Ac_EditHist'))
    CREATE INDEX IX_Ac_EditHist_Row ON dbo.Ac_EditHist (Tbl, RowId);
IF COL_LENGTH('dbo.Ac_Expense', 'ApprovedBy') IS NULL ALTER TABLE dbo.Ac_Expense ADD ApprovedBy NVARCHAR(100) NULL, ApprovedAt DATETIME2(0) NULL;
IF COL_LENGTH('dbo.St_WriteOff', 'CancelledBy') IS NULL
    ALTER TABLE dbo.St_WriteOff ADD CancelledBy NVARCHAR(100) NULL, CancelledAt DATETIME2(0) NULL, CancelReason NVARCHAR(300) NULL;
GO

/* ---------- A. รับเงิน ---------- */
/* ล็อกรายใบตลอดธุรกรรม : สองคนบันทึกรับเงินใบเดียวกันพร้อมกันต้องรอกัน ยอดรวมจึงไม่เกินยอดค้าง */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_LockInvoice @InvoiceNo NVARCHAR(30)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @res NVARCHAR(255) = N'AcCash|' + LTRIM(RTRIM(@InvoiceNo)), @rc INT;
    EXEC @rc = sys.sp_getapplock @Resource = @res, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000;
    IF @rc < 0 THROW 51412, N'มีผู้อื่นกำลังบันทึกรับเงินใบนี้ ลองใหม่อีกครั้ง', 1;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveCashIn
    @Biz CHAR(3), @InvoiceNo NVARCHAR(30), @PaidDate DATE, @Amount DECIMAL(18,2),
    @Discount DECIMAL(18,2) = 0, @Fee DECIMAL(18,2) = 0, @Wht DECIMAL(18,2) = 0,
    @ReceiptNo NVARCHAR(30) = NULL, @WhtCertNo NVARCHAR(40) = NULL, @WhtCertDate DATE = NULL,
    @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL, @CashId INT = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Biz NOT IN ('CAL','PRD','TRN') THROW 50470, N'ธุรกิจไม่ถูกต้อง', 1;
    IF NULLIF(LTRIM(@InvoiceNo), N'') IS NULL THROW 50471, N'กรุณาระบุใบแจ้งหนี้', 1;
    IF @PaidDate IS NULL OR @PaidDate > CAST(GETDATE() AS DATE) THROW 50472, N'วันรับเงินต้องไม่เกินวันนี้', 1;
    EXEC dbo.sp_Ac_AssertOpen @PaidDate;
    SET @Amount = ISNULL(@Amount, 0); SET @Discount = ISNULL(@Discount, 0); SET @Fee = ISNULL(@Fee, 0); SET @Wht = ISNULL(@Wht, 0);
    IF @Amount < 0 OR @Discount < 0 OR @Fee < 0 OR @Wht < 0 THROW 50473, N'ยอดติดลบไม่ได้', 1;
    IF @Amount + @Discount <= 0 THROW 50474, N'ต้องมียอดรับหรือส่วนลด', 1;
    IF @Wht > @Amount THROW 50475, N'ภาษีหัก ณ ที่จ่ายห้ามเกินยอดที่รับ', 1;
    BEGIN TRAN;
    EXEC dbo.sp_Ac_LockInvoice @InvoiceNo;
    DECLARE @open DECIMAL(18,2), @have CHAR(3);
    SELECT @open = Amount, @have = Biz FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @InvoiceNo;
    IF @open IS NULL THROW 50476, N'ไม่พบใบที่ยังค้างชำระ', 1;
    IF @have <> @Biz THROW 50477, N'ธุรกิจไม่ตรงกับใบนี้', 1;
    IF @Amount + @Discount > @open + 0.009 THROW 50478, N'รับเกินยอดที่ยังค้าง', 1;
    INSERT dbo.Ac_CashIn (Biz, InvoiceNo, ReceiptNo, PaidDate, Amount, Discount, Fee, Wht, WhtCertNo, WhtCertDate, Note, UpdatedBy)
    VALUES (@Biz, LTRIM(@InvoiceNo), NULLIF(LTRIM(@ReceiptNo), N''), @PaidDate, @Amount, @Discount, @Fee, @Wht,
            NULLIF(LTRIM(@WhtCertNo), N''), @WhtCertDate, NULLIF(LTRIM(@Note), N''), @UserName);
    SET @CashId = SCOPE_IDENTITY();
    COMMIT;
END;
GO

/* แก้รับเงิน : ใบเดิม ธุรกิจเดิม (ผิดใบให้ยกเลิกแล้วบันทึกใหม่)  ปิดแถวเดิมชั่วคราวแล้วตรวจยอดค้างใหม่ในธุรกรรมเดียว */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_EditCashIn
    @CashId INT, @PaidDate DATE, @Amount DECIMAL(18,2), @Discount DECIMAL(18,2) = 0, @Fee DECIMAL(18,2) = 0, @Wht DECIMAL(18,2) = 0,
    @ReceiptNo NVARCHAR(30) = NULL, @WhtCertNo NVARCHAR(40) = NULL, @WhtCertDate DATE = NULL, @Note NVARCHAR(400) = NULL,
    @Reason NVARCHAR(300) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51401, N'กรุณาใส่เหตุผล', 1;
    IF @PaidDate IS NULL OR @PaidDate > CAST(GETDATE() AS DATE) THROW 50472, N'วันรับเงินต้องไม่เกินวันนี้', 1;
    SET @Amount = ISNULL(@Amount, 0); SET @Discount = ISNULL(@Discount, 0); SET @Fee = ISNULL(@Fee, 0); SET @Wht = ISNULL(@Wht, 0);
    IF @Amount < 0 OR @Discount < 0 OR @Fee < 0 OR @Wht < 0 THROW 50473, N'ยอดติดลบไม่ได้', 1;
    IF @Amount + @Discount <= 0 THROW 50474, N'ต้องมียอดรับหรือส่วนลด', 1;
    IF @Wht > @Amount THROW 50475, N'ภาษีหัก ณ ที่จ่ายห้ามเกินยอดที่รับ', 1;
    BEGIN TRAN;
    DECLARE @inv NVARCHAR(30), @biz CHAR(3), @d DATE;
    SELECT @inv = InvoiceNo, @biz = Biz, @d = PaidDate FROM dbo.Ac_CashIn WITH (UPDLOCK, HOLDLOCK) WHERE CashId = @CashId AND IsActive = 1;
    IF @inv IS NULL THROW 51400, N'ไม่พบรายการรับเงิน (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Ac_AssertOpen @d;
    EXEC dbo.sp_Ac_AssertOpen @PaidDate;
    EXEC dbo.sp_Ac_LockInvoice @inv;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'CASH', @CashId, 'EDIT', (SELECT c.* FROM dbo.Ac_CashIn c WHERE c.CashId = @CashId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @UserName;
    UPDATE dbo.Ac_CashIn SET IsActive = 0 WHERE CashId = @CashId;
    DECLARE @open DECIMAL(18,2);
    SELECT @open = Amount FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @inv AND Biz = @biz;
    IF @open IS NULL THROW 51402, N'ใบนี้ไม่อยู่ในลูกหนี้ค้างแล้ว (รับเงินครบจากโปรแกรมเดิมหรือตัดหนี้แล้ว) แก้ยอดไม่ได้', 1;
    IF @Amount + @Discount > @open + 0.009 THROW 50478, N'รับเกินยอดที่ยังค้าง', 1;
    UPDATE dbo.Ac_CashIn
    SET PaidDate = @PaidDate, Amount = @Amount, Discount = @Discount, Fee = @Fee, Wht = @Wht,
        ReceiptNo = NULLIF(LTRIM(@ReceiptNo), N''), WhtCertNo = NULLIF(LTRIM(@WhtCertNo), N''), WhtCertDate = @WhtCertDate,
        Note = NULLIF(LTRIM(@Note), N''), IsActive = 1, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE CashId = @CashId;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_VoidCashIn @CashId INT, @Reason NVARCHAR(300), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51401, N'กรุณาใส่เหตุผล', 1;
    BEGIN TRAN;
    DECLARE @d DATE;
    SELECT @d = PaidDate FROM dbo.Ac_CashIn WITH (UPDLOCK, HOLDLOCK) WHERE CashId = @CashId AND IsActive = 1;
    IF @d IS NULL THROW 51400, N'ไม่พบรายการรับเงิน (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Ac_AssertOpen @d;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'CASH', @CashId, 'VOID', (SELECT c.* FROM dbo.Ac_CashIn c WHERE c.CashId = @CashId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @UserName;
    UPDATE dbo.Ac_CashIn SET IsActive = 0, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE CashId = @CashId;
    COMMIT;
END;
GO

/* ---------- B. รายจ่าย ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_EditExpense
    @ExpenseId INT, @ExpenseDate DATE, @Payee NVARCHAR(200), @Title NVARCHAR(200), @Amount DECIMAL(18,2),
    @QNNo NVARCHAR(30) = NULL, @ClassNo VARCHAR(20) = NULL, @Note NVARCHAR(400) = NULL,
    @Category NVARCHAR(40) = NULL, @VatAmt DECIMAL(18,2) = 0, @Reason NVARCHAR(300) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51401, N'กรุณาใส่เหตุผล', 1;
    IF @ExpenseDate IS NULL THROW 50450, N'กรุณาระบุวันที่จ่าย', 1;
    IF NULLIF(LTRIM(@Payee), N'') IS NULL THROW 50451, N'กรุณาระบุผู้รับเงิน', 1;
    IF NULLIF(LTRIM(@Title), N'') IS NULL THROW 50452, N'กรุณาใส่รายการ', 1;
    IF @Amount IS NULL OR @Amount < 0 THROW 50453, N'ยอดจ่ายต้องไม่ติดลบ', 1;
    IF ISNULL(@VatAmt, 0) < 0 THROW 50458, N'ภาษีซื้อติดลบไม่ได้', 1;
    IF NULLIF(LTRIM(@QNNo), N'') IS NOT NULL AND NULLIF(LTRIM(@ClassNo), '') IS NOT NULL
        THROW 50454, N'ผูกได้ใบเสนอราคาหรือรุ่นอบรมอย่างใดอย่างหนึ่ง', 1;
    IF NULLIF(LTRIM(@QNNo), N'') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo)
        THROW 50455, N'ไม่พบใบเสนอราคา', 1;
    IF NULLIF(LTRIM(@ClassNo), '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Tr_Class WHERE ClassNo = @ClassNo)
        THROW 50456, N'ไม่พบรุ่นอบรม', 1;
    BEGIN TRAN;
    DECLARE @d DATE, @doc NVARCHAR(12);
    SELECT @d = ExpenseDate, @doc = DocNo FROM dbo.Ac_Expense WITH (UPDLOCK, HOLDLOCK) WHERE ExpenseId = @ExpenseId AND IsActive = 1;
    IF @d IS NULL THROW 51403, N'ไม่พบรายจ่าย (อาจถูกยกเลิกไปแล้ว)', 1;
    IF @doc IS NOT NULL THROW 51404, N'รายจ่ายนี้ออกเลขเอกสารแล้ว แก้ไม่ได้ ต้องยกเลิกแล้วบันทึกใหม่', 1;
    EXEC dbo.sp_Ac_AssertOpen @d;
    EXEC dbo.sp_Ac_AssertOpen @ExpenseDate;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'EXPENSE', @ExpenseId, 'EDIT', (SELECT e.* FROM dbo.Ac_Expense e WHERE e.ExpenseId = @ExpenseId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @UserName;
    /* แก้แล้วต้องอนุมัติใหม่ถ้ายอดถึงเกณฑ์ (ยอดที่ผู้จัดการเห็นตอนอนุมัติไม่ใช่ยอดนี้แล้ว) */
    UPDATE dbo.Ac_Expense
    SET ExpenseDate = @ExpenseDate, Payee = LTRIM(@Payee), Title = LTRIM(@Title), Amount = @Amount,
        QNNo = NULLIF(LTRIM(@QNNo), N''), ClassNo = NULLIF(LTRIM(@ClassNo), ''), Note = NULLIF(LTRIM(@Note), N''),
        Category = NULLIF(LTRIM(@Category), N''), VatAmt = ISNULL(@VatAmt, 0),
        Status = CASE WHEN @Amount >= 20000 THEN 'P' ELSE 'A' END, ApprovedBy = NULL, ApprovedAt = NULL,
        UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE ExpenseId = @ExpenseId;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_ApproveExpense @ExpenseId INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @by NVARCHAR(100), @d DATE;
    SELECT @by = UpdatedBy, @d = ExpenseDate FROM dbo.Ac_Expense WHERE ExpenseId = @ExpenseId AND IsActive = 1 AND Status = 'P';
    IF @d IS NULL THROW 50459, N'อนุมัติได้เฉพาะรายจ่ายที่ยังรออยู่', 1;
    IF NULLIF(LTRIM(@UserName), N'') IS NOT NULL AND LTRIM(ISNULL(@by, N'')) = LTRIM(@UserName)
        THROW 50491, N'อนุมัติรายจ่ายของตัวเองไม่ได้', 1;
    EXEC dbo.sp_Ac_AssertOpen @d;
    UPDATE dbo.Ac_Expense SET Status = 'A', ApprovedBy = @UserName, ApprovedAt = SYSDATETIME(), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE ExpenseId = @ExpenseId;
END;
GO

/* ยกเลิก : ต้องมีเหตุผล  รายการที่ผู้จัดการอนุมัติแล้ว (ยอดถึงเกณฑ์) หรือออกเลขเอกสารแล้ว ต้องเป็นผู้จัดการ */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_VoidExpense @ExpenseId INT, @UserName NVARCHAR(100) = NULL, @Reason NVARCHAR(300) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51401, N'กรุณาใส่เหตุผล', 1;
    BEGIN TRAN;
    DECLARE @D DATE, @locked BIT;
    SELECT @D = ExpenseDate,
           @locked = CASE WHEN DocNo IS NOT NULL OR ApprovedBy IS NOT NULL OR (Status = 'A' AND Amount >= 20000) THEN 1 ELSE 0 END
    FROM dbo.Ac_Expense WITH (UPDLOCK, HOLDLOCK) WHERE ExpenseId = @ExpenseId AND IsActive = 1;
    IF @D IS NULL THROW 50457, N'ไม่พบรายจ่ายที่ยกเลิกได้', 1;
    IF @locked = 1 AND ISNULL(@IsMgr, 0) = 0 THROW 51405, N'รายจ่ายที่ผู้จัดการอนุมัติหรือออกเลขเอกสารแล้ว ยกเลิกได้เฉพาะผู้จัดการ', 1;
    EXEC dbo.sp_Ac_AssertOpen @D;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'EXPENSE', @ExpenseId, 'VOID', (SELECT e.* FROM dbo.Ac_Expense e WHERE e.ExpenseId = @ExpenseId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @UserName;
    UPDATE dbo.Ac_Expense SET IsActive = 0, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE ExpenseId = @ExpenseId;
    COMMIT;
END;
GO

/* ---------- C. เดินบัญชี ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_EditBankLine
    @LineId INT, @TxnDate DATE, @Detail NVARCHAR(200), @Amount DECIMAL(18,2), @RefNo NVARCHAR(60) = NULL, @Note NVARCHAR(400) = NULL,
    @Reason NVARCHAR(300) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51401, N'กรุณาใส่เหตุผล', 1;
    IF @TxnDate IS NULL THROW 50480, N'กรุณาระบุวันที่', 1;
    IF NULLIF(LTRIM(@Detail), N'') IS NULL THROW 50481, N'กรุณาระบุรายการ', 1;
    IF @Amount IS NULL OR @Amount = 0 THROW 50482, N'ยอดต้องไม่เป็นศูนย์', 1;
    BEGIN TRAN;
    DECLARE @d DATE;
    SELECT @d = TxnDate FROM dbo.Ac_BankLine WITH (UPDLOCK, HOLDLOCK) WHERE LineId = @LineId AND IsActive = 1;
    IF @d IS NULL THROW 51406, N'ไม่พบรายการเดินบัญชี (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Ac_AssertOpen @d;
    EXEC dbo.sp_Ac_AssertOpen @TxnDate;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'BANK', @LineId, 'EDIT', (SELECT b.* FROM dbo.Ac_BankLine b WHERE b.LineId = @LineId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @UserName;
    UPDATE dbo.Ac_BankLine
    SET TxnDate = @TxnDate, Detail = LTRIM(@Detail), Amount = @Amount, RefNo = NULLIF(LTRIM(@RefNo), N''), Note = NULLIF(LTRIM(@Note), N''),
        UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE LineId = @LineId;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_VoidBankLine @LineId INT, @Reason NVARCHAR(300), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51401, N'กรุณาใส่เหตุผล', 1;
    BEGIN TRAN;
    DECLARE @d DATE;
    SELECT @d = TxnDate FROM dbo.Ac_BankLine WITH (UPDLOCK, HOLDLOCK) WHERE LineId = @LineId AND IsActive = 1;
    IF @d IS NULL THROW 51406, N'ไม่พบรายการเดินบัญชี (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Ac_AssertOpen @d;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'BANK', @LineId, 'VOID', (SELECT b.* FROM dbo.Ac_BankLine b WHERE b.LineId = @LineId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @UserName;
    UPDATE dbo.Ac_BankLine SET IsActive = 0, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE LineId = @LineId;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_MatchBank
    @LineId INT, @MatchKind VARCHAR(10) = NULL, @MatchRef NVARCHAR(60) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @MatchKind IS NOT NULL AND @MatchKind NOT IN ('RV','EXP','PAY','CASH') THROW 50483, N'ชนิดที่จับคู่ไม่ถูกต้อง', 1;
    DECLARE @d DATE;
    SELECT @d = TxnDate FROM dbo.Ac_BankLine WHERE LineId = @LineId AND IsActive = 1;
    IF @d IS NULL THROW 50484, N'ไม่พบรายการเดินบัญชี', 1;
    EXEC dbo.sp_Ac_AssertOpen @d;
    UPDATE dbo.Ac_BankLine
    SET MatchKind = @MatchKind, MatchRef = NULLIF(LTRIM(@MatchRef), N''), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE LineId = @LineId;
END;
GO

/* ---------- D. ตัดหนี้สูญ ---------- */
/* สอบเทียบ : ยอดเต็มจาก St_ItemTrack (เดิม)  สินค้า / อบรม : ยอดที่ยังค้างจาก v_Ac_OpenInvoice พร้อมชื่อลูกค้าจริง */
CREATE OR ALTER PROCEDURE dbo.sp_St_ProposeWriteOff
    @InvoiceNo NVARCHAR(30), @Reason NVARCHAR(400), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50440, N'กรุณาใส่เหตุผล', 1;
    DECLARE @amt DECIMAL(18,2), @cid NVARCHAR(20), @name NVARCHAR(255), @paid INT, @items INT;
    SELECT @amt = SUM(ISNULL(UnitPrice, 0)), @cid = MIN(CustomerID), @name = MIN(CustomerName),
           @items = COUNT(*), @paid = SUM(CASE WHEN TaxInvoiceNo IS NOT NULL THEN 1 ELSE 0 END)
    FROM dbo.St_ItemTrack
    WHERE InvoiceNo = @InvoiceNo AND NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL;
    IF ISNULL(@items, 0) = 0
    BEGIN
        SELECT @amt = Amount, @cid = CustomerID, @name = CustomerName, @items = Items, @paid = 0
        FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @InvoiceNo AND Biz IN ('PRD', 'TRN');
        IF ISNULL(@items, 0) = 0
           AND (EXISTS (SELECT 1 FROM dbo.Pd_SaleLine WHERE InvoiceNo = @InvoiceNo)
                OR EXISTS (SELECT 1 FROM dbo.Tr_Registration g
                           WHERE COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)) = @InvoiceNo))
            THROW 50442, N'เสนอตัดได้เฉพาะใบที่ยังไม่ได้รับชำระ', 1;
    END
    IF ISNULL(@items, 0) = 0 THROW 50441, N'ไม่พบใบแจ้งหนี้', 1;
    IF @paid > 0 THROW 50442, N'เสนอตัดได้เฉพาะใบที่ยังไม่ได้รับชำระ', 1;
    IF EXISTS (SELECT 1 FROM dbo.St_WriteOff WHERE InvoiceNo = @InvoiceNo AND Status IN ('P','A'))
        THROW 50443, N'ใบนี้มีคำขอตัดหนี้ที่ยังไม่ยกเลิก', 1;
    INSERT dbo.St_WriteOff (InvoiceNo, CustomerID, CustomerName, Amount, Reason, RequestedBy)
    VALUES (@InvoiceNo, @cid, @name, @amt, LTRIM(@Reason), @UserName);
END;
GO

/* ยกเลิกคำขอ : ต้องมีเหตุผล  ถอนการอนุมัติ (สถานะ A) ต้องเป็นผู้จัดการ  เก็บผู้อนุมัติเดิมไว้ (KPI นับเฉพาะสถานะ A) */
CREATE OR ALTER PROCEDURE dbo.sp_St_CancelWriteOff @WriteOffId INT, @UserName NVARCHAR(100) = NULL, @Reason NVARCHAR(300) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51401, N'กรุณาใส่เหตุผล', 1;
    BEGIN TRAN;
    DECLARE @st CHAR(1);
    SELECT @st = Status FROM dbo.St_WriteOff WITH (UPDLOCK, HOLDLOCK) WHERE WriteOffId = @WriteOffId;
    IF @st IS NULL OR @st NOT IN ('P','A') THROW 50444, N'ไม่พบคำขอที่ยังยกเลิกได้', 1;
    IF @st = 'A' AND ISNULL(@IsMgr, 0) = 0 THROW 51407, N'ถอนการอนุมัติตัดหนี้ได้เฉพาะผู้จัดการ', 1;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'WRITEOFF', @WriteOffId, 'CANCEL', (SELECT w.* FROM dbo.St_WriteOff w WHERE w.WriteOffId = @WriteOffId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @UserName;
    UPDATE dbo.St_WriteOff SET Status = 'X', CancelledBy = @UserName, CancelledAt = SYSDATETIME(), CancelReason = LTRIM(RTRIM(@Reason))
    WHERE WriteOffId = @WriteOffId;
    COMMIT;
END;
GO

/* ---------- E. บันทึกทวงหนี้ ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_CollectGuard @LogID INT, @User NVARCHAR(100), @IsMgr BIT = 0, @NewDate DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @by NVARCHAR(100), @d DATE;
    SELECT @by = CreatedBy, @d = ContactDate FROM dbo.Ac_CollectLog WHERE LogID = @LogID;
    IF @d IS NULL THROW 51408, N'ไม่พบบันทึกทวงหนี้ (อาจถูกยกเลิกไปแล้ว)', 1;
    IF ISNULL(@IsMgr, 0) = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'') THROW 51409, N'แก้หรือยกเลิกได้เฉพาะบันทึกที่ตัวเองลง', 1;
    EXEC dbo.sp_Ac_AssertOpen @d;
    EXEC dbo.sp_Ac_AssertOpen @NewDate;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_EditCollectLog
    @LogID INT, @ContactDate DATE, @Channel VARCHAR(10), @Result VARCHAR(10), @PromiseDate DATE = NULL, @PromiseAmt DECIMAL(18,2) = NULL,
    @Note NVARCHAR(500) = NULL, @User NVARCHAR(100) = NULL, @IsMgr BIT = 0, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @ContactDate IS NULL OR @ContactDate > CAST(GETDATE() AS DATE) THROW 50602, N'วันที่ติดต่อต้องไม่เกินวันนี้', 1;
    IF @Result = 'PROMISE' AND (@PromiseDate IS NULL OR @PromiseDate < @ContactDate)
        THROW 50603, N'ลูกค้านัดจ่ายต้องใส่วันนัดจ่าย ตั้งแต่วันที่ติดต่อเป็นต้นไป', 1;
    IF @Result <> 'PROMISE' AND (@PromiseDate IS NOT NULL OR @PromiseAmt IS NOT NULL)
        THROW 50604, N'ใส่วันนัดจ่ายได้เฉพาะผล "ลูกค้านัดจ่าย"', 1;
    IF @Result IN ('DISPUTE','OTHER') AND NULLIF(LTRIM(RTRIM(@Note)), N'') IS NULL
        THROW 50606, N'ลูกค้าโต้แย้ง / อื่น ๆ ต้องระบุรายละเอียด', 1;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Ac_CollectLog WITH (UPDLOCK, HOLDLOCK) WHERE LogID = @LogID) THROW 51408, N'ไม่พบบันทึกทวงหนี้ (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Ac_CollectGuard @LogID = @LogID, @User = @User, @IsMgr = @IsMgr, @NewDate = @ContactDate;
    DECLARE @amt DECIMAL(18,2);
    SELECT @amt = o.Amount FROM dbo.Ac_CollectLog l JOIN dbo.v_Ac_OpenInvoice o ON o.InvoiceNo = l.InvoiceNo WHERE l.LogID = @LogID;
    IF @PromiseAmt IS NOT NULL AND (@PromiseAmt <= 0 OR (@amt IS NOT NULL AND @PromiseAmt > @amt))
        THROW 50605, N'ยอดนัดจ่ายต้องมากกว่า 0 และไม่เกินยอดค้างของใบ', 1;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'COLLECT', @LogID, 'EDIT', (SELECT l.* FROM dbo.Ac_CollectLog l WHERE l.LogID = @LogID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), NULLIF(LTRIM(RTRIM(@Reason)), N''), @User;
    UPDATE dbo.Ac_CollectLog
    SET ContactDate = @ContactDate, Channel = @Channel, Result = @Result, PromiseDate = @PromiseDate, PromiseAmt = @PromiseAmt,
        Note = NULLIF(LTRIM(RTRIM(@Note)), N'')
    WHERE LogID = @LogID;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_VoidCollectLog @LogID INT, @Reason NVARCHAR(300), @User NVARCHAR(100) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 51401, N'กรุณาใส่เหตุผล', 1;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Ac_CollectLog WITH (UPDLOCK, HOLDLOCK) WHERE LogID = @LogID) THROW 51408, N'ไม่พบบันทึกทวงหนี้ (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Ac_CollectGuard @LogID = @LogID, @User = @User, @IsMgr = @IsMgr;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'COLLECT', @LogID, 'VOID', (SELECT l.* FROM dbo.Ac_CollectLog l WHERE l.LogID = @LogID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), LTRIM(RTRIM(@Reason)), @User;
    DELETE dbo.Ac_CollectLog WHERE LogID = @LogID;
    COMMIT;
END;
GO

/* ---------- F. งบประมาณ : เก็บค่าเดิมเมื่อเปลี่ยน ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveBudget
    @Year SMALLINT, @Month TINYINT, @Income DECIMAL(18,2), @Expense DECIMAL(18,2),
    @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Month IS NULL OR @Month < 1 OR @Month > 12 THROW 50460, N'เดือนไม่ถูกต้อง', 1;
    IF @Income IS NULL OR @Income < 0 OR @Expense IS NULL OR @Expense < 0 THROW 50461, N'งบต้องไม่ติดลบ', 1;
    DECLARE @Open DATE = DATEFROMPARTS(@Year, @Month, 1);
    EXEC dbo.sp_Ac_AssertOpen @Open;
    BEGIN TRAN;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, ChangedBy)
    SELECT 'BUDGET', b.BudgetId, 'EDIT', (SELECT x.* FROM dbo.Ac_Budget x WHERE x.BudgetId = b.BudgetId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @UserName
    FROM dbo.Ac_Budget b WITH (UPDLOCK, HOLDLOCK)
    WHERE b.BudgetYear = @Year AND b.BudgetMonth = @Month
      AND (b.Income <> @Income OR b.ExpenseAmt <> @Expense OR ISNULL(b.Note, N'') <> ISNULL(NULLIF(LTRIM(@Note), N''), N''));
    MERGE dbo.Ac_Budget AS t
    USING (SELECT @Year AS Y, @Month AS M) AS s ON t.BudgetYear = s.Y AND t.BudgetMonth = s.M
    WHEN MATCHED THEN UPDATE SET Income = @Income, ExpenseAmt = @Expense, Note = NULLIF(LTRIM(@Note), N''), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (BudgetYear, BudgetMonth, Income, ExpenseAmt, Note, UpdatedBy)
        VALUES (@Year, @Month, @Income, @Expense, NULLIF(LTRIM(@Note), N''), @UserName);
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveBudgetCat
    @Year SMALLINT, @Month TINYINT, @Category NVARCHAR(40), @Income DECIMAL(18,2), @Expense DECIMAL(18,2),
    @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Month IS NULL OR @Month < 1 OR @Month > 12 THROW 50460, N'เดือนไม่ถูกต้อง', 1;
    IF NULLIF(LTRIM(@Category), N'') IS NULL THROW 50462, N'กรุณาระบุหมวด', 1;
    IF @Income IS NULL OR @Income < 0 OR @Expense IS NULL OR @Expense < 0 THROW 50461, N'งบต้องไม่ติดลบ', 1;
    DECLARE @Open DATE = DATEFROMPARTS(@Year, @Month, 1);
    EXEC dbo.sp_Ac_AssertOpen @Open;
    BEGIN TRAN;
    INSERT dbo.Ac_EditHist (Tbl, RowId, Action, OldJson, ChangedBy)
    SELECT 'BUDGETCAT', b.CatId, 'EDIT', (SELECT x.* FROM dbo.Ac_BudgetCat x WHERE x.CatId = b.CatId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @UserName
    FROM dbo.Ac_BudgetCat b WITH (UPDLOCK, HOLDLOCK)
    WHERE b.BudgetYear = @Year AND b.BudgetMonth = @Month AND b.Category = LTRIM(@Category)
      AND (b.Income <> @Income OR b.ExpenseAmt <> @Expense);
    MERGE dbo.Ac_BudgetCat AS t
    USING (SELECT @Year AS Y, @Month AS M, LTRIM(@Category) AS C) AS s
      ON t.BudgetYear = s.Y AND t.BudgetMonth = s.M AND t.Category = s.C
    WHEN MATCHED THEN UPDATE SET Income = @Income, ExpenseAmt = @Expense, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (BudgetYear, BudgetMonth, Category, Income, ExpenseAmt, UpdatedBy)
        VALUES (@Year, @Month, LTRIM(@Category), @Income, @Expense, @UserName);
    COMMIT;
END;
GO

PRINT N'Account_Edit.sql : ติดตั้งแล้ว';
GO
