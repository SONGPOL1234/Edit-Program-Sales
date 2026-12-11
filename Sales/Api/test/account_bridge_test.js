require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : หน้าการเงินอ่านเอกสารบัญชีจริงของ CalLAB ผ่าน Account_Bridge.sql (อ่านอย่างเดียว ไม่เขียนอะไร)
   - ลูกหนี้สอบเทียบใช้ยอดหัว IV หักใบลดหนี้ และ Due Date ในใบ
   - ภาษีขาย / ซื้อ / หัก ณ ที่จ่าย ตรงกับวิว   เจ้าหนี้และค่าใช้จ่ายเดิมโผล่แบบอ่านอย่างเดียว   เงินออกรวมทุกแหล่ง
   ต้องมีข้อมูลตัวอย่าง TestKit/Sample_Account_Data.sql
   รัน : npm run test:account-bridge     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = roles => ({ 'X-User': encodeURIComponent('ทดสอบบัญชีเดิม ' + roles), 'X-Roles': roles });
async function get(path, roles = 'ACCOUNT') {
  const r = await fetch(BASE + path, { headers: H(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const r2 = v => Math.round(Number(v || 0) * 100) / 100;
const sum = (rs, k) => r2(rs.reduce((a, x) => a + (+x[k] || 0), 0));

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit'), Iv = (SELECT COUNT(*) FROM dbo.v_CL_Invoice)")).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  if (!guard.Iv) { console.error('ไม่มีหัว IV : รัน TestKit/Sample_Account_Data.sql ก่อน'); process.exit(2); }
  try {
    console.log('สิทธิ์');
    for (const [path, roles, want] of [['account/tax', 'SALE', 403], ['account/payable', 'SALE', 403], ['account/expenses', 'STAFF', 403], ['account/tax', 'ACCOUNT', 200]]) {
      const r = await get(path, roles);
      ok(r.status === want, `${roles} เปิด /api/${path} ได้ ${want}`, r.status);
    }

    console.log('ลูกหนี้ใช้ยอดหัว IV จริง');
    const cn = (await p.request().query(`
      SELECT TOP (1) c.RefNo, c.Diff, v.Net, v.DueDate, o.Amount, o.Due, o.AmountSrc, o.DueSrc,
             Open1 = (SELECT SUM(UnitPrice) FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = c.RefNo AND t.TaxInvoiceNo IS NULL),
             All1 = (SELECT SUM(UnitPrice) FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = c.RefNo)
      FROM dbo.v_CL_CreditNote c
      JOIN dbo.v_CL_Invoice v ON v.InvoiceNo = c.RefNo
      LEFT JOIN dbo.v_Ac_OpenInvoice o ON o.InvoiceNo = c.RefNo AND o.Biz = 'CAL'
      WHERE c.RefKind = 'INV' AND c.Diff > 0`)).recordset[0];
    ok(cn && cn.AmountSrc === 'IV' && cn.DueSrc === 'IV', 'ใบที่มีหัว IV ใช้ยอดและวันครบกำหนดจากใบ', cn);
    if (cn) {
      const want = r2(Number(cn.Net) * Number(cn.Open1) / Number(cn.All1) - Number(cn.Diff));
      ok(r2(cn.Amount) === want, 'ยอดค้าง = Net ของ IV (ตามสัดส่วนเครื่องที่ยังไม่มี RV) − ใบลดหนี้', { got: cn.Amount, want });
      ok(String(cn.Due.toISOString()).slice(0, 10) === String(cn.DueDate.toISOString()).slice(0, 10), 'ครบกำหนด = Due Date ในใบ IV', { due: cn.Due, iv: cn.DueDate });
      const d = (await get('account/data?lines=0')).body;
      const i = d.fields.indexOf('InvoiceNo'), a = d.fields.indexOf('Amount');
      const row = d.rows.find(x => x[i] === cn.RefNo);
      ok(row && row[a] === r2(Number(cn.Net) - Number(cn.Diff)), '/account/data : ยอดใบ = Net ของ IV − ใบลดหนี้', { row, net: cn.Net, diff: cn.Diff });
      const fin = (await get('finance/invoice/api/' + encodeURIComponent(cn.RefNo))).body;
      ok(fin && fin.amount === r2(Number(cn.Net) - Number(cn.Diff)), '/finance/invoices : ยอดเดียวกัน', fin);
    }
    const disc = (await p.request().query(`
      SELECT TOP (1) v.InvoiceNo, v.Net, ItemSum = SUM(t.UnitPrice)
      FROM dbo.v_CL_Invoice v JOIN dbo.St_ItemTrack t ON t.InvoiceNo = v.InvoiceNo
      WHERE v.Discount > 0 AND NOT EXISTS (SELECT 1 FROM dbo.v_CL_CreditNote c WHERE c.RefNo = v.InvoiceNo)
      GROUP BY v.InvoiceNo, v.Net`)).recordset[0];
    if (disc) {
      const d = (await get('account/data?lines=0')).body;
      const i = d.fields.indexOf('InvoiceNo'), a = d.fields.indexOf('Amount');
      const row = d.rows.find(x => x[i] === disc.InvoiceNo);
      ok(row && row[a] === r2(disc.Net) && r2(disc.Net) < r2(disc.ItemSum), 'ส่วนลดท้ายใบ : ยอดใบต่ำกว่าผลรวมราคาเครื่อง', { row, disc });
    }

    console.log('ภาษี');
    const tax = (await get('account/tax')).body;
    const v = (await p.request().query(`
      SELECT Side, Vat = SUM(Vat) FROM dbo.v_Ac_VatMonth GROUP BY Side;
      SELECT Tax = ISNULL(SUM(Tax), 0) FROM dbo.v_Ac_WhtMonth;
      SELECT Vat = ISNULL(SUM(Vat), 0) FROM dbo.v_CL_TaxInvoice WHERE IsCancelled = 0;`)).recordsets;
    const side = k => r2((v[0].find(x => x.Side === k) || {}).Vat);
    ok(sum(tax.rows, 'vat') === side('OUT'), 'ภาษีขายรวม = วิว', { api: sum(tax.rows, 'vat'), db: side('OUT') });
    ok(sum(tax.input, 'vat') === side('IN') && side('IN') > 0, 'ภาษีซื้อรวม = วิว', { api: sum(tax.input, 'vat'), db: side('IN') });
    ok(sum(tax.wht, 'tax') === r2(v[1][0].Tax) && tax.wht.some(x => x.formName === 'ภ.ง.ด.3') && tax.wht.some(x => x.formName === 'ภ.ง.ด.53'), 'หัก ณ ที่จ่ายแยก ภ.ง.ด.3 / 53', tax.wht);
    ok(sum(tax.rows, 'vat') < r2(v[2][0].Vat), 'ใบลดหนี้ที่อ้าง RV ลดภาษีขาย', { api: sum(tax.rows, 'vat'), rv: v[2][0].Vat });
    const ft = (await get('finance/tax')).body;
    ok(sum(ft.rows, 'vat') === side('OUT'), '/finance/tax ใช้วิวเดียวกัน', { api: sum(ft.rows, 'vat'), db: side('OUT') });

    console.log('เจ้าหนี้เดิม (อ่านอย่างเดียว)');
    const ap = (await get('account/payable')).body.rows.filter(x => x.src === 'CALLAB');
    const apDb = (await p.request().query(`SELECT n = COUNT(*), Paid = SUM(CAST(IsPaid AS INT)) FROM dbo.v_Ac_PayableAll WHERE Src = 'CALLAB'`)).recordset[0];
    ok(ap.length === apDb.n && ap.length > 0, 'AP เดิมโผล่ในหน้าเจ้าหนี้', { api: ap.length, db: apDb.n });
    ok(ap.filter(x => x.isPaid).length === apDb.Paid && ap.every(x => x.id === null), 'จ่ายแล้วเมื่อมี PM อ้าง และไม่มี id ให้บันทึกจ่าย', ap.map(x => [x.doc, x.isPaid, x.id]));
    const r = await fetch(BASE + 'account/payable', { method: 'POST', headers: { ...H('ACCOUNT'), 'Content-Type': 'application/json' }, body: JSON.stringify({ id: null, paid: '2026-01-01' }) });
    ok(r.status === 400, 'บันทึกจ่าย AP เดิมจากหน้านี้ไม่ได้', r.status);
    const apSum = (await p.request().query(`SELECT Amt = SUM(Grand), Wht = SUM(Wht) FROM dbo.v_CL_Payable a
      WHERE NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrder h WHERE h.VendorPONo = a.PONo)`)).recordset[0];
    ok(sum(ap, 'amount') === r2(apSum.Amt) && r2(apSum.Wht) > 0, 'ยอด AP = รวม VAT หัก ณ ที่จ่าย (Grand ในใบ)', { api: sum(ap, 'amount'), db: apSum });

    console.log('ค่าใช้จ่ายเดิม (EI / EE)');
    const ex = (await get('account/expenses')).body;
    const exDb = (await p.request().query(`SELECT Src, n = COUNT(*), Amt = SUM(Amount) FROM dbo.v_CL_Expense WHERE ExpDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE)) GROUP BY Src`)).recordset;
    for (const s of ['EI', 'EE']) {
      const mine = ex.rows.filter(x => x.src === s);
      const db = exDb.find(x => x.Src === s) || { n: 0, Amt: 0 };
      ok(mine.length === db.n && db.n > 0 && sum(mine, 'amount') === r2(db.Amt), `${s} ครบและยอดตรง`, { api: mine.length, db });
    }
    ok(ex.rows.filter(x => x.src !== 'BOOK').every(x => x.id === null && x.expCode), 'ของเดิมไม่มี id (แก้ / ยกเลิกไม่ได้) และมีรหัสค่าใช้จ่าย');

    console.log('เงินออกรวมทุกแหล่ง');
    const co = (await p.request().query(`
      SELECT TOP (1) Month = CONVERT(CHAR(7), PaidDate, 23), Amt = SUM(Amount), Y = YEAR(PaidDate), M = MONTH(PaidDate)
      FROM dbo.v_Ac_CashOut WHERE Src IN ('PM', 'EI', 'EE') GROUP BY CONVERT(CHAR(7), PaidDate, 23), YEAR(PaidDate), MONTH(PaidDate) ORDER BY 1 DESC`)).recordset[0];
    const all = (await p.request().input('M', co.Month).query(`SELECT Amt = SUM(Amount) FROM dbo.v_Ac_CashOut WHERE CONVERT(CHAR(7), PaidDate, 23) = @M`)).recordset[0];
    const cf = (await get('finance/cash-flow')).body.rows.find(x => x.id === co.Month);
    ok(cf && r2(cf.outflow) === r2(all.Amt), 'กระแสเงินสด : เงินออก = v_Ac_CashOut', { cf, db: all.Amt });
    const bg = (await get('account/budget?year=' + co.Y)).body.months.find(x => x.month === co.M);
    ok(bg && r2(bg.expense) === r2(all.Amt), 'งบประมาณ : จ่ายจริง = v_Ac_CashOut', { bg, db: all.Amt });
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.stack);
  } finally {
    console.log(`\nผล : ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
