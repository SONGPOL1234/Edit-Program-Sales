/* กระทบยอดเดินบัญชีอัตโนมัติ
   จับคู่รายการเดินบัญชี (Ac_BankLine) ที่ยังไม่จับคู่ กับรายการรับ/จ่ายของระบบให้อัตโนมัติเฉพาะคู่ที่ "ชัดเจน"
   กฎ (ปลอดภัย ไม่เดามั่ว) :
     - เงินเข้า (Amount > 0) -> v_Ac_Receipt  (MatchKind = RV,  MatchRef = ReceiptNo)
     - เงินออก (Amount < 0) -> v_Ac_CashOut  (MatchKind = EXP เมื่อเป็นรายจ่าย / PAY เมื่อจ่ายผู้ขาย, MatchRef = Ref)
     - ต้องมี "รายการระบบเดียวเท่านั้น" ที่ (ยอดเท่ากัน และวันที่ห่างไม่เกิน @DateWindowDays วัน) ในทั้งสองฝั่ง
       จึงจับ  ถ้ามีหลายคู่เป็นไปได้ (ยอดซ้ำ/จ่ายแยก) ปล่อยให้จับเองที่หน้า bank
   รัน:  EXEC dbo.sp_Ac_AutoMatchBank @Year = 2026;                       -- ทั้งปีนี้ หน้าต่าง 3 วัน
         EXEC dbo.sp_Ac_AutoMatchBank @Year = 2026, @DateWindowDays = 7;
         EXEC dbo.sp_Ac_AutoMatchBank @Year = 2026, @PreviewOnly = 1;     -- ดูอย่างเดียวไม่ลง
   คืนค่า Matched = จำนวนรายการที่จับได้ใหม่ */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_AutoMatchBank
    @Year           SMALLINT = NULL,
    @DateWindowDays INT      = 3,
    @PreviewOnly    BIT      = 0
AS
BEGIN
    SET NOCOUNT ON;
    IF @Year IS NULL SET @Year = YEAR(GETDATE());
    IF @DateWindowDays < 0 OR @DateWindowDays > 30 SET @DateWindowDays = 3;
    DECLARE @from DATE = DATEFROMPARTS(@Year, 1, 1), @to DATE = DATEFROMPARTS(@Year, 12, 31);

    /* ---- เงินเข้า : จับกับใบเสร็จ (เอาแค่คู่ 1:1 ที่ชัดเจนลง #inSure ยังไม่ UPDATE) ---- */
    ;WITH bank AS (
        SELECT LineId, TxnDate, Amount FROM dbo.Ac_BankLine
        WHERE IsActive = 1 AND MatchKind IS NULL AND Amount > 0 AND TxnDate BETWEEN @from AND @to
    ), sysrow AS (
        SELECT r.ReceiptNo, r.Amount, r.PaidDate FROM dbo.v_Ac_Receipt r
        WHERE NULLIF(LTRIM(RTRIM(r.ReceiptNo)), N'') IS NOT NULL AND r.PaidDate IS NOT NULL
    ), cand AS (
        SELECT b.LineId, s.ReceiptNo AS Ref,
               nBank = COUNT(*) OVER (PARTITION BY b.LineId),
               nSys  = COUNT(*) OVER (PARTITION BY s.ReceiptNo)
        FROM bank b
        JOIN sysrow s ON s.Amount = b.Amount
          AND s.PaidDate >= DATEADD(DAY, -@DateWindowDays, b.TxnDate)
          AND s.PaidDate <= DATEADD(DAY,  @DateWindowDays, b.TxnDate)
    )
    SELECT LineId, MIN(Ref) AS Ref, N'RV' AS Kind INTO #inSure
    FROM cand WHERE nBank = 1 AND nSys = 1 GROUP BY LineId;

    /* ---- เงินออก : จับกับรายจ่าย / จ่ายผู้ขาย ---- */
    ;WITH bank AS (
        SELECT LineId, TxnDate, Amount = -Amount FROM dbo.Ac_BankLine
        WHERE IsActive = 1 AND MatchKind IS NULL AND Amount < 0 AND TxnDate BETWEEN @from AND @to
    ), sysrow AS (
        SELECT o.Ref, o.Amount, o.PaidDate, o.Src FROM dbo.v_Ac_CashOut o
        WHERE o.PaidDate IS NOT NULL
    ), cand AS (
        SELECT b.LineId, s.Ref,
               Kind = CASE WHEN s.Src = 'EXP' THEN 'EXP' ELSE 'PAY' END,
               nBank = COUNT(*) OVER (PARTITION BY b.LineId),
               nSys  = COUNT(*) OVER (PARTITION BY s.Ref, s.Src)
        FROM bank b
        JOIN sysrow s ON s.Amount = b.Amount
          AND s.PaidDate >= DATEADD(DAY, -@DateWindowDays, b.TxnDate)
          AND s.PaidDate <= DATEADD(DAY,  @DateWindowDays, b.TxnDate)
    )
    SELECT LineId, MIN(Ref) AS Ref, MIN(Kind) AS Kind INTO #outSure
    FROM cand WHERE nBank = 1 AND nSys = 1 GROUP BY LineId;

    DECLARE @in INT = (SELECT COUNT(*) FROM #inSure);
    DECLARE @out INT = (SELECT COUNT(*) FROM #outSure);

    IF @PreviewOnly = 1
    BEGIN
        /* ดูอย่างเดียว ไม่บันทึก : แสดงคู่ที่จะจับให้ตรวจก่อน */
        SELECT RowNo = 'IN',
               b.LineId, TxnDate = CONVERT(CHAR(10), b.TxnDate, 23), Amount = b.Amount,
               Kind = s.Kind, Ref = s.Ref
        FROM dbo.Ac_BankLine b JOIN #inSure s ON s.LineId = b.LineId
        UNION ALL
        SELECT RowNo = 'OUT',
               b.LineId, TxnDate = CONVERT(CHAR(10), b.TxnDate, 23), Amount = b.Amount,
               Kind = s.Kind, Ref = CONVERT(NVARCHAR(60), s.Ref)
        FROM dbo.Ac_BankLine b JOIN #outSure s ON s.LineId = b.LineId
        ORDER BY TxnDate, LineId;

        SELECT Preview = 1, InMatch = @in, OutMatch = @out, Matched = @in + @out;
        RETURN;
    END;

    UPDATE b SET b.MatchKind = s.Kind, b.MatchRef = s.Ref
    FROM dbo.Ac_BankLine b JOIN #inSure s ON s.LineId = b.LineId
    WHERE b.MatchKind IS NULL;

    UPDATE b SET b.MatchKind = s.Kind, b.MatchRef = CONVERT(NVARCHAR(60), s.Ref)
    FROM dbo.Ac_BankLine b JOIN #outSure s ON s.LineId = b.LineId
    WHERE b.MatchKind IS NULL;

    SELECT Matched = @in + @out, InMatch = @in, OutMatch = @out,
           RemainingIn  = (SELECT COUNT(*) FROM dbo.Ac_BankLine WHERE IsActive = 1 AND MatchKind IS NULL AND Amount > 0 AND TxnDate BETWEEN @from AND @to),
           RemainingOut = (SELECT COUNT(*) FROM dbo.Ac_BankLine WHERE IsActive = 1 AND MatchKind IS NULL AND Amount < 0 AND TxnDate BETWEEN @from AND @to);
END;
GO