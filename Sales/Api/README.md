# Sales API : หน้าจอ Calibration Recall ใช้ข้อมูลจริง

Web server เล็ก ๆ (Node.js + Express) ที่ให้หน้าจอ Calibration Recall อ่านและบันทึกข้อมูลในฐานโดยตรง แทนข้อมูลที่ฝังในไฟล์ HTML และการบันทึกในเบราว์เซอร์ (localStorage) ของต้นแบบ

- อ่านจาก `v_Rc_RecallList` และตาราง `Rc_` เท่านั้น
- ทุกการบันทึกเรียก stored procedure ใน [Recall_System.sql](../Recall/Recall_System.sql) ยกเว้นการล้างเลข QN ใหม่ (อัปเดต `Rc_RecallTask.NewQNNo` ตรง ๆ เพราะ `sp_Rc_UpdateTask` ล้างค่าไม่ได้)
- ไม่แตะตาราง CalLAB เดิม

หน้าจอ, ตัวกรอง, มุมมอง (รายการ / งานของฉันวันนี้ / ปฏิทิน / Kanban), ใบแจ้ง Recall และ Export เหมือนต้นแบบทุกอย่าง ไฟล์ต้นแบบ [Recall/Calibration_Recall.html](../Recall/Calibration_Recall.html) ยังเก็บไว้เป็นตัวอย่างที่เปิดได้โดยไม่ต้องมีฐาน

| ไฟล์ | ใช้ทำอะไร |
|---|---|
| `server.js` | ตัว server : เสิร์ฟหน้าเว็บ + `/api/...` |
| `db.js` | การเชื่อมต่อฐาน (อ่านค่าจาก environment variable) |
| `routes/recall.js` | API ของหน้าจอ Recall |
| `public/recall/` | หน้าจอ Calibration Recall (`index.html` + `app.js`) |
| `test/recall_api_test.js` | ทดสอบ API กับฐานทดสอบ แล้วคืนข้อมูลเดิม |

## ต้องมี

- Node.js 18 ขึ้นไป
- ฐานที่ติดตั้งสคริปต์ระบบขายแล้ว (ลำดับ 1 `Recall_System.sql` เป็นอย่างน้อย) เช่นฐานทดสอบจาก [TestKit](../Database/TestKit/README.md)
- Windows Authentication : ต้องมี **ODBC Driver 17 หรือ 18 for SQL Server** (มักติดมากับ SQL Server / SSMS)

## วิธีใช้

```powershell
cd Sales\Api
npm install          # ครั้งแรก
npm start            # http://localhost:3000/recall/
```

ค่าที่ตั้งได้ (environment variable)

| ตัวแปร | ค่าเริ่มต้น | |
|---|---|---|
| `DB_SERVER` | `.\SQLEXPRESS` | ชื่อ server\instance |
| `DB_NAME` | `CalLAB_Test` | ชื่อฐาน |
| `DB_USER`, `DB_PASSWORD` | ไม่ตั้ง | ไม่ตั้ง = Windows Authentication ของบัญชีที่รัน API · ตั้ง = SQL Login ผ่าน TCP |
| `DB_ODBC_DRIVER` | `ODBC Driver 18 for SQL Server` | เปลี่ยนเป็น 17 ถ้าเครื่องมีแค่ 17 |
| `PORT` | `3000` | |
| `HOST` | `127.0.0.1` | เปิดให้เครื่องอื่นเข้าได้ใช้ `0.0.0.0` (ดูหัวข้อความปลอดภัยก่อน) |

```powershell
$env:DB_SERVER = 'SQLSRV01'; $env:DB_NAME = 'CalLAB'; npm start
```

## API

| | | เรียก |
|---|---|---|
| `GET /api/health` | ตรวจการเชื่อมต่อ คืนชื่อฐานและ login | |
| `GET /api/recall/data?from=` | ข้อมูลทั้งหมดของหน้าจอ : งาน, ประวัติสถานะ, บันทึกการติดตาม, ใบเสนอราคาร่าง, ผู้ติดต่อ | `v_Rc_RecallList` + ตาราง `Rc_` |
| `POST /api/recall/status` | `{ids, status}` เปลี่ยนสถานะ (dropdown / เลือกหลายเครื่อง / Kanban) | `sp_Rc_UpdateTask` |
| `POST /api/recall/qn` | `{id, qn}` ใส่ / ล้างเลข QN ใหม่ | `sp_Rc_UpdateTask` |
| `POST /api/recall/logs` | บันทึกการติดตาม + เพิ่มผู้ติดต่อใหม่ | `sp_Rc_AddCustomerContact`, `sp_Rc_AddContactLog` |
| `POST /api/recall/quotes` | `{ids, mode: qn/rn/item}` ออกใบเสนอราคาร่าง | `sp_Rc_CreateQuotation` |
| `POST /api/recall/quotes/cancel` | `{no}` ยกเลิกใบร่าง | `sp_Rc_CancelQuotation` |
| `GET /api/recall/kpi?asof=&lostAfter=` | KPI Recall | `fn_Rc_KPI` |

ข้อผิดพลาดจากการตรวจข้อมูลและ `THROW` ใน proc ตอบ 400 พร้อมข้อความภาษาไทย หน้าจอแสดงข้อความนั้นให้ผู้ใช้

พฤติกรรมที่ควรรู้

- "ล้างสถานะ" งานที่เลยกำหนดแล้วบันทึกเป็น `OVERDUE` (ให้ตรงกับ `sp_Rc_RunDaily`)
- เปลี่ยนสถานะเป็น "ยกเลิก/เลิกใช้" จาก dropdown = `sp_Rc_UpdateTask` ตั้งเครื่องเป็นเลิกใช้ (`Rc_Equipment.IsActive = 0`) ไม่ถูก recall รอบหน้า หน้าจอจึงถามยืนยันก่อน ถ้าต้องการเก็บเหตุผล ให้ใช้ "บันทึกการติดตาม" ผล "ยกเลิก" (เครื่องเลิกใช้เฉพาะเหตุผลที่ `Rc_CancelReason.StopRecall = 1`)
- ผู้ติดต่อในช่อง "ผู้ติดต่อฝั่งลูกค้า" มาจาก `Rc_CustomerContact` (★ เคยใช้ในงาน Recall) และทะเบียนลูกค้า `Cus_Contact` เมื่อเลือกคนจากทะเบียน API คัดลอกเข้า `Rc_CustomerContact` ให้ (ตาราง `Rc_ContactLog` อ้างถึงตารางนี้)
- `data` โหลดทุกงานในครั้งเดียว (ฐานทดสอบ 2,792 งาน ≈ 750 KB, 0.4 วินาที) ถ้าฐานจริงมีหลายปีจนช้า ใช้ `?from=` จำกัด Due Date

## ทดสอบ

```powershell
npm start            # หน้าต่างหนึ่ง
npm test             # อีกหน้าต่าง
```

ทดสอบทุก endpoint กับข้อมูลจริงในฐานทดสอบ (เปลี่ยนสถานะ, QN, ใบร่าง, บันทึกการติดตาม, ผู้ติดต่อ, ยกเลิก, ข้อมูลผิดรูปแบบ) แล้วคืนข้อมูลเดิมตอนจบ ทำงานเฉพาะฐานที่สร้างจาก TestKit (มี `dbo.zz_TestKit`)

ผลล่าสุด 5 ธ.ค. 2026 · `CalLAB_Test` บน `.\SQLEXPRESS` : ผ่าน 28/28

## ความปลอดภัย (ก่อนเปิดให้ใช้จริง)

- **ยังไม่มีระบบ login** ชื่อผู้แก้ไขมาจากชื่อที่กรอกล่าสุดในช่อง "ผู้ติดต่อ (Sale)" (header `X-User`) เชื่อถือไม่ได้ ใช้ได้เฉพาะทดสอบในเครื่อง ค่าเริ่มต้นจึงฟังเฉพาะ `127.0.0.1`
- ก่อนเปิดในวงแลน : ใส่ Windows Authentication (IIS + iisnode หรือ reverse proxy) หรือ login ของระบบ แล้วส่งชื่อผู้ใช้จริงไปเป็น `@ChangedBy` / `@CreatedBy` และกรองงานตาม Sale ตามสิทธิ์
- บัญชีที่ API ใช้ต่อฐานควรมีสิทธิ์แค่ `SELECT` view/ตาราง `Rc_` และ `EXECUTE` proc `sp_Rc_*` (และ `UPDATE` คอลัมน์ `Rc_RecallTask.NewQNNo` สำหรับล้างเลข QN) ไม่ใช่ db_owner
