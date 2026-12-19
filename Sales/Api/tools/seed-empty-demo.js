/* จำลองข้อมูลชุดละ 10 รายการ สำหรับส่วนที่ยังว่าง (alias / สัญญา / ใบสั่ง+ไฟล์ / ลูกค้ารอของ)
   รัน : node tools/seed-empty-demo.js
   ลบ : node tools/seed-empty-demo.js --wipe
   ข้อมูลทั้งหมดติดป้าย ZZSEED / QN880xx / PO-ZZSEED- */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pool, sql } = require('../db');

const TAG = 'ZZSEED';
const FILES_DIR = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', 'storage'));
const N = 10;
const wipeOnly = process.argv.includes('--wipe');

function pdfBuf(label) {
  return Buffer.from(`%PDF-1.1\n1 0 obj<< /Type /Catalog >>endobj\ntrailer<< /Info << /Title (${label}) >> >>\n%%EOF\n`);
}

async function wipe(p) {
  console.log('ลบข้อมูล ' + TAG + ' …');
  await p.request().query(`
    SET NOCOUNT ON;
    DECLARE @ids TABLE(ProductId INT);
    INSERT @ids SELECT ProductId FROM dbo.Pd_Product WHERE Sku LIKE '${TAG}-%';

    DELETE f FROM dbo.Pd_PoFile f WHERE f.VendorPONo LIKE 'PO-${TAG}-%';
    DELETE dbo.Pd_PoFileRemoved WHERE VendorPONo LIKE 'PO-${TAG}-%';

    DELETE rl FROM dbo.Pd_PoReceiptLine rl
      JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = rl.ReceiptId
      WHERE r.VendorPONo LIKE 'PO-${TAG}-%';
    DELETE dbo.Pd_PoReceipt WHERE VendorPONo LIKE 'PO-${TAG}-%';
    DELETE dbo.Pd_PurchaseOrderLine WHERE VendorPONo LIKE 'PO-${TAG}-%';
    DELETE dbo.Pd_PurchaseOrder WHERE VendorPONo LIKE 'PO-${TAG}-%';

    DELETE dbo.Pd_SupplierContract WHERE CreatedBy = N'${TAG}' OR Title LIKE N'%${TAG}%';

    DELETE a FROM dbo.Pd_ProductAlias a
      JOIN @ids i ON i.ProductId = a.ProductId;
    DELETE dbo.Pd_ProductAlias WHERE Description LIKE N'${TAG} %' OR Description = N'Digital Thermometer (product)';

    DELETE s FROM dbo.Pd_SaleLine s JOIN @ids i ON i.ProductId = s.ProductId;
    DELETE m FROM dbo.Pd_StockMove m JOIN @ids i ON i.ProductId = m.ProductId;
    DELETE g FROM dbo.Pd_GpApproval g JOIN @ids i ON i.ProductId = g.ProductId;
    DELETE r FROM dbo.Pd_ReorderFollow r JOIN @ids i ON i.ProductId = r.ProductId;
    DELETE sp FROM dbo.Pd_SupplierPrice sp JOIN @ids i ON i.ProductId = sp.ProductId;

    DELETE i FROM dbo.Qt_QuotationItem i WHERE i.QNNo LIKE 'QN880%/26';
    DELETE h FROM dbo.Qt_StatusHist h WHERE h.QNNo LIKE 'QN880%/26';
    DELETE dbo.Qt_Quotation WHERE QNNo LIKE 'QN880%/26';

    DELETE dbo.Pd_Product WHERE Sku LIKE '${TAG}-%';
  `);
  /* ไฟล์บนดิสก์ */
  const dir = path.join(FILES_DIR, 'po');
  if (fs.existsSync(dir)) {
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith('PO-' + TAG) || name.includes(TAG.toLowerCase())) {
        fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      }
    }
  }
  console.log('ลบแล้ว');
}

async function seed(p) {
  const cust = (await p.request().query(`
    SELECT TOP 1 CustomerNo, AccountName FROM dbo.Cus_Party
    WHERE IsActive = 1 AND MergedInto IS NULL ORDER BY CustomerNo`)).recordset[0];
  if (!cust) throw new Error('ไม่มีลูกค้าในฐาน');
  const sale = (await p.request().query(`
    SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID`)).recordset[0];
  if (!sale) throw new Error('ไม่มี Sale ในฐาน');
  const sups = (await p.request().query(`
    SELECT SupplierCode FROM dbo.Pd_Supplier WHERE Active = 1 ORDER BY SupplierCode`)).recordset.map(r => r.SupplierCode);
  if (sups.length < 1) throw new Error('ไม่มีผู้ขาย');

  const names = [
    'เทอร์โมมิเตอร์ดิจิทัล', 'เครื่องชั่งละเอียด', 'มัลติมิเตอร์', 'คาลิเปอร์ดิจิทัล', 'เกจวัดความดัน',
    'ไฮโกรมิเตอร์', 'เทอร์โมคัปเปิล Type K', 'บล็อกเกจ', 'ไมโครมิเตอร์นอก', 'เครื่องวัดความเรียบ',
  ];

  console.log('1) สินค้า 10 + รับเข้าสต็อก');
  const products = [];
  for (let i = 1; i <= N; i++) {
    const sku = `${TAG}-${String(i).padStart(2, '0')}`;
    const name = `${TAG} ${names[i - 1]}`;
    const sup = sups[(i - 1) % sups.length];
    const price = 5000 + i * 500;
    const r = await p.request()
      .input('Sku', sql.VarChar(20), sku)
      .input('ProductName', sql.NVarChar(200), name)
      .input('CategoryId', sql.TinyInt, 1)
      .input('Brand', sql.NVarChar(100), TAG)
      .input('Model', sql.NVarChar(100), `M${i}`)
      .input('Unit', sql.NVarChar(20), 'ชิ้น')
      .input('SupplierCode', sql.VarChar(10), sup)
      .input('ListPrice', sql.Decimal(14, 2), price)
      .input('ReorderPoint', sql.Decimal(12, 2), 5)
      .input('UsageCycleDays', sql.SmallInt, 0)
      .input('Active', sql.Bit, 1)
      .execute('dbo.sp_Pd_SaveProduct');
    const id = r.recordset && r.recordset[0] && Number(r.recordset[0].ProductId);
    if (!id) throw new Error('สร้างสินค้า ' + sku + ' ไม่ได้');
    products.push({ id, sku, name, price, supplier: sup });
    await p.request()
      .input('ProductId', sql.Int, products[i - 1].id)
      .input('Qty', sql.Decimal(12, 2), 20)
      .input('UnitCost', sql.Decimal(14, 4), 2000 + i * 100)
      .input('DocNo', sql.VarChar(30), `GR-${TAG}-${i}`)
      .input('Note', sql.NVarChar(300), `ยอดยกมาจำลอง ${TAG}`)
      .input('User', sql.NVarChar(50), TAG)
      .execute('dbo.sp_Pd_Receive');
  }
  console.log('   สินค้า', products.map(x => x.sku).join(', '));

  console.log('2) สัญญาผู้ขาย 10');
  for (let i = 1; i <= N; i++) {
    const sup = sups[(i - 1) % sups.length];
    const y = 2025 + (i % 2);
    await p.request()
      .input('S', sql.VarChar(10), sup)
      .input('Title', sql.NVarChar(200), `${TAG} สัญญากรอบราคา #${i}`)
      .input('Start', sql.Date, `${y}-01-01`)
      .input('End', sql.Date, `${y}-12-31`)
      .input('Amt', sql.Decimal(18, 2), 100000 * i)
      .input('Note', sql.NVarChar(400), `ข้อมูลจำลองชุดที่ ${i}`)
      .input('User', sql.NVarChar(50), TAG)
      .query(`INSERT dbo.Pd_SupplierContract (SupplierCode, Title, StartDate, EndDate, Amount, Note, CreatedBy)
              VALUES (@S, @Title, @Start, @End, @Amt, @Note, @User)`);
  }

  console.log('3) ใบสั่งซื้อ 10 + ไฟล์แนบ 10');
  for (let i = 1; i <= N; i++) {
    const no = `PO-${TAG}-${String(i).padStart(2, '0')}`;
    const prod = products[i - 1];
    const st = i <= 6 ? 'SENT' : (i <= 8 ? 'APPROVED' : 'DRAFT');
    await p.request()
      .input('No', sql.VarChar(20), no)
      .input('S', sql.VarChar(10), prod.supplier)
      .input('St', sql.VarChar(10), st)
      .input('User', sql.NVarChar(50), TAG)
      .query(`
        INSERT dbo.Pd_PurchaseOrder (VendorPONo, SupplierCode, PODate, ETA, Status, Remark, CreatedBy, Currency, FxEst, SentDate, SentBy)
        VALUES (@No, @S, CAST(GETDATE() AS DATE), DATEADD(DAY, 14, CAST(GETDATE() AS DATE)), @St,
                N'ใบสั่งจำลอง ${TAG}', @User, 'THB', 1,
                CASE WHEN @St IN ('SENT','PARTIAL','RECEIVED') THEN CAST(GETDATE() AS DATE) END,
                CASE WHEN @St IN ('SENT','PARTIAL','RECEIVED') THEN @User END)`);
    await p.request()
      .input('No', sql.VarChar(20), no)
      .input('Pid', sql.Int, prod.id)
      .input('Qty', sql.Decimal(12, 2), 10)
      .input('Cost', sql.Decimal(14, 4), 2000 + i * 100)
      .query(`
        INSERT dbo.Pd_PurchaseOrderLine (VendorPONo, [LineNo], ProductId, Qty, UnitCost, OrderCost, QtyReceived, LineKind, Description)
        VALUES (@No, 1, @Pid, @Qty, @Cost, @Cost, 0, 'S', NULL)`);

    const buf = pdfBuf(no);
    const rel = `po/${no}/${Date.now()}-${crypto.randomBytes(3).toString('hex')}.pdf`;
    const abs = path.join(FILES_DIR, rel);
    await fs.promises.mkdir(path.dirname(abs), { recursive: true });
    await fs.promises.writeFile(abs, buf);
    await p.request()
      .input('No', sql.VarChar(20), no)
      .input('Kind', sql.VarChar(10), i % 3 === 0 ? 'QUOTE' : 'PO')
      .input('Name', sql.NVarChar(200), `${no}.pdf`)
      .input('Path', sql.NVarChar(400), rel)
      .input('Type', sql.VarChar(50), 'application/pdf')
      .input('Size', sql.Int, buf.length)
      .input('User', sql.NVarChar(100), TAG)
      .query(`INSERT dbo.Pd_PoFile (VendorPONo, Kind, FileName, StoredPath, ContentType, SizeBytes, UploadedBy)
              VALUES (@No, @Kind, @Name, @Path, @Type, @Size, @User)`);
  }

  console.log('4) จับคู่ชื่อ Pd_ProductAlias 10');
  /* รายการที่ 1 จับคู่ชื่อจริงที่ยัง unmapped · ที่เหลือใช้ชื่อสินค้าจำลอง */
  const aliasRows = [
    { id: products[0].id, desc: 'Digital Thermometer (product)', model: '' },
    ...products.slice(1).map((pr, idx) => ({ id: pr.id, desc: pr.name, model: idx % 2 ? `M${idx + 2}` : '' })),
  ];
  /* เติมให้ครบ 10 ถ้า slice ไม่พอ */
  while (aliasRows.length < N) {
    const pr = products[aliasRows.length % products.length];
    aliasRows.push({ id: pr.id, desc: `${TAG} extra ${aliasRows.length}`, model: '' });
  }
  for (const a of aliasRows.slice(0, N)) {
    await p.request()
      .input('P', sql.Int, a.id)
      .input('D', sql.NVarChar(150), a.desc)
      .input('M', sql.NVarChar(100), a.model || '')
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.Pd_ProductAlias WHERE Description = @D AND Model = @M)
          INSERT dbo.Pd_ProductAlias (ProductId, Description, Model) VALUES (@P, @D, @M);
        ELSE
          UPDATE dbo.Pd_ProductAlias SET ProductId = @P WHERE Description = @D AND Model = @M;`);
  }

  console.log('5) ใบเสนอราคาสินค้าได้ PO แล้ว 10 (ลูกค้ารอของ / พร้อมส่ง)');
  for (let i = 1; i <= N; i++) {
    const qn = `QN880${String(i).padStart(2, '0')}/26`;
    const prod = products[i - 1];
    const alias = aliasRows[i - 1];
    const qty = 2 + (i % 3);
    await p.request()
      .input('No', sql.NVarChar(30), qn)
      .input('Cid', sql.VarChar(20), cust.CustomerNo)
      .input('Cname', sql.NVarChar(255), cust.AccountName)
      .input('Sale', sql.NVarChar(100), sale.SaleName)
      .input('Amt', sql.Decimal(18, 2), prod.price * qty)
      .query(`
        INSERT dbo.Qt_Quotation (
          QNNo, Revision, CustomerID, CustomerName, QuotationType, Subject, QuoPrice, CurrencyCode,
          ControlBy, QStatus, SourceType, InquiryDate, SubmitDate, CreatedBy, CreatedAt, UpdatedAt,
          IsReference, DiscountPerItem, SpecialDiscount)
        VALUES (
          @No, 0, @Cid, @Cname, N'Product', N'จำลอง ${TAG}', @Amt, 'THB',
          @Sale, N'PO_RECEIVED', N'M', CAST(GETDATE() AS DATE), CAST(GETDATE() AS DATE), N'${TAG}', SYSUTCDATETIME(), SYSUTCDATETIME(),
          0, 0, 0)`);
    await p.request()
      .input('No', sql.NVarChar(30), qn)
      .input('D', sql.NVarChar(150), alias.desc)
      .input('M', sql.NVarChar(100), alias.model || '')
      .input('Qty', sql.Decimal(12, 2), qty)
      .input('Price', sql.Decimal(14, 2), prod.price)
      .input('Po', sql.NVarChar(50), `CUST-PO-${TAG}-${i}`)
      .query(`
        INSERT dbo.Qt_QuotationItem (QNNo, LineNum, Description, Model, Qty, UnitPrice, LineStatus, PONo, PODate)
        VALUES (@No, 1, @D, @M, @Qty, @Price, 'JOB', @Po, CAST(GETDATE() AS DATE))`);
  }

  const counts = (await p.request().query(`
    SELECT
      products = (SELECT COUNT(*) FROM dbo.Pd_Product WHERE Sku LIKE '${TAG}-%'),
      contracts = (SELECT COUNT(*) FROM dbo.Pd_SupplierContract WHERE CreatedBy = N'${TAG}'),
      orders = (SELECT COUNT(*) FROM dbo.Pd_PurchaseOrder WHERE VendorPONo LIKE 'PO-${TAG}-%'),
      files = (SELECT COUNT(*) FROM dbo.Pd_PoFile WHERE VendorPONo LIKE 'PO-${TAG}-%'),
      aliases = (SELECT COUNT(*) FROM dbo.Pd_ProductAlias a
                 JOIN dbo.Pd_Product p ON p.ProductId = a.ProductId WHERE p.Sku LIKE '${TAG}-%'
                   OR a.Description = N'Digital Thermometer (product)'),
      quotes = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QNNo LIKE 'QN880%/26'),
      demand = (SELECT COUNT(*) FROM dbo.v_Pd_SalesDemand d
                JOIN dbo.Pd_Product p ON p.ProductId = d.ProductId WHERE p.Sku LIKE '${TAG}-%'),
      unmapped = (SELECT COUNT(*) FROM dbo.v_CL_ProductUnmapped)
  `)).recordset[0];
  console.log('\nสรุป seed', counts);
  console.log('ดูได้ที่: /product/alias.html · /product/ship.html · /product/today.html · /procurement/purchase.html#ct · #po · #dm');
}

(async () => {
  const p = await pool();
  const db = (await p.request().query('SELECT Db = DB_NAME(), Kit = OBJECT_ID(\'dbo.zz_TestKit\')')).recordset[0];
  console.log('ฐาน', db.Db, db.Kit ? '(TestKit)' : '');
  if (!db.Kit) {
    console.error('ปฏิเสธ: seed ได้เฉพาะฐานที่มี dbo.zz_TestKit');
    process.exit(2);
  }
  const docs = (await p.request().query(`SELECT ok = CASE WHEN OBJECT_ID('dbo.Pd_SupplierContract') IS NOT NULL AND OBJECT_ID('dbo.Pd_PoFile') IS NOT NULL THEN 1 ELSE 0 END`)).recordset[0];
  if (!docs.ok) {
    console.error('ยังไม่มีตารางสัญญา/ไฟล์ — รัน node tools/apply-procurement-docs.js ก่อน');
    process.exit(2);
  }
  await wipe(p);
  if (wipeOnly) { process.exit(0); return; }
  await seed(p);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
