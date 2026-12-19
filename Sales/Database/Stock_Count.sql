/* =====================================================================
   51) นับสต็อกเป็นรอบ (Stock count session)
   เปิดรอบ → ระบบจำยอดในบัญชี (BookQty) ของสินค้าที่ยังใช้อยู่ ทั้งหมดหรือเฉพาะหมวด
   → เจ้าหน้าที่กรอกยอดที่นับได้ (บันทึกได้หลายครั้ง) → ผู้จัดการลงยอด
   ลงยอด : ส่วนต่าง = นับได้ − ยอดในบัญชีตอนเปิดรอบ ปรับผ่าน sp_Pd_Adjust (ของที่เข้า / ออกระหว่างนับยังอยู่ครบ)
   กติกา
     - รอบที่เปิดอยู่ทับหมวดกันไม่ได้ (รอบทั้งร้านทับทุกหมวด)
     - ลงยอดได้เมื่อนับครบทุกบรรทัด  คนลงยอดต้องไม่ใช่คนเปิดรอบ (แยกหน้าที่)
     - ส่วนต่างที่มีมูลค่า ≥ 5,000 บาทต่อบรรทัด ต้องมีหมายเหตุของบรรทัดนั้น
   ข้อผิดพลาด 52301-52315
   ===================================================================== */
IF OBJECT_ID('dbo.Pd_Count') IS NULL
CREATE TABLE dbo.Pd_Count (
    CountId      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Pd_Count PRIMARY KEY,
    CountNo      VARCHAR(20)   NOT NULL CONSTRAINT UQ_Pd_Count_No UNIQUE,
    CategoryId   INT           NULL,               -- NULL = ทั้งร้าน
    Status       VARCHAR(10)   NOT NULL CONSTRAINT DF_Pd_Count_St DEFAULT 'OPEN'
                 CONSTRAINT CK_Pd_Count_St CHECK (Status IN ('OPEN', 'POSTED', 'CANCELLED')),
    Note         NVARCHAR(300) NULL,
    CreatedBy    NVARCHAR(100) NULL,
    CreatedAt    DATETIME2(0)  NOT NULL CONSTRAINT DF_Pd_Count_At DEFAULT SYSDATETIME(),
    PostedBy     NVARCHAR(100) NULL,
    PostedAt     DATETIME2(0)  NULL,
    CancelReason NVARCHAR(300) NULL,
    MoveMark     INT           NULL                -- MoveId ล่าสุดตอนเปิดรอบ : ของที่เข้า / ออกหลังจากนี้นับเป็นระหว่างนับ
);
GO
IF COL_LENGTH('dbo.Pd_Count', 'MoveMark') IS NULL ALTER TABLE dbo.Pd_Count ADD MoveMark INT NULL;
GO
IF OBJECT_ID('dbo.Pd_CountLine') IS NULL
CREATE TABLE dbo.Pd_CountLine (
    CountId     INT           NOT NULL CONSTRAINT FK_Pd_CountLine_C REFERENCES dbo.Pd_Count (CountId),
    ProductId   INT           NOT NULL,
    BookQty     DECIMAL(12,2) NOT NULL,           -- ยอดในบัญชีตอนเปิดรอบ
    UnitCost    DECIMAL(14,4) NULL,               -- ต้นทุนเฉลี่ยตอนเปิดรอบ (ใช้คิดมูลค่าส่วนต่าง)
    CountedQty  DECIMAL(12,2) NULL,
    Note        NVARCHAR(300) NULL,
    CountedBy   NVARCHAR(100) NULL,
    CountedAt   DATETIME2(0)  NULL,
    CONSTRAINT PK_Pd_CountLine PRIMARY KEY (CountId, ProductId),
    CONSTRAINT CK_Pd_CountLine_Qty CHECK (CountedQty IS NULL OR CountedQty >= 0)
);
GO

CREATE OR ALTER VIEW dbo.v_Pd_CountLine
AS
SELECT l.CountId, c.CountNo, c.Status, l.ProductId, p.Sku, p.ProductName, p.Brand, p.Model, p.Unit, p.CategoryId,
       l.BookQty, l.CountedQty, l.UnitCost, l.Note, l.CountedBy, l.CountedAt,
       Diff = CASE WHEN l.CountedQty IS NULL THEN NULL ELSE l.CountedQty - l.BookQty END,
       DiffValue = CASE WHEN l.CountedQty IS NULL THEN NULL ELSE CAST((l.CountedQty - l.BookQty) * ISNULL(l.UnitCost, 0) AS DECIMAL(14,2)) END,
       /* ของที่เข้า / ออกหลังเปิดรอบ : บอกคนนับว่ายอดในชั้นอาจไม่ตรงยอดตอนเปิด */
       MovedSince = ISNULL((SELECT SUM(m.Qty) FROM dbo.Pd_StockMove m WHERE m.ProductId = l.ProductId
                              AND (m.MoveId > c.MoveMark OR c.MoveMark IS NULL AND m.CreatedAt > c.CreatedAt)
                              AND NOT (m.MoveType = 'ADJ' AND m.Note LIKE N'นับสต็อก ' + c.CountNo + N'%')), 0),
       NowQty = p.OnHand
FROM dbo.Pd_CountLine l
JOIN dbo.Pd_Count c ON c.CountId = l.CountId
JOIN dbo.Pd_Product p ON p.ProductId = l.ProductId;
GO

CREATE OR ALTER VIEW dbo.v_Pd_Count
AS
SELECT c.CountId, c.CountNo, c.CategoryId, CategoryName = ISNULL(k.CategoryName, N'ทั้งร้าน'), c.Status, c.Note,
       c.CreatedBy, c.CreatedAt, c.PostedBy, c.PostedAt, c.CancelReason,
       Lines = ISNULL(s.Lines, 0), Counted = ISNULL(s.Counted, 0), DiffLines = ISNULL(s.DiffLines, 0),
       DiffPlus = ISNULL(s.DiffPlus, 0), DiffMinus = ISNULL(s.DiffMinus, 0), BookValue = ISNULL(s.BookValue, 0)
FROM dbo.Pd_Count c
LEFT JOIN dbo.Pd_Category k ON k.CategoryId = c.CategoryId
OUTER APPLY (
    SELECT Lines = COUNT(*), Counted = SUM(CASE WHEN l.CountedQty IS NOT NULL THEN 1 ELSE 0 END),
           DiffLines = SUM(CASE WHEN l.CountedQty IS NOT NULL AND l.CountedQty <> l.BookQty THEN 1 ELSE 0 END),
           DiffPlus = CAST(SUM(CASE WHEN l.CountedQty > l.BookQty THEN (l.CountedQty - l.BookQty) * ISNULL(l.UnitCost, 0) ELSE 0 END) AS DECIMAL(14,2)),
           DiffMinus = CAST(SUM(CASE WHEN l.CountedQty < l.BookQty THEN (l.CountedQty - l.BookQty) * ISNULL(l.UnitCost, 0) ELSE 0 END) AS DECIMAL(14,2)),
           BookValue = CAST(SUM(l.BookQty * ISNULL(l.UnitCost, 0)) AS DECIMAL(14,2))
    FROM dbo.Pd_CountLine l WHERE l.CountId = c.CountId
) s;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_CountOpen
    @CategoryId INT = NULL, @Note NVARCHAR(300) = NULL, @User NVARCHAR(100) = NULL,
    @CountId INT = NULL OUTPUT, @CountNo VARCHAR(20) = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @CategoryId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Pd_Category WHERE CategoryId = @CategoryId) THROW 52301, N'ไม่พบหมวดสินค้า', 1;
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM dbo.Pd_Count WITH (UPDLOCK, HOLDLOCK)
               WHERE Status = 'OPEN' AND (CategoryId IS NULL OR @CategoryId IS NULL OR CategoryId = @CategoryId))
        THROW 52302, N'มีรอบนับที่เปิดอยู่ทับหมวดนี้ ลงยอดหรือยกเลิกรอบเดิมก่อน', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Pd_Product WHERE Active = 1 AND (@CategoryId IS NULL OR CategoryId = @CategoryId))
        THROW 52303, N'ไม่มีสินค้าที่ใช้อยู่ในหมวดนี้', 1;
    DECLARE @pfx VARCHAR(10) = 'CNT' + FORMAT(GETDATE(), 'yyMM') + '-';
    DECLARE @seq INT = ISNULL((SELECT MAX(TRY_CAST(SUBSTRING(CountNo, LEN(@pfx) + 1, 10) AS INT)) FROM dbo.Pd_Count WHERE CountNo LIKE @pfx + '%'), 0) + 1;
    SET @CountNo = @pfx + RIGHT('00' + CONVERT(VARCHAR(10), @seq), 2);
    INSERT dbo.Pd_Count (CountNo, CategoryId, Note, CreatedBy, MoveMark)
    VALUES (@CountNo, @CategoryId, NULLIF(LTRIM(@Note), N''), @User, ISNULL((SELECT MAX(MoveId) FROM dbo.Pd_StockMove), 0));
    SET @CountId = SCOPE_IDENTITY();
    INSERT dbo.Pd_CountLine (CountId, ProductId, BookQty, UnitCost)
    SELECT @CountId, p.ProductId, ISNULL(p.OnHand, 0), p.AvgCost
    FROM dbo.Pd_Product p WITH (HOLDLOCK)
    WHERE p.Active = 1 AND (@CategoryId IS NULL OR p.CategoryId = @CategoryId);
    COMMIT;
END;
GO

/* บันทึกยอดที่นับ : @Lines = [{ "productId": 1, "qty": 10, "note": "..." }]  qty ว่าง = ล้างยอดที่นับของบรรทัดนั้น */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_CountSet
    @CountId INT, @Lines NVARCHAR(MAX), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISJSON(@Lines) <> 1 THROW 52304, N'ข้อมูลยอดนับไม่ถูกต้อง', 1;
    DECLARE @st VARCHAR(10) = (SELECT Status FROM dbo.Pd_Count WHERE CountId = @CountId);
    IF @st IS NULL THROW 52305, N'ไม่พบรอบนับ', 1;
    IF @st <> 'OPEN' THROW 52306, N'รอบนับนี้ปิดแล้ว', 1;
    DECLARE @in TABLE (ProductId INT PRIMARY KEY, Qty DECIMAL(12,2) NULL, Note NVARCHAR(300) NULL);
    INSERT @in SELECT j.productId, j.qty, NULLIF(LTRIM(j.note), N'')
    FROM OPENJSON(@Lines) WITH (productId INT, qty DECIMAL(12,2), note NVARCHAR(300)) j WHERE j.productId IS NOT NULL;
    IF EXISTS (SELECT 1 FROM @in WHERE Qty < 0) THROW 52307, N'ยอดนับติดลบไม่ได้', 1;
    IF EXISTS (SELECT 1 FROM @in i WHERE NOT EXISTS (SELECT 1 FROM dbo.Pd_CountLine l WHERE l.CountId = @CountId AND l.ProductId = i.ProductId))
        THROW 52308, N'มีสินค้าที่ไม่อยู่ในรอบนับนี้', 1;
    UPDATE l SET CountedQty = i.Qty, Note = i.Note,
           CountedBy = CASE WHEN i.Qty IS NULL THEN NULL ELSE @User END, CountedAt = CASE WHEN i.Qty IS NULL THEN NULL ELSE SYSDATETIME() END
    FROM dbo.Pd_CountLine l JOIN @in i ON i.ProductId = l.ProductId
    WHERE l.CountId = @CountId;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_CountPost
    @CountId INT, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @st VARCHAR(10), @no VARCHAR(20), @by NVARCHAR(100);
    SELECT @st = Status, @no = CountNo, @by = CreatedBy FROM dbo.Pd_Count WITH (UPDLOCK, HOLDLOCK) WHERE CountId = @CountId;
    IF @st IS NULL THROW 52305, N'ไม่พบรอบนับ', 1;
    IF @st <> 'OPEN' THROW 52306, N'รอบนับนี้ปิดแล้ว', 1;
    IF NULLIF(@User, N'') IS NOT NULL AND @User = @by THROW 52309, N'คนเปิดรอบนับลงยอดเองไม่ได้ ให้ผู้จัดการคนอื่นลงยอด', 1;
    DECLARE @miss INT = (SELECT COUNT(*) FROM dbo.Pd_CountLine WHERE CountId = @CountId AND CountedQty IS NULL);
    IF @miss > 0
    BEGIN
        DECLARE @m NVARCHAR(200) = N'ยังนับไม่ครบ เหลือ ' + CONVERT(NVARCHAR(10), @miss) + N' รายการ';
        THROW 52310, @m, 1;
    END
    DECLARE @big NVARCHAR(400) = (SELECT STRING_AGG(CONVERT(NVARCHAR(MAX), p.Sku), N', ') FROM dbo.Pd_CountLine l JOIN dbo.Pd_Product p ON p.ProductId = l.ProductId
                                  WHERE l.CountId = @CountId AND ABS((l.CountedQty - l.BookQty) * ISNULL(l.UnitCost, 0)) >= 5000 AND l.Note IS NULL);
    IF @big IS NOT NULL
    BEGIN
        SET @big = N'ส่วนต่างมูลค่าตั้งแต่ 5,000 บาทต้องมีหมายเหตุ : ' + @big;
        THROW 52311, @big, 1;
    END
    DECLARE @pid INT, @diff DECIMAL(12,2), @note NVARCHAR(300);
    DECLARE c CURSOR LOCAL FAST_FORWARD FOR
        SELECT ProductId, CountedQty - BookQty, LEFT(N'นับสต็อก ' + @no + ISNULL(N' : ' + Note, N''), 300)
        FROM dbo.Pd_CountLine WHERE CountId = @CountId AND CountedQty <> BookQty;
    OPEN c;
    FETCH NEXT FROM c INTO @pid, @diff, @note;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        EXEC dbo.sp_Pd_Adjust @ProductId = @pid, @Qty = @diff, @Note = @note, @User = @User;
        FETCH NEXT FROM c INTO @pid, @diff, @note;
    END
    CLOSE c; DEALLOCATE c;
    UPDATE dbo.Pd_Count SET Status = 'POSTED', PostedBy = @User, PostedAt = SYSDATETIME() WHERE CountId = @CountId;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_CountCancel
    @CountId INT, @Reason NVARCHAR(300), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF LEN(LTRIM(ISNULL(@Reason, N''))) < 3 THROW 52312, N'บอกเหตุผลที่ยกเลิกรอบนับ', 1;
    DECLARE @st VARCHAR(10) = (SELECT Status FROM dbo.Pd_Count WHERE CountId = @CountId);
    IF @st IS NULL THROW 52305, N'ไม่พบรอบนับ', 1;
    IF @st <> 'OPEN' THROW 52306, N'รอบนับนี้ปิดแล้ว', 1;
    UPDATE dbo.Pd_Count SET Status = 'CANCELLED', CancelReason = LTRIM(@Reason), PostedBy = @User, PostedAt = SYSDATETIME() WHERE CountId = @CountId;
END;
GO
