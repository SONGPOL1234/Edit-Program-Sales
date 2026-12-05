<#
  ติดตั้งฐานทดสอบระบบขายทั้งชุดในครั้งเดียว
    1) สร้างฐานใหม่ + ตาราง CalLAB เดิม (Database/CalLAB_Create.sql)
    2) เติมข้อมูลตัวอย่าง (TestKit/Sample_CalLAB_Data.sql)
    3) รันสคริปต์ระบบขายตามลำดับใน Database/Install_Order.md (1-10, 11 ถ้าใส่ -WithAgentJobs)
    4) ขั้นหลังติดตั้ง : สิทธิ์ผู้ใช้, sp_CL_SyncAll, เป้า KPI
    5) ตรวจผล (TestKit/Smoke_Test.sql)

  ตัวอย่าง (PowerShell)
    .\Install_TestDB.ps1                                     # (localdb)\MSSQLLocalDB ฐาน CalLAB_Test
    .\Install_TestDB.ps1 -Server .\SQLEXPRESS -Recreate     # ลบฐานทดสอบเดิมแล้วสร้างใหม่
    .\Install_TestDB.ps1 -Server 192.168.1.20 -Database Sales_Test -SqlUser sa   # รหัสผ่านอ่านจาก $env:TESTDB_PWD
    .\Install_TestDB.ps1 -Server TESTSRV -Database CalLAB_Test_Copy -UseRestoredCopy   # สำเนาฐานจริงที่ restore ไว้แล้ว

  ความปลอดภัย
    - ชื่อฐานต้องมีคำว่า test / dev / uat / sandbox (ไม่งั้นต้องใส่ -Force)
    - ถ้าฐานมีอยู่แล้ว ต้องเป็นฐานที่ TestKit สร้าง (มีตาราง dbo.zz_TestKit) ไม่งั้นหยุดทันที แม้ใส่ -Force
    - -UseRestoredCopy : ใช้กับสำเนาฐานจริงที่ restore แล้ว ชื่อต้องมี test/dev/uat/sandbox เสมอ (ไม่รับ -Force)
      ไม่สร้างตาราง CalLAB ไม่เติมข้อมูลตัวอย่าง ไม่ลบฐาน และห้ามใช้ร่วมกับ -Recreate
    - ไม่แตะฐานอื่นบนเครื่องเดียวกัน
  ผลการรันเก็บที่ TestKit\logs\install_<วันเวลา>.log
#>
[CmdletBinding()]
param(
    [string]$Server = '(localdb)\MSSQLLocalDB',
    [string]$Database = 'CalLAB_Test',
    [string]$SqlUser,                       # ว่าง = Windows Authentication
    [switch]$Recreate,                      # ลบฐานทดสอบเดิม (เฉพาะที่ TestKit สร้าง) แล้วสร้างใหม่
    [switch]$NoSample,                      # ไม่เติมข้อมูลตัวอย่าง
    [switch]$NoSync,                        # ไม่รัน sp_CL_SyncAll / KPI หลังติดตั้ง
    [switch]$WithAgentJobs,
    [switch]$UseRestoredCopy,               # ฐานเป็นสำเนาฐานจริงที่ restore แล้ว : ติดตั้งระบบขายบนข้อมูลจริง                 # รัน SQL_Agent_Jobs.sql ด้วย (LocalDB / Express ไม่มี SQL Agent)
    [int]$KpiYear = (Get-Date).Year + 1,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$Kit   = $PSScriptRoot
$Sales = (Resolve-Path (Join-Path $Kit '..\..')).Path
$LogDir = Join-Path $Kit 'logs'
New-Item -ItemType Directory -Force $LogDir | Out-Null
$Log = Join-Path $LogDir ('install_{0:yyyyMMdd_HHmmss}.log' -f (Get-Date))

function Write-Log([string]$msg, [string]$color = 'Gray') {
    $line = '{0:HH:mm:ss} {1}' -f (Get-Date), $msg
    Write-Host $line -ForegroundColor $color
    Add-Content -Path $Log -Value $line -Encoding UTF8
}

if ($UseRestoredCopy) {
    if ($Database -notmatch '(?i)test|dev|uat|sandbox') { throw "-UseRestoredCopy : ชื่อฐานต้องมี test/dev/uat/sandbox ('$Database')" }
    if ($Recreate) { throw '-UseRestoredCopy ใช้ร่วมกับ -Recreate ไม่ได้' }
    $NoSample = [switch]$true
}
if ($Database -notmatch '(?i)test|dev|uat|sandbox' -and -not $Force) {
    throw "ชื่อฐาน '$Database' ไม่มีคำว่า test/dev/uat/sandbox : ใส่ -Force ถ้าแน่ใจว่าเป็นฐานทดสอบ"
}
if ($Database -notmatch '^[A-Za-z0-9_]+$') { throw "ชื่อฐานใช้ได้เฉพาะ A-Z 0-9 _ : '$Database'" }

# ---------------------------------------------------------------- เชื่อมต่อ
function New-Conn([string]$db) {
    $b = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
    $b['Data Source'] = $Server
    $b['Initial Catalog'] = $db
    $b['Application Name'] = 'Sales TestKit'
    $b['Connect Timeout'] = 30
    if ($SqlUser) {
        if (-not $env:TESTDB_PWD) { throw 'ใช้ -SqlUser ต้องตั้งรหัสผ่านใน $env:TESTDB_PWD ก่อน' }
        $b['User ID'] = $SqlUser; $b['Password'] = $env:TESTDB_PWD
    } else { $b['Integrated Security'] = $true }
    $c = New-Object System.Data.SqlClient.SqlConnection $b.ConnectionString
    # 8153 = Null value is eliminated by an aggregate (ไม่ใช่ปัญหา ไม่ต้องแสดง)
    $c.add_InfoMessage({ param($s, $e) foreach ($m in $e.Errors) { if ($m.Number -ne 8153) { Write-Log ('   ' + $m.Message) 'DarkGray' } } })
    $c.FireInfoMessageEventOnUserErrors = $false
    $c.Open()
    return $c
}

function Invoke-Sql($conn, [string]$sql, [int]$timeout = 1800) {
    $cmd = $conn.CreateCommand(); $cmd.CommandText = $sql; $cmd.CommandTimeout = $timeout
    $ds = New-Object System.Data.DataSet
    (New-Object System.Data.SqlClient.SqlDataAdapter $cmd).Fill($ds) | Out-Null
    return $ds
}

function Get-Scalar($conn, [string]$sql) {
    $cmd = $conn.CreateCommand(); $cmd.CommandText = $sql; $cmd.CommandTimeout = 60
    return $cmd.ExecuteScalar()
}

function Show-Result($ds) {
    foreach ($t in $ds.Tables) {
        if ($t.Rows.Count -eq 0) { continue }
        $txt = ($t | Select-Object * -ExcludeProperty RowError, RowState, Table, ItemArray, HasErrors | Format-Table -AutoSize | Out-String -Width 250).TrimEnd()
        Write-Host $txt
        Add-Content -Path $Log -Value $txt -Encoding UTF8
    }
}

# แยก batch ที่บรรทัด GO แล้วรันทีละ batch ; error บอกไฟล์ + บรรทัด
function Invoke-SqlFile($conn, [string]$path, [hashtable]$replace = @{}) {
    $rel = $path.Substring($Sales.Length + 1)
    Write-Log ">> $rel" 'Cyan'
    $text = [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8)
    foreach ($k in $replace.Keys) { $text = $text.Replace($k, $replace[$k]) }
    $lines = $text -split "`r?`n"
    $buf = New-Object System.Text.StringBuilder
    $start = 1; $n = 0; $sw = [Diagnostics.Stopwatch]::StartNew()
    for ($i = 0; $i -le $lines.Count; $i++) {
        $isEnd = $i -eq $lines.Count
        if (-not $isEnd -and $lines[$i] -notmatch '^\s*GO\s*(--.*)?$') { [void]$buf.AppendLine($lines[$i]); continue }
        $sql = $buf.ToString()
        if ($sql.Trim()) {
            $n++
            try {
                $ds = Invoke-Sql $conn $sql
                if ($sql.TrimStart() -notmatch '^--@quiet') { Show-Result $ds }
            }
            catch {
                $e = $_.Exception
                while ($e.InnerException) { $e = $e.InnerException }
                $ln = if ($e -is [System.Data.SqlClient.SqlException]) { $start + $e.LineNumber - 1 } else { $start }
                Write-Log "!! $rel บรรทัด ~$ln (batch $n) : $($e.Message)" 'Red'
                throw "หยุดที่ $rel บรรทัด ~$ln"
            }
        }
        [void]$buf.Clear(); $start = $i + 2
    }
    Write-Log ("   ok  {0} batch  {1:n1} วินาที" -f $n, $sw.Elapsed.TotalSeconds) 'Green'
}

# ---------------------------------------------------------------- 0) ตรวจเครื่องและฐาน
Write-Log "TestKit -> $Server / $Database   (log: $Log)" 'White'
$master = New-Conn 'master'
$ver = Get-Scalar $master "SELECT CAST(SERVERPROPERTY('ProductVersion') AS VARCHAR(30)) + ' ' + CAST(SERVERPROPERTY('Edition') AS VARCHAR(60))"
Write-Log "SQL Server $ver"
if ([int]($ver.Split('.')[0]) -lt 13) { throw 'ต้องใช้ SQL Server 2016 SP1 ขึ้นไป (CREATE OR ALTER)' }

$exists = [bool](Get-Scalar $master "SELECT CASE WHEN DB_ID(N'$Database') IS NULL THEN 0 ELSE 1 END")
if ($exists) {
    $isKit = [bool](Get-Scalar $master "SELECT CASE WHEN OBJECT_ID(N'[$Database].dbo.zz_TestKit') IS NULL THEN 0 ELSE 1 END")
    if (-not $isKit -and -not $UseRestoredCopy) { throw "ฐาน $Database มีอยู่แล้ว และไม่ได้สร้างจาก TestKit : ไม่แตะฐานนี้ ใช้ชื่อฐานอื่น (สำเนาฐานจริงใช้ -UseRestoredCopy)" }
    if ($Recreate) {
        Write-Log "ลบฐานทดสอบเดิม $Database" 'Yellow'
        Invoke-Sql $master "ALTER DATABASE [$Database] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$Database];" | Out-Null
        $exists = $false
    } else {
        Write-Log "ใช้ฐานทดสอบเดิม (สคริปต์ทุกไฟล์รันซ้ำได้) ใส่ -Recreate ถ้าต้องการเริ่มใหม่" 'Yellow'
    }
}
if (-not $exists) {
    if ($UseRestoredCopy) { throw "ไม่พบฐาน $Database : restore สำเนาฐานจริงก่อน" }
    Invoke-Sql $master "CREATE DATABASE [$Database];" | Out-Null; Write-Log "สร้างฐาน $Database"
}
$master.Close()

$db = New-Conn $Database
Invoke-Sql $db @"
IF OBJECT_ID('dbo.zz_TestKit') IS NULL
    CREATE TABLE dbo.zz_TestKit (RunID INT IDENTITY PRIMARY KEY, StartedAt DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
                                 FinishedAt DATETIME2(0) NULL, LoginName NVARCHAR(128) NOT NULL DEFAULT SUSER_SNAME(), Note NVARCHAR(400) NULL);
INSERT dbo.zz_TestKit (Note) VALUES (N'$(if ($UseRestoredCopy) { 'restored copy' } else { 'Install_TestDB.ps1' })');
"@ | Out-Null
if ($UseRestoredCopy -and -not (Get-Scalar $db "SELECT OBJECT_ID('dbo.Instrument')")) { throw "ฐาน $Database ไม่มีตาราง Instrument : ไม่ใช่สำเนา CalLAB" }
$isLocal = $Server -match '(?i)localdb' -or $ver -match '(?i)express'

# ---------------------------------------------------------------- 1) ตาราง CalLAB เดิม + ข้อมูลตัวอย่าง
$total = [Diagnostics.Stopwatch]::StartNew()
if (-not $UseRestoredCopy) { Invoke-SqlFile $db (Join-Path $Sales 'Database\CalLAB_Create.sql') @{
    "IF DB_ID(N'CalLAB') IS NULL" = "IF DB_ID(N'$Database') IS NULL"
    'CREATE DATABASE [CalLAB];'   = "CREATE DATABASE [$Database];"
    'USE [CalLAB];'               = "USE [$Database];"
} }
if (-not $NoSample) {
    $sample = Join-Path $Kit 'Sample_CalLAB_Data.sql'
    if (-not (Test-Path $sample)) { throw "ไม่พบ $sample : รัน python -I build_sample_data.py ก่อน" }
    Invoke-SqlFile $db $sample
}

# ---------------------------------------------------------------- 2) สคริปต์ระบบขาย ตาม Install_Order.md
$order = @(
    'Recall\Recall_System.sql',
    'Quatation List\Quotation_List.sql',
    'Quotation Calibration\Quotation_Calibration.sql',
    'Customer\Customer_Design.sql',
    'Status\Status_Checking.sql',
    'Product\Product_Stock.sql',
    'Training\Training_Management.sql',
    'Database\CalLAB_Bridge.sql',
    'Database\CalLAB_Bridge_Part2.sql',
    'Sales KPI\Sales_KPI.sql'
)
foreach ($f in $order) { Invoke-SqlFile $db (Join-Path $Sales $f) }

# ---------------------------------------------------------------- 3) หลังติดตั้ง
$me = Get-Scalar $db 'SELECT SUSER_SNAME()'
Invoke-Sql $db @"
IF NOT EXISTS (SELECT 1 FROM dbo.Sys_UserRole WHERE LoginName = N'$($me.Replace("'", "''"))' AND RoleCode = 'SALES_MGR')
    INSERT dbo.Sys_UserRole (LoginName, RoleCode) VALUES (N'$($me.Replace("'", "''"))', 'SALES_MGR');
"@ | Out-Null
Write-Log "สิทธิ์ SALES_MGR ให้ $me (ดู Dashboard / Scorecard ได้)"

if ($WithAgentJobs) {
    if ($isLocal) { Write-Log 'ข้าม SQL_Agent_Jobs.sql : LocalDB / Express ไม่มี SQL Agent' 'Yellow' }
    else { Invoke-SqlFile $db (Join-Path $Sales 'Database\SQL_Agent_Jobs.sql') }
}

if (-not $NoSync -and (-not $NoSample -or $UseRestoredCopy)) {
    Write-Log '>> EXEC sp_CL_SyncAll (ดึงข้อมูลจากตาราง CalLAB เข้าระบบใหม่)' 'Cyan'
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try { Show-Result (Invoke-Sql $db 'EXEC dbo.sp_CL_SyncAll;' 3600) }
    catch {
        $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
        if ($e -is [System.Data.SqlClient.SqlException]) { Write-Log "!! sp_CL_SyncAll : $($e.Procedure) บรรทัด $($e.LineNumber) : $($e.Message)" 'Red' }
        throw
    }
    Write-Log ("   ok  {0:n1} วินาที" -f $sw.Elapsed.TotalSeconds) 'Green'
    if (-not $UseRestoredCopy) {
        # ข้อมูลตัวอย่าง : เซลล์กลุ่ม 2 ทดสอบ แทน sales A / sales B (ตามขั้นหลังติดตั้งใน Sales_KPI.sql)
        Invoke-Sql $db @"
DELETE dbo.Kpi_SalesPersonGroup WHERE SaleName IN (N'Test Sale Repair', N'Test Sale Product', N'sales A', N'sales B');
INSERT dbo.Kpi_SalesPersonGroup (SaleName, GroupCode, ValidFrom)
SELECT SaleName, 'G2', '2000-01-01' FROM dbo.Kpi_SalesPerson WHERE SaleName IN (N'Test Sale Repair', N'Test Sale Product');
DELETE dbo.Kpi_SalesPerson WHERE SaleName IN (N'sales A', N'sales B');
"@ | Out-Null
        Write-Log 'เซลล์กลุ่ม 2 : Test Sale Repair, Test Sale Product (แทน sales A / sales B)'
    }
    Write-Log ">> EXEC sp_Kpi_GenerateSalesTarget @Year = $KpiYear และปีนี้" 'Cyan'
    foreach ($y in @((Get-Date).Year, $KpiYear) | Select-Object -Unique) {
        Show-Result (Invoke-Sql $db "EXEC dbo.sp_Kpi_GenerateSalesTarget @Year = $y, @Overwrite = 1, @UserName = N'TestKit';")
    }
}

# ---------------------------------------------------------------- 4) ตรวจผล
Invoke-SqlFile $db (Join-Path $Kit 'Smoke_Test.sql')
Invoke-Sql $db 'UPDATE dbo.zz_TestKit SET FinishedAt = SYSDATETIME() WHERE RunID = (SELECT MAX(RunID) FROM dbo.zz_TestKit);' | Out-Null
$db.Close()
Write-Log ("เสร็จ  {0:n0} วินาที   ฐาน: $Server / $Database" -f $total.Elapsed.TotalSeconds) 'Green'
