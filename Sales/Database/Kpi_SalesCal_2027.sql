/* =====================================================================
   ลำดับ 71 : KPI sales กลุ่ม 1 (Calibration Fee) ใช้ 9 หัวข้อตามแบบประเมิน KPI SALES 2027.xlsx ตั้งแต่ ม.ค. 2027
   ทำอะไร
     - Kpi_GroupKpiYear        ชุดหัวข้อและน้ำหนักที่เริ่มใช้ตั้งแต่ปีใดปีหนึ่ง  ปีก่อนหน้ายังใช้ Kpi_GroupKpi ตามเดิม
     - fn_Kpi_GroupKpiAt(ปี)   ชุดที่มีผลในปีนั้น (ทุกกลุ่ม)
     - fn_Kpi_FormLevel        ระดับ 5-1 (A-E) ของหัวข้อ SC_* ตามเกณฑ์ในแบบประเมิน (ต้องตรงกับ TOPICS ใน Api/modules/kpi/salescal.js)
     - sp_Kpi_Scorecard        หัวข้อ SC_* ของชุดนี้ให้คะแนน = ระดับ ÷ 5 × น้ำหนัก  หัวข้ออื่นและปีก่อนหน้าคิดแบบเดิม
     - sp_Kpi_SaveGroupWeightsYear   บันทึกน้ำหนักของชุดที่มีผลในปีที่เลือก
   น้ำหนัก : แบบประเมินรวม 14 คูณ 100/14 ให้รวม 100  (5.2 -> 37.16, 2 -> 14.29, 0.8 -> 5.71)
   รันซ้ำได้ ไม่ทับน้ำหนักที่ผู้จัดการแก้แล้ว  ต้องรันหลัง Sales_KPI.sql, Kpi_Rules.sql, Kpi_SalesCal.sql (และ Kpi_Next.sql ถ้ามี)
   (รัน Sales_KPI.sql ซ้ำเดี่ยว ๆ จะทับจุดต่อใน sp_Kpi_Scorecard : ให้รันไฟล์นี้ตาม  Verify_Schema.sql ตรวจให้)
   ===================================================================== */
SET NOCOUNT ON;
GO

IF OBJECT_ID('dbo.Kpi_GroupKpiYear') IS NULL
CREATE TABLE dbo.Kpi_GroupKpiYear (
    FromYear    SMALLINT      NOT NULL,
    GroupCode   CHAR(2)       NOT NULL,
    KpiCode     VARCHAR(20)   NOT NULL REFERENCES dbo.Kpi_Definition(KpiCode),
    Weight      DECIMAL(5,2)  NOT NULL,
    TargetValue DECIMAL(18,2) NULL,
    CONSTRAINT PK_Kpi_GroupKpiYear PRIMARY KEY (GroupCode, FromYear, KpiCode)
);
GO
/* ประวัติน้ำหนัก : ปีที่ชุดเริ่มใช้ (ว่าง = ชุดเดิม) */
IF COL_LENGTH('dbo.Kpi_WeightHist', 'FromYear') IS NULL
    ALTER TABLE dbo.Kpi_WeightHist ADD FromYear SMALLINT NULL;
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpiYear WHERE GroupCode = 'G1' AND FromYear = 2027)
    INSERT dbo.Kpi_GroupKpiYear (FromYear, GroupCode, KpiCode, Weight, TargetValue)
    SELECT 2027, 'G1', v.KpiCode, v.Weight, d.DefaultTarget
    FROM (VALUES ('SC_REV', 37.16), ('SC_NEW', 14.29), ('SC_LOST', 14.29), ('SC_CERT', 5.71), ('SC_CMP', 5.71),
                 ('SC_ONSITE', 5.71), ('SC_CSAT', 5.71), ('SC_ROAD', 5.71), ('SC_RCFOL', 5.71)) v (KpiCode, Weight)
    JOIN dbo.Kpi_Definition d ON d.KpiCode = v.KpiCode;
GO
IF (SELECT COUNT(*) FROM dbo.Kpi_GroupKpiYear WHERE GroupCode = 'G1' AND FromYear = 2027) <> 9
    THROW 51860, N'หัวข้อเซลล์สอบเทียบปี 2027 ไม่ครบ 9 ข้อ : รัน Kpi_SalesCal.sql ก่อน', 1;
GO

CREATE OR ALTER FUNCTION dbo.fn_Kpi_GroupKpiAt (@Year SMALLINT)
RETURNS TABLE AS RETURN
    SELECT g.GroupCode, g.KpiCode, g.Weight, g.TargetValue, FromYear = CAST(NULL AS SMALLINT), ByLevel = CAST(0 AS BIT)
    FROM dbo.Kpi_GroupKpi g
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpiYear y WHERE y.GroupCode = g.GroupCode AND y.FromYear <= @Year)
    UNION ALL
    SELECT y.GroupCode, y.KpiCode, y.Weight, y.TargetValue, y.FromYear, CAST(CASE WHEN y.KpiCode LIKE 'SC[_]%' THEN 1 ELSE 0 END AS BIT)
    FROM dbo.Kpi_GroupKpiYear y
    WHERE y.FromYear = (SELECT MAX(z.FromYear) FROM dbo.Kpi_GroupKpiYear z WHERE z.GroupCode = y.GroupCode AND z.FromYear <= @Year);
GO

/* คิดจากตัวตั้งและตัวหาร เพราะค่าจริงบนการ์ดปัดเหลือ 2 ตำแหน่ง (0.254% ต้องเป็น B ไม่ใช่ A) */
CREATE OR ALTER FUNCTION dbo.fn_Kpi_FormLevel (@Code VARCHAR(20), @Num DECIMAL(18,2), @Den DECIMAL(18,2))
RETURNS TINYINT
AS
BEGIN
    IF @Num IS NULL OR @Den IS NULL OR @Den <= 0 RETURN NULL;
    DECLARE @v FLOAT = ROUND(CASE @Code WHEN 'SC_ONSITE' THEN CAST(@Num AS FLOAT)
                                        WHEN 'SC_REV' THEN (CAST(@Num AS FLOAT) - CAST(@Den AS FLOAT)) / CAST(@Den AS FLOAT)
                                        ELSE CAST(@Num AS FLOAT) / CAST(@Den AS FLOAT) END, 10);
    RETURN CASE
        WHEN @Code IN ('SC_REV', 'SC_NEW')    THEN CASE WHEN @v >= 0.2    THEN 5 WHEN @v >= 0.15  THEN 4 WHEN @v >= 0.1   THEN 3 WHEN @v >= 0.05  THEN 2 ELSE 1 END
        WHEN @Code = 'SC_LOST'                THEN CASE WHEN @v <= 0.05   THEN 5 WHEN @v <= 0.1   THEN 4 WHEN @v <= 0.15  THEN 3 WHEN @v <= 0.2   THEN 2 ELSE 1 END
        WHEN @Code = 'SC_CERT'                THEN CASE WHEN @v <= 0.0025 THEN 5 WHEN @v <= 0.005 THEN 4 WHEN @v <= 0.01  THEN 3 WHEN @v <= 0.02  THEN 2 ELSE 1 END
        WHEN @Code = 'SC_CMP'                 THEN CASE WHEN @v <= 0.001  THEN 5 WHEN @v <= 0.002 THEN 4 WHEN @v <= 0.004 THEN 3 WHEN @v <= 0.008 THEN 2 ELSE 1 END
        WHEN @Code = 'SC_ONSITE'              THEN CASE WHEN @v <= 1      THEN 5 WHEN @v <= 2     THEN 4 WHEN @v <= 3     THEN 3 WHEN @v <= 4     THEN 2 ELSE 1 END
        WHEN @Code = 'SC_CSAT'                THEN CASE WHEN @v >= 0.9    THEN 5 WHEN @v >= 0.85  THEN 4 WHEN @v >= 0.8   THEN 3 WHEN @v >= 0.7   THEN 2 ELSE 1 END
        WHEN @Code IN ('SC_ROAD', 'SC_RCFOL') THEN CASE WHEN @v >= 1      THEN 5 WHEN @v >= 0.9   THEN 4 WHEN @v >= 0.8   THEN 3 WHEN @v >= 0.7   THEN 2 ELSE 1 END
    END;
END;
GO

/* ต่อ sp_Kpi_Scorecard ที่ติดตั้งแล้ว (แบบเดียวกับ Kpi_SalesCal.sql)  รันซ้ำไม่ต่อซ้ำ */
DECLARE @def NVARCHAR(MAX) = OBJECT_DEFINITION(OBJECT_ID('dbo.sp_Kpi_Scorecard'));
IF @def IS NULL THROW 51861, N'ไม่พบ sp_Kpi_Scorecard', 1;
IF CHARINDEX(N'fn_Kpi_GroupKpiAt', @def) = 0
BEGIN
    DECLARE @p TABLE (Old NVARCHAR(400), New NVARCHAR(600));
    INSERT @p VALUES
     (N'JOIN dbo.Kpi_GroupKpi   gk ON gk.GroupCode = s.GroupCode',
      N'JOIN dbo.fn_Kpi_GroupKpiAt(@Y) gk ON gk.GroupCode = s.GroupCode   /* ชุดของปี : Kpi_SalesCal_2027.sql ลำดับ 71 */'),
     /* เกณฑ์ระดับมาจากแบบประเมิน เป้ารายคนจึงไม่มีผลกับหัวข้อที่คิดตามระดับ */
     (N'ELSE NULLIF(COALESCE(t1.TargetValue, t2.TargetValue, gk.TargetValue, d.DefaultTarget), 0) END',
      N'WHEN gk.ByLevel = 1 THEN gk.TargetValue
                                  ELSE NULLIF(COALESCE(t1.TargetValue, t2.TargetValue, gk.TargetValue, d.DefaultTarget), 0) END'),
     (N'Weight      = COALESCE(t1.Weight, gk.Weight),',
      N'Weight      = COALESCE(t1.Weight, gk.Weight), gk.ByLevel,'),
     (N'Score = CAST(CASE WHEN Ratio IS NULL THEN NULL WHEN Ratio > 1.2',
      N'Score = CAST(CASE WHEN ByLevel = 1 THEN CASE WHEN ActualValue IS NOT NULL THEN dbo.fn_Kpi_FormLevel(KpiCode, Numerator, Denominator) / 5.0 END
                               WHEN Ratio IS NULL THEN NULL WHEN Ratio > 1.2');
    IF EXISTS (SELECT 1 FROM @p WHERE (LEN(@def) - LEN(REPLACE(@def, Old, N''))) <> LEN(Old))
        THROW 51862, N'ไม่พบจุดต่อใน sp_Kpi_Scorecard : ตรวจว่า Sales_KPI.sql เป็นรุ่นที่ตรงกัน', 1;
    SELECT @def = REPLACE(@def, Old, New) FROM @p;
    DECLARE @at INT = CHARINDEX(N'PROCEDURE dbo.sp_Kpi_Scorecard', @def);
    IF @at = 0 THROW 51863, N'ไม่พบหัวโพรซีเจอร์', 1;
    SET @def = STUFF(@def, 1, @at - 1, N'CREATE OR ALTER ');
    EXEC sp_executesql @def;
END
GO

/* บันทึกน้ำหนักของชุดที่มีผลในปีที่เลือก  ปีที่ยังใช้ชุดเดิม = ส่งต่อให้ sp_Kpi_SaveGroupWeights */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveGroupWeightsYear
    @Year SMALLINT, @GroupCode CHAR(2), @Json NVARCHAR(MAX), @UserName NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @GroupCode <> 'G1' THROW 50625, N'KPI มีเฉพาะ Sales กลุ่ม 1', 1;
    DECLARE @FromYear SMALLINT = (SELECT MAX(FromYear) FROM dbo.Kpi_GroupKpiYear WHERE GroupCode = @GroupCode AND FromYear <= @Year);
    IF @FromYear IS NULL
    BEGIN
        EXEC dbo.sp_Kpi_SaveGroupWeights @GroupCode = @GroupCode, @Json = @Json, @UserName = @UserName;
        RETURN;
    END;
    DECLARE @Who NVARCHAR(100) = COALESCE(NULLIF(LTRIM(RTRIM(@UserName)), N''), SUSER_SNAME());
    DECLARE @t TABLE (KpiCode VARCHAR(20) NOT NULL PRIMARY KEY, Weight DECIMAL(5,2) NOT NULL);
    INSERT @t (KpiCode, Weight)
    SELECT code, weight FROM OPENJSON(@Json) WITH (code VARCHAR(20) '$.code', weight DECIMAL(5,2) '$.weight');
    IF EXISTS (SELECT 1 FROM @t t FULL JOIN (SELECT KpiCode FROM dbo.Kpi_GroupKpiYear WHERE GroupCode = @GroupCode AND FromYear = @FromYear) y ON y.KpiCode = t.KpiCode
               WHERE t.KpiCode IS NULL OR y.KpiCode IS NULL)
        THROW 51864, N'หัวข้อไม่ตรงกับชุดของปีนี้ : โหลดหน้าใหม่แล้วบันทึกอีกครั้ง', 1;
    IF EXISTS (SELECT 1 FROM @t WHERE Weight < 0) THROW 50627, N'น้ำหนักติดลบไม่ได้', 1;
    IF ABS((SELECT SUM(Weight) FROM @t) - 100) > 0.01 THROW 50621, N'น้ำหนักของกลุ่มต้องรวมกันได้ 100', 1;
    BEGIN TRAN;
    INSERT dbo.Kpi_WeightHist (GroupCode, KpiCode, OldWeight, NewWeight, OldTarget, NewTarget, ChangedBy, FromYear)
    SELECT @GroupCode, t.KpiCode, y.Weight, t.Weight, y.TargetValue, y.TargetValue, @Who, @FromYear
    FROM @t t JOIN dbo.Kpi_GroupKpiYear y ON y.GroupCode = @GroupCode AND y.FromYear = @FromYear AND y.KpiCode = t.KpiCode
    WHERE y.Weight <> t.Weight;
    UPDATE y SET Weight = t.Weight
    FROM dbo.Kpi_GroupKpiYear y JOIN @t t ON t.KpiCode = y.KpiCode
    WHERE y.GroupCode = @GroupCode AND y.FromYear = @FromYear AND y.Weight <> t.Weight;
    COMMIT;
END;
GO
