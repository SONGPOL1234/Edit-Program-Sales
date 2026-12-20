/* =====================================================================
   58) รายงานความพร้อมย้ายข้อมูลจาก CalLAB (ปิด gap การ migrate)
   อ่านอย่างเดียว : ตรวจคุณภาพข้อมูลหลัง sync ที่ยังไม่ครบ mapping / field
   ใช้ร่วมกับ v_Ac_DocReadiness (ข้อ 46) เป็นรายงาน gap ก่อนเลิกใช้โปรแกรมเดิม
   แสดงผ่านหน้า ผู้บริหาร > ความพร้อมย้าย CalLAB (/ops/calreadiness.html)
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ชุดตรวจคุณภาพข้อมูล CalLAB sync (ชุดเดียวกับ tools/calquality-check.js)
   แถวละ 1 ตัวตรวจ n = จำนวนที่ยังไม่ผ่าน  n = 0 หมายถึงพร้อม */
CREATE OR ALTER VIEW dbo.v_CL_DataQuality
AS
SELECT x.Seq, x.Area, x.Title, x.N, Ready = CASE WHEN x.N = 0 THEN 1 ELSE 0 END
FROM (
    SELECT Seq = 1, Area = N'ใบเสนอราคา', Title = N'ใบเสนอราคาไม่ระบุลูกค้า',
           N = (SELECT COUNT(*) FROM dbo.Qt_Quotation
                WHERE QStatus NOT IN ('DRAFT','CANCELLED')
                  AND (NULLIF(LTRIM(RTRIM(CustomerID)),N'') IS NULL
                    OR NULLIF(LTRIM(RTRIM(CustomerName)),N'') IS NULL
                    OR CustomerName = N'(ไม่ระบุ)'))
    UNION ALL
    SELECT 2, N'ใบเสนอราคา', N'ใบเสนอราคาไม่ระบุ Sale (ControlBy)',
           (SELECT COUNT(*) FROM dbo.Qt_Quotation
            WHERE QStatus IN ('WAIT_PO','PO_RECEIVED','JOB_RECEIVED','INVOICED')
              AND NULLIF(LTRIM(RTRIM(ControlBy)),N'') IS NULL)
    UNION ALL
    SELECT 3, N'ใบเสนอราคา', N'ใบเสนอราคา Subject ไม่อยู่ในกลุ่มนับยอดขาย',
           (SELECT COUNT(*) FROM dbo.Qt_Quotation q
            WHERE q.QStatus NOT IN ('DRAFT','CANCELLED')
              AND NOT EXISTS (SELECT 1 FROM dbo.CL_SalesSubject s WHERE s.Subject = q.Subject))
    UNION ALL
    SELECT 4, N'ใบเสนอราคา', N'รายการใบเสนอราคาไม่มีคำอธิบายหรือราคา',
           (SELECT COUNT(*) FROM dbo.Qt_QuotationItem
            WHERE NULLIF(LTRIM(RTRIM(Description)),N'') IS NULL OR UnitPrice IS NULL OR UnitPrice <= 0)
    UNION ALL
    SELECT 5, N'งานสอบเทียบ', N'งานสอบเทียบ (St_ItemTrack) ไม่มี CalID',
           (SELECT COUNT(*) FROM dbo.St_ItemTrack
            WHERE NULLIF(LTRIM(RTRIM(CalID)),N'') IS NULL)
) x;
GO