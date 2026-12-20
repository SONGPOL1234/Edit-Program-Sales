/* Outbox : งานที่ต้องส่งออกหลังตอบ API ไปแล้ว (webhook / SMTP / LINE)
   หลักการ transactional outbox : งานขาเข้าเขียนข้อมูล + INSERT แถวตารางนี้ใน transaction เดียวกัน
   (ดู POST /api/quotation/send) แล้ว worker (Api/tools/outbox-worker.js) ตามมาส่ง + retry แบบทวีคูณ
   ติดตั้ง : ขั้น 62 ของ Install-Sales.ps1 (รันซ้ำได้) */

IF OBJECT_ID('dbo.Sys_Outbox') IS NULL
CREATE TABLE dbo.Sys_Outbox (
    OutboxID  BIGINT         IDENTITY(1,1) NOT NULL CONSTRAINT PK_Sys_Outbox PRIMARY KEY,
    EventType NVARCHAR(50)   NOT NULL,
    RefNo     NVARCHAR(100)  NULL,
    Payload   NVARCHAR(MAX)  NULL,
    Status    VARCHAR(10)    NOT NULL CONSTRAINT DF_Sys_Outbox_Status DEFAULT ('PENDING')
              CONSTRAINT CK_Sys_Outbox_Status CHECK (Status IN ('PENDING','SENT','FAILED')),
    Attempts  INT            NOT NULL CONSTRAINT DF_Sys_Outbox_Attempts DEFAULT (0),
    NextTryAt DATETIME2(0)   NOT NULL CONSTRAINT DF_Sys_Outbox_Next DEFAULT (SYSDATETIME()),
    LastError NVARCHAR(500)  NULL,
    CreatedAt DATETIME2(0)   NOT NULL CONSTRAINT DF_Sys_Outbox_Created DEFAULT (SYSDATETIME()),
    SentAt    DATETIME2(0)   NULL
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Sys_Outbox_Ready' AND object_id = OBJECT_ID('dbo.Sys_Outbox'))
CREATE NONCLUSTERED INDEX IX_Sys_Outbox_Ready
    ON dbo.Sys_Outbox (Status, NextTryAt) WHERE Status = 'PENDING';
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sys_OutboxEnqueue
    @EventType NVARCHAR(50),
    @RefNo     NVARCHAR(100) = NULL,
    @Payload   NVARCHAR(MAX) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    INSERT dbo.Sys_Outbox (EventType, RefNo, Payload)
    VALUES (@EventType, NULLIF(@RefNo, ''), @Payload);
    SELECT OutboxID = SCOPE_IDENTITY();
END;
GO