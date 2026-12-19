# ให้ Sales API ขึ้นเองหลังรีบูต และเขียน log ลงไฟล์
# ใช้ NSSM ถ้ามี  ไม่งั้นใช้ pm2  ไม่งั้นใช้ Task Scheduler ตอนเปิดเครื่อง
# ตัวอย่าง
#   .\install-service.ps1
#   .\install-service.ps1 -TrustProxy
param(
    [string]$Name = 'SalesApi',
    [switch]$TrustProxy,
    [ValidateSet('S4U', 'Password', 'Interactive')] [string]$LogonType = 'S4U',
    [string]$Account = "$env:USERDOMAIN\$env:USERNAME"
)
$ErrorActionPreference = 'Stop'
$Api = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Node = (Get-Command node).Source
$Logs = Join-Path $Api 'logs'
New-Item -ItemType Directory -Force -Path $Logs | Out-Null

$envFile = @()
if ($TrustProxy) { $envFile += 'TRUST_PROXY=1' }
# บริการฟังเฉพาะเครื่องนี้  TLS อยู่ที่ reverse proxy
$envFile += 'HOST=127.0.0.1'

if (Get-Command nssm -ErrorAction SilentlyContinue) {
    & nssm install $Name $Node server.js
    & nssm set $Name AppDirectory $Api
    & nssm set $Name AppStdout (Join-Path $Logs 'service-out.log')
    & nssm set $Name AppStderr (Join-Path $Logs 'service-err.log')
    & nssm set $Name AppRotateFiles 1
    & nssm set $Name AppRotateBytes 10485760
    & nssm set $Name Start SERVICE_AUTO_START
    if ($TrustProxy) { & nssm set $Name AppEnvironmentExtra 'TRUST_PROXY=1' 'HOST=127.0.0.1' }
    else { & nssm set $Name AppEnvironmentExtra 'HOST=127.0.0.1' }
    Write-Output "ติดตั้งบริการ $Name ด้วย NSSM แล้ว เริ่มด้วย: nssm start $Name"
    return
}

if (Get-Command pm2 -ErrorAction SilentlyContinue) {
    Push-Location $Api
    if ($TrustProxy) { $env:TRUST_PROXY = '1' }
    $env:HOST = '127.0.0.1'
    & pm2 start server.js --name $Name --time --output (Join-Path $Logs 'service-out.log') --error (Join-Path $Logs 'service-err.log')
    & pm2 save
    Pop-Location
    Write-Output "เริ่ม $Name ด้วย pm2 แล้ว ตั้งให้ขึ้นหลังรีบูตด้วย: pm2 startup"
    return
}

$ps = (Get-Command powershell.exe).Source
$cmd = "Set-Location -LiteralPath '$Api'; `$env:HOST='127.0.0.1'; $(if ($TrustProxy) { "`$env:TRUST_PROXY='1'; " } )& '$Node' server.js *>> '$Logs\service-out.log'"
$action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -WindowStyle Hidden -Command $cmd"
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
. (Join-Path $PSScriptRoot 'task-logon.ps1')
Register-SalesTask -Name $Name -Action $action -Trigger $trigger -Settings $settings -Description 'เปิด Sales API หลังเปิดเครื่อง และเก็บ log ที่ Api/logs' -LogonType $LogonType -Account $Account
Write-Output "ยังไม่พบ NSSM หรือ pm2 จึงสร้าง Scheduled Task $Name ตอนเปิดเครื่อง ($LogonType)  log อยู่ที่ $Logs"
if ($LogonType -eq 'Interactive') { Write-Output 'Interactive : งานเริ่มเมื่อบัญชีนี้ login เท่านั้น  ใช้ -LogonType S4U เพื่อให้เริ่มหลังรีบูตโดยไม่ต้อง login' }
