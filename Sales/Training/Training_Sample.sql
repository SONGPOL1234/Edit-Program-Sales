/* ข้อมูลจำลองหน้าอบรม : ลบแล้วใส่ใหม่ได้ทั้งชุด
   หลักสูตร TR-101..TR-305, วิทยากร 3 คน, รุ่น TR23/TR25/TR26
   ลูกค้าใช้รหัสที่มีอยู่จริง แต่เลือกบริษัทที่ไม่ได้ติดกลุ่มเป้าหมาย A เพื่อไม่ให้ตัวอย่างไปกลบรายการจริง */
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRAN;

DECLARE @codes TABLE (code VARCHAR(20) PRIMARY KEY);
INSERT @codes VALUES ('TR-101'),('TR-201'),('TR-301'),('TR-302'),('TR-303'),('TR-304'),('TR-305');
DECLARE @names TABLE (name NVARCHAR(150) PRIMARY KEY);
INSERT @names VALUES (N'สมชาย มาตรา'),(N'ดร.วิไล ศรีสุข'),(N'นภา วงศ์ดี');

DELETE e FROM dbo.Tr_Evaluation e
  JOIN dbo.Tr_Attendee a ON a.AttendeeId = e.AttendeeId
  JOIN dbo.Tr_Registration g ON g.RegId = a.RegId
  JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
  JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
 WHERE co.CourseCode IN (SELECT code FROM @codes);
DELETE a FROM dbo.Tr_Attendee a
  JOIN dbo.Tr_Registration g ON g.RegId = a.RegId
  JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
  JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
 WHERE co.CourseCode IN (SELECT code FROM @codes);
DELETE g FROM dbo.Tr_Registration g
  JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
  JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
 WHERE co.CourseCode IN (SELECT code FROM @codes);
DELETE c FROM dbo.Tr_Class c JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId WHERE co.CourseCode IN (SELECT code FROM @codes);
DELETE f FROM dbo.Tr_LeadFollow f JOIN dbo.Tr_Course co ON co.CourseId = f.CourseId WHERE co.CourseCode IN (SELECT code FROM @codes);
UPDATE dbo.Tr_Course SET NextCourseId = NULL WHERE CourseCode IN (SELECT code FROM @codes);
UPDATE c SET NextCourseId = NULL FROM dbo.Tr_Course c JOIN dbo.Tr_Course x ON x.CourseId = c.NextCourseId WHERE x.CourseCode IN (SELECT code FROM @codes);
DELETE tc FROM dbo.Tr_TrainerCourse tc JOIN dbo.Tr_Course co ON co.CourseId = tc.CourseId WHERE co.CourseCode IN (SELECT code FROM @codes);
DELETE dbo.Tr_Course WHERE CourseCode IN (SELECT code FROM @codes);
DELETE q FROM dbo.Tr_TrainerQualification q JOIN dbo.Tr_Trainer t ON t.TrainerId = q.TrainerId WHERE t.TrainerName IN (SELECT name FROM @names);
DELETE tc FROM dbo.Tr_TrainerCourse tc JOIN dbo.Tr_Trainer t ON t.TrainerId = tc.TrainerId WHERE t.TrainerName IN (SELECT name FROM @names);
DELETE dbo.Tr_Trainer WHERE TrainerName IN (SELECT name FROM @names);

INSERT dbo.Tr_Course (CourseCode, CourseName, InstCategory, Hours, PublicPrice, InhousePrice, DefaultSeats, CertValidYears) VALUES
  ('TR-101', N'การสอบเทียบเบื้องต้นและระบบคุณภาพ', 5, 6, 3500, 45000, 25, 3),
  ('TR-201', N'ความไม่แน่นอนของการวัด', 5, 12, 6900, 78000, 20, 3),
  ('TR-301', N'การสอบเทียบเครื่องมือวัดมิติ', 0, 6, 4200, 52000, 20, 3),
  ('TR-302', N'การสอบเทียบเครื่องมือวัดความดัน', 1, 6, 4500, 55000, 16, 3),
  ('TR-303', N'การสอบเทียบเครื่องมือวัดอุณหภูมิ', 2, 6, 4500, 55000, 16, 3),
  ('TR-304', N'การสอบเทียบเครื่องชั่งและตุ้มน้ำหนัก', 3, 6, 4200, 50000, 16, 3),
  ('TR-305', N'การสอบเทียบเครื่องมือวัดไฟฟ้า', 4, 12, 7500, 85000, 16, 3);
UPDATE c SET NextCourseId = n.CourseId FROM dbo.Tr_Course c JOIN dbo.Tr_Course n ON n.CourseCode = 'TR-201' WHERE c.CourseCode = 'TR-101';

INSERT dbo.Tr_Trainer (TrainerName, Expertise, IsExternal, FeePerDay, Active, TrainerType, Phone, Email) VALUES
  (N'สมชาย มาตรา', N'ระบบคุณภาพ, ความไม่แน่นอน', 0, NULL, 1, 'I', '0811110001', 'somchai.sample@example.com'),
  (N'ดร.วิไล ศรีสุข', N'ความดัน, อุณหภูมิ', 1, 8500, 1, 'E', '0892220002', 'wilai.sample@example.com'),
  (N'นภา วงศ์ดี', N'มิติ, มวล', 0, NULL, 1, 'I', '0863330003', 'napa.sample@example.com');

DECLARE @t1 INT = (SELECT TrainerId FROM dbo.Tr_Trainer WHERE TrainerName = N'สมชาย มาตรา');
DECLARE @t2 INT = (SELECT TrainerId FROM dbo.Tr_Trainer WHERE TrainerName = N'ดร.วิไล ศรีสุข');
DECLARE @t3 INT = (SELECT TrainerId FROM dbo.Tr_Trainer WHERE TrainerName = N'นภา วงศ์ดี');
DECLARE @c101 INT = (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode = 'TR-101');
DECLARE @c201 INT = (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode = 'TR-201');
DECLARE @c301 INT = (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode = 'TR-301');
DECLARE @c302 INT = (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode = 'TR-302');
DECLARE @c303 INT = (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode = 'TR-303');
DECLARE @c304 INT = (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode = 'TR-304');
DECLARE @today DATE = CAST(GETDATE() AS DATE);

INSERT dbo.Tr_TrainerCourse (TrainerId, CourseId, ApprovedBy, ApprovedAt) VALUES
  (@t1, @c101, N'ข้อมูลจำลอง', @today), (@t1, @c201, N'ข้อมูลจำลอง', @today),
  (@t2, @c303, N'ข้อมูลจำลอง', @today),
  (@t3, @c301, N'ข้อมูลจำลอง', @today), (@t3, @c304, N'ข้อมูลจำลอง', @today);
INSERT dbo.Tr_TrainerQualification (TrainerId, QualName, EvidenceNo, ExpireDate) VALUES
  (@t1, N'ผู้ประเมิน ISO/IEC 17025', 'ISO-17025-01', DATEADD(DAY, 400, @today)),
  (@t2, N'ใบรับรองสอบเทียบความดัน', 'PRES-2019', '2024-06-01'),
  (@t3, N'ใบรับรองเครื่องมือวัดมิติ', 'DIM-2026', DATEADD(DAY, 60, @today));

/* รุ่นที่จบแล้ว : ใบประกาศใกล้หมด, หมดแล้ว, ปีก่อน, ปีนี้ที่รับเงินแล้ว, ปีนี้ที่ยังค้าง */
INSERT dbo.Tr_Class (ClassNo, CourseId, ClassType, StartDate, Days, Venue, TrainerId, Seats, Price, Status, CreatedBy,
  CostTrainer, CostVenue, CostFoodPPD, CostDocPP, CostOther) VALUES
  ('TR23-001', @c101, 'P', DATEADD(YEAR, -3, DATEADD(DAY, 50, @today)), 1, N'ห้องอบรม อาคาร A', @t1, 25, 3500, 'OPEN', N'ข้อมูลจำลอง', 5000, 3000, 180, 40, 0),
  ('TR23-002', @c101, 'P', DATEADD(YEAR, -3, DATEADD(DAY, -45, @today)), 1, N'ห้องอบรม อาคาร A', @t1, 25, 3500, 'OPEN', N'ข้อมูลจำลอง', 5000, 3000, 180, 40, 0),
  ('TR25-001', @c101, 'P', DATEADD(YEAR, -1, DATEADD(DAY, -5, @today)), 1, N'ห้องอบรม อาคาร A', @t1, 25, 3500, 'OPEN', N'ข้อมูลจำลอง', 5000, 3000, 180, 40, 0),
  ('TR26-001', @c101, 'P', DATEADD(DAY, -25, @today), 1, N'ห้องอบรม อาคาร A', @t1, 25, 3500, 'OPEN', N'ข้อมูลจำลอง', 6000, 3500, 200, 50, 0),
  ('TR26-002', @c201, 'P', DATEADD(DAY, -8, @today), 2, N'ห้องอบรม อาคาร A', @t1, 20, 6900, 'OPEN', N'ข้อมูลจำลอง', 12000, 4000, 200, 80, 0);
/* รุ่นที่ยังไม่ถึง : ที่นั่งบาง, วิทยากรไม่ผ่านเกณฑ์, ตารางชน, จองล่วงหน้า */
INSERT dbo.Tr_Class (ClassNo, CourseId, ClassType, StartDate, Days, Venue, TrainerId, Seats, Price, CustomerId, Status, CreatedBy,
  CostTrainer, CostVenue, CostFoodPPD, CostDocPP, CostOther) VALUES
  ('TR26-003', @c101, 'P', DATEADD(DAY, 14, @today), 1, N'ห้องอบรม อาคาร A', @t1, 25, 3500, NULL, 'OPEN', N'ข้อมูลจำลอง', 6000, 4000, 200, 50, 0),
  ('TR26-004', @c302, 'I', DATEADD(DAY, 12, @today), 1, N'ห้องประชุมโรงงานลูกค้า', @t2, 16, 55000, 'C00004', 'OPEN', N'ข้อมูลจำลอง', 8500, 0, 150, 40, 500),
  ('TR26-005', @c301, 'P', DATEADD(DAY, 30, @today), 2, N'ห้องอบรม อาคาร B', @t3, 20, 4200, NULL, 'OPEN', N'ข้อมูลจำลอง', 0, 3000, 180, 40, 0),
  ('TR26-006', @c304, 'P', DATEADD(DAY, 31, @today), 1, N'ห้องอบรม อาคาร B', @t3, 16, 4200, NULL, 'OPEN', N'ข้อมูลจำลอง', 0, 3000, 180, 40, 0),
  ('TR26-007', @c201, 'P', DATEADD(DAY, 50, @today), 2, N'ห้องอบรม อาคาร A', @t1, 20, 6900, NULL, 'OPEN', N'ข้อมูลจำลอง', 12000, 4000, 200, 80, 0);

DECLARE @regs TABLE (ClassNo VARCHAR(20), CustomerId VARCHAR(20), Source VARCHAR(5), Refer NVARCHAR(100), Amount DECIMAL(12,2), Pay VARCHAR(5), RegDate DATE, RegId INT);
INSERT dbo.Tr_Registration (ClassNo, CustomerId, RegDate, Source, ReferSaleName, Amount, PayStatus)
OUTPUT inserted.ClassNo, inserted.CustomerId, inserted.Source, inserted.ReferSaleName, inserted.Amount, inserted.PayStatus, inserted.RegDate, inserted.RegId INTO @regs
VALUES
  ('TR23-001', 'C00001', DATEADD(YEAR, -3, DATEADD(DAY, 40, @today)), 'TEAM', NULL, 10500, ''),
  ('TR23-002', 'C00002', DATEADD(YEAR, -3, DATEADD(DAY, -55, @today)), 'TEAM', NULL, 7000, 'PAID'),
  ('TR25-001', 'C00008', DATEADD(YEAR, -1, DATEADD(DAY, -20, @today)), 'SALE', N'Sale ตัวอย่าง', 10500, 'PAID'),
  ('TR26-001', 'C00005', DATEADD(DAY, -40, @today), 'TEAM', NULL, 10500, 'PAID'),
  ('TR26-002', 'C00006', DATEADD(DAY, -20, @today), 'WEB', NULL, 13800, ''),
  ('TR26-003', 'C00008', DATEADD(DAY, -2, @today), 'WEB', NULL, 7000, ''),
  ('TR26-004', 'C00004', DATEADD(DAY, -3, @today), 'SALE', N'Sale ตัวอย่าง', 55000, 'INV'),
  ('TR26-005', 'C00001', @today, 'TEAM', NULL, 8400, ''),
  ('TR26-006', 'C00002', @today, 'TEAM', NULL, 4200, ''),
  ('TR26-007', 'C00005', @today, 'SALE', N'Sale ตัวอย่าง', 27600, '');

INSERT dbo.Tr_Attendee (RegId, FullName, Position, Attended, Score)
SELECT r.RegId, v.FullName, v.Position, v.Attended, v.Score
FROM (VALUES
  ('TR23-001', N'กิตติ ใจดี', N'วิศวกรซ่อมบำรุง', CAST(1 AS BIT), CAST(82 AS DECIMAL(5,1))),
  ('TR23-001', N'มานี ตั้งตรง', N'หัวหน้า QC', 1, 91),
  ('TR23-001', N'ปิติ ขยัน', N'ช่างเทคนิค', 1, 48),
  ('TR23-002', N'สุชาติ ทองดี', N'หัวหน้าห้องปฏิบัติการ', 1, 78),
  ('TR23-002', N'วิภา แสงทอง', N'เจ้าหน้าที่สอบเทียบ', 1, 86),
  ('TR25-001', N'อนุชา มีสุข', N'ผู้จัดการโรงงาน', 1, 80),
  ('TR25-001', N'ศิริพร ดีงาม', N'เจ้าหน้าที่คุณภาพ', 1, 74),
  ('TR25-001', N'วรา ทนง', N'ช่างวัด', 1, 66),
  ('TR26-001', N'อรุณ สายชล', N'ผู้จัดการคุณภาพ', 1, 88),
  ('TR26-001', N'จิรา นาคินทร์', N'วิศวกร', 1, 76),
  ('TR26-001', N'ชัย วัฒนา', N'ช่างเทคนิค', 1, 70),
  ('TR26-002', N'นฤมล พงษ์ดี', N'เจ้าหน้าที่คุณภาพ', 1, 84),
  ('TR26-002', N'ธนา ศิริ', N'ช่างวัด', 0, NULL),
  ('TR26-003', N'ภาคิน รุ่งเรือง', N'วิศวกร', NULL, NULL),
  ('TR26-003', N'พิมพ์ ลภัส', N'เจ้าหน้าที่', NULL, NULL),
  ('TR26-004', N'หทัย โรงงาน', N'หัวหน้าซ่อมบำรุง', NULL, NULL),
  ('TR26-004', N'เก่งกาจ ช่างดี', N'ช่างวัด', NULL, NULL),
  ('TR26-004', N'เดือนเพ็ญ ตั้งใจ', N'QC', NULL, NULL),
  ('TR26-005', N'มานะ มิติ', N'ช่างวัด', NULL, NULL),
  ('TR26-005', N'วิทย์ เส้นตรง', N'วิศวกร', NULL, NULL),
  ('TR26-006', N'ตุ้ม น้ำหนัก', N'เจ้าหน้าที่สอบเทียบ', NULL, NULL),
  ('TR26-007', N'อรุณ สายชล', N'ผู้จัดการคุณภาพ', NULL, NULL),
  ('TR26-007', N'จิรา นาคินทร์', N'วิศวกร', NULL, NULL),
  ('TR26-007', N'ชัย วัฒนา', N'ช่างเทคนิค', NULL, NULL),
  ('TR26-007', N'ใหม่ ต่อยอด', N'หัวหน้า QC', NULL, NULL)
) v(ClassNo, FullName, Position, Attended, Score)
JOIN @regs r ON r.ClassNo = v.ClassNo;

EXEC dbo.sp_Tr_IssueCertificates 'TR23-001';
EXEC dbo.sp_Tr_IssueCertificates 'TR23-002';
EXEC dbo.sp_Tr_IssueCertificates 'TR25-001';
EXEC dbo.sp_Tr_IssueCertificates 'TR26-001';
EXEC dbo.sp_Tr_IssueCertificates 'TR26-002';

/* ใบที่จบปีนี้ของ C00006 ยังไม่ได้รับเงิน, รุ่น in-house วางบิลแล้ว */
UPDATE g SET PayStatus = '' FROM dbo.Tr_Registration g WHERE g.ClassNo = 'TR26-002';
UPDATE g SET PayStatus = 'INV' FROM dbo.Tr_Registration g WHERE g.ClassNo = 'TR26-004';

INSERT dbo.Tr_Evaluation (AttendeeId, ScoreContent, ScoreTrainer, ScoreVenue, Interest, Comment)
SELECT a.AttendeeId, v.Content, v.Trainer, v.Venue, v.Interest, v.Comment
FROM (VALUES
  (N'อรุณ สายชล', 5, 5, 4, 'IH', N'อยากจัด In-house ให้ทีมซ่อม'),
  (N'จิรา นาคินทร์', 4, 4, 4, 'CAL', N'สนใจส่งเครื่องวัดไฟฟ้ามาสอบเทียบเพิ่ม'),
  (N'ชัย วัฒนา', 4, 5, 3, '', N'เนื้อหาเข้าใจง่าย'),
  (N'นฤมล พงษ์ดี', 5, 4, 4, 'IH', N'ขอหลักสูตรความไม่แน่นอนแบบในโรงงาน')
) v(FullName, Content, Trainer, Venue, Interest, Comment)
JOIN dbo.Tr_Attendee a ON a.FullName = v.FullName
JOIN dbo.Tr_Registration g ON g.RegId = a.RegId AND g.ClassNo IN ('TR26-001', 'TR26-002');

COMMIT;
SELECT Courses = (SELECT COUNT(*) FROM dbo.Tr_Course WHERE CourseCode LIKE 'TR-[0-9]%'),
       Trainers = (SELECT COUNT(*) FROM dbo.Tr_Trainer WHERE TrainerName IN (N'สมชาย มาตรา', N'ดร.วิไล ศรีสุข', N'นภา วงศ์ดี')),
       Classes = (SELECT COUNT(*) FROM dbo.Tr_Class WHERE ClassNo LIKE 'TR2[0-9]-%'),
       Certs = (SELECT COUNT(*) FROM dbo.Tr_Attendee WHERE CertNo IS NOT NULL);
