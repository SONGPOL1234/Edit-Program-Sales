/* หน้าแรกตามบทบาท  ใช้ทั้งตอนเปิด / และแถบ "งานของคุณ" บน /home/
   มีหลายบทบาท : ผู้จัดการหรือผู้ดูแลไปเฝ้าระบบ แล้วบัญชี แล้ว Sale
   เจ้าหน้าที่อย่างเดียวไม่ถูกส่งไปที่เดียว เพราะมีทั้งคิวซ่อมและอบรม */
function homeDesk(roles) {
  const has = (...rs) => rs.some(r => (roles || []).includes(r));
  const ops = { href: "/ops/", title: "เฝ้าระบบ", text: "คิวงานของขาย บัญชี ซ่อม จัดซื้อ อบรม และปิดเดือน" };
  const fin = { href: "/finance/", title: "แผนกบัญชี", text: "ลูกหนี้ รับเงิน เครดิต และงานบัญชีที่ต้องทำ" };
  const sale = { href: "/my-work/", title: "งานของฉัน", text: "ใบที่ยังไม่ปิด งานที่ถึงกำหนด และใบแจ้งหนี้ที่ต้องทวง" };
  const visit = { href: "/m/", title: "ออกพบลูกค้า", text: "ดูลูกค้า 360 และบันทึกการติดตามบนมือถือ" };
  const repair = { href: "/repair/#queue", title: "คิวช่าง", text: "งานที่รับเครื่องแล้วและยังไม่ส่งคืน" };
  const train = { href: "/training/", title: "อบรม", text: "รุ่นอบรมและรายการที่จบแล้วยังเก็บเงินไม่ครบ" };
  if (has("SALES_MGR", "GM", "MD", "ADMIN")) return { go: ops.href, cards: [ops] };
  if (has("ACCOUNT")) return { go: fin.href, cards: [fin] };
  if (has("SALE")) return { go: sale.href, cards: [sale, visit] };
  if (has("STAFF")) return { go: null, cards: [repair, train] };
  return { go: null, cards: [] };
}
if (typeof module !== "undefined" && module.exports) module.exports = { homeDesk };
