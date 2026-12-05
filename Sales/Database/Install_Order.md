# ลำดับติดตั้ง SQL ระบบขาย (ทั้งหมด)

ทุกไฟล์รันซ้ำได้ (`IF OBJECT_ID ... IS NULL` / `CREATE OR ALTER`) · SQL Server 2016 SP1 ขึ้นไป · รันบนฐานทดสอบก่อนเสมอ

| ลำดับ | ไฟล์ | สร้าง | ต้องมีก่อน |
|---:|---|---|---|
| ก่อนเริ่ม | `Database/PreInstall_Check.sql` | **ไม่สร้างอะไร** อ่านฐานจริงอย่างเดียว ตอบคำถามค้าง (เวอร์ชัน, Subject, Cal. ID, เซลล์จริง, AgentNo) | – |
| 0 | `Database/CalLAB_Create.sql` | ตารางเดิมของ CalLAB (ว่าง) **เฉพาะฐานทดสอบ** ฐานจริงมีอยู่แล้ว ห้ามรัน | – |
| 1 | `Recall/Recall_System.sql` | `Rc_*` Recall, แจ้งเตือน, `fn_Rc_KPI` | – |
| 2 | `Quatation List/Quotation_List.sql` | `Qt_*` ใบเสนอราคา, ติดตาม, `Sys_UserRole` | 1 |
| 3 | `Quotation Calibration/Quotation_Calibration.sql` | Revision, Cost Details (`v_Qt_MarginPct`), Forecast (`v_Qt_Forecast`), `Qt_SaleProfile` | 1, 2 |
| 4 | `Customer/Customer_Design.sql` | `Cus_*` ลูกค้า, ผู้ดูแล, การโอนลูกค้า | 1 |
| 5 | `Status/Status_Checking.sql` | `St_*` สถานะงาน | 1 |
| 6 | `Product/Product_Stock.sql` | `Pd_*` สินค้า, สต็อก, `Pd_SaleLine` | – |
| 7 | `Training/Training_Management.sql` | `Tr_*` อบรม | – |
| 8 | `Database/CalLAB_Bridge.sql` | View `v_CL_*` อ่านตาราง CalLAB, `CL_SalesSubject`, sync Recall/QN/Status | 0–5 |
| 9 | `Database/CalLAB_Bridge_Part2.sql` | sync ลูกค้า/สินค้า/อบรม, `sp_CL_SyncAll` (เรียก `sp_Kpi_Nightly` ถ้ามี) | 4, 6, 7, 8 |
| 10 | `Sales KPI/Sales_KPI.sql` | KPI เซลล์ 2 กลุ่ม, ทะเบียนเซลล์, Pipeline, งานปิดเดือน, แทน `sp_Tr_TargetProgress` | 1–9 |
| 11 | `Database/SQL_Agent_Jobs.sql` | Job ทุกคืน / Recall 07:30 / ปิดผล KPI วันที่ 1 | 1–10 |

**ทดสอบก่อนด้วยคำสั่งเดียว** : `Database/TestKit/Install_TestDB.ps1` สร้างฐานทดสอบ + ข้อมูลตัวอย่าง + รันลำดับ 0–10 + sync + ตรวจผล ดู [TestKit/README.md](TestKit/README.md)

**ข้อควรระวัง**
- รัน `Training_Management.sql` ซ้ำภายหลัง จะทับ `sp_Tr_TargetProgress` กลับเป็นแบบเดิม ให้รัน `Sales_KPI.sql` ตามอีกครั้ง
- `Sales_KPI.sql` แก้ `CalLAB_Bridge_Part2.sql` ไม่ได้ ถ้าใช้ `sp_CL_SyncAll` จาก `CalLAB_Bridge.sql` (ส่วนที่ 1) อย่างเดียว ทะเบียนเซลล์จะไม่อัปเดตเอง ให้รันส่วนที่ 2 ด้วย

## หลังติดตั้งครั้งแรก

```sql
EXEC dbo.sp_CL_SyncAll;                 -- ดึงข้อมูลจาก CalLAB ครั้งแรก (รวมทะเบียนเซลล์)
-- แก้ sales A / sales B เป็นชื่อจริง และเพิ่ม Kpi_SaleAlias ตามที่ sp_Kpi_DataCheck แจ้ง
EXEC dbo.sp_Kpi_DataCheck;              -- แก้จนไม่มีรายการ HIGH
EXEC dbo.sp_Kpi_GenerateSalesTarget @Year = 2027;
-- เพิ่มบัญชี SQL Agent ใน Sys_UserRole (SALES_MGR) แล้วรัน
-- Database/SQL_Agent_Jobs.sql
```

## ตรวจหลังติดตั้ง

```sql
SELECT TOP 20 * FROM dbo.Kpi_JobLog ORDER BY LogID DESC;
EXEC dbo.sp_Kpi_Scorecard @From = '2027-01-01', @To = '2027-01-31';
EXEC dbo.sp_Kpi_Pipeline;
SELECT * FROM dbo.fn_Rc_KPI(CAST(GETDATE() AS DATE), 90) ORDER BY SaleName, DueMonth;
```
