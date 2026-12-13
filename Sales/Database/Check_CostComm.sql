/* ตรวจหน่วยของ QuotationCost.CDComm / PDComm บนฐานจริง ก่อนเปิด sync ต้นทุน (อ่านอย่างเดียว ไม่แก้อะไร)
   sync ใน CalLAB_Bridge.sql ถือว่าเป็น COM % : ค่านอก 0..100 กลายเป็น 0 ใน Qt_CostDetail
   รัน : sqlcmd -S .\SQLEXPRESS -E -d CalLAB -I -f 65001 -i Check_CostComm.sql
   อ่านผล Verdict :
     PERCENT  ค่าทั้งหมดอยู่ 0..100 และมีค่ามากกว่า 1 : เป็น % ตามที่ sync ถือ ใช้ได้
     FRACTION ค่าทั้งหมดอยู่ 0..1 : เก็บเป็นสัดส่วน (0.05 = 5%) ต้องแก้ sync ให้คูณ 100
     AMOUNT   มีค่าเกิน 100 : น่าจะเป็นจำนวนเงิน ต้องแก้ sync ก่อน ไม่งั้นค่าคอมหายเป็น 0
     NO DATA  ยังไม่มีค่า ≠ 0 ให้ตัดสิน */
SET NOCOUNT ON;

;WITH v AS (
    SELECT Field = 'CDComm', Val = c.CDComm, Base = ISNULL(c.CDEngineerCost, 0) + ISNULL(c.CDLeadCost, 0) + ISNULL(c.CDOilCost, 0), c.QuotationNo FROM dbo.QuotationCost c
    UNION ALL
    SELECT 'PDComm', c.PDComm, ISNULL(c.PDCost, 0), c.QuotationNo FROM dbo.QuotationCost c
), s AS (
    SELECT Field,
           Rows      = COUNT(*),
           NonZero   = SUM(CASE WHEN Val <> 0 THEN 1 ELSE 0 END),
           MinVal    = MIN(CASE WHEN Val <> 0 THEN Val END),
           MaxVal    = MAX(Val),
           Over100   = SUM(CASE WHEN Val > 100 THEN 1 ELSE 0 END),
           Negative  = SUM(CASE WHEN Val < 0 THEN 1 ELSE 0 END),
           UpTo1     = SUM(CASE WHEN Val > 0 AND Val <= 1 THEN 1 ELSE 0 END),
           Fraction  = SUM(CASE WHEN Val <> 0 AND Val <> ROUND(Val, 0) THEN 1 ELSE 0 END)
    FROM v GROUP BY Field
)
SELECT Field, Rows, NonZero, MinVal, MaxVal, Over100, Negative, UpTo1, Fraction,
       Verdict = CASE WHEN NonZero = 0 THEN 'NO DATA'
                      WHEN Over100 > 0 THEN 'AMOUNT'
                      WHEN MaxVal <= 1 THEN 'FRACTION'
                      ELSE 'PERCENT' END,
       LostIfPercent = Over100 + Negative   -- จำนวนแถวที่ sync จะตั้งเป็น 0
FROM s ORDER BY Field;

/* ค่าที่พบบ่อย 15 อันดับต่อช่อง : % มักเป็นเลขกลม ๆ (3 5 10) จำนวนเงินกระจายมาก */
;WITH v AS (
    SELECT Field = 'CDComm', Val = CDComm FROM dbo.QuotationCost WHERE CDComm <> 0
    UNION ALL SELECT 'PDComm', PDComm FROM dbo.QuotationCost WHERE PDComm <> 0
)
SELECT Field, Val, N = COUNT(*)
FROM (SELECT Field, Val, rk = DENSE_RANK() OVER (PARTITION BY Field ORDER BY Val) FROM v) x
GROUP BY Field, Val
HAVING COUNT(*) >= (SELECT MIN(n) FROM (SELECT TOP 15 n = COUNT(*) FROM v v2 WHERE v2.Field = x.Field GROUP BY Val ORDER BY COUNT(*) DESC) t)
ORDER BY Field, N DESC;

/* ตัวอย่างแถวที่เกิน 100 (ถ้ามี) พร้อมฐานต้นทุน เพื่อดูว่าเป็นจำนวนเงินหรือไม่ */
SELECT TOP 20 QuotationNo = LTRIM(RTRIM(QuotationNo)), CDComm, CDEngineerCost, CDTotalCost, PDComm, PDCost, PDTotalCost
FROM dbo.QuotationCost WHERE CDComm > 100 OR PDComm > 100 ORDER BY QuotationNo DESC;
