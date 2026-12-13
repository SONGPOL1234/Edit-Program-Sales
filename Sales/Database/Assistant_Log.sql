/* =====================================================================
   48) บันทึกการใช้ผู้ช่วยร่างอีเมล (หน้า ช่วยตัดสินใจ → ร่างข้อความ)
   เก็บเฉพาะ ใคร / เมื่อไร / ชนิด / ใช้ LLM หรือกฎ / เวลา / ข้อผิดพลาด  ไม่เก็บเนื้อความหรือชื่อลูกค้า
   ดูสรุปที่ ผู้ดูแลระบบ > ผู้ช่วย LLM
   ===================================================================== */
IF OBJECT_ID('dbo.Sys_AssistantLog') IS NULL
CREATE TABLE dbo.Sys_AssistantLog (
    LogId    BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Sys_AssistantLog PRIMARY KEY,
    At       DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_AssistantLog_At DEFAULT SYSDATETIME(),
    UserName NVARCHAR(100) NULL,
    Kind     VARCHAR(20)   NOT NULL,
    Source   VARCHAR(10)   NOT NULL CONSTRAINT CK_Sys_AssistantLog_Src CHECK (Source IN ('rules', 'llm', 'fallback')),
    Ms       INT           NULL,
    Error    NVARCHAR(300) NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Sys_AssistantLog_At' AND object_id = OBJECT_ID('dbo.Sys_AssistantLog'))
    CREATE INDEX IX_Sys_AssistantLog_At ON dbo.Sys_AssistantLog (At);
GO
