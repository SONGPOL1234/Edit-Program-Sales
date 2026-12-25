/* =====================================================================
   ลำดับ 72 : KPI เหลือเฉพาะ Sales กลุ่ม 1 (Calibration Fee)
   ลบถาวร (กู้คืนได้จากไฟล์สำรองเท่านั้น : สำรองฐานก่อนติดตั้ง)
     - น้ำหนัก เป้า ผลเดือนที่ปิดแล้ว และประวัติการแก้ ของ Sales กลุ่ม 2 และ Admin กลุ่ม 1-2
     - เหตุการณ์ KPI ที่บันทึกเอง (Kpi_ProcessLog) และนิยามหัวข้อที่กลุ่ม 1 ไม่ได้ใช้
     - หัวข้อ คน และค่ารายเดือนของ KPI บัญชี (Ac_KpiEntry / Ac_KpiAssign / Ac_KpiTopic / Ac_KpiPerson)
   ไม่ลบ เพราะส่วนอื่นใช้อยู่
     - Ac_KpiClose / Ac_KpiCloseHist   การปิดงวดบัญชี (ล็อกเอกสาร)
     - Kpi_SalesPerson / Kpi_SalesPersonGroup   ทะเบียนเซลล์และกลุ่ม (ผู้ดูแลลูกค้า แดชบอร์ดขาย)
     - Kpi_SalesTarget                เป้ายอดขายรายธุรกิจ (แดชบอร์ดขาย อบรม ไปป์ไลน์)
   ไม่ลบ แม้ไม่มีหน้าจอใช้แล้ว
     - Ac_DocError                    บันทึกใบที่ออกผิด (เป็นประวัติเอกสาร ไม่ใช่คะแนน)
   ต้องรันหลัง Sales_KPI.sql, Kpi_Rules.sql, Kpi_Next.sql และ Kpi_SalesCal_2027.sql : ไฟล์เหล่านั้นเติมค่าตั้งต้นของกลุ่มอื่นกลับมาเมื่อรันซ้ำ
   รันซ้ำได้
   ===================================================================== */
SET NOCOUNT ON; SET XACT_ABORT ON;
GO
/* ต้องมีชุดของกลุ่ม 1 ก่อน จึงลบของกลุ่มอื่น */
IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpi WHERE GroupCode = 'G1' AND Weight > 0)
   OR NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpiYear WHERE GroupCode = 'G1')
    THROW 51870, N'ไม่พบน้ำหนักของ Sales กลุ่ม 1 จึงยังไม่ลบกลุ่มอื่น : รัน Kpi_SalesCal_2027.sql ก่อน', 1;

BEGIN TRAN;
DELETE dbo.Kpi_GroupKpi     WHERE GroupCode <> 'G1';
DELETE dbo.Kpi_GroupKpiYear WHERE GroupCode <> 'G1';
DELETE dbo.Kpi_WeightHist   WHERE GroupCode <> 'G1';
DELETE dbo.Kpi_Snapshot     WHERE GroupCode <> 'G1';
DELETE dbo.Kpi_SnapshotHist WHERE GroupCode <> 'G1';
DELETE dbo.Kpi_ProcessLog;

/* หัวข้อที่กลุ่ม 1 ใช้ (รวมหัวข้อที่เคยปิดผลไว้) */
DECLARE @keep TABLE (KpiCode VARCHAR(20) PRIMARY KEY);
INSERT @keep SELECT KpiCode FROM dbo.Kpi_GroupKpi UNION SELECT KpiCode FROM dbo.Kpi_GroupKpiYear
             UNION SELECT KpiCode FROM dbo.Kpi_Snapshot UNION SELECT KpiCode FROM dbo.Kpi_SnapshotHist;
/* เป้ารายคน : คนที่ไม่เคยอยู่กลุ่ม 1 หรือหัวข้อที่กลุ่ม 1 ไม่ใช้  (คนที่ไม่มีกลุ่มถือเป็นกลุ่ม 1 ตามสกอร์การ์ด) */
DECLARE @other TABLE (SaleName NVARCHAR(100) PRIMARY KEY);
INSERT @other SELECT SaleName FROM dbo.Kpi_SalesPersonGroup GROUP BY SaleName HAVING SUM(CASE WHEN GroupCode = 'G1' THEN 1 ELSE 0 END) = 0;
DELETE dbo.Kpi_Target     WHERE KpiCode NOT IN (SELECT KpiCode FROM @keep) OR SaleName IN (SELECT SaleName FROM @other);
DELETE dbo.Kpi_TargetHist WHERE KpiCode NOT IN (SELECT KpiCode FROM @keep) OR SaleName IN (SELECT SaleName FROM @other);
DELETE dbo.Kpi_Definition WHERE KpiCode NOT IN (SELECT KpiCode FROM @keep);

/* KPI บัญชี */
IF OBJECT_ID('dbo.Ac_KpiEntry')  IS NOT NULL DELETE dbo.Ac_KpiEntry;
IF OBJECT_ID('dbo.Ac_KpiAssign') IS NOT NULL DELETE dbo.Ac_KpiAssign;
IF OBJECT_ID('dbo.Ac_KpiTopic')  IS NOT NULL DELETE dbo.Ac_KpiTopic;
IF OBJECT_ID('dbo.Ac_KpiPerson') IS NOT NULL DELETE dbo.Ac_KpiPerson;
COMMIT;
GO
/* บันทึกน้ำหนักได้เฉพาะ Sales กลุ่ม 1  ไฟล์ก่อนหน้าอาจสร้าง proc ที่ยังรับกลุ่มอื่น */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveGroupWeights
    @GroupCode CHAR(2), @Json NVARCHAR(MAX), @UserName NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @GroupCode <> 'G1' THROW 50625, N'KPI มีเฉพาะ Sales กลุ่ม 1', 1;
    DECLARE @Who NVARCHAR(100) = COALESCE(NULLIF(LTRIM(RTRIM(@UserName)), N''), SUSER_SNAME());
    DECLARE @t TABLE (KpiCode VARCHAR(20) NOT NULL PRIMARY KEY, Weight DECIMAL(5,2) NOT NULL, TargetValue DECIMAL(18,2) NULL);
    INSERT @t (KpiCode, Weight, TargetValue)
    SELECT code, weight, target
    FROM OPENJSON(@Json) WITH (code VARCHAR(20) '$.code', weight DECIMAL(5,2) '$.weight', target DECIMAL(18,2) '$.target');
    IF NOT EXISTS (SELECT 1 FROM @t) THROW 50626, N'ไม่มีหัวข้อที่จะบันทึก', 1;
    IF EXISTS (SELECT 1 FROM @t WHERE Weight < 0) THROW 50627, N'น้ำหนักติดลบไม่ได้', 1;
    IF ABS((SELECT SUM(Weight) FROM @t) - 100) > 0.01 THROW 50621, N'น้ำหนักของกลุ่มต้องรวมกันได้ 100', 1;
    IF EXISTS (SELECT 1 FROM @t t WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_Definition d WHERE d.KpiCode = t.KpiCode))
        THROW 50628, N'มีรหัส KPI ที่ไม่มีในนิยาม', 1;
    BEGIN TRAN;
    INSERT dbo.Kpi_WeightHist (GroupCode, KpiCode, OldWeight, NewWeight, OldTarget, NewTarget, ChangedBy)
    SELECT @GroupCode, t.KpiCode, g.Weight, t.Weight, g.TargetValue, t.TargetValue, @Who
    FROM @t t
    LEFT JOIN dbo.Kpi_GroupKpi g ON g.GroupCode = @GroupCode AND g.KpiCode = t.KpiCode
    WHERE ISNULL(g.Weight, -1) <> t.Weight OR ISNULL(g.TargetValue, -1) <> ISNULL(t.TargetValue, -1) OR g.KpiCode IS NULL;
    DELETE dbo.Kpi_GroupKpi WHERE GroupCode = @GroupCode AND KpiCode NOT IN (SELECT KpiCode FROM @t);
    MERGE dbo.Kpi_GroupKpi AS g
    USING @t AS t ON g.GroupCode = @GroupCode AND g.KpiCode = t.KpiCode
    WHEN MATCHED THEN UPDATE SET Weight = t.Weight, TargetValue = t.TargetValue
    WHEN NOT MATCHED THEN INSERT (GroupCode, KpiCode, Weight, TargetValue) VALUES (@GroupCode, t.KpiCode, t.Weight, t.TargetValue);
    COMMIT;
END;
GO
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
