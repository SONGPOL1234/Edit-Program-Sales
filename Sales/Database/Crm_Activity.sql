/* บันทึกการติดต่อลูกค้ากลาง : โทร เยี่ยม อีเมล LINE ประชุม หมายเหตุ พร้อมวันนัดติดตามครั้งถัดไป
   รันซ้ำได้  ใช้จากหน้าลูกค้า 360 และ My Work (API modules/crm/crmActivity.js)
   - SaleName = ชื่อ Sale ของผู้บันทึก (ใช้นับ KPI ACTIVITY ใน sp_Kpi_Actual และกรองงาน "วันนี้ต้องทำ")
   - นัดติดตาม (NextDate) ค้างจนกว่าจะกดเสร็จ (DoneAt) หรือยกเลิกรายการ (VoidAt) : ไม่ลบแถว */
SET NOCOUNT ON;
IF OBJECT_ID('dbo.Crm_Activity') IS NULL
CREATE TABLE dbo.Crm_Activity (
    ActivityID  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Crm_Activity PRIMARY KEY,
    CustomerNo  NVARCHAR(30)  NOT NULL,
    Kind        VARCHAR(10)   NOT NULL CONSTRAINT CK_Crm_Activity_Kind CHECK (Kind IN ('CALL','VISIT','EMAIL','LINE','MEET','NOTE')),
    ActDate     DATE          NOT NULL,
    ContactID   INT           NULL,
    ContactName NVARCHAR(150) NULL,
    Subject     NVARCHAR(200) NOT NULL,
    Detail      NVARCHAR(2000) NULL,
    QNNo        NVARCHAR(30)  NULL,
    NextDate    DATE          NULL,
    NextAction  NVARCHAR(200) NULL,
    SaleName    NVARCHAR(100) NULL,
    CreatedBy   NVARCHAR(100) NOT NULL,
    CreatedLogin NVARCHAR(100) NULL,
    CreatedAt   DATETIME2     NOT NULL CONSTRAINT DF_Crm_Activity_At DEFAULT SYSDATETIME(),
    DoneAt      DATETIME2     NULL,
    DoneBy      NVARCHAR(100) NULL,
    VoidAt      DATETIME2     NULL,
    VoidBy      NVARCHAR(100) NULL,
    VoidReason  NVARCHAR(200) NULL
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Crm_Activity_Cust' AND object_id = OBJECT_ID('dbo.Crm_Activity'))
    CREATE INDEX IX_Crm_Activity_Cust ON dbo.Crm_Activity (CustomerNo, ActDate DESC);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Crm_Activity_Next' AND object_id = OBJECT_ID('dbo.Crm_Activity'))
    CREATE INDEX IX_Crm_Activity_Next ON dbo.Crm_Activity (NextDate) INCLUDE (SaleName, CreatedBy, CustomerNo)
    WHERE NextDate IS NOT NULL AND DoneAt IS NULL AND VoidAt IS NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Crm_Activity_Sale' AND object_id = OBJECT_ID('dbo.Crm_Activity'))
    CREATE INDEX IX_Crm_Activity_Sale ON dbo.Crm_Activity (ActDate, SaleName) WHERE VoidAt IS NULL;
