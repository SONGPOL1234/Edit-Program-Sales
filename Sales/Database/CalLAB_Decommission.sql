/* =====================================================================
   60) รายงานปิดระบบ CalLAB (decommission) + เช็กลิสต์หยุด sync
   อ่านอย่างเดียว : ประเมินความพร้อมหยุดงาน sync และเลิกใช้โปรแกรมเดิม
   ใช้ร่วมกับ CalLAB_Readiness.sql (v_CL_DataQuality) และ Account_Readiness.sql (v_Ac_DocReadiness)
   แสดงผ่านหน้า ผู้บริหาร > ปิดระบบ CalLAB (/ops/decommission.html)

   หลัก : ไม่กลับไปใช้งานโปรแกรมเดิมได้สนิท ก็ต่อเมื่อ
     1) ไม่มีช่องว่างคุณภาพข้อมูลหลัง sync     (v_CL_DataQuality ผ่านหมด)
     2) ไม่มีเอกสารที่โปรแกรมเดิมยังออกเลขชน/ค้าง   (v_Ac_DocSeries + v_Ac_DocReadiness)
     3) งาน sync ทุกคืนหยุดแล้ว และไม่มีข้อมูล CalLAB เขียนเข้าใน 7 วันล่าสุด
   วิวนี้คำนวณ 3 ข้อเป็น "gates" หน้า/API ตัดสิน verdict จาก gate เหล่านี้
   รันซ้ำได้
   ===================================================================== */
SET NOCOUNT ON;
GO

CREATE OR ALTER VIEW dbo.v_CL_Decommission
AS
SELECT x.Code, x.Area, x.Title, x.N, x.Detail
FROM (
    /* 1) ช่องว่างคุณภาพข้อมูลหลัง sync : ยังไม่ผ่านกี่ชุด */
    SELECT Code = N'QUALITY_GAP', Area = N'ข้อมูล', Title = N'ชุดตรวจคุณภาพข้อมูลยังไม่ผ่าน',
           N = (SELECT COUNT(*) FROM dbo.v_CL_DataQuality WHERE Ready = 0),
           Detail = N'ต้องเป็น 0 — ย้ายข้อมูลครบ ไม่มี mapping/field ว่าง (หน้า ความพร้อมย้าย CalLAB)'
    UNION ALL
    /* 2) เอกสารที่ระบบนี้ออกแล้ว แต่โปรแกรมเดิมยังออกเลขหลังวันเริ่ม -> เลขจะชน */
    SELECT N'DOC_CLASH', N'บัญชี', N'เอกสารที่ระบบนี้ออกแล้วแต่โปรแกรมเดิมยังออกเลข',
           (SELECT COUNT(*) FROM dbo.v_Ac_DocSeries WHERE Issuer = N'SALES' AND ISNULL(LegacyAfter, 0) > 0),
           N'ต้องเป็น 0 — ต้องให้โปรแกรมเดิมหยุดออกชนิดนั้นก่อน (เลขจะซ้ำกัน)'
    UNION ALL
    /* 3) ชนิดเอกสารที่ยังออกในโปรแกรมเดิม (30 วันล่าสุด) -> ยังปิดหน้าจอเดิมไม่ได้ */
    SELECT N'DOC_LEGACY', N'บัญชี', N'ชนิดเอกสารที่โปรแกรมเดิมยังออกอยู่ (ใน 30 วัน)',
           (SELECT COUNT(*) FROM dbo.v_Ac_DocSeries s
             LEFT JOIN dbo.v_Ac_DocReadiness r ON r.Kind = s.Kind
             WHERE s.Issuer <> N'SALES' AND ISNULL(r.Legacy30, 0) > 0),
           N'ต้องเป็น 0 — ย้ายผู้ออกมาที่ระบบนี้จนครบ (หน้า การเงิน > ผู้ออกเอกสาร)'
    UNION ALL
    /* 4) งาน sync ทุกคืนยังทำงานอยู่หรือไม่ : ใบเสนอราคาที่ CalLAB เขียน/แตะใน 7 วัน */
    SELECT N'SYNC_RECENT', N'ซิงก์', N'ใบเสนอราคาที่ CalLAB เขียนเข้าใน 7 วันล่าสุด',
           (SELECT COUNT(*) FROM dbo.Qt_Quotation
             WHERE UpdatedBy = N'CalLAB' AND UpdatedAt >= DATEADD(DAY, -7, SYSDATETIME())),
           N'ต้องเป็น 0 — หยุดงาน "Sales - Nightly Sync" (SQL Agent / Task Scheduler) แล้ว'
    UNION ALL
    /* 5) วันที่ CalLAB เขียนข้อมูลล่าสุด (หลักฐานว่า sync หยุดนิ่งจริง) */
    SELECT N'SYNC_LAST', N'ซิงก์', N'วันที่ CalLAB เขียนข้อมูลล่าสุด',
           DATEDIFF(DAY, (SELECT MAX(UpdatedAt) FROM dbo.Qt_Quotation WHERE UpdatedBy = N'CalLAB'), CAST(SYSDATETIME() AS DATE)),
           N'เขียนล่าสุด '
             + ISNULL(CONVERT(NVARCHAR(30), (SELECT MAX(UpdatedAt) FROM dbo.Qt_Quotation WHERE UpdatedBy = N'CalLAB'), 23), N'—')
             + N' · ใช้ยืนยันว่าหลังหยุด sync แล้วไม่มีข้อมูลเดิมไหลเข้ามาอีก'
) x;
GO