/* ข้อมูลตัวอย่างประวัติอบรม (Traning) และประวัติการศึกษา (tbEducation) ของพนักงานในโปรแกรมเดิม สำหรับฐาน TestKit เท่านั้น
   ใช้แสดงเป็นหลักฐานคุณสมบัติของวิทยากรภายใน (Tr_Trainer.TechId)  รันหลัง Sample_CalLAB_Data.sql  รันซ้ำได้ (ล้างแล้วใส่ใหม่) */
SET NOCOUNT ON;
IF OBJECT_ID('dbo.zz_TestKit') IS NULL THROW 50000, N'ใช้ได้เฉพาะฐาน TestKit', 1;

DELETE dbo.Traning WHERE TechId IN (N'L01', N'G01');
DELETE dbo.tbEducation WHERE TechId IN (N'L01', N'G01');

INSERT dbo.Traning (TechId, DateTran, Course, Instructor, Institution, Description, TranHours, CreditHours, Cost, Remark, PathDocument)
VALUES
 (N'L01', N'15/03/2568', N'ISO/IEC 17025:2017 Requirements', N'อ.สมชาย', N'สมอ.', N'ข้อกำหนดห้องปฏิบัติการ', 12, 12, 4500, N'', N''),
 (N'L01', N'20/08/2025', N'Measurement Uncertainty', N'Dr. Lee', N'NIMT', N'การประเมินค่าความไม่แน่นอน', 16, 16, 8000, N'', N''),
 (N'L01', N'2026-02-10', N'Electrical Calibration Workshop', N'อ.วิทยา', N'NIMT', N'', 8, 0, 3000, N'', N''),
 (N'G01', N'05/06/2569', N'Repair of Digital Multimeters', N'ภายใน', N'บริษัท', N'', 6, 0, 0, N'', N'');

INSERT dbo.tbEducation (TechId, ItemEducation, Course, Department, Institution, Grade, YearEnd)
VALUES
 (N'L01', 1, N'วิศวกรรมศาสตรบัณฑิต', N'วิศวกรรมไฟฟ้า', N'มหาวิทยาลัยเกษตรศาสตร์', N'3.20', N'2560'),
 (N'L01', 2, N'วิศวกรรมศาสตรมหาบัณฑิต', N'มาตรวิทยา', N'จุฬาลงกรณ์มหาวิทยาลัย', N'3.60', N'2565'),
 (N'G01', 1, N'ปวส.', N'อิเล็กทรอนิกส์', N'วิทยาลัยเทคนิคกรุงเทพ', N'3.00', N'2558');
