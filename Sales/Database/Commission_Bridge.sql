/* ปิด gap ของค่าคอมมิชชันปลายเดือน (B2)
   ตัวคำนวณ sp_Cus_CalculateCommission กับหน้าบริหาร / กติกาอนุมัติใน CrmAccount_Rules.sql มีครบแล้ว
   สิ่งที่ยังขาดคือ "ข้อมูลตัวแทน" ทำให้ค่าคอมออกมาเป็น 0 :
     1) Cus_AgentProfile ยังไม่มีแถวสำหรับลูกค้าที่ถูกตั้งเป็น BROKER / FREELANCE แล้ว
     2) ใบที่ออกบิลแล้วยังไม่ได้ผูก End User -> Agent ผ่าน Cus_AgentLink (ผูกในหน้า Recall / ลูกค้า)
   สคริปต์นี้รันซ้ำได้  ไม่เดาค่าตัวเลขจาก tblCommission ของ CalLAB (คนละโมเดล) แต่
     - สร้าง Profile ให้ตัวแทนทุกรายที่ยังไม่มี (WHT เริ่ม 3% สำหรับ Freelance ตามข้อกำหนด)
     - เปิดวิวช่องว่างให้บัญชีเห็นรายการที่ออกบิลแล้วแต่ยังไม่ผูกตัวแทน
   รัน:  sqlcmd -S .\SQLEXPRESS -E -d CalLAB -I -f 65001 -i Commission_Bridge.sql */
SET NOCOUNT ON;
GO

/* 1) เติม Cus_AgentProfile ให้ทุกรายที่เป็น BROKER / FREELANCE แต่ยังไม่มีแถว
      CommissionPct ปล่อยว่าง (ให้ไปผูก/กรอกที่หน้า commission)  WHTPct เริ่ม 3% สำหรับ Freelance */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_SyncAgentProfileFromCalLAB
AS
BEGIN
    SET NOCOUNT ON;
    INSERT dbo.Cus_AgentProfile (PartyID, WHTPct)
    SELECT p.PartyID, CASE WHEN p.PartyType = 'FREELANCE' THEN 3 END
    FROM dbo.Cus_Party p
    WHERE p.PartyType IN ('BROKER','FREELANCE')
      AND p.IsActive = 1
      AND NOT EXISTS (SELECT 1 FROM dbo.Cus_AgentProfile ap WHERE ap.PartyID = p.PartyID);

    /* Freelance ที่มี Profile อยู่แล้วแต่ยังไม่มี WHTPct ให้ตั้ง 3 (ปรับได้ภายหลังที่หน้า commission) */
    UPDATE ap SET ap.WHTPct = 3
    FROM dbo.Cus_AgentProfile ap
    JOIN dbo.Cus_Party p ON p.PartyID = ap.PartyID
    WHERE p.PartyType = 'FREELANCE' AND ap.WHTPct IS NULL;

    SELECT Profiles = @@ROWCOUNT, SyncedAt = SYSDATETIME();
END;
GO

/* 2) ช่องว่างค่าคอม : ใบที่ออกบิลแล้วในเดือน (ฐานของ sp_Cus_CalculateCommission) แต่ยังไม่มีตัวแทนผูกอยู่
      บัญชีใช้รายการนี้ไล่ผูกตัวแทน  ค่าคอมจะเริ่มออกเมื่อผูกครบและตัวแทนมี CommissionPct > 0 */
CREATE OR ALTER VIEW dbo.v_Cus_CommissionGap
AS
SELECT q.InvoiceNo AS DocNo, q.InvoiceDate AS DocDate, q.CustomerID, q.CustomerName, q.QuoPrice AS BaseAmount,
       HasAgent = CASE WHEN EXISTS (
           SELECT 1 FROM dbo.Cus_AgentLink l
           JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID AND u.CustomerNo = q.CustomerID AND u.PartyType = 'USER'
           WHERE l.EndDate IS NULL) THEN 1 ELSE 0 END
FROM dbo.Qt_Quotation q
WHERE NULLIF(LTRIM(RTRIM(q.InvoiceNo)), N'') IS NOT NULL
  AND QNNo IS NOT NULL;
GO

/* 3) เดือนที่ออกบิลแล้วยังไม่มีตัวแทน : กลุ่มรายการให้เห็นภาพรวมว่าต้องผูกอีกเท่าไร */
CREATE OR ALTER VIEW dbo.v_Cus_CommissionGapMonth
AS
SELECT Month = CONVERT(CHAR(7), q.InvoiceDate, 23),
       Docs = COUNT(*),
       Amount = SUM(q.QuoPrice),
       MissingLink = SUM(CASE WHEN lk.Linked IS NULL THEN 1 ELSE 0 END)
FROM dbo.Qt_Quotation q
/* SUM ครอบ subquery ไม่ได้ (Msg 130) จึงหาว่ามีตัวแทนผูกอยู่หรือไม่ก่อน แล้วค่อยนับ */
OUTER APPLY (SELECT TOP (1) Linked = 1 FROM dbo.Cus_AgentLink l
             JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID AND u.CustomerNo = q.CustomerID AND u.PartyType = 'USER'
             WHERE l.EndDate IS NULL) lk
WHERE NULLIF(LTRIM(RTRIM(q.InvoiceNo)), N'') IS NOT NULL
GROUP BY CONVERT(CHAR(7), q.InvoiceDate, 23);
GO

/* ตรวจหลังรัน
EXEC dbo.sp_Cus_SyncAgentProfileFromCalLAB;
SELECT TOP 20 * FROM dbo.v_Cus_CommissionGap ORDER BY DocDate DESC;
SELECT * FROM dbo.v_Cus_CommissionGapMonth ORDER BY Month DESC;
*/