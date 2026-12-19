/* ขั้น 44 · เวลาเข้า / ออกแต่ละแผนกของเครื่องลูกค้า จาก tblTracking ของ CalLAB (อ่านอย่างเดียว) · รันซ้ำได้
   tblTracking 1 แถวต่อ Instrument.OrderNo : แผนก Rec Job Lab CS TM QA INV มี _By _Date (เข้า) _Finish (ออก) _Note
   ชื่อแผนกตามคอลัมน์ : Rec รับเครื่อง · Job เปิดงาน · Lab สอบเทียบ · CS บริการลูกค้า · TM ตรวจทางเทคนิค (Technical Manager)
                      · QA ตรวจคุณภาพ · INV ออกใบแจ้งหนี้
   ยังไม่ใช้ : StepP (INT NOT NULL น่าจะเป็นขั้นปัจจุบัน) และ StepP01..12 (DATETIME น่าจะเป็นเวลาของแต่ละขั้น) ยังไม่ยืนยันกับผู้ใช้โปรแกรมเดิม
   · ชื่อ TM ต้องยืนยันกับแล็บเช่นกัน · ช่อง _By / _Note เป็น NOT NULL ค่าว่างจึงถือเป็นไม่มี
   ฐานทดสอบไม่มีข้อมูลในตารางนี้ : หน้าสถานะจะแสดงเมื่อมีข้อมูลจริง */
SET NOCOUNT ON;
GO

CREATE OR ALTER VIEW dbo.v_CL_DeptTrack
AS
SELECT OrderNo = LTRIM(RTRIM(t.OrderNo)), d.Seq, d.Dept, d.DeptName,
       InAt = d.InAt, OutAt = d.OutAt,
       Hours = CASE WHEN d.InAt IS NOT NULL AND d.OutAt >= d.InAt
                    THEN CAST(DATEDIFF(MINUTE, d.InAt, d.OutAt) / 60.0 AS DECIMAL(9,1)) END,
       ByName = NULLIF(LTRIM(RTRIM(d.ByName)), N''), Note = NULLIF(LTRIM(RTRIM(d.Note)), N'')
FROM dbo.tblTracking t
CROSS APPLY (VALUES
    (1, 'REC', N'รับเครื่อง',        t.Rec_Date, t.Rec_Finish, t.Rec_By, t.Rec_Note),
    (2, 'JOB', N'เปิดงาน',          t.Job_Date, t.Job_Finish, t.Job_By, t.Job_Note),
    (3, 'LAB', N'สอบเทียบ',         t.Lab_Date, t.Lab_Finish, t.Lab_By, t.Lab_Note),
    (4, 'CS',  N'บริการลูกค้า',      t.CS_Date,  t.CS_Finish,  t.CS_By,  t.CS_Note),
    (5, 'TM',  N'ตรวจทางเทคนิค',     t.TM_Date,  t.TM_Finish,  t.TM_By,  t.TM_Note),
    (6, 'QA',  N'ตรวจคุณภาพ',        t.QA_Date,  t.QA_Finish,  t.QA_By,  t.QA_Note),
    (7, 'INV', N'ออกใบแจ้งหนี้',      t.INV_Date, t.INV_Finish, t.INV_By, t.INV_Note)
) d (Seq, Dept, DeptName, InAt, OutAt, ByName, Note)
WHERE NULLIF(LTRIM(RTRIM(t.OrderNo)), N'') IS NOT NULL
  AND (d.InAt IS NOT NULL OR d.OutAt IS NOT NULL);
GO

/* ต่อเข้ารอบของเครื่องในหน้าสถานะ (CalID + เลขรับ) ผ่าน Instrument.OrderNo */
CREATE OR ALTER VIEW dbo.v_St_DeptTrack
AS
SELECT i.CalID, i.ReceiveNo, i.CustomerID, i.SaleName, d.OrderNo, d.Seq, d.Dept, d.DeptName, d.InAt, d.OutAt, d.Hours, d.ByName, d.Note
FROM dbo.v_CL_DeptTrack d
JOIN dbo.v_CL_Instrument i ON LTRIM(RTRIM(i.OrderNo)) = d.OrderNo;
GO
