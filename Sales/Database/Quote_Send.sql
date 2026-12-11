/* บันทึกว่าส่งใบเสนอราคาถึงใคร เมื่อไร
   รันซ้ำได้  วันส่งจริงที่รอบติดตามใช้คือ SubmitDate ซึ่ง API ตั้งเมื่อผู้ใช้เลือกเริ่มรอบติดตาม */
SET NOCOUNT ON;
IF OBJECT_ID('dbo.Qt_QuoteMail') IS NULL
CREATE TABLE dbo.Qt_QuoteMail (
    MailID   INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    QNNo     NVARCHAR(30)  NOT NULL,
    SentTo   NVARCHAR(200) NOT NULL,
    SentAt   DATETIME2     NOT NULL CONSTRAINT DF_Qt_QuoteMail_At DEFAULT SYSDATETIME(),
    SentBy   NVARCHAR(100) NULL,
    Subject  NVARCHAR(300) NULL
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_QuoteMail_QN' AND object_id = OBJECT_ID('dbo.Qt_QuoteMail'))
    CREATE INDEX IX_Qt_QuoteMail_QN ON dbo.Qt_QuoteMail (QNNo, SentAt);
