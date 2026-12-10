# งานแผนกบัญชี : หน้าจอระบบเดิม ↔ ตาราง CalLAB ↔ ระบบใหม่

> ที่มา: ภาพหน้าจอ 28 ภาพใน `D:\WORK\แก้โปรแกรม\Account\` (11 หน้าจอ) · ตารางดู [CalLAB_Schema.md](CalLAB_Schema.md) · หลักการเดิมดู [CalLAB_Mapping.md](CalLAB_Mapping.md)

## 1) หน้าจอระบบเดิม และตารางที่อยู่เบื้องหลัง

| หน้าจอเดิม | เลขเอกสาร | ตารางหัว / รายการ | จำนวนในภาพ | ช่องสำคัญ |
|---|---|---|---|---|
| Delivery / Invoice List (ใบแจ้งหนี้) | `IV10945/26` | `tblDelivery` / `tblDeliveryItem` + เครื่องมือ `Instrument.Invoice` | 10,779 | Subject, ลูกค้า, Date, Total, Special Discount, VAT 7, WH Tax 3, Grand Total (= Total + VAT ไม่หัก WHT), QN, RN, Order No.(=PO ลูกค้า), Payment Term, Due Date, จ่ายเงินแล้ว (`PayMoney`), วางบิลแล้ว (`Billed`, `BilledDate`), Receiver/Deliverer, Comments |
| Invoice Status (รายงาน) | IV + RV | `tblDelivery` ⨝ `tblInvoice.RefNo` ⨝ `Customer`/`Contact` | 102,063 | ลูกค้า, Sale, Subject, Cust. Type, ช่วงวันที่, Pay., Total, Grand Total, เบอร์โทร, ยอดรวมท้ายตาราง |
| Bill List (ใบวางบิล) | `BL04795/26` | `tblBill` / `tblBillList` (1 บิล = หลาย IV) | 142/ช่วง | Billing By, Bill Date, Ref.No. (รายการ IV), VAT, Grand Total, พิมพ์ต้นฉบับ/สำเนา |
| Tax Invoice List (ใบกำกับภาษี/ใบเสร็จ) | `RV10935/26` | `tblInvoice` / `tblInvoiceItem` + เครื่องมือ `tblInvoiceList.OrderNo` | 94,027 | Ref. No. (= IV), WH Tax %, WH Total, Grand Total (= Total + VAT − WHT), วิธีรับเงิน Cash/Cheque/Transfer/Others + ธนาคาร/สาขา/เลขที่/วันโอน, จ่ายเงินแล้ว, **ยกเลิก** (`DisableInv`), Authorized (`AccSignID`) |
| Tax Invoice Status (รายงาน) | RV | `tblInvoice` | ตามช่วงวัน | % WT, Cash/Cheq/Trans/Other, Description(=Subject), Total, Grand Total, Payment |
| Credit Note List (ใบลดหนี้) | `CT00004/26` | `tblCreditNote` / `tblCreditNoteItem` | 4 ใบในปี | อ้างเอกสาร Invoice/Bill/Tax Invoice (`RefDocInv/Bill/TaxInv`), Ref. No/Date, Ref. Total, Diff Total, VAT, ราคาเดิม (`PrevUprice`) → ราคาใหม่ |
| Accounts Payable List (ตั้งเจ้าหนี้) | `AP0724/26` | `tblPayable` | 806 | ใบกำกับผู้ขาย, PO, ผู้ขาย, รหัสค่าใช้จ่าย, Due Date, Discount, VAT, WH Tax, Grand Total (= Total + VAT − WHT), ปุ่ม **Export → PV** |
| Payment Voucher (ใบสำคัญจ่าย) | `PM6912083` | `tblPaymentV` / `tblPaymentVList` | 5,625 | รหัสค่าใช้จ่าย, ผู้ขาย, Payment Term, วิธีจ่าย + บัญชี/เช็ค/ธนาคาร/สาขา, รายการ PO/INV/VAT%/WH% |
| Expenses **Include** VAT | `EI3853/26` | `tblIExpenses` | 35,289 | Doc No., บริษัท(ผู้ขาย), รหัสค่าใช้จ่าย, รายการ, Total, VAT, Grand Total |
| Expenses **Exclude** VAT | `EE1928/26` | `tblEExpenses` | 20,236 | Doc No., รหัสค่าใช้จ่าย, ผู้รับเงิน (ชื่อบุคคล), รายการ, Amount, By |
| Withholding Tax List (หนังสือรับรองหัก ณ ที่จ่าย) | `WH0001/22` | `tblWHTax` | 6,735 | เลขผู้เสียภาษี, Book/Doc No., ประเภทเงินได้ (ค่าบริการ/ค่าเช่า), แบบ ภ.ง.ด.3 / ภ.ง.ด.53, หัก ณ ที่จ่าย/ออกให้, Total, %, ภาษีที่หัก |

ตารางอ้างอิง: รหัสค่าใช้จ่าย `tblExpData` (+ `tblExpMainData`, `tblExpSubData`) เช่น 50301 ค่าจ้างบุคคลภายนอกสอบเทียบ, 54203 ค่าเช่ารถ · ผู้ขาย `tblSupplier` · เงื่อนไขชำระ `tblTermPayment` · ธนาคาร `tblBankName`

**ลำดับเอกสารขาย:** QN → RN (รับเครื่อง) → **IV** (ใบแจ้งหนี้/ส่งของ) → **BL** (วางบิล รวมหลาย IV) → **RV** (ใบกำกับภาษี/ใบเสร็จ อ้าง IV เมื่อรับเงิน) · แก้ยอดด้วย **CT** (ลดหนี้)
**ลำดับเอกสารซื้อ:** PO → **AP** (ตั้งหนี้จากใบกำกับผู้ขาย) → **PM** (ใบสำคัญจ่าย) · หัก ณ ที่จ่าย → **WH** (50 ทวิ) · จ่ายเล็กน้อยไม่ผ่าน PO → **EI / EE**

## 2) ระบบใหม่มีอะไรแล้ว (modules/finance, procurement)

| ของที่มี | อ่านจาก | ปัญหาเมื่อเทียบกับระบบเดิม |
|---|---|---|
| ลูกหนี้ / รับเงิน / Aging / เครดิต (`/account/`, `finance/collect.html`) | `St_ItemTrack` (ราคาต่อเครื่อง), `v_Ac_OpenInvoice`, `Ac_CashIn` | ยอด IV = ผลรวม `UnitPrice` ก่อน VAT ไม่ใช่ยอดจริง `tblDelivery.GrandTotalPrice` · ไม่ใช้ `DueDate`/`PayMoney`/`Billed` จริง · ไม่หักใบลดหนี้ · ไม่สนใจ RV ที่ยกเลิก (แก้แล้วเฉพาะใน `v_CL_ItemStatus`) |
| ภาษีขาย (`finance/tax.html`) | `St_ItemTrack` × 7% | คำนวณ VAT เอง ไม่ใช้ `tblInvoice.VatPrice` · ไม่มีภาษีซื้อ จึงทำ ภ.พ.30 ไม่ได้ · ไม่มี ภ.ง.ด.3/53 |
| ค่าใช้จ่าย + งบ (`finance/expense.html`, `budget.html`) | `Ac_Expense` (บันทึกในระบบใหม่) | ไม่เห็น 55,000 รายการเดิมใน `tblIExpenses`/`tblEExpenses` · ไม่มีรหัสค่าใช้จ่าย `ExpCode` (ใช้ `Category` ข้อความ) |
| เจ้าหนี้ผู้ขาย (`finance/payable.html`) | `v_Pd_Payable` (ใบรับของจาก Procurement ใหม่) | ไม่เห็น `tblPayable` / `tblPaymentV` เดิม |
| กระแสเงินสด / รายได้ / ธนาคาร / ตัดหนี้สูญ | `v_Ac_Receipt`, `Ac_Expense`, `Ac_BankLine` | เงินออกไม่รวม PV/EI/EE เดิม จึงต่ำกว่าจริง |
| วางบิล / ใบลดหนี้ / หัก ณ ที่จ่าย / ใบกำกับภาษี | — | **ยังไม่มี** |

## 3) แผนงาน

> **สถานะ (2026-12-10)** : ขั้น A, B, C, D และส่วนต่อ D (ออก IV..PM ในระบบนี้) ทำแล้ว ยังไม่ได้ commit
> - A + B : `Account_Bridge.sql` (ลำดับติดตั้ง 33), ข้อมูลตัวอย่าง `TestKit/Sample_Account_Data.sql`, ทดสอบ `test/account_bridge_test.js`
>   ยอดลูกหนี้ยังเป็น **ยอดก่อน VAT** เหมือนเดิม (วงเงิน KPI และการรับเงินบางส่วนใช้ฐานนี้) แต่มาจากหัว IV จริงแทนผลรวมราคาเครื่อง
> - C : หน้า `finance/invoice.html` `receipt.html` `bill.html` `creditnote.html` `ap.html` (แท็บ AP / PM) `wht.html` ใช้ `docview.js` ร่วมกัน
>   API `modules/finance/docs.js` (`/api/account/doc/:kind`, `/api/account/doc/:kind/{*no}`) · ทดสอบ `test/account_docs_test.js`
>   หน้าค่าใช้จ่ายมีชิป EI / EE อยู่แล้วจากขั้น B จึงไม่แยกแท็บ · Sale ยังเปิด /api/account ไม่ได้เหมือนหน้าการเงินอื่น (ดูหนี้ลูกค้าตัวเองที่ crm)
> - D : เลือกทางเลือก 2 (ย้ายทีละเอกสาร) แต่เริ่มที่ "โปรแกรมเดิมออก" ทุกชนิด = ทางเลือก 1 จนกว่าผู้จัดการจะสั่งย้าย
>   `Account_Issue.sql` (ลำดับติดตั้ง 34) + หน้า `finance/issuer.html` · EI / EE / WH เลขต่อจากเลขสูงสุดของปีในโปรแกรมเดิม
>   EI / EE = ออกเลขให้รายจ่ายในสมุดรายจ่ายที่อนุมัติแล้ว (หน้า expense) · WH = ออก / ยกเลิก / พิมพ์ 50 ทวิ (หน้า wht, `whcert.html`)
> - ส่วนต่อ D : ใบแจ้งหนี้ วางบิล ใบกำกับ ลดหนี้ ตั้งหนี้ ใบสำคัญจ่าย ออกในระบบนี้ได้ (คู่กับโปรแกรมเดิม) ด้วย **เลขชุดใหม่ IVN BLN RVN CTN APN PMN** ไม่ชนเลขเดิม
>   ตาราง `Account_SalesDocs.sql` (ลำดับติดตั้ง 32 ก่อน Bridge) · API `modules/finance/books.js` (`POST /api/account/book` save / issue / void / delete) · ฟอร์ม `docedit.js`
>   ร่าง → ออก → ยกเลิก · บันทึก/ออกได้เมื่อผู้จัดการตั้งผู้ออกชนิดนั้นเป็น SALES และวันที่ไม่ก่อนวันเริ่ม · เดือนที่ปิดงวดแล้วออก/ยกเลิกไม่ได้
>   ใบที่ออกแล้วเข้า ลูกหนี้ค้าง (`v_Ac_OpenInvoice`, `sp_Ac_ArAsOf`) ภาษีขาย/ซื้อ (`v_Ac_VatMonth` RVN CTN APN) เจ้าหนี้ (`v_Ac_PayableAll` Src BOOK) เงินจ่าย (`v_Ac_CashOut` PMN)
>   ทดสอบ `test/account_books_test.js` · ข้อควรระวัง : เลขออกตอนบันทึกร่าง (ลบร่าง = เลขข้าม) และต้องตกลงว่างานไหนออกที่ไหน ไม่ให้บันทึกงานเดียวสองที่
> - จุดที่ต้องยืนยันกับข้อมูลจริงอยู่ในชุดตรวจท้าย `Account_Bridge.sql` และข้อ 4 ด้านล่าง

### ขั้น A : Bridge อ่านอย่างเดียว (`Database/Account_Bridge.sql`, ไม่แก้ตารางเดิม)
View ชุดเดียวที่ทุกหน้าอ่าน (แก้ที่ View จุดเดียว):
- `v_CL_Invoice` + `v_CL_InvoiceItem` (`tblDelivery` ที่ขึ้นต้น IV) : ยอดจริง, DueDate, IsPaid, IsBilled, Subject, Sale
- `v_CL_TaxInvoice` + Item (`tblInvoice` ที่ขึ้นต้น RV, `DisableInv = 0` เป็นใช้งาน) : RefIV, VAT, WHT, วิธีรับเงิน
- `v_CL_Bill` + `v_CL_BillLine`, `v_CL_CreditNote` + Item (ชนิดเอกสารอ้างอิงเป็นข้อความ INV/BILL/RV)
- `v_CL_Payable`, `v_CL_PaymentVoucher` + Line, `v_CL_Expense` (รวม EI/EE ในวิวเดียว มีคอลัมน์ `HasVat`), `v_CL_WHTax`
- `v_CL_ExpCode` (ผังรหัสค่าใช้จ่าย 3 ระดับ), `v_CL_InputVat` / `v_CL_OutputVat` รายเดือน
- ชุดตรวจท้ายไฟล์: IV ที่ยอดไม่ตรงผลรวมรายการ, RV ที่ RefNo ไม่พบ IV, รูปแบบเลขเอกสาร
- เพิ่มใน `Install_Order.md` ต่อจาก `CalLAB_Bridge_Part2.sql` และใน `Verify_Schema.sql`

### ขั้น B : แก้ของที่มีอยู่ให้ใช้ข้อมูลจริง
1. `finance/paths.js` `invoices()/receipts()` และ `v_Ac_OpenInvoice` → อ่านยอด/DueDate/สถานะจาก `v_CL_Invoice`, `v_CL_TaxInvoice` (ไม่นับ RV ที่ยกเลิก, หัก CT)
2. Aging / Forecast / ทวงหนี้ ใช้ DueDate จริงแทนการบวก `PayFollowDays`
3. ภาษี (`tax.html`) → แท็บ ภาษีขาย (RV) · ภาษีซื้อ (AP + EI) · ภ.พ.30 สุทธิ · ภ.ง.ด.3/53 (WH)
4. ค่าใช้จ่าย/งบ/กระแสเงินสด → รวม `v_CL_Expense` + PV เดิม, จัดหมวดตาม `ExpCode` (ผูก `Ac_BudgetCat` กับรหัส)
5. เจ้าหนี้ (`payable.html`) → รวม `v_CL_Payable` กับ `v_Pd_Payable` แยกด้วยคอลัมน์ "ที่มา"
6. KPI บัญชี (`kpi/accountKpi.js`) ทบทวนตัวชี้วัดที่อ้างยอดลูกหนี้หลังแก้ข้อ 1
7. เพิ่มทดสอบใน `test/` สำหรับสูตร: IV Grand = Total − Disc + VAT · RV/AP Grand = Total − Disc + VAT − WHT

### ขั้น C : สร้างหน้าใหม่ (ธีม Precision + ListView แบบ Quotation/Recall/Status, รัน `npm run lint:ui`)
เมนู finance เพิ่มกลุ่ม "เอกสารขาย" และ "เอกสารจ่าย" · ทุกหน้า = รายการ (ตัวกรองลูกค้า/ผู้ขาย, เลขที่, ช่วงวัน, เดือน) + รายละเอียด + รายการ + ส่งออก/พิมพ์
| หน้าใหม่ | แทนหน้าจอเดิม |
|---|---|
| `finance/invoice.html` ใบแจ้งหนี้ (+ แท็บเครื่องมือในใบ, มุมมองสถานะ) | Delivery/Invoice List + Invoice Status |
| `finance/receipt.html` ใบกำกับภาษี/ใบเสร็จ (+ มุมมองสถานะ) | Tax Invoice List + Tax Invoice Status |
| `finance/bill.html` ใบวางบิล | Bill List |
| `finance/creditnote.html` ใบลดหนี้ | Credit Note List |
| `finance/ap.html` ตั้งหนี้ + ใบสำคัญจ่าย | Accounts Payable + Payment Voucher |
| ขยาย `finance/expense.html` แท็บ มี VAT / ไม่มี VAT | Expenses Include / Exclude VAT |
| `finance/wht.html` หนังสือรับรองหัก ณ ที่จ่าย | Withholding Tax List |

API อ่าน: `/api/account/doc/:kind` (list) และ `/api/account/doc/:kind/{*no}` (detail+items) · สิทธิ์ ACCOUNT / ADMIN / GM / MD · Sale เห็นเฉพาะลูกค้าตัวเองและไม่เห็นฝั่งจ่าย

### ขั้น D : ออกเอกสารจากระบบใหม่ (ทำแล้วตามทางเลือก 2 แบบมีสวิตช์ ค่าเริ่มต้น = ทางเลือก 1)
ระบบเดิมยังออกเลข IV/BL/RV/CT/AP/PM/EI/EE/WH อยู่ ถ้าระบบใหม่ออกเอกสารด้วยจะเกิดเลขชน/บันทึกซ้ำ ทางเลือก:
1. **อ่านอย่างเดียวจนกว่าจะเลิกใช้โปรแกรมเดิม** (แนะนำ เสี่ยงน้อยสุด ขั้น A–C ใช้ได้ทันที)
2. ย้ายทีละเอกสาร: ระบบใหม่ออกเอง (ตาราง `Ac_*` ของใหม่ เลขชุดใหม่) และเลิกใช้หน้าจอนั้นในโปรแกรมเดิม เริ่มจากที่ไม่มีผูกกับระบบอื่น เช่น EE / EI / WH
3. เขียนกลับตารางเดิม : ขัดหลัก "ไม่แก้ตารางเดิม" ไม่แนะนำ

ที่ทำ (`Account_Issue.sql`, หน้า `issuer.html`) :
- `Ac_DocSeries` เก็บผู้ออกของทุกชนิด เริ่ม `CALLAB` ทั้งหมด · ผู้จัดการ (SALES_MGR / GM / MD ไม่รวม ADMIN) เปลี่ยนได้พร้อมเหตุผลและวันเริ่ม เก็บประวัติ `Ac_DocSeriesHist`
- ไปที่ระบบนี้ได้เฉพาะ EI / EE / WH และต้องไม่มีเอกสารชนิดนั้นในโปรแกรมเดิมตั้งแต่วันเริ่ม · กลับโปรแกรมเดิมได้เมื่อเอกสารที่ระบบนี้ออกถูกยกเลิกหมด
- เลข : คำนำหน้า + 4 หลัก + "/" + ปี ค.ศ. 2 หลัก ต่อจากเลขสูงสุดของปีนั้นทั้งสองระบบ (`sp_Ac_NextDocNo` ล็อกแถวชนิดเอกสาร)
- `v_Ac_DocSeries.LegacyAfter` + Smoke_Test เตือนเมื่อโปรแกรมเดิมยังออกเอกสารหลังวันเริ่ม (เลขจะชน)
- IV / BL / RV / CT / AP / PM ยังย้ายไม่ได้ : ต้องมีหน้าออกใบที่ผูกเครื่องมือ ใบรับ และการรับจ่ายเงินแทนโปรแกรมเดิมก่อน

## 4) ข้อที่ต้องยืนยันกับแผนกบัญชี
- `tblDelivery` ทุกแถวเป็น IV หรือมีใบส่งของ (ไม่ใช่ IV) ปนอยู่ (Bridge เดิมเช็คด้วย `LIKE 'IV%'`)
- `tblInvoice.PayMoney` = รับเงินแล้วจริง หรือแค่ติ๊กตอนออก RV · RV ที่ "ยกเลิก" ยอดเป็น 0 ทุกกรณีไหม
- Credit Note ยอด Grand Total 0.00 (CT00001/3/4) หมายถึงอะไร (ลดหนี้เต็มใบ / แก้รายการไม่เปลี่ยนยอด)
- `tblWHTax` เป็นเฉพาะที่ **เราหักผู้อื่น** (ภ.ง.ด.3/53) ใช่ไม่ (ส่วนที่ลูกค้าหักเรา อยู่ใน RV `WHTaxPrice`)
- PM จ่าย EI / EE ซ้ำหรือไม่ (ถ้าซ้ำ เงินออกใน `v_Ac_CashOut` จะเกิน ให้ตัด EI / EE ที่วิวนั้น)
- ช่อง Order No. ของใบ IV คือ `tblDelivery.RequestNo` และช่อง Book No. ของ WH คือ `RunningNo` ใช่ไหม
- ค่าอบรมออก RV ในโปรแกรมเดิมด้วยหรือไม่ (ภาษีขายตอนนี้นับเฉพาะ RV)
- เลขในช่อง Tax. No. ของ WH ที่เป็นเลขบัตรประชาชน → ต้องซ่อนบางส่วนตามสิทธิ์ (PDPA)
