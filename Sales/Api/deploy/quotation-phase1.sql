/* Run once after the Sales schema, before starting the new API. Safe to rerun.
   Existing descriptions are decoded on read, not rewritten in bulk. */
SET XACT_ABORT ON;
BEGIN TRAN;
IF COL_LENGTH('dbo.Qt_Quotation', 'EditVersion') IS NULL
    ALTER TABLE dbo.Qt_Quotation ADD EditVersion ROWVERSION NOT NULL;
IF COL_LENGTH('dbo.Qt_QuotationItem', 'ServiceType') IS NULL
    ALTER TABLE dbo.Qt_QuotationItem ADD ServiceType VARCHAR(4) NULL
        CONSTRAINT CK_Qt_ItemService CHECK (ServiceType IN ('rep','cal','prod'));
IF COL_LENGTH('dbo.Qt_QuotationItem', 'PairID') IS NULL
    ALTER TABLE dbo.Qt_QuotationItem ADD PairID VARCHAR(64) NULL;
IF COL_LENGTH('dbo.Qt_QuotationItem', 'FaultDetail') IS NULL
    ALTER TABLE dbo.Qt_QuotationItem ADD FaultDetail NVARCHAR(2000) NULL;

/* Empty QN = new editor draft. No reserved QN or changes to the business workflow. */
IF OBJECT_ID('dbo.Qt_EditorDraft', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Qt_EditorDraft (
        LoginName NVARCHAR(128) NOT NULL,
        QNNo NVARCHAR(30) NOT NULL,
        Body NVARCHAR(MAX) NOT NULL CHECK (ISJSON(Body) = 1),
        SavedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        DraftVersion ROWVERSION NOT NULL,
        CONSTRAINT PK_Qt_EditorDraft PRIMARY KEY(LoginName, QNNo)
    );
    CREATE INDEX IX_Qt_EditorDraft_Expiry ON dbo.Qt_EditorDraft(SavedAt);
END;
COMMIT;
