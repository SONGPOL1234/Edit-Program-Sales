/* Quotation / Product Phase 3 : จองสต็อกจาก PO ลูกค้า + ตารางเหตุการณ์ workflow
   รันซ้ำได้  ค่าเริ่มต้นใช้กับฐาน TestKit ผ่าน npm run db:quotation-phase3 */
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF OBJECT_ID('dbo.Sys_WorkflowEvent','U') IS NULL
BEGIN
  CREATE TABLE dbo.Sys_WorkflowEvent (
    EventId     BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    EventType   NVARCHAR(50)  NOT NULL,
    RefNo       NVARCHAR(100) NOT NULL,
    PayloadJson NVARCHAR(MAX) NULL,
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_WorkflowEvent_At DEFAULT (SYSUTCDATETIME()),
    CreatedBy   NVARCHAR(100) NULL
  );
  CREATE INDEX IX_Sys_WorkflowEvent_Ref ON dbo.Sys_WorkflowEvent (RefNo, EventId DESC);
  CREATE INDEX IX_Sys_WorkflowEvent_Type ON dbo.Sys_WorkflowEvent (EventType, EventId DESC);
END
GO

/* รวมยอดจองจากใบสินค้าที่ได้ PO แล้ว ยังไม่ตัดสต็อก/ออก Invoice (v_Pd_SalesDemand) */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SyncReserved
AS
BEGIN
  SET NOCOUNT ON;
  IF OBJECT_ID('dbo.v_Pd_SalesDemand','V') IS NULL
  BEGIN
    RAISERROR(N'ไม่พบ v_Pd_SalesDemand — ติดตั้ง Procurement_Workflow.sql ก่อน', 16, 1);
    RETURN;
  END;

  ;WITH d AS (
    SELECT ProductId, Qty = SUM(Qty)
    FROM dbo.v_Pd_SalesDemand
    GROUP BY ProductId
  )
  UPDATE p
     SET Reserved = ISNULL(d.Qty, 0)
  FROM dbo.Pd_Product p
  LEFT JOIN d ON d.ProductId = p.ProductId
  WHERE p.Active = 1
    AND ISNULL(p.Reserved, 0) <> ISNULL(d.Qty, 0);

  SELECT Updated = @@ROWCOUNT,
         ReservedTotal = (SELECT ISNULL(SUM(Reserved), 0) FROM dbo.Pd_Product WHERE Active = 1);
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sys_WorkflowLog
  @EventType NVARCHAR(50),
  @RefNo     NVARCHAR(100),
  @Payload   NVARCHAR(MAX) = NULL,
  @UserName  NVARCHAR(100) = NULL
AS
BEGIN
  SET NOCOUNT ON;
  INSERT dbo.Sys_WorkflowEvent (EventType, RefNo, PayloadJson, CreatedBy)
  VALUES (@EventType, @RefNo, @Payload, @UserName);
  SELECT EventId = SCOPE_IDENTITY();
END
GO
