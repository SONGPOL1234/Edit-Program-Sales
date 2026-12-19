# ทดสอบกู้คืนข้อมูลสำรอง : ไฟล์สำรองที่กู้ไม่ได้ก็เท่ากับไม่ได้สำรอง
# 1. หาไฟล์ .bak ล่าสุดของฐานในโฟลเดอร์ Sys_BackupSetting (หรือระบุ -BackupFile)
# 2. RESTORE VERIFYONLY WITH CHECKSUM
# 3. กู้คืนเป็นฐานชื่อ <ฐาน>_RestoreTest ในโฟลเดอร์ข้อมูลของ SQL Server แล้ว DBCC CHECKDB
# 4. เทียบจำนวนแถวตารางหลักกับฐานจริง และอายุไฟล์สำรอง แล้วลบฐานทดสอบทิ้ง (-Keep = เก็บไว้ดู)
# ผลอยู่ที่ Api/logs/restore-test_<วันเวลา>.txt  ไม่ผ่าน = exit 1
# ตัวอย่าง
#   .\restore-test.ps1 -Database CalLAB
#   .\restore-test.ps1 -Database CalLAB -Register        (ทุกวันอาทิตย์ 03:00)
param(
    [string]$Server = '.\SQLEXPRESS',
    [string]$Database = 'CalLAB_Test',
    [string]$BackupFile = '',
    [int]$MaxAgeHours = 48,
    [switch]$Keep,
    [switch]$Register,
    [ValidateSet('S4U', 'Password', 'Interactive')] [string]$LogonType = 'S4U',
    [string]$Account = "$env:USERDOMAIN\$env:USERNAME",
    [pscredential]$Credential
)
$ErrorActionPreference = 'Stop'
if ($Database -notmatch '^[A-Za-z0-9_]+$') { throw "ชื่อฐานไม่ถูกต้อง: $Database" }
$Target = "${Database}_RestoreTest"

if ($Register) {
    $ps = (Get-Command powershell.exe).Source
    $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Server `"$Server`" -Database $Database"
    $action = New-ScheduledTaskAction -Execute $ps -Argument $arg
    $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '03:00'
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    . (Join-Path $PSScriptRoot 'task-logon.ps1')
    Register-SalesTask -Name 'Sales - Restore Test' -Action $action -Trigger $trigger -Settings $settings -Description 'ทดสอบกู้คืนไฟล์สำรองฐานข้อมูลล่าสุดทุกสัปดาห์' -LogonType $LogonType -Account $Account -Credential $Credential
    Write-Output "สร้างงาน Sales - Restore Test ทุกวันอาทิตย์ 03:00 ($LogonType)"
    return
}

$log = New-Object System.Collections.Generic.List[string]
function Write-Step([string]$s) { $log.Add($s); Write-Output $s }
function Invoke-Sql([string]$q, [string]$db = 'master') {
    $out = & sqlcmd -S $Server -d $db -E -b -I -h -1 -W -s '|' -Q "SET NOCOUNT ON; $q" 2>&1
    if ($LASTEXITCODE -ne 0) { throw (($out | Out-String).Trim()) }
    return @($out | Where-Object { "$_".Trim() -ne '' } | ForEach-Object { "$_".Trim() })
}
$sq = { param($s) $s.Replace("'", "''") }

$ok = $true
try {
    if (-not $BackupFile) {
        $dir = (Invoke-Sql 'SELECT DbDir FROM dbo.Sys_BackupSetting WHERE Id = 1' $Database | Select-Object -First 1)
        if (-not $dir) { throw 'ยังไม่ได้ตั้งโฟลเดอร์สำรองใน Sys_BackupSetting' }
        $f = Get-ChildItem -LiteralPath $dir -Filter "${Database}_*.bak" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (-not $f) { throw "ไม่พบไฟล์สำรอง ${Database}_*.bak ใน $dir" }
        $BackupFile = $f.FullName
    }
    $bf = & $sq $BackupFile
    Write-Step "ไฟล์สำรอง : $BackupFile"

    Invoke-Sql "RESTORE VERIFYONLY FROM DISK = N'$bf' WITH CHECKSUM" | Out-Null
    Write-Step 'ตรวจไฟล์ (VERIFYONLY WITH CHECKSUM) : ผ่าน'
    $finish = (Invoke-Sql "SELECT CONVERT(CHAR(19), MAX(backup_finish_date), 120) FROM msdb.dbo.backupset b JOIN msdb.dbo.backupmediafamily m ON m.media_set_id = b.media_set_id
        WHERE m.physical_device_name = N'$bf'" | Select-Object -First 1)
    if ($finish -and $finish -ne 'NULL') {
        $age = ((Get-Date) - [datetime]$finish).TotalHours
        Write-Step ("สำรองเมื่อ : $finish (" + [math]::Round($age, 1) + ' ชั่วโมงก่อน)')
        if ($age -gt $MaxAgeHours) { $ok = $false; Write-Step "ไม่ผ่าน : ไฟล์สำรองเก่ากว่า $MaxAgeHours ชั่วโมง งานสำรองประจำวันอาจไม่ได้ทำงาน" }
    }

    $dataPath = (Invoke-Sql "SELECT CONVERT(NVARCHAR(400), SERVERPROPERTY('InstanceDefaultDataPath'))" | Select-Object -First 1)
    $files = Invoke-Sql "RESTORE FILELISTONLY FROM DISK = N'$bf'"
    $moves = @()
    foreach ($row in $files) {
        $c = $row.Split('|')
        $logical = $c[0].Trim(); $type = $c[2].Trim()
        $ext = if ($type -eq 'L') { '.ldf' } else { '.mdf' }
        $phys = Join-Path $dataPath ("${Target}_" + ($logical -replace '[^A-Za-z0-9_]', '_') + $ext)
        $moves += "MOVE N'$(& $sq $logical)' TO N'$(& $sq $phys)'"
    }
    if (-not $moves.Count) { throw 'อ่านรายการไฟล์ในไฟล์สำรองไม่ได้' }
    Invoke-Sql "IF DB_ID(N'$Target') IS NOT NULL BEGIN ALTER DATABASE [$Target] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$Target]; END" | Out-Null
    $t0 = Get-Date
    Invoke-Sql ("RESTORE DATABASE [$Target] FROM DISK = N'$bf' WITH " + ($moves -join ', ') + ', RECOVERY, STATS = 100') | Out-Null
    Write-Step ("กู้คืนเป็น $Target : ผ่าน (" + [math]::Round(((Get-Date) - $t0).TotalSeconds) + ' วินาที)')

    Invoke-Sql "DBCC CHECKDB([$Target]) WITH NO_INFOMSGS" | Out-Null
    Write-Step 'DBCC CHECKDB : ผ่าน'

    $tables = 'Qt_Quotation', 'Cus_Party', 'Sys_User', 'Pd_Product', 'Pd_StockMove', 'Pd_PurchaseOrder', 'Kpi_SalesPerson'
    foreach ($t in $tables) {
        $q = "SELECT ISNULL((SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = OBJECT_ID(N'dbo.$t') AND p.index_id IN (0, 1)), -1)"
        $live = [long](Invoke-Sql $q $Database | Select-Object -First 1)
        $rest = [long](Invoke-Sql $q $Target | Select-Object -First 1)
        if ($live -lt 0) { continue }
        $mark = if ($rest -lt 0 -or ($live -gt 0 -and $rest -eq 0)) { $ok = $false; 'ไม่ผ่าน' } else { 'ผ่าน' }
        Write-Step ("  {0,-18} ฐานจริง {1,8}  ไฟล์สำรอง {2,8}  {3}" -f $t, $live, $rest, $mark)
    }
} catch {
    $ok = $false
    Write-Step ('ไม่ผ่าน : ' + $_.Exception.Message)
} finally {
    if (-not $Keep) {
        try { Invoke-Sql "IF DB_ID(N'$Target') IS NOT NULL BEGIN ALTER DATABASE [$Target] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$Target]; END" | Out-Null }
        catch { Write-Step ('ลบฐานทดสอบไม่ได้ : ' + $_.Exception.Message) }
    }
    Write-Step ($(if ($ok) { 'สรุป : กู้คืนได้' } else { 'สรุป : ไม่ผ่าน ต้องตรวจงานสำรอง' }))
    $logs = Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..')).Path 'logs'
    New-Item -ItemType Directory -Force -Path $logs | Out-Null
    $file = Join-Path $logs ('restore-test_' + (Get-Date -Format 'yyyyMMdd_HHmmss') + '.txt')
    Set-Content -Path $file -Value $log -Encoding UTF8
}
if (-not $ok) { exit 1 }
