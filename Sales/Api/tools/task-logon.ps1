# ใช้ร่วมกันโดย Register-SalesJobs.ps1, backup-sales.ps1, install-service.ps1 (dot-source)
# ลงทะเบียน Scheduled Task ให้ทำงานแม้ไม่มีคน login
#   S4U         (ค่าเริ่มต้น) รันด้วยบัญชีปัจจุบันโดยไม่เก็บรหัสผ่าน ต่อ SQL Server เครื่องเดียวกันด้วย Windows Authentication ได้
#               แต่เข้าไดรฟ์เครือข่าย / SQL Server เครื่องอื่นไม่ได้ ต้องเปิด PowerShell แบบ Administrator ตอนลงทะเบียน
#   Password    รันด้วยบัญชีที่ระบุ ถามรหัสผ่านครั้งเดียว Windows เก็บไว้ ใช้เมื่อต้องเขียนไดรฟ์เครือข่ายหรือ SQL Server อยู่เครื่องอื่น
#   Interactive แบบเดิม : ทำงานเฉพาะตอนบัญชีนี้ login อยู่ (ใช้ทดสอบเท่านั้น)
function Register-SalesTask {
    param(
        [Parameter(Mandatory)] [string]$Name,
        [Parameter(Mandatory)] $Action,
        [Parameter(Mandatory)] $Trigger,
        [Parameter(Mandatory)] $Settings,
        [string]$Description = 'Sales',
        [ValidateSet('S4U', 'Password', 'Interactive')] [string]$LogonType = 'S4U',
        [string]$Account = "$env:USERDOMAIN\$env:USERNAME",
        [pscredential]$Credential
    )
    if ($LogonType -eq 'Password') {
        if (-not $Credential) { $Credential = Get-Credential -UserName $Account -Message "รหัสผ่านของบัญชีที่รันงาน $Name" }
        Register-ScheduledTask -TaskName $Name -Action $Action -Trigger $Trigger -Settings $Settings -Force -Description $Description `
            -User $Credential.UserName -Password $Credential.GetNetworkCredential().Password -RunLevel Limited | Out-Null
    } else {
        $principal = New-ScheduledTaskPrincipal -UserId $Account -LogonType $LogonType -RunLevel Limited
        Register-ScheduledTask -TaskName $Name -Action $Action -Trigger $Trigger -Settings $Settings -Principal $principal -Force -Description $Description | Out-Null
    }
}
