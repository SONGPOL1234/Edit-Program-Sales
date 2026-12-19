<#
  ติดตั้งสคริปต์ระบบขายตามลำดับเสมอ แล้วตรวจว่า proc สำคัญเป็นเวอร์ชันล่าสุด
  ไม่สร้างฐาน และไม่เติมข้อมูลตัวอย่าง (งานนั้นอยู่ที่ TestKit\Install_TestDB.ps1)

  ตัวอย่าง
    .\Install-Sales.ps1 -Database CalLAB_Test
    .\Install-Sales.ps1 -Server .\SQLEXPRESS -Database CalLAB -Production
    .\Install-Sales.ps1 -Database CalLAB_Test -WithAgentJobs

  ชื่อฐานที่ไม่มี test/dev/uat/sandbox ต้องใส่ -Production
  ทุกไฟล์ถูกรันใหม่ทุกครั้ง (สคริปต์รันซ้ำได้) แล้วบันทึกลง dbo.Sys_SchemaVersion
  จบด้วย Database\Grant_App.sql (สิทธิ์บัญชี API) แล้ว Database\Verify_Schema.sql : พลาดข้อตรวจใดข้อหนึ่ง สคริปต์นี้หยุด
#>
[CmdletBinding()]
param(
    [string]$Server = '.\SQLEXPRESS',
    [string]$Database = 'CalLAB_Test',
    [string]$SqlUser,
    [switch]$WithAgentJobs,
    [switch]$Production
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$DbDir = $PSScriptRoot
$Sales = (Resolve-Path (Join-Path $DbDir '..')).Path
. (Join-Path $DbDir 'install-order.ps1')

if ($Database -notmatch '^[A-Za-z0-9_]+$') { throw "ชื่อฐานใช้ได้เฉพาะ A-Z 0-9 _ : '$Database'" }
$safeName = $Database -match '(?i)test|dev|uat|sandbox'
if (-not $safeName -and -not $Production) {
    throw "ฐาน '$Database' ไม่ใช่ฐานทดสอบ ใส่ -Production เมื่อติดตั้งฐานจริง"
}

function Write-Step([string]$msg, [string]$color = 'Gray') {
    Write-Host ('{0:HH:mm:ss} {1}' -f (Get-Date), $msg) -ForegroundColor $color
}
function New-Conn([string]$db) {
    $b = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
    $b['Data Source'] = $Server
    $b['Initial Catalog'] = $db
    $b['Application Name'] = 'Sales Install'
    $b['Connect Timeout'] = 30
    if ($SqlUser) {
        if (-not $env:TESTDB_PWD) { throw 'ใช้ -SqlUser ต้องตั้งรหัสผ่านใน $env:TESTDB_PWD ก่อน' }
        $b['User ID'] = $SqlUser; $b['Password'] = $env:TESTDB_PWD
    } else { $b['Integrated Security'] = $true }
    $c = New-Object System.Data.SqlClient.SqlConnection $b.ConnectionString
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
function Invoke-SqlFile($conn, [string]$path) {
    $rel = $path.Substring($Sales.Length + 1)
    Write-Step ">> $rel" 'Cyan'
    $text = [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8)
    $lines = $text -split "`r?`n"
    $buf = New-Object System.Text.StringBuilder
    $start = 1; $n = 0
    for ($i = 0; $i -le $lines.Count; $i++) {
        $isEnd = $i -eq $lines.Count
        if (-not $isEnd -and $lines[$i] -notmatch '^\s*GO\s*(--.*)?$') { [void]$buf.AppendLine($lines[$i]); continue }
        $sql = $buf.ToString()
        if ($sql.Trim()) {
            $n++
            try { Invoke-Sql $conn $sql | Out-Null }
            catch {
                $e = $_.Exception
                while ($e.InnerException) { $e = $e.InnerException }
                $ln = if ($e -is [System.Data.SqlClient.SqlException]) { $start + $e.LineNumber - 1 } else { $start }
                Write-Step "!! $rel บรรทัด ~$ln : $($e.Message)" 'Red'
                throw "หยุดที่ $rel บรรทัด ~$ln"
            }
        }
        [void]$buf.Clear(); $start = $i + 2
    }
    Write-Step "   ok  $n batch" 'Green'
}
function Sql-N([string]$s) {
    if ([string]::IsNullOrEmpty($s)) { return 'NULL' }
    return "N'" + $s.Replace("'", "''") + "'"
}
function Save-Version($conn, [int]$n, [string]$file, [string]$hash, [string]$note) {
    $sql = @"
MERGE dbo.Sys_SchemaVersion AS t
USING (SELECT $n AS VersionNo) AS s ON t.VersionNo = s.VersionNo
WHEN MATCHED THEN UPDATE SET ScriptFile = $(Sql-N $file), ScriptHash = $(Sql-N $hash), AppliedAt = SYSDATETIME(), AppliedBy = SUSER_SNAME(), Note = $(Sql-N $note)
WHEN NOT MATCHED THEN INSERT (VersionNo, ScriptFile, ScriptHash, Note) VALUES ($n, $(Sql-N $file), $(Sql-N $hash), $(Sql-N $note));
"@
    Invoke-Sql $conn $sql | Out-Null
}

Write-Step "Install-Sales -> $Server / $Database" 'White'
$conn = New-Conn $Database
$ver = [string](Get-Scalar $conn "SELECT CAST(SERVERPROPERTY('ProductVersion') AS VARCHAR(30)) + ' ' + CAST(SERVERPROPERTY('Edition') AS VARCHAR(80))")
Write-Step "SQL Server $ver"
if ([int]($ver.Split('.')[0]) -lt 13) { throw 'ต้องใช้ SQL Server 2016 SP1 ขึ้นไป' }
$express = $ver -match '(?i)express' -or $Server -match '(?i)localdb'

Invoke-SqlFile $conn (Join-Path $DbDir 'Schema_Version.sql')
Save-Version $conn 0 'Database\Schema_Version.sql' (Get-FileHash -Algorithm SHA256 (Join-Path $DbDir 'Schema_Version.sql')).Hash $null

foreach ($step in $SalesInstallOrder) {
    $path = Join-Path $Sales $step.File
    if (-not (Test-Path -LiteralPath $path)) { throw "ไม่พบ $($step.File)" }
    if ($step.ContainsKey('Agent') -and $step.Agent -and (-not $WithAgentJobs -or $express)) {
        $why = if ($express) { 'ข้าม : LocalDB / Express ไม่มี SQL Agent' } else { 'ข้าม : ไม่ได้ใส่ -WithAgentJobs' }
        Write-Step "$why  ($($step.File))" 'Yellow'
        Save-Version $conn $step.N $step.File $null $why
        continue
    }
    Invoke-SqlFile $conn $path
    Save-Version $conn $step.N $step.File (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash $null
}

# สิทธิ์บัญชี API รันหลังทุกขั้นเสมอ ตารางที่ขั้นใดสร้างใหม่จึงได้สิทธิ์เขียน (ไม่มีเลขขั้น บันทึกเป็น 999)
Invoke-SqlFile $conn (Join-Path $DbDir 'Grant_App.sql')
Save-Version $conn 999 'Database\Grant_App.sql' (Get-FileHash -Algorithm SHA256 (Join-Path $DbDir 'Grant_App.sql')).Hash $null

Invoke-SqlFile $conn (Join-Path $DbDir 'Verify_Schema.sql')
$conn.Close()
Write-Step 'ตรวจ schema ผ่าน' 'Green'
