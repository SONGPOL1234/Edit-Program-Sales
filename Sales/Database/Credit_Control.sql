/* ควบคุมวงเงินเครดิตอัตโนมัติ
   ต่อยอด sp_Cus_AssertCredit (Quotation_Guard.sql ขั้น 18) :
     1) เพิ่มคอลัมน์ CreditHold / CreditHoldReason บน Cus_Party
     2) sp_Cus_RefreshCreditHold  คำนวณทุกคืน : ลูกค้าที่ "มีวงเงิน" แล้วมียอดเกินกำหนด หรือหนี้คงค้างเกินวงเงิน -> ระงับ (Hold)
         ปลดอัตโนมัติเมื่อกลับมาปกติ  แจ้งผ่าน outbox (ถ้าติดตั้ง Outbox.sql)
     3) ทับ sp_Cus_AssertCredit ให้ตรวจ CreditHold ก่อนเปิดใบใหม่ (คง @Action และกติกาเปลี่ยนนิติบุคคลเดิมไว้)
   รันซ้ำได้  รันหลัง Quotation_Guard.sql (และหลัง Grant_App.sql) เสมอ :
     sqlcmd -S .\SQLEXPRESS -E -d CalLAB -I -f 65001 -i Credit_Control.sql
   ตรวจ : SELECT * FROM dbo.v_Cus_CreditHold;   EXEC dbo.sp_Cus_RefreshCreditHold @PreviewOnly = 1; */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF COL_LENGTH('dbo.Cus_Party', 'CreditHold') IS NULL
    ALTER TABLE dbo.Cus_Party ADD CreditHold BIT NOT NULL CONSTRAINT DF_Cus_Party_Hold DEFAULT 0;
IF COL_LENGTH('dbo.Cus_Party', 'CreditHoldReason') IS NULL
    ALTER TABLE dbo.Cus_Party ADD CreditHoldReason NVARCHAR(200) NULL;
GO

/* ประเมินวงเงิน : ลูกค้าที่มีวงเงิน แล้ว (หนี้ค้างเกินวงเงิน หรือ มียอดเกินกำหนด) */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_RefreshCreditHold
    @PreviewOnly BIT = 0
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @now DATETIME2(0) = SYSDATETIME();

    ;WITH risk AS (
        SELECT CustomerNo = o.CustomerID,
               OpenAmt = SUM(o.Amount),
               OverAmt = SUM(CASE WHEN o.IsOver = 1 THEN o.Amount ELSE 0 END),
               LimitAmt = MAX(p.CreditLimit)
        FROM dbo.v_Ac_OpenInvoice o
        LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = o.CustomerID AND p.IsActive = 1
        GROUP BY o.CustomerID
    ), target AS (
        SELECT p.CustomerNo,
               Hold = CASE WHEN r.LimitAmt IS NOT NULL AND (r.OpenAmt > r.LimitAmt OR r.OverAmt > 0) THEN 1 ELSE 0 END,
               Reason = CASE
                   WHEN r.LimitAmt IS NOT NULL AND r.OverAmt > 0 AND r.OpenAmt > r.LimitAmt THEN N'มียอดเกินกำหนดและเกินวงเงิน'
                   WHEN r.LimitAmt IS NOT NULL AND r.OverAmt > 0                          THEN N'มียอดเกินกำหนดชำระ'
                   WHEN r.LimitAmt IS NOT NULL AND r.OpenAmt > r.LimitAmt                 THEN N'หนี้คงค้างเกินวงเงิน'
                   ELSE NULL END
        FROM dbo.Cus_Party p
        LEFT JOIN risk r ON r.CustomerNo = p.CustomerNo
        WHERE p.IsActive = 1 AND NULLIF(p.CustomerNo, '') IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Succession s WHERE s.FromNo = p.CustomerNo)
    )
    SELECT * INTO #t FROM target;

    IF @PreviewOnly = 1
    BEGIN
        SELECT p.CustomerNo, p.CustomerName, HoldNow = p.CreditHold, ReasonNow = p.CreditHoldReason,
               HoldNext = t.Hold, ReasonNext = t.Reason
        FROM dbo.Cus_Party p JOIN #t t ON t.CustomerNo = p.CustomerNo
        WHERE p.CreditHold <> t.Hold OR ISNULL(p.CreditHoldReason, N'') <> ISNULL(t.Reason, N'')
        ORDER BY t.Hold DESC, p.CustomerNo;
        RETURN;
    END;

    /* รายการที่เพิ่งถูกระงับ (ใช้แจ้งผ่าน outbox) */
    SELECT t.CustomerNo, t.Reason, p.CustomerName INTO #newHold
    FROM #t t JOIN dbo.Cus_Party p ON p.CustomerNo = t.CustomerNo
    WHERE p.CreditHold = 0 AND t.Hold = 1;

    UPDATE p SET p.CreditHold = 1, p.CreditHoldReason = t.Reason, p.UpdatedAt = @now
    FROM dbo.Cus_Party p JOIN #t t ON t.CustomerNo = p.CustomerNo
    WHERE p.CreditHold = 0 AND t.Hold = 1;
    DECLARE @newHold INT = @@ROWCOUNT;

    UPDATE p SET p.CreditHold = 0, p.CreditHoldReason = NULL, p.UpdatedAt = @now
    FROM dbo.Cus_Party p JOIN #t t ON t.CustomerNo = p.CustomerNo
    WHERE p.CreditHold = 1 AND t.Hold = 0;
    DECLARE @newRelease INT = @@ROWCOUNT;

    IF OBJECT_ID('dbo.sp_Sys_OutboxEnqueue') IS NOT NULL
    BEGIN
        DECLARE @c VARCHAR(20), @r NVARCHAR(200), @n NVARCHAR(200), @payload NVARCHAR(MAX);
        DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT CustomerNo, Reason, CustomerName FROM #newHold;
        OPEN cur; FETCH NEXT FROM cur INTO @c, @r, @n;
        WHILE @@FETCH_STATUS = 0
        BEGIN
            /* EXEC รับนิพจน์เป็นพารามิเตอร์ไม่ได้ : ทำ JSON ใส่ตัวแปรก่อน */
            SET @payload = (SELECT CustomerNo = @c, CustomerName = @n, Reason = @r, HeldAt = @now FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
            EXEC dbo.sp_Sys_OutboxEnqueue @EventType = N'CREDIT.HOLD', @RefNo = @c, @Payload = @payload;
            FETCH NEXT FROM cur INTO @c, @r, @n;
        END;
        CLOSE cur; DEALLOCATE cur;
    END;

    SELECT NewHold = @newHold, NewRelease = @newRelease,
           TotalHold = (SELECT COUNT(*) FROM dbo.Cus_Party WHERE CreditHold = 1);
END;
GO

/* หน้าจอ / รายงาน : ลูกค้าที่ถูกระงับวงเงินอยู่ในขณะนี้ */
CREATE OR ALTER VIEW dbo.v_Cus_CreditHold
AS
SELECT p.CustomerNo, p.AccountName, p.CreditLimit, p.CreditHoldReason,
       OpenAmt = ISNULL((SELECT SUM(o.Amount) FROM dbo.v_Ac_OpenInvoice o WHERE o.CustomerID = p.CustomerNo), 0),
       OverAmt = ISNULL((SELECT SUM(o.Amount) FROM dbo.v_Ac_OpenInvoice o WHERE o.CustomerID = p.CustomerNo AND o.IsOver = 1), 0)
FROM dbo.Cus_Party p
WHERE p.IsActive = 1 AND p.CreditHold = 1;
GO

/* ทับ sp_Cus_AssertCredit : คงกติกาเดิม (เปลี่ยนนิติบุคคล + วงเงิน) แล้วเพิ่มตรวจ CreditHold */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_AssertCredit
    @CustomerNo VARCHAR(20), @Extra DECIMAL(18,2) = 0, @Action NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NULLIF(@CustomerNo, '') IS NULL RETURN;
    DECLARE @succ VARCHAR(20) = (SELECT IntoNo FROM dbo.Cus_Succession WHERE FromNo = @CustomerNo);
    IF @succ IS NOT NULL AND @Action IS NULL
    BEGIN
        DECLARE @ms NVARCHAR(300) = N'ลูกค้ารหัสนี้เปลี่ยนเป็นนิติบุคคลใหม่ รหัส ' + @succ + N' แล้ว ออกใบใหม่ที่รหัส ' + @succ;
        THROW 50412, @ms, 1;
    END
    DECLARE @hold BIT, @hr NVARCHAR(200);
    SELECT @hold = CreditHold, @hr = CreditHoldReason FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo AND IsActive = 1;
    IF @hold = 1
    BEGIN
        DECLARE @mh NVARCHAR(400) = N'ลูกค้าถูกระงับวงเงินเครดิต ' + ISNULL(@Action, N'เปิดใบเสนอราคาใหม่ไม่ได้')
            + N' (เหตุผล: ' + ISNULL(@hr, N'ไม่ระบุ') + N')';
        THROW 50413, @mh, 1;
    END
    DECLARE @limit DECIMAL(18,2) = (SELECT CreditLimit FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo AND IsActive = 1);
    IF @limit IS NULL RETURN;
    DECLARE @open DECIMAL(18,2) = ISNULL((SELECT SUM(Amount) FROM dbo.v_Ac_OpenInvoice
        WHERE CustomerID = @CustomerNo
           OR CustomerID IN (SELECT FromNo FROM dbo.Cus_Succession WHERE IntoNo = @CustomerNo AND DebtMode = 'KEEP')), 0);
    IF @open + ISNULL(@Extra, 0) > @limit
    BEGIN
        DECLARE @m NVARCHAR(400) = N'หนี้คงค้างเกินวงเงินเครดิต ' + ISNULL(@Action, N'เปิดใบเสนอราคาใหม่ไม่ได้')
            + N' (ค้าง ' + FORMAT(@open, N'#,0') + N' + ใบนี้ ' + FORMAT(ISNULL(@Extra, 0), N'#,0') + N' เกินวงเงิน ' + FORMAT(@limit, N'#,0') + N' บาท)';
        THROW 50411, @m, 1;
    END
END;
GO