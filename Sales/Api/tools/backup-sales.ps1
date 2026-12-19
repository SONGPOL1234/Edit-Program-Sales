# สำรองฐานและโฟลเดอร์ไฟล์แนบคู่กัน
# ตั้งโฟลเดอร์ฐานใน Sys_BackupSetting ก่อน (ค่าเริ่มต้น D:\SalesBackup\db)
# ตัวอย่าง
#   .\backup-sales.ps1 -Register
#   .\backup-sales.ps1 -Database CalLAB -FileDir D:\SalesBackup\files
param(
    [string]$Server = '.\SQLEXPRESS',
    [string]$Database = 'CalLAB_Test',
    [string]$FileDir = 'D:\SalesBackup\files',
    [string]$Storage = '',
    [switch]$Register,
    [ValidateSet('S4U', 'Password', 'Interactive')] [string]$LogonType = 'S4U',
    [string]$Account = "$env:USERDOMAIN\$env:USERNAME",
    [pscredential]$Credential
)
$ErrorActionPreference = 'Stop'
if ($Database -notmatch '^[A-Za-z0-9_]+$') { throw "ชื่อฐานไม่ถูกต้อง: $Database" }

$Api = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $Storage) { $Storage = Join-Path $Api 'storage' }

if ($Register) {
    $ps = (Get-Command powershell.exe).Source
    $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Server `"$Server`" -Database $Database -FileDir `"$FileDir`""
    $action = New-ScheduledTaskAction -Execute $ps -Argument $arg
    $trigger = New-ScheduledTaskTrigger -Daily -At '01:30'
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    if ($LogonType -eq 'S4U' -and ($FileDir -like '\\*')) { Write-Warning 'S4U เขียนไดรฟ์เครือข่ายไม่ได้ : ใช้ -LogonType Password' }
    . (Join-Path $PSScriptRoot 'task-logon.ps1')
    Register-SalesTask -Name 'Sales - Backup Files And Database' -Action $action -Trigger $trigger -Settings $settings -Description 'สำรองฐานข้อมูลและโฟลเดอร์ไฟล์แนบของระบบขายคู่กัน' -LogonType $LogonType -Account $Account -Credential $Credential
    Write-Output "สร้างงาน Sales - Backup Files And Database ทุกวัน 01:30 ($LogonType)"
    return
}

New-Item -ItemType Directory -Force -Path $FileDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$sql = "EXEC dbo.sp_Sys_BackupDatabase;"
& sqlcmd -S $Server -d $Database -E -b -I -Q $sql
if ($LASTEXITCODE -ne 0) { throw "สำรองฐานไม่สำเร็จ (exit $LASTEXITCODE) ตรวจว่าโฟลเดอร์ใน Sys_BackupSetting มีอยู่และบัญชีนี้เขียนได้" }

$dest = Join-Path $FileDir $stamp
if (Test-Path -LiteralPath $Storage) {
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    & robocopy $Storage $dest /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "คัดลอกไฟล์แนบไม่สำเร็จ (robocopy $LASTEXITCODE)" }
} else {
    Write-Output "ยังไม่มีโฟลเดอร์ไฟล์แนบ $Storage"
}
$note = @"
database=$Database
server=$Server
storage=$Storage
files=$dest
at=$stamp
"@
Set-Content -Path (Join-Path $FileDir "manifest_$stamp.txt") -Value $note -Encoding UTF8
Write-Output "สำรองคู่กันแล้ว รายการอยู่ที่ $(Join-Path $FileDir "manifest_$stamp.txt")"
