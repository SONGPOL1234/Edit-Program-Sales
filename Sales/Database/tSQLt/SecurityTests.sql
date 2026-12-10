/* =====================================================================
   tSQLt unit tests สำหรับ stored procedure หลักด้านความปลอดภัย (auth)
   ครอบคลุม 3 proc ที่กระทบความปลอดภัยสูงสุด :
     - sp_Sys_LoginAttempt  : นับความล้มเหลว + ล็อกบัญชี (ผิด 5 ครั้ง = ล็อก 15 นาที)
     - sp_Sys_SaveUser      : ตรวจ input + สร้างผู้ใช้/บทบาท
     - sp_Sys_SetPassword   : เปลี่ยนรหัส + ยกเลิก session อื่น

   ก่อนรัน (ครั้งเดียว) :
     1) ติดตั้ง tSQLt ลงฐานทดสอบ (ฐานที่สร้างจาก TestKit มี dbo.zz_TestKit) ทับด้วย tSQLt.class.sql
     2) เปิดไฟล์นี้ใน SSMS แล้วรันทั้งไฟล์ (NewTestClass จะสร้าง schema ใหม่ทุกครั้ง)
   รันเทสต์ :
       EXEC tSQLt.Run 'SecurityTests';        -- เฉพาะคลาสนี้
       EXEC tSQLt.RunAll;                     -- ทุกคลาส
   ตัวอย่างการเพิ่ม proc อื่น : ดู https://tsqlt.org  (FakeTable, ExpectException, AssertEquals)

   หมายเหตุ :
   - เทสต์รันใน transaction ของ tSQLt เอง จึงไม่ทิ้งข้อมูลค้าง (ไม่ต้องลบเอง)
   - ใช้ชื่อผู้ใช้ขึ้นต้น zz_t_ ... เพื่อไม่ชนข้อมูลจริง
   ===================================================================== */
SET NOCOUNT ON;
GO
IF OBJECT_ID('tSQLt.NewTestClass') IS NULL
BEGIN
    RAISERROR(N'tSQLt ยังไม่ติดตั้งในฐานนี้ ให้ติดตั้ง tSQLt.class.sql ลงฐานทดสอบก่อน แล้วรันไฟล์นี้อีกครั้ง', 16, 1);
END
ELSE
BEGIN
    EXEC tSQLt.NewTestClass 'SecurityTests';
END;
GO

/* ---------- 1) เข้าระบบผิด 5 ครั้งติด = ล็อก 15 นาที ---------- */
CREATE OR ALTER PROCEDURE SecurityTests.[test login attempt locks after 5 failures]
AS
BEGIN
    INSERT dbo.Sys_User (LoginName, DisplayName, PasswordHash, FailedCount)
    VALUES ('zz_t_lockout', 'zz_t_lockout', 'not-a-real-hash', 0);

    EXEC dbo.sp_Sys_LoginAttempt @LoginName = 'zz_t_lockout', @Ok = 0, @Reason = 'BAD_PASSWORD';
    EXEC dbo.sp_Sys_LoginAttempt @LoginName = 'zz_t_lockout', @Ok = 0, @Reason = 'BAD_PASSWORD';
    EXEC dbo.sp_Sys_LoginAttempt @LoginName = 'zz_t_lockout', @Ok = 0, @Reason = 'BAD_PASSWORD';
    EXEC dbo.sp_Sys_LoginAttempt @LoginName = 'zz_t_lockout', @Ok = 0, @Reason = 'BAD_PASSWORD';
    EXEC dbo.sp_Sys_LoginAttempt @LoginName = 'zz_t_lockout', @Ok = 0, @Reason = 'BAD_PASSWORD';

    DECLARE @fc INT, @locked DATETIME2(0);
    SELECT @fc = FailedCount, @locked = LockedUntil FROM dbo.Sys_User WHERE LoginName = 'zz_t_lockout';

    EXEC tSQLt.AssertEquals 0, @fc, 'FailedCount ควร reset เป็น 0 หลังผิดครบ 5 ครั้ง';
    IF @locked IS NULL EXEC tSQLt.Fail 'LockedUntil ควรถูกตั้งหลังผิดครบ 5 ครั้ง';
END;
GO

/* ---------- 2) เข้าระบบสำเร็จ = ล้างตัวนับและปลดล็อก ---------- */
CREATE OR ALTER PROCEDURE SecurityTests.[test successful login resets count and unlock]
AS
BEGIN
    INSERT dbo.Sys_User (LoginName, DisplayName, PasswordHash, FailedCount, LockedUntil)
    VALUES ('zz_t_ok', 'zz_t_ok', 'not-a-real-hash', 4, DATEADD(MINUTE, 15, SYSDATETIME()));

    EXEC dbo.sp_Sys_LoginAttempt @LoginName = 'zz_t_ok', @Ok = 1, @Reason = NULL;

    DECLARE @fc INT, @locked DATETIME2(0);
    SELECT @fc = FailedCount, @locked = LockedUntil FROM dbo.Sys_User WHERE LoginName = 'zz_t_ok';

    EXEC tSQLt.AssertEquals 0, @fc, 'FailedCount ควรเป็น 0 หลังเข้าระบบสำเร็จ';
    IF @locked IS NOT NULL EXEC tSQLt.Fail 'LockedUntil ควรเป็น NULL หลังเข้าระบบสำเร็จ';
END;
GO

/* ---------- 3) สร้างผู้ใช้ใหม่โดยไม่ตั้งรหัสชั่วคราว = error 50505 ---------- */
CREATE OR ALTER PROCEDURE SecurityTests.[test save user rejects new user without password]
AS
BEGIN
    EXEC tSQLt.ExpectException @ExpectedMessage = '%ผู้ใช้ใหม่ต้องตั้งรหัสผ่านชั่วคราว%';
    EXEC dbo.sp_Sys_SaveUser
        @LoginName = 'zz_t_nopw', @DisplayName = 'zz_t_nopw', @Roles = N'["STAFF"]',
        @IsActive = 1, @PasswordHash = NULL, @ByUser = 'tester';
END;
GO

/* ---------- 4) บทบาทเป็น JSON ไม่ถูกต้อง = error 50502 ---------- */
CREATE OR ALTER PROCEDURE SecurityTests.[test save user rejects invalid role json]
AS
BEGIN
    EXEC tSQLt.ExpectException @ExpectedMessage = '%บทบาทไม่ถูกต้อง%';
    EXEC dbo.sp_Sys_SaveUser
        @LoginName = 'zz_t_badrole', @DisplayName = 'zz_t_badrole', @Roles = N'not-json',
        @IsActive = 1, @PasswordHash = 'x', @ByUser = 'tester';
END;
GO

/* ---------- 5) เลือกบทบาท SALE แต่ไม่ผูกชื่อ Sale = error 50506 ---------- */
CREATE OR ALTER PROCEDURE SecurityTests.[test save user rejects sale role without sale name]
AS
BEGIN
    EXEC tSQLt.ExpectException @ExpectedMessage = '%บทบาท Sale ต้องเลือกชื่อ Sale%';
    EXEC dbo.sp_Sys_SaveUser
        @LoginName = 'zz_t_salenone', @DisplayName = 'zz_t_salenone', @Roles = N'["SALE"]',
        @SaleName = NULL, @IsActive = 1, @PasswordHash = 'x', @ByUser = 'tester';
END;
GO

/* ---------- 6) สร้างผู้ใช้พร้อมบทบาทสำเร็จ ---------- */
CREATE OR ALTER PROCEDURE SecurityTests.[test save user creates user and role]
AS
BEGIN
    EXEC dbo.sp_Sys_SaveUser
        @LoginName = 'zz_t_new', @DisplayName = 'zz_t_new', @Roles = N'["STAFF"]',
        @IsActive = 1, @PasswordHash = 'x', @ByUser = 'tester';

    IF NOT EXISTS (SELECT 1 FROM dbo.Sys_User WHERE LoginName = 'zz_t_new' AND PasswordHash = 'x' AND IsActive = 1)
        EXEC tSQLt.Fail 'ไม่พบผู้ใช้ที่สร้างใหม่';
    IF NOT EXISTS (SELECT 1 FROM dbo.Sys_UserRole WHERE LoginName = 'zz_t_new' AND RoleCode = 'STAFF' AND IsActive = 1)
        EXEC tSQLt.Fail 'ไม่พบบทบาท STAFF ของผู้ใช้ที่สร้างใหม่';
END;
GO

/* ---------- 7) เปลี่ยนรหัสผ่าน = ยกเลิก session อื่น ยกเว้น session ที่ใช้อยู่ ---------- */
CREATE OR ALTER PROCEDURE SecurityTests.[test set password revokes other sessions and keeps current]
AS
BEGIN
    INSERT dbo.Sys_User (LoginName, DisplayName, PasswordHash, MustChange)
    VALUES ('zz_t_pw', 'zz_t_pw', 'old-hash', 1);

    DECLARE @keep CHAR(64) = REPLICATE('A', 64), @other CHAR(64) = REPLICATE('B', 64);
    INSERT dbo.Sys_Session (TokenHash, LoginName, ExpiresAt, AbsoluteAt) VALUES (@keep,  'zz_t_pw', DATEADD(HOUR, 9, SYSDATETIME()), DATEADD(DAY, 7, SYSDATETIME()));
    INSERT dbo.Sys_Session (TokenHash, LoginName, ExpiresAt, AbsoluteAt) VALUES (@other, 'zz_t_pw', DATEADD(HOUR, 9, SYSDATETIME()), DATEADD(DAY, 7, SYSDATETIME()));

    EXEC dbo.sp_Sys_SetPassword @LoginName = 'zz_t_pw', @PasswordHash = 'new-hash', @KeepToken = @keep;

    DECLARE @hash VARCHAR(200), @must BIT;
    SELECT @hash = PasswordHash, @must = MustChange FROM dbo.Sys_User WHERE LoginName = 'zz_t_pw';

    EXEC tSQLt.AssertEquals 'new-hash', @hash, 'PasswordHash ควรถูกเปลี่ยน';
    EXEC tSQLt.AssertEquals 0, @must, 'MustChange ควรเป็น 0 หลังเปลี่ยนรหัสผ่านเอง';
    IF EXISTS (SELECT 1 FROM dbo.Sys_Session WHERE TokenHash = @keep AND RevokedAt IS NOT NULL)
        EXEC tSQLt.Fail 'session ที่ใช้อยู่ไม่ควรถูกยกเลิก';
    IF EXISTS (SELECT 1 FROM dbo.Sys_Session WHERE TokenHash = @other AND RevokedAt IS NULL)
        EXEC tSQLt.Fail 'session อื่นควรถูกยกเลิก';
END;
GO

/* ---------- 8) เปลี่ยนรหัสให้ผู้ใช้ที่ไม่มี = error 50508 ---------- */
CREATE OR ALTER PROCEDURE SecurityTests.[test set password rejects unknown user]
AS
BEGIN
    EXEC tSQLt.ExpectException @ExpectedMessage = '%ไม่พบผู้ใช้%';
    EXEC dbo.sp_Sys_SetPassword @LoginName = 'zz_t_ghost', @PasswordHash = 'x', @KeepToken = NULL;
END;
GO