# งานตามเวลาของระบบขายบน SQL Express (ไม่มี SQL Server Agent)
# ลงทะเบียน : powershell -NoProfile -ExecutionPolicy Bypass -File Register-SalesJobs.ps1
# รันทีละงาน  : powershell -NoProfile -ExecutionPolicy Bypass -File Register-SalesJobs.ps1 -Job Nightly
# บัญชี Windows ที่รันงานต้องอยู่ใน Sys_UserRole เป็น SALES_MGR / GM / MD
# งานทำงานแม้ไม่มีคน login (ค่าเริ่มต้น -LogonType S4U ต้องเปิด PowerShell แบบ Administrator ตอนลงทะเบียน)
#   สำรองไปไดรฟ์เครือข่าย หรือ SQL Server อยู่เครื่องอื่น : -LogonType Password -Account DOMAIN\svc-sales (ถามรหัสผ่านครั้งเดียว)
param(
  [ValidateSet('Register', 'Nightly', 'Recall', 'CloseMonth', 'Commission', 'Notify', 'NotifyUrgent', 'Weekly', 'CreditHold', 'Outbox', 'Statement', 'Brief', 'Backup')]
  [string]$Job = 'Register',
  [string]$Server = '.\SQLEXPRESS',
  [string]$Database = 'CalLAB_Test',
  [ValidateSet('S4U', 'Password', 'Interactive')] [string]$LogonType = 'S4U',
  [string]$Account = "$env:USERDOMAIN\$env:USERNAME"
)

$ErrorActionPreference = 'Stop'

function Invoke-SalesSql([string]$Sql) {
  & sqlcmd -S $Server -d $Database -E -b -I -Q $Sql
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

$Api = (Resolve-Path (Join-Path $PSScriptRoot '..\Api')).Path
function Invoke-Node([string[]]$NodeArgs) {
  $env:DB_SERVER = $Server
  $env:DB_NAME = $Database
  Push-Location $Api
  try { & node @NodeArgs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }
  finally { Pop-Location }
}

switch ($Job) {
  'Nightly'    { Invoke-SalesSql 'EXEC dbo.sp_CL_SyncAll;'; return }
  'Recall'     { Invoke-SalesSql 'EXEC dbo.sp_Rc_RunDaily; EXEC dbo.sp_Rc_SendNotifications @SendToCustomer = 0; EXEC dbo.sp_Rc_DailySaleSummary;'; return }
  'CloseMonth' { Invoke-SalesSql 'EXEC dbo.sp_Kpi_CloseLastMonth;'; return }
  'Commission' { Invoke-Node @('tools/commission-monthly.js'); return }
  'Notify'     { Invoke-SalesSql 'EXEC dbo.sp_Sys_RefreshNotify;'; Invoke-Node @('tools/notify-send.js'); return }
  'NotifyUrgent' { Invoke-Node @('tools/notify-send.js', '--urgent'); return }
  'Weekly'     { Invoke-Node @('tools/weekly-report.js', '--send'); return }
  'CreditHold' { Invoke-SalesSql 'EXEC dbo.sp_Cus_RefreshCreditHold;'; return }
  'Outbox'     { Invoke-Node @('tools/outbox-worker.js'); return }
  'Statement'  { Invoke-Node @('tools/statement-mail.js'); return }
  'Brief'      { Invoke-SalesSql 'EXEC dbo.sp_Sys_RefreshNotify;'; Invoke-Node @('tools/morning-brief.js'); return }
  'Backup'     { & (Join-Path $Api 'tools\backup-sales.ps1') -Server $Server -Database $Database; return }
}

$ps = (Get-Command powershell.exe).Source
$self = $PSCommandPath
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
. (Join-Path $Api 'tools\task-logon.ps1')
$cred = $null
if ($LogonType -eq 'Password') { $cred = Get-Credential -UserName $Account -Message 'รหัสผ่านของบัญชีที่รันงานตามเวลาของระบบขาย' }

function Register-SalesJob([string]$Name, [string]$Which, $Trigger, [string]$Detail) {
  $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$self`" -Job $Which -Server `"$Server`" -Database $Database"
  $action = New-ScheduledTaskAction -Execute $ps -Argument $arg
  Register-SalesTask -Name $Name -Action $action -Trigger $Trigger -Settings $settings -Description $Detail -LogonType $LogonType -Account $Account -Credential $cred
  Write-Output "สร้าง $Name ($LogonType)"
}

Register-SalesJob 'Sales - Nightly Sync' 'Nightly' (New-ScheduledTaskTrigger -Daily -At '02:00') 'ทุกวัน 02:00 EXEC dbo.sp_CL_SyncAll'
Register-SalesJob 'Calibration Recall - Daily' 'Recall' (New-ScheduledTaskTrigger -Daily -At '07:30') 'ทุกวัน 07:30 อัปเดต Recall แจ้งเตือน และสรุปให้ Sale โดยไม่ส่งอีเมลลูกค้า'

Register-SalesJob 'Sales KPI - Close Month' 'CloseMonth' (New-ScheduledTaskTrigger -Daily -At '03:00') 'วันที่ 1 ของเดือน 03:00 EXEC dbo.sp_Kpi_CloseLastMonth'
$xml = Export-ScheduledTask -TaskName 'Sales KPI - Close Month'
$month = @'
<ScheduleByMonth><DaysOfMonth><Day>1</Day></DaysOfMonth><Months><January /><February /><March /><April /><May /><June /><July /><August /><September /><October /><November /><December /></Months></ScheduleByMonth>
'@
$xml = [regex]::Replace($xml, '<ScheduleByDay>\s*<DaysInterval>1</DaysInterval>\s*</ScheduleByDay>', $month)
if ($cred) { Register-ScheduledTask -TaskName 'Sales KPI - Close Month' -Xml $xml -Force -User $cred.UserName -Password $cred.GetNetworkCredential().Password | Out-Null }
else { Register-ScheduledTask -TaskName 'Sales KPI - Close Month' -Xml $xml -Force | Out-Null }
Write-Output 'ตั้ง Sales KPI - Close Month เป็นวันที่ 1 ของเดือน'

Register-SalesJob 'Sales - Commission' 'Commission' (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At '04:00') 'เช้าวันจันทร์ คำนวณค่าคอมเดือนก่อนหน้า แล้วแจ้งสรุปผ่าน outbox'
$xml2 = Export-ScheduledTask -TaskName 'Sales - Commission'
$month2 = @'
<ScheduleByMonth><DaysOfMonth><Day>1</Day></DaysOfMonth><Months><January /><February /><March /><April /><May /><June /><July /><August /><September /><October /><November /><December /></Months></ScheduleByMonth>
'@
$xml2 = [regex]::Replace($xml2, '<ScheduleByDay>\s*<DaysInterval>1</DaysInterval>\s*</ScheduleByDay>', $month2)
if ($cred) { Register-ScheduledTask -TaskName 'Sales - Commission' -Xml $xml2 -Force -User $cred.UserName -Password $cred.GetNetworkCredential().Password | Out-Null }
else { Register-ScheduledTask -TaskName 'Sales - Commission' -Xml $xml2 -Force | Out-Null }
Write-Output 'ตั้ง Sales - Commission เป็นวันที่ 1 ของเดือน'

Register-SalesJob 'Sales - Notify' 'Notify' (New-ScheduledTaskTrigger -Daily -At '08:00') 'ทุกวัน 08:00 สร้างแจ้งเตือนในระบบ แล้วส่งอีเมลหรือ LINE ถ้าตั้งค่าไว้'
Register-SalesJob 'Sales - Credit Hold' 'CreditHold' (New-ScheduledTaskTrigger -Daily -At '02:30') 'ทุกวัน 02:30 ประเมินระงับ / ปลดวงเงินเครดิตลูกค้าอัตโนมัติ แล้วแจ้งผ่าน outbox'
# เรื่องรออนุมัติ : ทุก 15 นาที 07:00-20:00 (ตั้ง APP_URL ในสภาพแวดล้อมของบัญชีที่รันงาน ข้อความจึงมีลิงก์)
$urgent = New-ScheduledTaskTrigger -Daily -At '07:00'
$urgent.Repetition = (New-ScheduledTaskTrigger -Once -At '07:00' -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration (New-TimeSpan -Hours 13)).Repetition
Register-SalesJob 'Sales - Notify Approvals' 'NotifyUrgent' $urgent 'ทุก 15 นาที 07:00-20:00 ส่งเรื่องรออนุมัติ (ใบเสนอราคา ใบสั่งซื้อ รายจ่าย ตัดหนี้ ส่วนลดอบรม) พร้อมลิงก์'
# คิวส่งออก (อีเมลใบเสนอราคา แจ้งระงับวงเงิน สรุปค่าคอม) : ทุก 5 นาทีตลอดวัน ต้องตั้ง SMTP_HOST / NOTIFY_WEBHOOK / LINE_TOKEN
$outbox = New-ScheduledTaskTrigger -Daily -At '00:00'
$outbox.Repetition = (New-ScheduledTaskTrigger -Once -At '00:00' -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Hours 24)).Repetition
Register-SalesJob 'Sales - Outbox' 'Outbox' $outbox 'ทุก 5 นาที ส่งงานค้างในคิว outbox (อีเมลใบเสนอราคา แจ้งระงับวงเงิน สรุปค่าคอม) พร้อมลองใหม่'
# ใบแจ้งยอดลูกค้าอัตโนมัติ : ตรวจทุกวัน 08:30 ส่งจริงเฉพาะเมื่อผู้จัดการเปิดที่หน้า ค่าตั้งบัญชี ในวันที่ตั้งไว้ และลูกค้าที่เปิดรับ (เดือนละครั้ง)
Register-SalesJob 'Sales - Statement' 'Statement' (New-ScheduledTaskTrigger -Daily -At '08:30') 'ทุกวัน 08:30 เข้าคิวใบแจ้งยอดลูกค้าที่เปิดรับ (ทำงานเฉพาะเมื่อเปิดส่งอัตโนมัติและตรงวันที่ตั้ง)'
# สรุปเช้ารายคน : ส่งเฉพาะคนที่เลือกรับเองที่หน้ามือถือ (ค่าเริ่มต้นไม่ส่ง) ต้องตั้ง SMTP และ APP_URL
Register-SalesJob 'Sales - Morning Brief' 'Brief' (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At '07:30') 'วันทำงาน 07:30 อีเมลสรุปงานของแต่ละคนที่เลือกรับ (นัดวันนี้ ใบที่ต้องติดตาม ใบที่ลูกค้าเปิดดู แจ้งเตือน)'
Register-SalesJob 'Sales - Weekly Report' 'Weekly' (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At '07:30') 'เช้าวันจันทร์ ส่งสรุปผู้บริหาร'
& (Join-Path $Api 'tools\backup-sales.ps1') -Register -Server $Server -Database $Database -LogonType $LogonType -Account $Account -Credential $cred
