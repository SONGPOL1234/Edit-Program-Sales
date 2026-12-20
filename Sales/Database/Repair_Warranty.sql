/* =====================================================================
   Repair_Warranty.sql : ติดตามประกันงานซ่อม (ประกันซ่อมซ้ำหมดอายุ / ใกล้หมด + เตือน)
   ลำดับติดตั้ง 59 (ต้องมี Repair_Workflow + Repair_Counter + Repair_Edit)
   ระยะประกันนับจากวันส่งคืนเครื่อง (Qt_RepairStage.BackDate) + Qt_RepairSetting.WarrantyDays
   WarrantyState : ACTIVE ยังมีประกัน · EXPIRING ใกล้หมด (เหลือ <= 30 วัน) · EXPIRED หมดแล้ว
   รันซ้ำได้
   ===================================================================== */
SET NOCOUNT ON;
GO

/* งานซ่อมทุกใบที่ส่งคืนแล้ว : วันหมดประกัน วันที่เหลือ สถานะประกัน
   ใช้เป็นแหล่งเดียวของหน้า "ประกันงานซ่อม" และการแจ้งเตือนก่อนหมดประกัน */
CREATE OR ALTER VIEW dbo.v_Qt_RepairWarranty
AS
SELECT q.QNNo, q.CustomerID, q.CustomerName, q.ControlBy, q.ReferSaleName, q.QuoPrice,
       g.Model, g.SerialNo, g.CalID, g.BackDate, g.WarrantyMode, g.WarrantyReason,
       WarrantyDays = st.WarrantyDays,
       WarrantyEnd = DATEADD(DAY, st.WarrantyDays, g.BackDate),
       DaysLeft    = DATEDIFF(DAY, CAST(GETDATE() AS DATE), DATEADD(DAY, st.WarrantyDays, g.BackDate)),
       WarrantyState = CASE
           WHEN DATEDIFF(DAY, CAST(GETDATE() AS DATE), DATEADD(DAY, st.WarrantyDays, g.BackDate)) < 0 THEN N'EXPIRED'
           WHEN DATEDIFF(DAY, CAST(GETDATE() AS DATE), DATEADD(DAY, st.WarrantyDays, g.BackDate)) <= 30 THEN N'EXPIRING'
           ELSE N'ACTIVE' END
FROM dbo.Qt_Quotation q
JOIN dbo.Qt_RepairStage g ON g.QNNo = q.QNNo
CROSS JOIN dbo.Qt_RepairSetting st
WHERE q.QuotationType = N'Repair' AND g.BackDate IS NOT NULL;
GO