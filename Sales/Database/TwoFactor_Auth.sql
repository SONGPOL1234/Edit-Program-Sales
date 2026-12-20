/* =====================================================================
   57) ยืนยันตัวตน 2 ขั้นตอน (TOTP : Google Authenticator / Authy / Bitwarden)
   - Sys_User.TotpSecret   : Secret แบบ Base32 (ยังไม่เปิดใช้ = ตั้งแล้วแต่ยังไม่ยืนยัน)
   - Sys_User.TotpEnabled  : 1 = บังคับถามรหัส OTP ตอนเข้าระบบทุกครั้ง
   - Sys_TotpChallenge     : โทเคนชั่วคราวระหว่าง "รหัสผ่านถูกแล้ว" → "ยืนยัน OTP"
   ฝั่ง API อยู่ใน routes/auth.js (POST /api/auth/totp/...) หน้า setup ที่ /login.html?security=1
   ===================================================================== */
IF COL_LENGTH('dbo.Sys_User', 'TotpSecret') IS NULL
    ALTER TABLE dbo.Sys_User ADD TotpSecret VARCHAR(64) NULL;
GO
IF COL_LENGTH('dbo.Sys_User', 'TotpEnabled') IS NULL
    ALTER TABLE dbo.Sys_User ADD TotpEnabled BIT NOT NULL CONSTRAINT DF_Sys_User_Totp DEFAULT (0);
GO
IF OBJECT_ID('dbo.Sys_TotpChallenge') IS NULL
CREATE TABLE dbo.Sys_TotpChallenge (
    Nonce     CHAR(32)      NOT NULL CONSTRAINT PK_Sys_TotpChallenge PRIMARY KEY,
    LoginName NVARCHAR(128) NOT NULL,
    ExpiresAt DATETIME2(0)  NOT NULL,
    CreatedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_TotpChallenge_Created DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Sys_TotpChallenge_Login')
    CREATE INDEX IX_Sys_TotpChallenge_Login ON dbo.Sys_TotpChallenge(LoginName);
GO

/* กำหนด / ยกเลิก 2FA โดยผู้ใช้เอง (ตรวจรหัสผ่านหรือ OTP ฝั่ง API แล้ว) — ใช้ proc เพื่อสิทธิ์เขียนเท่าที่จำเป็น */
CREATE OR ALTER PROCEDURE dbo.sp_Sys_SetTotp
    @LoginName NVARCHAR(128), @Secret VARCHAR(64) = NULL, @Enabled BIT = 0
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE dbo.Sys_User
    SET TotpSecret = @Secret, TotpEnabled = CASE WHEN @Secret IS NULL THEN 0 ELSE @Enabled END,
        UpdatedAt = SYSDATETIME(), UpdatedBy = DisplayName
    WHERE LoginName = @LoginName AND IsActive = 1;
    IF @@ROWCOUNT = 0 THROW 50520, N'ไม่พบผู้ใช้', 1;
END;
GO

/* เลิกใช้ 2FA (ผู้ดูแลรีเซ็ตเมื่อผู้ใช้เปลี่ยนเครื่อง): ล้าง secret และทุก challenge */
CREATE OR ALTER PROCEDURE dbo.sp_Sys_ClearTotp
    @LoginName NVARCHAR(128)
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE dbo.Sys_User SET TotpSecret = NULL, TotpEnabled = 0, UpdatedAt = SYSDATETIME(), UpdatedBy = DisplayName
    WHERE LoginName = @LoginName;
    DELETE dbo.Sys_TotpChallenge WHERE LoginName = @LoginName;
END;
GO