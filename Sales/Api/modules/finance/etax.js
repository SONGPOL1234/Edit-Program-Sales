/* e-Tax Invoice / e-Receipt : สร้างชุดข้อมูลและ XML ตามโครง ETDA e-Tax v2.0 สำหรับส่งให้ผู้ให้บริการ / กรมสรรพากร
   อ่านอย่างเดียว ไม่เขียนลงฐาน
     GET /api/account/etax/iv/:no        ชุดข้อมูล JSON (Invoice)
     GET /api/account/etax/rv/:no        ชุดข้อมูล JSON (Receipt)
     GET /api/account/etax/iv/:no/xml    XML ใบกำกับภาษีอิเล็กทรอนิกส์
     GET /api/account/etax/rv/:no/xml    XML ใบเสร็จรับเงินอิเล็กทรอนิกส์
     GET /api/account/etax/iv/:no/pdf    PDF/A-3 ใบกำกับภาษี (ฝัง XML + จุดต่อลงนาม PAdES)
     GET /api/account/etax/rv/:no/pdf    PDF/A-3 ใบเสร็จรับเงิน (ฝัง XML + จุดต่อลงนาม PAdES)
   หมายเหตุ : การลงลายมือชื่อดิจิทัล (XML Signature) กับการส่ง Gateway กรมสรรพากร ต้องใช้ใบรับรอง (certificate)
   และ endpoint ของผู้ให้บริการที่ได้รับอนุญาต — ส่งเฉพาะชุดข้อมูลที่นี่ไปที่เครื่องมือ sign/ส่งของหน่วยงานจริง */
const express = require('express');
const { sql, pool } = require('../../db');
const { str, wrap, bad } = require('../../routes/util');
const { loadDetail } = require('./docs');
const { buildInvoicePdf, signHook } = require('../../lib/pdf-a3');

const router = express.Router();
const xml = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = v => (Math.round((Number(v) || 0) * 100) / 100).toFixed(2);
const docType = { iv: '388', rv: 'T01' };   // 388 = ใบกำกับภาษี, T01 = ใบเสร็จรับเงิน (รหัสตามระบบ e-Tax ที่ใช้)

async function seller() {
  const f = (await (await pool()).request().query(`SELECT * FROM dbo.Qt_FormSetting WHERE SettingID = 1`)).recordset[0] || {};
  return {
    id: str(f.TaxID, 20) || null,
    name: str(f.CompanyNameTh, 200) || '',
    nameEn: str(f.CompanyNameEn, 200) || '',
    address: str(f.AddressText, 500) || '',
    phone: str(f.TelText, 100) || '',
  };
}

async function buyer(cid) {
  if (!cid) return {};
  const r = (await (await pool()).request().input('C', sql.VarChar(20), cid).query(`
    SELECT p.AccountName, p.NameTH, p.CertificateName, p.TaxID, p.BranchNo FROM dbo.Cus_Party p
    WHERE p.CustomerNo = @C AND p.IsActive = 1 AND p.MergedInto IS NULL;
    SELECT TOP (1) a.AddressText, a.Province, a.PostCode FROM dbo.Cus_Address a
    JOIN dbo.Cus_Party p ON p.PartyID = a.PartyID AND p.CustomerNo = @C AND p.IsActive = 1
    WHERE a.AddrType = 'BILL' ORDER BY CASE WHEN a.IsDefault = 1 THEN 0 ELSE 1 END, a.AddressID;
  `)).recordsets;
  const p = r[0][0] || {};
  const a = r[1][0] || {};
  return {
    id: str(p.TaxID, 20) || null,
    branch: p.BranchNo == null ? null : str(p.BranchNo, 5),
    name: str(p.AccountName || p.CertificateName || p.NameTH, 200) || '',
    address: [str(a.AddressText, 500), str(a.Province, 100), str(a.PostCode, 5)].filter(Boolean).join(' '),
  };
}

async function packet(kind, no) {
  if (kind !== 'iv' && kind !== 'rv') bad('ชนิดต้องเป็น iv (ใบกำกับภาษี) หรือ rv (ใบเสร็จ)');
  if (!no) bad('กรุณาระบุเลขที่เอกสาร');
  const d = await loadDetail(kind, no);
  if (!d) bad('ไม่พบเอกสาร');
  const h = d.head;
  if (h.book === 'V') bad('เอกสารถูกยกเลิกแล้ว');
  const b = await buyer(h.cid);
  const s = await seller();
  const lines = (d.lines || []).map((l, i) => ({
    seq: i + 1,
    desc: str(l.desc, 255),
    unit: str(l.unit, 20),
    qty: Number(l.qty || 0),
    price: Number(l.price || 0),
    discPct: Number(l.discPct || 0),
    amount: Number(l.amount || 0),
  }));
  const vatPct = h.vatPct == null ? 7 : Number(h.vatPct);
  const base = Number(h.net || 0), vat = Number(h.vat || 0), grand = Number(h.grand || 0);
  return {
    docType: kind,
    docTypeCode: docType[kind],
    no: h.no,
    date: h.date,
    due: h.due || null,
    reference: {
      invoice: kind === 'rv' ? (h.invNo || h.ref || null) : (h.qn || h.po || null),
      po: h.po || null,
    },
    seller: s,
    buyer: b,
    currency: 'THB',
    vatPct,
    totals: {
      beforeDiscount: money(lines.reduce((a, l) => a + l.amount, 0)),
      discount: money(h.discount || 0),
      base: money(base),
      vat: money(vat),
      grand: money(grand),
      whtPct: h.whtPct == null ? null : Number(h.whtPct),
      wht: h.wht == null ? null : money(h.wht),
    },
    lines,
  };
}

function toXml(p) {
  const party = (tag, x) => `<${tag}>\n` +
    `  <TaxID>${xml(x.id || '')}</TaxID>\n` +
    (x.branch ? `  <BranchNo>${xml(x.branch)}</BranchNo>\n` : '') +
    `  <Name>${xml(x.name)}</Name>\n` +
    `  <Address>${xml(x.address)}</Address>\n` +
    `</${tag}>`;
  const lines = p.lines.map(l =>
    `  <LineRecord>\n` +
    `    <SequenceNumber>${l.seq}</SequenceNumber>\n` +
    `    <Item>${xml(l.desc)}</Item>\n` +
    (l.unit ? `    <Unit>${xml(l.unit)}</Unit>\n` : '') +
    `    <Quantity>${l.qty}</Quantity>\n` +
    `    <UnitPrice>${money(l.price)}</UnitPrice>\n` +
    (l.discPct ? `    <DiscountPercent>${l.discPct}</DiscountPercent>\n` : '') +
    `    <LineTotal>${money(l.amount)}</LineTotal>\n` +
    `  </LineRecord>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<ETDAInvoice xmlns="urn:etda:etaxinvoice:v2.0">\n` +
    `  <DocumentHeader>\n` +
    `    <DocumentTypeCode>${xml(p.docTypeCode)}</DocumentTypeCode>\n` +
    `    <DocumentType>${p.docType === 'iv' ? 'ใบกำกับภาษี' : 'ใบเสร็จรับเงิน'}</DocumentType>\n` +
    `    <DocumentNumber>${xml(p.no)}</DocumentNumber>\n` +
    `    <DocumentDate>${xml(p.date)}</DocumentDate>\n` +
    `    <TaxPointDate>${xml(p.date)}</TaxPointDate>\n` +
    `    <Currency>${p.currency}</Currency>\n` +
    `  </DocumentHeader>\n` +
    `  <ContractingParties>\n` +
    `    <Seller>\n${party('TradeParty', p.seller)}\n    </Seller>\n` +
    `    <Buyer>\n${party('TradeParty', p.buyer)}\n    </Buyer>\n` +
    `  </ContractingParties>\n` +
    `  <DocumentLines>\n${lines}\n  </DocumentLines>\n` +
    `  <TaxTotals>\n` +
    `    <BaseTotal>${money(p.totals.base)}</BaseTotal>\n` +
    `    <VatRate>${p.vatPct}</VatRate>\n` +
    `    <VatTotal>${money(p.totals.vat)}</VatTotal>\n` +
    `    <GrandTotal>${money(p.totals.grand)}</GrandTotal>\n` +
    `  </TaxTotals>\n` +
    (p.totals.whtPct != null ? `  <WithholdingTax>\n    <WhtRate>${p.totals.whtPct}</WhtRate>\n    <WhtTotal>${p.totals.wht || money(0)}</WhtTotal>\n  </WithholdingTax>\n` : '') +
    `  <!-- Signature : ลงลายมือชื่อดิจิทัลด้วยใบรับรองของผู้ขายก่อนส่งกรมสรรพากร -->\n` +
    `</ETDAInvoice>`;
}

/* เลขเอกสารมี / (เช่น IV01156/26) : ใช้ wildcard  เส้นที่ลงท้าย /xml /pdf ต้องมาก่อนเส้น JSON */
const noOf = req => { const v = req.params.no; const raw = Array.isArray(v) ? v.join('/') : String(v == null ? '' : v); try { return decodeURIComponent(raw).trim(); } catch (e) { return raw.trim(); } };

router.get('/etax/:kind/*no/xml', wrap(async (req, res) => {
  const p = await packet(req.params.kind, noOf(req));
  res.type('application/xml; charset=utf-8').send(toXml(p));
}));

/* PDF/A-3 พร้อม XML ฝัง : ใช้ทั้งปุ่มดาวน์โหลด และไฟล์แนบ e-Tax Invoice by Email (tools/outbox-worker.js) */
async function pdfOf(kind, no) {
  const p = await packet(kind, no);
  const signed = signHook(await buildInvoicePdf(p, { xml: toXml(p), xmlName: p.no + '.xml' }));
  return { no: p.no, buyer: p.buyer || {}, bytes: Buffer.from(signed.bytes), name: 'etax-' + String(p.no || 'etax').replace(/[/\\#?&%\s]+/g, '_') + '.pdf' };
}

router.get('/etax/:kind/*no/pdf', wrap(async (req, res) => {
  const f = await pdfOf(req.params.kind, noOf(req));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="' + f.name + '"');
  res.send(f.bytes);
}));

router.get('/etax/:kind/{*no}', wrap(async (req, res) => {
  res.json({ ok: true, ...(await packet(req.params.kind, noOf(req))) });
}));

module.exports = router;
module.exports.pdfOf = pdfOf;
module.exports.packet = packet;