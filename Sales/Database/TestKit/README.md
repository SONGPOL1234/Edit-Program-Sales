# TestKit : ฐานทดสอบระบบขาย (ไม่ต้องมีสำเนาฐานจริง)

สร้างฐาน SQL Server ใหม่ที่มีตารางเดิมของ CalLAB พร้อมข้อมูลตัวอย่างจากไฟล์ Recall แล้วติดตั้งสคริปต์ระบบขายทั้ง 11 ไฟล์ตามลำดับ ซิงก์ข้อมูล และตรวจผลให้ในคำสั่งเดียว

| ไฟล์ | ใช้ทำอะไร |
|---|---|
| `Install_TestDB.ps1` | ตัวติดตั้ง รันทุกขั้นตามลำดับ หยุดทันทีที่มี error พร้อมบอกไฟล์และบรรทัด |
| `build_sample_data.py` | สร้าง `Sample_CalLAB_Data.sql` จาก Excel ใน `Recall/` และ `Customer/` |
| `Sample_CalLAB_Data.sql` | ข้อมูลตัวอย่างในตาราง CalLAB เดิม (สร้างใหม่ได้ทุกเมื่อ ไม่เก็บใน git) |
| `Smoke_Test.sql` | ตรวจหลังติดตั้ง : จำนวนข้อมูล, ทุก View อ่านได้, proc หลักของทุกหน้าจอรันผ่าน, object ที่อ้างแต่ไม่มี |
| `logs/` | log ของการติดตั้งแต่ละครั้ง |

## ต้องมี

- SQL Server 2016 SP1 ขึ้นไป ตัวไหนก็ได้ : **LocalDB** (เล็กสุด ไม่ต้องตั้งค่า), Express, Developer หรือเครื่องทดสอบของ IT
  - ติดตั้ง LocalDB : `winget install Microsoft.SQLServer.2022.LocalDB` หรือเลือก LocalDB ในตัวติดตั้ง SQL Server Express
- Python 3 + `openpyxl` (เฉพาะตอนสร้างข้อมูลตัวอย่างใหม่)

## วิธีใช้

```powershell
cd "Sales\Database\TestKit"
python -I build_sample_data.py                 # ครั้งแรก หรือเมื่อ Excel เปลี่ยน (~1 นาที)
.\Install_TestDB.ps1                           # (localdb)\MSSQLLocalDB  ฐาน CalLAB_Test
.\Install_TestDB.ps1 -Recreate                 # ลบฐานทดสอบเดิมแล้วสร้างใหม่ทั้งหมด
.\Install_TestDB.ps1 -Server .\SQLEXPRESS      # ใช้ SQL Server Express ในเครื่อง
$env:TESTDB_PWD = '...'; .\Install_TestDB.ps1 -Server 192.168.1.20 -SqlUser test_user   # SQL Login
```

ถ้า PowerShell ไม่ยอมรันสคริปต์ : `powershell -ExecutionPolicy Bypass -File .\Install_TestDB.ps1`

ตัวเลือกอื่น : `-UseRestoredCopy` (สำเนาฐานจริง ดูท้ายไฟล์), `-NoSample` (โครงสร้างอย่างเดียว), `-NoSync` (ไม่รัน sp_CL_SyncAll), `-WithAgentJobs` (สร้าง SQL Agent Job ด้วย ใช้ไม่ได้กับ LocalDB/Express), `-KpiYear 2027`

## ขั้นที่ตัวติดตั้งทำ

1. ตรวจเวอร์ชัน และตรวจว่าเป็นฐานทดสอบ (ด้านล่าง)
2. `Database/CalLAB_Create.sql` สร้างตาราง CalLAB เดิม 94 ตาราง ในฐานที่ระบุ (แทนชื่อ `CalLAB` ในสคริปต์ให้)
3. `Sample_CalLAB_Data.sql`
4. สคริปต์ลำดับ 1–10 ใน [Install_Order.md](../Install_Order.md)
5. ให้สิทธิ์ `SALES_MGR` กับ login ที่รัน (ดู Dashboard / Scorecard ได้)
6. `EXEC sp_CL_SyncAll` แล้ว `sp_Kpi_GenerateSalesTarget` ปีนี้และปีหน้า
7. `Smoke_Test.sql` : มีรายการ FAIL = จบด้วย error, WARN = ควรดูแต่ไม่หยุด

## ความปลอดภัย

- ชื่อฐานต้องมีคำว่า `test` / `dev` / `uat` / `sandbox` ไม่งั้นต้องใส่ `-Force`
- ถ้าฐานชื่อนั้นมีอยู่แล้วแต่ **ไม่ได้สร้างจาก TestKit** (ไม่มีตาราง `dbo.zz_TestKit`) ตัวติดตั้งหยุดทันที แม้ใส่ `-Force` ฐานจริงจึงไม่ถูกแตะ
- `Sample_CalLAB_Data.sql` ลบข้อมูลในตาราง CalLAB ก่อนเติม และจะไม่ทำงานถ้าไม่มี `dbo.zz_TestKit`

## ข้อมูลตัวอย่าง

ค่าเริ่มต้น : สุ่มลูกค้าปลายทาง 200 ราย (seed คงที่ ได้ชุดเดิมทุกครั้ง) กระจายให้ทุก Sale มีลูกค้า และเอาเครื่องทุกเครื่องของลูกค้านั้นจากทั้ง 2 ปี

| ตาราง | ได้มาจาก | ประมาณ |
|---|---|---:|
| `Technical` | ชื่อ Sale ใน Excel + เซลล์กลุ่ม 2 ทดสอบ 2 คน (`Test Sale Repair`, `Test Sale Product`) + พนักงานแล็บ 3 คน | 19 |
| `Customer`, `Contact` | ผู้ส่งและลูกค้าปลายทาง ผู้ส่งที่ส่งเครื่องของคนอื่น = Broker | 260 |
| `Instrument`, `History`, `Workorder` | แถว Recall Detail ทั้ง 2 ปี (เครื่องที่อยู่ทั้ง 2 ปี = กลับมาสอบเทียบแล้ว) | 4,200 |
| `Quotation`, `QuotationItem` | QN ใน Excel (ได้ PO แล้ว) + QN Recall รอ PO / ไม่ได้งาน + งานซ่อม อบรม สินค้า เช่า ปีนี้และปีก่อน | 1,100 / 4,500 |
| `tblDelivery`, `tblInvoice`, `tblInvoiceList` | ใบส่งคืน, RV ตามขั้นงาน | 1,000 / 3,800 |

- งานที่รับเข้าภายใน 120 วันก่อน `--asof` ถูกตัดขั้นให้ค้างคละกัน (รับเครื่อง / อยู่ในแล็บ / ออก Cert / ส่งคืน / ออก IV / ชำระแล้ว) สำหรับทดสอบ Status Checking
- ชื่อลูกค้า เครื่องมือ Cal. ID เป็นข้อมูลจริงจาก Excel ส่วนอีเมล ที่อยู่ ผู้ติดต่อ เลขภาษี เลข PO เป็นค่าทดสอบ อีเมลทั้งหมดเป็น `@example.com`
- ปรับขนาด : `python -I build_sample_data.py --customers 400 --max-rows 10000 --asof 2026-12-31`

## สิ่งที่ฐานทดสอบยังบอกไม่ได้

ข้อมูลตัวอย่างสร้างตามสมมติฐานเดียวกับสคริปต์ Bridge จึงยืนยันไม่ได้ว่าข้อมูลจริงเก็บแบบนั้น เช่น Cal. ID อยู่ใน `CalLab`, คำใน `QuotationItem.Status`, RV อยู่ใน `tblInvoice` ต้องใช้ [PreInstall_Check.sql](../PreInstall_Check.sql) กับฐานจริง หรือติดตั้งบนสำเนาฐานจริงที่ restore ไว้แล้ว (ชื่อฐานต้องมี test/dev/uat/sandbox) :

```powershell
.\Install_TestDB.ps1 -Server TESTSRV -Database CalLAB_Test_Copy -UseRestoredCopy
```

โหมดนี้ไม่สร้างตาราง CalLAB ไม่เติมข้อมูลตัวอย่าง และไม่ลบฐาน ติดตั้งเฉพาะตารางเสริมของระบบขาย (`Rc_ / Qt_ / Cus_ ...`) แล้วซิงก์และตรวจผลเหมือนเดิม

## ผลทดสอบล่าสุด

5 ธ.ค. 2026 · SQL Server 2022 Express (`.\SQLEXPRESS`) · ติดตั้งใหม่ (`-Recreate`) และรันซ้ำบนฐานเดิม ผ่าน 39/39 ทั้งสองแบบ ใช้เวลาประมาณ 25 วินาที

บั๊กที่พบและแก้แล้วในสคริปต์ระบบขาย

| ไฟล์ | ปัญหา | แก้ |
|---|---|---|
| `Product_Stock.sql` | `LineNo` เป็นคำสงวน ติดตั้งไม่ผ่าน | ใส่ `[LineNo]` |
| `Training_Management.sql` | `v_Tr_Leads` อ้าง `v_Cal_InstrumentByCustomer` ที่สร้างทีหลังใน Bridge ส่วน 2 | สร้าง view ว่างไว้ก่อน ถ้ายังไม่มี |
| `Sales_KPI.sql` | `EXEC ... @Year = YEAR(GETDATE()) + 1` ส่งนิพจน์เป็นพารามิเตอร์ไม่ได้ | ใช้ตัวแปร |
| `Quotation_List.sql` | `Qt_QuotationRN` คีย์ซ้ำ เมื่อ RN เดียวมีวันที่รับต่างกันรายเครื่อง | `GROUP BY` + `MIN(RecDate)` |
| `Recall_System.sql` | `sp_Rc_RunDaily` เปิดงานจากครั้งล่าสุดเท่านั้น โหลดครั้งแรกไม่มีงานที่ "กลับมาแล้ว" อัตรากลับมาย้อนหลัง = 0% | เปิดงานทุกรอบที่ครบกำหนดย้อนหลัง 24 เดือน (`@BackMonths`) |
| `Sales_KPI.sql`, `Quotation_List.sql` | นับ "ได้งาน" แค่ `PO_RECEIVED`, `JOB_RECEIVED` ไม่นับ `PARTIAL_PO`, `INVOICED` ยอดขาย win rate เป้า หายเกือบหมด | เพิ่ม 2 สถานะ |
| `CalLAB_Bridge*.sql` | sync QN ย้อนหลัง 400 วัน ครั้งแรกไม่ได้ยอดทั้งปีก่อน เป้าปีนี้ว่าง | ครั้งแรก (ยังไม่มี QN) ดึงตั้งแต่ 1 ม.ค. ปีก่อน |
| `Customer_Design.sql` | `sp_Cus_TransferSale` อ้างตาราง `dbo.Sale` ที่ไม่มี และจับคู่ลูกค้าผิดคอลัมน์ | ใช้ `Kpi_SalesPerson` และ `Cus_Party.LegacyCustomerID` |
| 5 ไฟล์ | `CREATE INDEX` ไม่มีเงื่อนไข รันซ้ำไม่ได้ | เพิ่ม `IF NOT EXISTS` |
