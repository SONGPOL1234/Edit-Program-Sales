# งานตามเวลาของระบบขายบน SQL Express (ไม่มี SQL Server Agent)
# ลงทะเบียน : powershell -NoProfile -ExecutionPolicy Bypass -File Register-SalesJobs.ps1
# รันทีละงาน  : powershell -NoProfile -ExecutionPolicy Bypass -File Register-SalesJobs.ps1 -Job Nightly
# บัญชี Windows ที่รันงานต้องอยู่ใน Sys_UserRole เป็น SALES_MGR / GM / MD
param(
  [ValidateSet('Register', 'Nightly', 'Recall', 'CloseMonth')]
  [string]$Job = 'Register',
  [string]$Server = '.\SQLEXPRESS',
  [string]$Database = 'CalLAB_Test'
)

$ErrorActionPreference = 'Stop'

function Invoke-SalesSql([string]$Sql) {
  & sqlcmd -S $Server -d $Database -E -b -I -Q $Sql
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

switch ($Job) {
  'Nightly'    { Invoke-SalesSql 'EXEC dbo.sp_CL_SyncAll;'; return }
  'Recall'     { Invoke-SalesSql 'EXEC dbo.sp_Rc_RunDaily; EXEC dbo.sp_Rc_SendNotifications @SendToCustomer = 0; EXEC dbo.sp_Rc_DailySaleSummary;'; return }
  'CloseMonth' { Invoke-SalesSql 'EXEC dbo.sp_Kpi_CloseLastMonth;'; return }
}

$ps = (Get-Command powershell.exe).Source
$self = $PSCommandPath
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

function Register-SalesJob([string]$Name, [string]$Which, $Trigger, [string]$Detail) {
  $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$self`" -Job $Which -Server `"$Server`" -Database $Database"
  $action = New-ScheduledTaskAction -Execute $ps -Argument $arg
  Register-ScheduledTask -TaskName $Name -Action $action -Trigger $Trigger -Settings $settings -Principal $principal -Force -Description $Detail | Out-Null
  Write-Output "สร้าง $Name"
}

Register-SalesJob 'Sales - Nightly Sync' 'Nightly' (New-ScheduledTaskTrigger -Daily -At '02:00') 'ทุกวัน 02:00 EXEC dbo.sp_CL_SyncAll'
Register-SalesJob 'Calibration Recall - Daily' 'Recall' (New-ScheduledTaskTrigger -Daily -At '07:30') 'ทุกวัน 07:30 อัปเดต Recall แจ้งเตือน และสรุปให้ Sale โดยไม่ส่งอีเมลลูกค้า'

Register-SalesJob 'Sales KPI - Close Month' 'CloseMonth' (New-ScheduledTaskTrigger -Daily -At '03:00') 'วันที่ 1 ของเดือน 03:00 EXEC dbo.sp_Kpi_CloseLastMonth'
$xml = Export-ScheduledTask -TaskName 'Sales KPI - Close Month'
$month = @'
<ScheduleByMonth><DaysOfMonth><Day>1</Day></DaysOfMonth><Months><January /><February /><March /><April /><May /><June /><July /><August /><September /><October /><November /><December /></Months></ScheduleByMonth>
'@
$xml = [regex]::Replace($xml, '<ScheduleByDay>\s*<DaysInterval>1</DaysInterval>\s*</ScheduleByDay>', $month)
Register-ScheduledTask -TaskName 'Sales KPI - Close Month' -Xml $xml -Force | Out-Null
Write-Output 'ตั้ง Sales KPI - Close Month เป็นวันที่ 1 ของเดือน'
