/* สิทธิ์ขั้นต่ำของบัญชีที่ API ใช้ต่อฐาน (บทบาท SalesApp) · รันซ้ำได้ · Install-Sales.ps1 รันไฟล์นี้หลังทุกขั้นเสมอ
   เพราะตารางใหม่ของระบบนี้ต้องได้สิทธิ์เขียนด้วย

   ให้อะไร
     - อ่าน (SELECT) และเรียก proc / function (EXECUTE) ทั้ง schema dbo : รวมตาราง CalLAB เดิมแบบอ่านอย่างเดียว
     - เขียน (INSERT / UPDATE / DELETE) เฉพาะตารางของระบบนี้ (คำนำหน้าใน @own) ไม่ให้เขียนตารางเดิมของ CalLAB
       proc ที่เขียนตารางเดิม (ถ้ามี) ยังทำงานได้ผ่าน ownership chaining เพราะเจ้าของเป็น dbo เหมือนกัน
   ไม่ให้อะไร
     - ไม่ใช่ db_owner ไม่มี ALTER / CREATE / BACKUP : ติดตั้งสคริปต์ใช้บัญชีผู้ดูแล สำรองข้อมูลรันเป็นงานตามเวลาด้วยบัญชีของงาน

   หลังรัน : เพิ่มบัญชีของ API เข้าบทบาท (ทำครั้งเดียวต่อฐาน)
     Windows Authentication : CREATE USER [DOMAIN\svc-sales] FOR LOGIN [DOMAIN\svc-sales]; ALTER ROLE SalesApp ADD MEMBER [DOMAIN\svc-sales];
     SQL Login (DB_USER)    : CREATE USER sales_api FOR LOGIN sales_api;                   ALTER ROLE SalesApp ADD MEMBER sales_api;
   แล้วถอดบัญชีนั้นออกจาก db_owner ถ้าเคยให้ไว้ */
SET NOCOUNT ON;
GO

IF DATABASE_PRINCIPAL_ID(N'SalesApp') IS NULL
    CREATE ROLE SalesApp AUTHORIZATION dbo;
GO

GRANT SELECT  ON SCHEMA::dbo TO SalesApp;
GRANT EXECUTE ON SCHEMA::dbo TO SalesApp;
GO

DECLARE @own TABLE (Prefix SYSNAME PRIMARY KEY);
INSERT @own VALUES (N'Qt_'), (N'Kpi_'), (N'Ac_'), (N'Cus_'), (N'Cust_'), (N'Pd_'), (N'Tr_'), (N'Rc_'), (N'Sys_'), (N'Crm_'), (N'St_'), (N'CL_'), (N'Rt_');

DECLARE @sql NVARCHAR(MAX) = N'';
SELECT @sql += N'GRANT INSERT, UPDATE, DELETE ON dbo.' + QUOTENAME(t.name) + N' TO SalesApp;' + CHAR(10)
FROM sys.tables t
WHERE t.schema_id = SCHEMA_ID(N'dbo')
  AND EXISTS (SELECT 1 FROM @own o WHERE t.name LIKE REPLACE(o.Prefix, N'_', N'[_]') + N'%');
EXEC sys.sp_executesql @sql;

/* ตารางที่เคยให้สิทธิ์เขียนแต่ไม่ใช่ของระบบนี้ (เช่น ให้มือไว้ก่อนหน้า) : ถอนออก */
SET @sql = N'';
SELECT @sql += N'REVOKE INSERT, UPDATE, DELETE ON dbo.' + QUOTENAME(t.name) + N' FROM SalesApp;' + CHAR(10)
FROM sys.tables t
WHERE t.schema_id = SCHEMA_ID(N'dbo')
  AND NOT EXISTS (SELECT 1 FROM @own o WHERE t.name LIKE REPLACE(o.Prefix, N'_', N'[_]') + N'%')
  AND EXISTS (SELECT 1 FROM sys.database_permissions p
              WHERE p.major_id = t.object_id AND p.grantee_principal_id = DATABASE_PRINCIPAL_ID(N'SalesApp')
                AND p.permission_name IN (N'INSERT', N'UPDATE', N'DELETE'));
EXEC sys.sp_executesql @sql;

SELECT Role = N'SalesApp',
       WritableTables = (SELECT COUNT(DISTINCT p.major_id) FROM sys.database_permissions p
                         WHERE p.grantee_principal_id = DATABASE_PRINCIPAL_ID(N'SalesApp') AND p.permission_name = N'INSERT'),
       Members = (SELECT COUNT(*) FROM sys.database_role_members m WHERE m.role_principal_id = DATABASE_PRINCIPAL_ID(N'SalesApp'));
GO
