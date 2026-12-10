/* ตัวช่วยเอางานเข้าคิว outbox (transactional outbox) ใช้ร่วมกับ worker tools/outbox-worker.js
   ติดตั้งก่อนใช้: รัน Database/Outbox.sql  (ตาราง Sys_Outbox + proc sp_Sys_OutboxEnqueue) */
const { sql, pool } = require('../db');

async function enqueue(eventType, refNo, payload) {
  await (await pool()).request()
    .input('EventType', sql.NVarChar(50), eventType)
    .input('RefNo', sql.NVarChar(100), refNo)
    .input('Payload', sql.NVarChar(sql.MAX), JSON.stringify(payload))
    .query('EXEC dbo.sp_Sys_OutboxEnqueue @EventType = @EventType, @RefNo = @RefNo, @Payload = @Payload;');
}

module.exports = { enqueue };