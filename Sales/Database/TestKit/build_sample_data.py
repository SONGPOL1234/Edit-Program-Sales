"""สร้าง Sample_CalLAB_Data.sql : ข้อมูลตัวอย่างในตารางเดิมของ CalLAB สำหรับฐานทดสอบ

ที่มา : Recall/CalibrationRecall_2026  xxx.XLSX และ Recall/CalibrationRecall_2027  xxx.XLSX (ชีต Recall Detail)
        Customer/Customer.XLSX (ประเภทลูกค้า End Users / Broker)
โครงตาราง : Database/CalLAB_Create.sql  (ช่อง NOT NULL ที่ไม่มีค่าในไฟล์ เติมค่าว่างตามชนิดให้อัตโนมัติ)

รัน : python -I build_sample_data.py              (จากโฟลเดอร์ใดก็ได้)
      python -I build_sample_data.py --customers 300 --max-rows 8000 --asof 2026-12-05

ผลที่ได้
  - ลูกค้าปลายทางที่สุ่ม (seed คงที่ ได้ชุดเดิมทุกครั้ง) พร้อมเครื่องทุกเครื่องของลูกค้านั้นทั้ง 2 ปี
    เครื่องที่อยู่ทั้ง 2 ไฟล์ = กลับมาสอบเทียบแล้ว  อยู่แค่ปี 2026 = ยังค้าง Recall
  - ใบเสนอราคา + รายการ, Work Order, ใบส่งคืน, IV, RV ตามขั้นงานจริง
  - งาน 120 วันล่าสุดตัดขั้นงานให้ค้างคละกัน (ไว้ทดสอบ Status Checking)
  - QN เพิ่ม : QN Recall รอ PO, QN ไม่ได้งาน, งานซ่อม / อบรม / สินค้า / เช่า (ทดสอบ KPI กลุ่ม 2 และ Rental ที่ไม่นับยอด)
"""
import argparse, datetime as dt, hashlib, os, random, re, sys
from collections import Counter, defaultdict

import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
SALES = os.path.abspath(os.path.join(HERE, "..", ".."))

ap = argparse.ArgumentParser()
ap.add_argument("--customers", type=int, default=200, help="จำนวนลูกค้าปลายทางที่สุ่ม")
ap.add_argument("--max-rows", type=int, default=5000, help="จำนวนเครื่อง (แถว Instrument) สูงสุด")
ap.add_argument("--asof", default=dt.date.today().isoformat(), help="วันที่ถือเป็นวันนี้ ใช้ตัดขั้นงานที่ค้าง")
ap.add_argument("--seed", type=int, default=20261205)
ap.add_argument("--out", default=os.path.join(HERE, "Sample_CalLAB_Data.sql"))
args = ap.parse_args()
ASOF = dt.date.fromisoformat(args.asof)
rnd = random.Random(args.seed)


def h(s, mod):
    """ค่าสุ่มคงที่จากข้อความ (ไม่ขึ้นกับลำดับ)"""
    return int(hashlib.md5(str(s).encode("utf-8")).hexdigest(), 16) % mod


# ---------------------------------------------------------------- โครงตารางจาก CalLAB_Create.sql
schema = {}
cur = None
for line in open(os.path.join(SALES, "Database", "CalLAB_Create.sql"), encoding="utf-8-sig"):
    m = re.match(r"\s*CREATE TABLE dbo\.\[(.+?)\] \(", line)
    if m:
        cur = schema.setdefault(m.group(1), {})
        continue
    if cur is not None:
        m = re.match(r"\s*\[(.+?)\] (\w+)(?:\((\w+)(?:,\s*\d+)?\))?( IDENTITY\(\d+,\d+\))? (NOT NULL|NULL)", line)
        if m:
            name, typ, ln, ident, nul = m.groups()
            cur[name] = dict(type=typ.upper(), len=(int(ln) if ln and ln.isdigit() else None),
                             identity=bool(ident), notnull=(nul == "NOT NULL"))
        elif re.match(r"\s*\);", line):
            cur = None


def default(col):
    t = col["type"]
    if t in ("NVARCHAR", "VARCHAR", "NCHAR", "CHAR", "NTEXT", "TEXT"):
        return ""
    if t in ("DATETIME", "SMALLDATETIME", "DATE", "DATETIME2"):
        return dt.datetime(1900, 1, 1)
    return 0


def lit(v, col):
    if v is None:
        return "NULL"
    t = col["type"]
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (dt.datetime, dt.date)):
        if t in ("NVARCHAR", "VARCHAR"):          # วันที่เก็บเป็นข้อความแบบระบบเดิม dd/MM/yyyy
            return "N'" + v.strftime("%d/%m/%Y") + "'"
        return "'" + v.strftime("%Y%m%d") + "'"
    if isinstance(v, (int, float)) and t not in ("NVARCHAR", "VARCHAR", "NTEXT", "TEXT", "NCHAR", "CHAR"):
        return repr(round(v, 2)) if isinstance(v, float) else str(v)
    s = re.sub(r"[\r\n]+", " ", str(v)).strip()
    if col["len"]:
        s = s[: col["len"]]
    return "N'" + s.replace("'", "''") + "'"


tables = defaultdict(list)   # ชื่อตาราง -> [dict]


def add(table, **row):
    unknown = set(row) - set(schema[table])
    if unknown:
        sys.exit(f"{table}: ไม่มีคอลัมน์ {unknown} ใน CalLAB_Create.sql")
    tables[table].append(row)


# ---------------------------------------------------------------- อ่าน Excel
def load(path):
    wb = openpyxl.load_workbook(path, read_only=True)
    ws = wb["Recall Detail"]
    it = ws.iter_rows(values_only=True)
    head = [str(x).strip() if x else "" for x in next(it)]
    ix = {k: head.index(k) for k in head if k}
    out = []
    for r in it:
        if not r[ix["Receive No."]] or not r[ix["Cal. ID"]]:
            continue
        out.append({k: r[i] for k, i in ix.items()})
    return out


def to_date(v):
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    if v:
        for f in ("%d/%m/%Y", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
            try:
                return dt.datetime.strptime(str(v).strip(), f).date()
            except ValueError:
                pass
    return None


print("อ่าน Excel ...", file=sys.stderr)
y26 = load(os.path.join(SALES, "Recall", "CalibrationRecall_2026  xxx.XLSX"))
y27 = load(os.path.join(SALES, "Recall", "CalibrationRecall_2027  xxx.XLSX"))
ctype = {}
try:
    wb = openpyxl.load_workbook(os.path.join(SALES, "Customer", "Customer.XLSX"), read_only=True)
    for r in wb.worksheets[0].iter_rows(min_row=2, values_only=True):
        if r[0]:
            ctype[re.sub(r"\s+", " ", str(r[0])).strip().upper()] = (r[2] or "").strip()
except FileNotFoundError:
    pass

# ---------------------------------------------------------------- สุ่มลูกค้า
ids27 = {r["Cal. ID"] for r in y27}
by_eu = defaultdict(list)
for r in y26 + y27:
    by_eu[r["End User Name"]].append(r)
# ให้ทุก Sale มีลูกค้า : สุ่มแยกตาม Sale ที่ดูแลมากที่สุด
eu_sale = {eu: Counter(re.sub(r"\s+", " ", x["Sale Name"] or "") for x in rows).most_common(1)[0][0]
           for eu, rows in by_eu.items()}
per_sale = defaultdict(list)
for eu in sorted(by_eu):
    per_sale[eu_sale[eu]].append(eu)
chosen, total = [], 0
pools = {s: rnd.sample(v, len(v)) for s, v in per_sale.items()}
while len(chosen) < args.customers and any(pools.values()):
    for s in sorted(pools):
        if pools[s] and len(chosen) < args.customers:
            eu = pools[s].pop()
            n = len(by_eu[eu])
            if n > 400 or total + n > args.max_rows:      # ลูกค้ารายใหญ่มาก ข้ามไป ให้ได้ลูกค้าหลายราย
                continue
            chosen.append(eu)
            total += n
rows = [r for eu in chosen for r in by_eu[eu]]
rows.sort(key=lambda r: (to_date(r["Rec. Date"]) or dt.date(1900, 1, 1), r["Receive No."], r["Cal. ID"]))
print(f"ลูกค้าปลายทาง {len(chosen)} ราย  เครื่อง {len(rows)} แถว", file=sys.stderr)


def num(v):
    """ตัวเลขแรกในช่อง (บางช่องมีหลายค่า เช่น '760.0, 29000.0')"""
    if isinstance(v, (int, float)):
        return float(v)
    m = re.search(r"-?\d+(?:\.\d+)?", str(v or "").replace(",", " "))
    return float(m.group()) if m else None


def norm(s):
    return re.sub(r"[\s.]+", "", (s or "")).lower()


# ---------------------------------------------------------------- Technical (Sale + พนักงานแล็บ)
sale_forms = defaultdict(Counter)
for r in rows:
    if r["Sale Name"]:
        sale_forms[norm(r["Sale Name"])][re.sub(r"\s+", " ", r["Sale Name"]).strip()] += 1
tech = {}            # norm name -> TechId
for i, k in enumerate(sorted(sale_forms, key=lambda k: -sum(sale_forms[k].values())), start=1):
    tid = f"S{i:02d}"
    tech[k] = tid
    name = sale_forms[k].most_common(1)[0][0]
    add("Technical", TechId=tid, TechName=name, Position="Sales Executive", Department="Sales",
        TechStatus=True, UserGroupName="Sales", EmailAddress=f"sale{i:02d}@example.com", Nickname=f"S{i:02d}")
# เซลล์กลุ่ม 2 (ซ่อม / อบรม / สินค้า) ชื่อทดสอบ ใช้แทน sales A / sales B
G2 = [("G01", "Test Sale Repair"), ("G02", "Test Sale Product")]
for tid, name in G2:
    add("Technical", TechId=tid, TechName=name, Position="Sales Executive", Department="Sales (Repair/Training/Product)",
        TechStatus=True, UserGroupName="Sales", EmailAddress=f"{tid.lower()}@example.com", Nickname=tid)
LAB = [("L01", "Test Lab Engineer 1"), ("L02", "Test Lab Engineer 2"), ("L03", "Test Trainer")]
for tid, name in LAB:
    add("Technical", TechId=tid, TechName=name, Position="Calibration Engineer", Department="Laboratory",
        TechStatus=True, UserGroupName="Lab", EmailAddress=f"{tid.lower()}@example.com", Nickname=tid)
FALLBACK_SALE = next(iter(tech.values()))


def sale_id(name):
    return tech.get(norm(name), FALLBACK_SALE)


# ---------------------------------------------------------------- Customer + Contact + Description
senders_of = defaultdict(set)
for r in rows:
    if r["Sender Name"] != r["End User Name"]:
        senders_of[r["Sender Name"]].add(r["End User Name"])
cust_sale = defaultdict(Counter)
for r in rows:
    for who in (r["Sender Name"], r["End User Name"]):
        if r["Sale Name"]:
            cust_sale[who][sale_id(r["Sale Name"])] += 1
cust = {}
for i, name in enumerate(sorted({r["Sender Name"] for r in rows} | {r["End User Name"] for r in rows}), start=1):
    cid = f"C{i:05d}"
    cust[name] = cid
    t = ctype.get(re.sub(r"\s+", " ", name).strip().upper()) or ("Broker" if name in senders_of else "End Users")
    tid = cust_sale[name].most_common(1)[0][0] if cust_sale[name] else FALLBACK_SALE
    add("Customer", CustomerID=cid, CustomerNo=f"CN{i:05d}", CustomerName=name, CustomerNameEng=name,
        Address="(test address)", CustomerType=t, ClientType=t, CustomerStatus=True, TechId=tid,
        CustomerEmail=f"customer{i:05d}@example.com", TaxNo=f"{h(name, 10**13):013d}")
    # ContactID ใส่เอง (IDENTITY_INSERT) ให้รันซ้ำแล้วได้รหัสเดิม : sync จับคู่ผู้ติดต่อด้วย ContactID
    add("Contact", ContactID=i, IDnumber=cid, PrefixC="Khun ", FirstName=f"Contact{i:05d}", LastName="Test",
        PositionC="Purchasing", PhoneC="02-000-0000", EmailC=f"contact{i:05d}@example.com", DefaultC=True)

desc = {}
for r in rows:
    d = re.sub(r"\s+", " ", str(r["Description"] or "")).strip() or "-"
    if d not in desc:
        desc[d] = f"D{len(desc) + 1:07d}"          # 8 ตัว ใส่ได้ทั้ง Description (9) และ QuotationItem (8)
        add("Description", DescriptionId=desc[d], DescriptionName=d, Price=0, DescriptionStatus=True)

# ---------------------------------------------------------------- Instrument / History / งานตามขั้น
qn_rows = defaultdict(list)
rn_seq = {}
order_seq = 0
certs = set()
STAGE_NAMES = ["RECV", "INLAB", "CERT", "RETURNED", "IV", "PAID"]


def stage_of(rn, rec):
    """ขั้นงานล่าสุดของใบรับ : งานเก่ากว่า 120 วัน = จบแล้ว ที่ใหม่กว่าคละขั้นให้ค้าง"""
    if rec is None or (ASOF - rec).days > 120:
        return 5
    return [0, 1, 2, 3, 4, 4, 5, 5][h(rn, 8)]


for r in rows:
    order_seq += 1
    oid = f"OR{order_seq:08d}"
    rn = r["Receive No."]
    rec = to_date(r["Rec. Date"])
    cal = to_date(r["Cal. Date"]) or rec
    due = to_date(r["Due. Date"])
    stage = stage_of(rn, rec)
    if rn not in rn_seq:
        rn_seq[rn] = len(rn_seq) + 1
    seq, yy = rn_seq[rn], rn[-2:]
    s_name = r["Sender Name"]
    e_name = r["End User Name"]
    # บางแถวมีหลาย QN ("QN02489/25, QN13059/25") ใช้ตัวแรก
    m = re.search(r"QN\d+/\d\d", str(r["QN No."] or ""))
    qn = m.group() if m else None
    issue_no = f"DO{seq:05d}/{yy}" if stage >= 3 else None
    iv_no = f"IV{seq:05d}/{yy}" if stage >= 4 else None
    cert = r["Cert. No."] if stage >= 2 else None
    # IN-LAB / ON-SITE / SUB-CONT  (เครื่องแรกของค่าที่มีหลายแบบ)
    svc = str(r["Status"] or "IN-LAB").split(",")[0].strip()
    qty = num(r.get("Qty (xxx)")) or 1
    cost = num(r.get("Quo. Cost (xxx)"))
    unit = round(cost / qty, 2) if cost else None
    add("Instrument", OrderNo=oid, ReceiveNo=rn, ReceiveDate=rec, ReceiveBy="Test Receiver",
        CustomerID=cust[s_name], CustomerIDCert=(cust[e_name] if e_name != s_name else ""),
        CalLab=r["Cal. ID"], AssetNo=None, SerialNo=r["Serial No."], DescriptionName=desc[re.sub(r"\s+", " ", str(r["Description"] or "")).strip() or "-"],
        Model=r["Model"], Manuf=r["Manuf."], Type=svc, Servicetype=svc, CalInterval=12, CalCost=unit,
        CertNo=cert, FinishDate=(cal if stage >= 2 else None), NextDate=(due if stage >= 2 else None),
        IssueNo=issue_no, IssueDate=(cal + dt.timedelta(days=2) if stage >= 3 else None),
        Invoice=iv_no, InvoiceDate=(cal + dt.timedelta(days=3) if stage >= 4 else None),
        QuotationNo=qn, Compleate=(stage >= 3), LabNo="01", CertLocation="", QuotationNoNew="",
        Status=STAGE_NAMES[stage], UrgentCase=False, ReturnCert=False, Chk17025=True, Chk17025_ANAB=False)
    if stage >= 1:
        add("Workorder", ItemOrder="1", OrderNo=oid, WorkOrder=f"WO{order_seq:08d}"[:15], TechId=LAB[h(oid, 2)][0],
            DateIssue=(rec + dt.timedelta(days=1)) if rec else None, StartDate=(rec + dt.timedelta(days=1)) if rec else None,
            FinishDate=(cal if stage >= 2 else None), Status=("Finish" if stage >= 2 else "In Process"), Pass=(stage >= 2), Fail=False)
    if cert and cert not in certs:
        certs.add(cert)
        add("History", CertNo=cert, CustomerID=cust[e_name], TechID=LAB[h(cert, 2)][0], CalCost=unit,
            CalDate=cal, NextDate=due, DateIssue=(cal + dt.timedelta(days=1)) if cal else None, OrderNo=oid,
            CalResult="Pass", LabName=str(cert)[:2], Temp="23", Rh="50")
    if qn:
        qn_rows[qn].append(dict(row=r, oid=oid, unit=unit, iv=iv_no, cal=cal, stage=stage, seq=seq, yy=yy, issue=issue_no))

# ใบส่งคืน + IV (tblDelivery ไม่ใช้เป็น IV ในข้อมูลนี้ เก็บเฉพาะใบส่งคืน) และ RV (tblInvoice/tblInvoiceList)
done_rn = set()
for r_ in tables["Instrument"]:
    rn = r_["ReceiveNo"]
    st = STAGE_NAMES.index(r_["Status"])
    if st >= 3 and rn not in done_rn:
        done_rn.add(rn)
        add("tblDelivery", IssueNo=r_["IssueNo"], IssueDate=r_["IssueDate"], CustomerID=r_["CustomerID"],
            QuotationNo=r_["QuotationNo"], ReceiveNo=rn, Subject="Calibration Fee", ChkDiscountUnit=False,
            PayMoney=(st >= 5), WHTax=3, Comments="", Billed=(st >= 4))
rv_by_rn = {}
for r_ in tables["Instrument"]:
    if STAGE_NAMES.index(r_["Status"]) < 5:
        continue
    rn = r_["ReceiveNo"]
    if rn not in rv_by_rn:
        rv = "RV" + r_["Invoice"][2:]
        rv_by_rn[rn] = [rv, 0, 0.0]
        add("tblInvoice", InvoiceNo=rv, Date_out=r_["InvoiceDate"] + dt.timedelta(days=30), CustomerID=r_["CustomerID"],
            Vat=7, RefNo=r_["Invoice"], Subject="Calibration Fee", Cash=False, Cheque=False, Others=False,
            Transfers=True, ChkDiscountUnit=False, WHTax=3, PayMoney=True, DisableInv=False, AccSignID="L01")
    rv_by_rn[rn][1] += 1
    rv_by_rn[rn][2] += r_["CalCost"] or 0
    add("tblInvoiceList", InvoiceNo=rv_by_rn[rn][0], ItemNo=rv_by_rn[rn][1], OrderNo=r_["OrderNo"], Qty=1,
        Price=r_["CalCost"] or 0, Unit="Unit")
for inv in tables["tblInvoice"]:
    tot = round(rv_by_rn[next(k for k, v in rv_by_rn.items() if v[0] == inv["InvoiceNo"])][2], 2)
    inv.update(TotalPrice=tot, VatPrice=round(tot * 0.07, 2), GrandTotalPrice=round(tot * 1.07, 2))

# ---------------------------------------------------------------- Quotation / QuotationItem
qid = 0


def add_qn(qn, cust_id, cust_name, subject, qtype, price, sale, inquiry, submit, po=None, po_date=None,
           status="", recall=False, lines=()):
    global qid
    qid += 1
    add("Quotation", QuotationID=qid, QuotationNo=qn, Company=cust_id, NameCustomer=cust_name, Name="Contact Test",
        Subject=subject, QuotationType=qtype, Qprice=price, Currency="Baht", CommercialID=sale, EngBy="",
        InquiryDate=inquiry, SubmitDate=submit, ReceiveDate=inquiry, PONo=po or "", PODate=po_date,
        OrderReceive=(1 if po else 0), StatusQ=status, Revision=0, chkRecall=recall, Remark="", ChkDiscount=False,
        Commission=False, PaymentTerm=False, chkRef=False, PriceValidity="30 Days", DeliveryDate="7 Days",
        DeliveryTo="", ChequePost=False, AttachPOFileName="", AttachCNFileName="", INVList="")
    for n, ln in enumerate(lines, start=1):
        add("QuotationItem", QuotationID=qid, QuotationNo=qn, Item=str(n), Qty=1, UDiscount=0, Unit="Unit",
            Check=False, Chk17025=True, ChkSub=0, Chk17025_ANAB=False, ChkCert=True, **ln)


ids26 = {r["Cal. ID"] for r in y26}
for qn in sorted(qn_rows, key=lambda q: (q[-2:], q)):
    items = qn_rows[qn]
    r0 = items[0]["row"]
    rec = to_date(r0["Rec. Date"]) or ASOF
    price = num(r0.get("Quo. Cost (xxx)")) or sum(i["unit"] or 0 for i in items)
    # QN ปี 26 ที่มีเครื่องเคยสอบเทียบในปี 25 = QN จาก Recall
    recall = qn.endswith("/26") and any(i["row"]["Cal. ID"] in ids26 for i in items)
    po_date = rec - dt.timedelta(days=2)
    lines = []
    for i in items:
        r = i["row"]
        lines.append(dict(Description=r["Description"], DescriptionId=desc[re.sub(r"\s+", " ", str(r["Description"] or "")).strip() or "-"],
                          Manuf=r["Manuf."], Model=r["Model"], SerialNo=r["Serial No."], Range="",
                          UPrice=i["unit"] or 0, TPrice=i["unit"] or 0,
                          Status=("Invoice" if i["iv"] else "Job Received"), PONo=f"PO-{qn}",
                          PODate=po_date, INVNo=i["iv"] or "", INVDate=(i["cal"] + dt.timedelta(days=3)) if i["iv"] else None))
    add_qn(qn, cust[r0["Sender Name"]], r0["Sender Name"], "Calibration Fee", "Calibration", price,
           sale_id(r0["Sale Name"]), rec - dt.timedelta(days=10), rec - dt.timedelta(days=7),
           po=f"PO-{qn}", po_date=po_date, status="Order", recall=recall, lines=lines)

# QN Recall รอ PO : เครื่องครบกำหนดในอีก 0-90 วัน ที่ยังไม่กลับมา
xseq = 90000
pending = defaultdict(list)
for r in rows:
    due = to_date(r["Due. Date"])
    if r["Cal. ID"] not in ids27 and due and 0 <= (due - ASOF).days <= 90 and r["Receive No."].endswith("/25"):
        pending[r["End User Name"]].append(r)
for k, (eu, its) in enumerate(sorted(pending.items())):
    xseq += 1
    qn = f"QN{xseq}/{ASOF:%y}"
    sub = ASOF - dt.timedelta(days=3 + h(eu, 40))
    lines = [dict(Description=r["Description"], Manuf=r["Manuf."], Model=r["Model"], SerialNo=r["Serial No."],
                  UPrice=1500 + h(r["Cal. ID"], 30) * 100, TPrice=1500 + h(r["Cal. ID"], 30) * 100,
                  Status="", PONo="", INVNo="", Forcast=to_date(r["Due. Date"])) for r in its]
    status = "Lost" if k % 7 == 6 else ""
    if status:
        for ln in lines:
            ln["Status"] = "Lost"
    add_qn(qn, cust[eu], eu, "Calibration Fee", "Calibration", sum(l["UPrice"] for l in lines),
           sale_id(its[0]["Sale Name"]), sub - dt.timedelta(days=3), sub, status=status, recall=True, lines=lines)

# งานกลุ่ม 2 + เช่า : ซ่อม / อบรม / สินค้า / เช่า  (ปีนี้และปีก่อน ใช้ทดสอบเป้า = ปีก่อน x อัตราเติบโต)
OTHER = [("Repair Fee", "Repair", "G01", "Repair service"),
         ("Training Fee", "Training", "G01", "Public training : Basic Metrology"),
         ("Product Sale", "Product", "G02", "Digital Thermometer (product)"),
         ("Rental Fee", "Rental", "G02", "Instrument rental 1 month")]
eus = sorted(chosen)
for year in (ASOF.year - 1, ASOF.year):
    for month in range(1, 13):
        if dt.date(year, month, 1) > ASOF:
            break
        for subject, qtype, sale, text in OTHER:
            for n in range(1 + h((year, month, subject), 3)):
                xseq += 1
                eu = eus[h((year, month, subject, n), len(eus))]
                day = 1 + h((year, month, subject, n, "d"), 27)
                sub = dt.date(year, month, day)
                price = 5000 + h((year, month, subject, n, "p"), 60) * 1000
                k = h((year, month, subject, n, "s"), 10)
                won = k < 6 and (ASOF - sub).days > 14            # 60% ได้งาน, 10% ไม่ได้, ที่เหลือรอ PO
                lost = k == 9
                po_date = sub + dt.timedelta(days=5 + k * 3) if won else None
                inv_date = po_date + dt.timedelta(days=10) if won and po_date + dt.timedelta(days=10) <= ASOF else None
                qn = f"QN{xseq}/{year % 100:02d}"
                add_qn(qn, cust[eu], eu, subject, qtype, price, sale, sub - dt.timedelta(days=2), sub,
                       po=(f"PO-{qn}" if won else None), po_date=po_date, status=("Order" if won else "Lost" if lost else ""),
                       lines=[dict(Description=text, Manuf="", Model="", SerialNo="", UPrice=price, TPrice=price,
                                   Status=("Invoice" if inv_date else "Job Received" if won else "Lost" if lost else ""),
                                   PONo=(f"PO-{qn}" if won else ""), PODate=po_date,
                                   INVNo=(f"IV{xseq}/{year % 100:02d}" if inv_date else ""), INVDate=inv_date,
                                   Forcast=(None if won or lost else sub + dt.timedelta(days=30)))])

# คำขอลูกค้า (Customer Request No.) และผู้ขาย
for i, q in enumerate(tables["Quotation"][:200:10], start=1):
    add("tblCustomerRQ", CRID=f"CR{i:05d}", CRDate=q["InquiryDate"], CustomerID=q["Company"], CRNo=f"REQ-{i:05d}",
        QuotationNo=q["QuotationNo"])
for i in range(1, 4):
    add("tblSupplier", SuppID=f"SP{i:03d}", SuppName=f"Test Supplier {i} Co., Ltd.", TaxNo=f"{i:013d}", Cash=False,
        Cheque=False, Transfers=True, Others=False, OtherName="", ChequeNo="", BankName="", BranchName="",
        PaymentTerm="30 Days", ChequeCost=0, SuppBranch="", ContactAcc="", AttachFile="")

# ---------------------------------------------------------------- ตรวจคีย์ไม่ซ้ำ (PK / UNIQUE ใน CalLAB_Create.sql)
KEYS = {"Technical": "TechId", "Customer": "CustomerID", "Description": "DescriptionId", "Quotation": "QuotationNo",
        "Instrument": "OrderNo", "History": "CertNo", "tblDelivery": "IssueNo", "tblCustomerRQ": "CRID"}
for t, k in KEYS.items():
    dup = [v for v, n in Counter(r[k] for r in tables[t]).items() if n > 1]
    if dup:
        sys.exit(f"{t}.{k} ซ้ำ : {dup[:5]}")
qset = {r["QuotationNo"] for r in tables["Quotation"]}
bad = [r["QuotationNo"] for r in tables["QuotationItem"] if r["QuotationNo"] not in qset]
if bad:
    sys.exit(f"QuotationItem อ้าง QN ที่ไม่มี : {bad[:5]}")

# ---------------------------------------------------------------- เขียนไฟล์ SQL
ORDER = ["Technical", "Customer", "Contact", "Description", "Quotation", "QuotationItem", "Instrument", "History",
         "Workorder", "tblDelivery", "tblInvoice", "tblInvoiceList", "tblCustomerRQ", "tblSupplier"]
out = []
w = out.append
w(f"""/* =====================================================================
   ข้อมูลตัวอย่างในตารางเดิมของ CalLAB  (สำหรับฐานทดสอบเท่านั้น)
   สร้างโดย Database/TestKit/build_sample_data.py เมื่อ {dt.datetime.now():%Y-%m-%d %H:%M}  · asof {ASOF}
   ที่มา : CalibrationRecall_2026/2027 (Recall Detail) สุ่มลูกค้าปลายทาง {len(chosen)} ราย (seed {args.seed})
   ชื่อลูกค้า/เครื่องมือเป็นข้อมูลจริงจาก Excel  ส่วนอีเมล ที่อยู่ ผู้ติดต่อ เลขภาษี เป็นค่าทดสอบ
   แต่ละตารางถูกลบข้อมูลก่อนเติม  ห้ามรันบนฐานจริง
   ===================================================================== */
SET NOCOUNT ON;
IF OBJECT_ID('dbo.zz_TestKit') IS NULL
    THROW 50170, N'ไม่พบตาราง dbo.zz_TestKit : ฐานนี้ไม่ได้สร้างจาก TestKit ห้ามเติมข้อมูลตัวอย่าง', 1;
IF EXISTS (SELECT 1 FROM dbo.zz_TestKit WHERE Note = N'restored copy')
    THROW 50171, N'ฐานนี้เป็นสำเนาฐานจริง (restored copy) ห้ามเติมข้อมูลตัวอย่าง', 1;
GO
""")
for t in reversed(ORDER):
    w(f"DELETE dbo.[{t}];")
w("GO")
for t in ORDER:
    rs = tables[t]
    if not rs:
        continue
    cols = [c for c, d in schema[t].items()
            if (any(c in r for r in rs) if d["identity"] else (d["notnull"] or any(c in r for r in rs)))]
    ident = any(schema[t][c]["identity"] for c in cols)
    w(f"\n/* {t} : {len(rs)} แถว */")
    if ident:
        w(f"SET IDENTITY_INSERT dbo.[{t}] ON;")
    for i in range(0, len(rs), 500):
        vals = []
        for r in rs[i:i + 500]:
            vv = []
            for c in cols:
                v = r.get(c)
                if v is None and schema[t][c]["notnull"]:
                    v = default(schema[t][c])
                vv.append(lit(v, schema[t][c]))
            vals.append(" (" + ", ".join(vv) + ")")
        w(f"INSERT dbo.[{t}] (" + ", ".join(f"[{c}]" for c in cols) + ") VALUES\n" + ",\n".join(vals) + ";")
    if ident:
        w(f"SET IDENTITY_INSERT dbo.[{t}] OFF;")
    w("GO")
w("\nSELECT Tbl = t, Rows = n FROM (VALUES " + ", ".join(f"(N'{t}', {len(tables[t])})" for t in ORDER) + ") v(t, n);")
w("GO")
with open(args.out, "w", encoding="utf-8-sig", newline="\r\n") as f:
    f.write("\n".join(out) + "\n")
for t in ORDER:
    print(f"  {t:<15}{len(tables[t]):>7}", file=sys.stderr)
print(f"เขียน {args.out} ({os.path.getsize(args.out) / 1e6:.1f} MB)", file=sys.stderr)
