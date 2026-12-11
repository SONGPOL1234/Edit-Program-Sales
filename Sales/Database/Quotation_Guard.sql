/* =====================================================================
   Quotation_Guard.sql : กติกาเพิ่มของใบเสนอราคา
   ลำดับติดตั้ง 18 (ต้องมี 12 CrmAccount_Rules.sql และ 15 Finance_Collect.sql ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   A. เหตุผลไม่ได้งาน EXPIRED   "หมดอายุยืนราคา" ใช้ตอนกดปิดใบหมดอายุ (POST /api/quotation/expire)
   B. sp_Cus_AssertCredit       ทับของ CrmAccount_Rules.sql
                                หนี้คงค้าง = ยอดใน v_Ac_OpenInvoice (นิยามเดียวกับหน้าการเงิน : CAL ที่ยังไม่มีใบเสร็จ
                                สินค้า PRD ที่ไม่ซ้ำกับ CAL และค่าอบรม TRN ที่วางบิลแล้วยังไม่รับเงิน)
                                @Action = ข้อความว่าทำอะไรไม่ได้ (ไม่ส่ง = เปิดใบเสนอราคาใหม่ไม่ได้)
                                Node เรียกตอนเปิดใบใหม่ เพิ่มยอดใบเดิม ได้รับ PO และรับงานที่ยังไม่มี PO
                                เปลี่ยนนิติบุคคล (Cus_Succession) : หนี้ที่โอนมานับอยู่แล้วใน v_Ac_OpenInvoice  หนี้ที่ "คงไว้" ที่รหัสเดิมนับรวมด้วย
                                รหัสเดิมที่เปลี่ยนเป็นนิติบุคคลใหม่แล้ว เปิดใบเสนอราคาใหม่ไม่ได้ (ไม่ส่ง @Action)
   รัน CrmAccount_Rules.sql ซ้ำภายหลัง ต้องรันไฟล์นี้ตามอีกครั้ง
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

/* ---------- A. เหตุผลหมดอายุยืนราคา ---------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Rc_CancelReason WHERE ReasonCode = 'EXPIRED')
    INSERT dbo.Rc_CancelReason (ReasonCode, ReasonText, StopRecall) VALUES ('EXPIRED', N'หมดอายุยืนราคา', 0);
GO

/* ---------- B. วงเงินเครดิต ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_AssertCredit
    @CustomerNo VARCHAR(20), @Extra DECIMAL(18,2) = 0, @Action NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NULLIF(@CustomerNo, '') IS NULL RETURN;
    DECLARE @succ VARCHAR(20) = (SELECT IntoNo FROM dbo.Cus_Succession WHERE FromNo = @CustomerNo);
    IF @succ IS NOT NULL AND @Action IS NULL
    BEGIN
        DECLARE @ms NVARCHAR(300) = N'ลูกค้ารหัสนี้เปลี่ยนเป็นนิติบุคคลใหม่ รหัส ' + @succ + N' แล้ว ออกใบใหม่ที่รหัส ' + @succ;
        THROW 50412, @ms, 1;
    END
    DECLARE @limit DECIMAL(18,2) = (SELECT CreditLimit FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo AND IsActive = 1);
    IF @limit IS NULL RETURN;
    DECLARE @open DECIMAL(18,2) = ISNULL((SELECT SUM(Amount) FROM dbo.v_Ac_OpenInvoice
        WHERE CustomerID = @CustomerNo
           OR CustomerID IN (SELECT FromNo FROM dbo.Cus_Succession WHERE IntoNo = @CustomerNo AND DebtMode = 'KEEP')), 0);
    IF @open + ISNULL(@Extra, 0) > @limit
    BEGIN
        DECLARE @m NVARCHAR(400) = N'หนี้คงค้างเกินวงเงินเครดิต ' + ISNULL(@Action, N'เปิดใบเสนอราคาใหม่ไม่ได้')
            + N' (ค้าง ' + FORMAT(@open, N'#,0') + N' + ใบนี้ ' + FORMAT(ISNULL(@Extra, 0), N'#,0') + N' เกินวงเงิน ' + FORMAT(@limit, N'#,0') + N' บาท)';
        THROW 50411, @m, 1;
    END
END;
GO
