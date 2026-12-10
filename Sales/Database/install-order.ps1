# ลำดับติดตั้งระบบขาย ใช้ร่วมกันโดย Install-Sales.ps1 และ TestKit\Install_TestDB.ps1
# แก้ลำดับที่ไฟล์นี้ไฟล์เดียว แล้วให้ตารางใน Install_Order.md ตรงกัน
# Agent = ข้ามบน LocalDB / Express และรันเมื่อใส่ -WithAgentJobs
$SalesInstallOrder = @(
    @{ N = 1;  File = 'Recall\Recall_System.sql' },
    @{ N = 2;  File = 'Quatation List\Quotation_List.sql' },
    @{ N = 3;  File = 'Quotation Calibration\Quotation_Calibration.sql' },
    @{ N = 4;  File = 'Customer\Customer_Design.sql' },
    @{ N = 5;  File = 'Status\Status_Checking.sql' },
    @{ N = 6;  File = 'Product\Product_Stock.sql' },
    @{ N = 7;  File = 'Training\Training_Management.sql' },
    @{ N = 8;  File = 'Database\CalLAB_Bridge.sql' },
    @{ N = 9;  File = 'Database\CalLAB_Bridge_Part2.sql' },
    @{ N = 10; File = 'Sales KPI\Sales_KPI.sql' },
    @{ N = 11; File = 'Database\SQL_Agent_Jobs.sql'; Agent = $true },
    @{ N = 12; File = 'Database\CrmAccount_Rules.sql' },
    @{ N = 13; File = 'Database\SalesFlow_Rules.sql' },
    @{ N = 14; File = 'Database\Auth_Customer.sql' },
    @{ N = 15; File = 'Database\Finance_Collect.sql' },
    @{ N = 16; File = 'Database\Repair_Workflow.sql' },
    @{ N = 17; File = 'Database\Procurement_Workflow.sql' },
    @{ N = 18; File = 'Database\Quotation_Guard.sql' },
    @{ N = 19; File = 'Database\Customer_Change.sql' },
    @{ N = 20; File = 'Database\Account_Kpi.sql' },
    @{ N = 21; File = 'Database\Ops_Monitor.sql' },
    @{ N = 22; File = 'Database\Audit_Log.sql' },
    @{ N = 23; File = 'Database\Notify.sql' },
    @{ N = 24; File = 'Database\Backup_Plan.sql' },
    @{ N = 25; File = 'Database\Quote_Send.sql' },
    @{ N = 26; File = 'Database\Crm_Activity.sql' },
    @{ N = 27; File = 'Database\Finance_Books.sql' },
    @{ N = 28; File = 'Database\Training_Ops.sql' },
    @{ N = 29; File = 'Database\Repair_Counter.sql' },
    @{ N = 30; File = 'Database\Procurement_Rules.sql' },
    @{ N = 31; File = 'Database\Kpi_Rules.sql' },
    @{ N = 32; File = 'Database\Account_SalesDocs.sql' }
    @{ N = 33; File = 'Database\Account_Bridge.sql' }
    @{ N = 34; File = 'Database\Account_Issue.sql' }
)
