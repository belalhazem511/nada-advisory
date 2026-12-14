-- =============================================================================
-- Nada Advisory - SQL Server schema
--
-- Run with:  npm run db:migrate
-- Re-running is safe: every object is guarded by OBJECT_ID / sys.indexes.
--
-- ${SCHEMA} is replaced by the runner with DB_SCHEMA (default: dbo).
--
-- Key columns use COLLATE Latin1_General_100_BIN2 on purpose: the application
-- treats content keys as case-sensitive JSON object keys, and a default
-- case-insensitive collation would silently merge 'home/Hero/title' with
-- 'home/hero/title'. Do not remove those COLLATE clauses.
-- =============================================================================

IF SCHEMA_ID(N'${SCHEMA}') IS NULL
  EXEC(N'CREATE SCHEMA ${SCHEMA} AUTHORIZATION dbo');
GO

-- -----------------------------------------------------------------------------
-- Single-owner authentication state. The random initial version ensures a
-- restored pre-feature database cannot accidentally match a newly issued token.
-- Re-running this migration never resets an existing version.
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'${SCHEMA}.AuthState', N'U') IS NULL
CREATE TABLE ${SCHEMA}.AuthState (
  Id             tinyint      NOT NULL CONSTRAINT PK_AuthState PRIMARY KEY,
  SessionVersion bigint       NOT NULL,
  UpdatedAt      datetime2(3) NOT NULL CONSTRAINT DF_AuthState_UpdatedAt DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_AuthState_Singleton CHECK (Id = 1),
  CONSTRAINT CK_AuthState_SessionVersion CHECK (SessionVersion >= 0)
);
GO

IF NOT EXISTS (
  SELECT 1 FROM ${SCHEMA}.AuthState WITH (UPDLOCK, HOLDLOCK) WHERE Id = 1
)
BEGIN
  DECLARE @InitialSessionVersion bigint =
    CONVERT(bigint, CRYPT_GEN_RANDOM(8)) & CAST(0x7FFFFFFFFFFFFFFF AS bigint);
  INSERT INTO ${SCHEMA}.AuthState (Id, SessionVersion, UpdatedAt)
  VALUES (1, @InitialSessionVersion, SYSUTCDATETIME());
END;
GO

-- -----------------------------------------------------------------------------
-- Submissions: contact enquiries, tour requests and reviews in one table.
-- The application models these as a single Entry[] discriminated by Kind.
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'${SCHEMA}.Entries', N'U') IS NULL
CREATE TABLE ${SCHEMA}.Entries (
  Id            uniqueidentifier NOT NULL CONSTRAINT PK_Entries PRIMARY KEY,
  Kind          varchar(10)      NOT NULL,                                   -- contact | tour | review
  Name          nvarchar(120)    NOT NULL,
  ShowName      bit              NULL,                                       -- reviews only
  Email         nvarchar(254)    NOT NULL,                                   -- '' for admin-authored reviews
  Message       nvarchar(max)    NOT NULL,
  PreferredDate date             NULL,                                       -- tour only
  PreferredTime varchar(5)       NULL,                                       -- 'HH:mm', tour only
  Topic         nvarchar(150)    NOT NULL CONSTRAINT DF_Entries_Topic     DEFAULT N'',
  Status        varchar(20)      NOT NULL,
  Delivery      varchar(20)      NOT NULL CONSTRAINT DF_Entries_Delivery  DEFAULT 'Not applicable',
  CreatedAt     datetime2(3)     NOT NULL CONSTRAINT DF_Entries_CreatedAt DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_Entries_Kind CHECK (Kind IN ('contact', 'tour', 'review'))
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Entries_Kind_Status' AND object_id = OBJECT_ID(N'${SCHEMA}.Entries'))
  CREATE INDEX IX_Entries_Kind_Status ON ${SCHEMA}.Entries (Kind, Status) INCLUDE (CreatedAt);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Entries_CreatedAt' AND object_id = OBJECT_ID(N'${SCHEMA}.Entries'))
  CREATE INDEX IX_Entries_CreatedAt ON ${SCHEMA}.Entries (CreatedAt DESC);
GO

-- -----------------------------------------------------------------------------
-- Uploaded image registry.
--
-- The bytes live as files on the server's persistent disk under
-- MEDIA_ROOT/media; this table holds only identity, URL and metadata.
-- (The build only runs one app process with a mounted volume, see SETUP.md.)
-- Id is the GUID stem of FileName, so the row and the file always agree.
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'${SCHEMA}.MediaFile', N'U') IS NULL
CREATE TABLE ${SCHEMA}.MediaFile (
  Id          uniqueidentifier NOT NULL CONSTRAINT PK_MediaFile PRIMARY KEY,  -- GUID stem of FileName
  FileName    nvarchar(80)     NOT NULL CONSTRAINT UQ_MediaFile_FileName UNIQUE,
  Url         nvarchar(400)    NOT NULL,                                     -- Cloudinary link (old rows: '/api/visual-media/<FileName>')
  ContentType varchar(20)      NOT NULL,                                     -- image/jpeg | image/png | image/webp
  ByteLength  int              NOT NULL,
  Sha256      binary(32)       NOT NULL,
  Root        varchar(20)      NOT NULL CONSTRAINT DF_MediaFile_Root      DEFAULT 'uploads',
  CreatedAt   datetime2(3)     NOT NULL CONSTRAINT DF_MediaFile_CreatedAt DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_MediaFile_Root      CHECK (Root IN ('uploads', 'artwork')),
  CONSTRAINT CK_MediaFile_Extension CHECK (FileName LIKE '%.jpeg' OR FileName LIKE '%.png' OR FileName LIKE '%.webp')
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_MediaFile_CreatedAt' AND object_id = OBJECT_ID(N'${SCHEMA}.MediaFile'))
  CREATE INDEX IX_MediaFile_CreatedAt ON ${SCHEMA}.MediaFile (CreatedAt DESC);
GO

-- -----------------------------------------------------------------------------
-- Editable text. Formerly Store.copy (admin "copy" fields) and Store.visualCopy
-- (inline visual editor overrides).
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'${SCHEMA}.ContentText', N'U') IS NULL
CREATE TABLE ${SCHEMA}.ContentText (
  [Key]     nvarchar(350) COLLATE Latin1_General_100_BIN2 NOT NULL PRIMARY KEY,
  [Value]   nvarchar(max) NOT NULL,
  UpdatedAt datetime2(3)  NOT NULL CONSTRAINT DF_ContentText_UpdatedAt DEFAULT SYSUTCDATETIME()
);
GO

IF OBJECT_ID(N'${SCHEMA}.VisualText', N'U') IS NULL
CREATE TABLE ${SCHEMA}.VisualText (
  [Key]   nvarchar(350) COLLATE Latin1_General_100_BIN2 NOT NULL PRIMARY KEY,
  [Value] nvarchar(max) NOT NULL
);
GO

-- -----------------------------------------------------------------------------
-- Image assignments. Formerly Store.visualImages (key -> URL) and
-- Store.media (artwork slot '1'..'19' -> file name). Both now reference the
-- registry, so URLs are derived and never drift from the file.
-- -----------------------------------------------------------------------------
IF OBJECT_ID(N'${SCHEMA}.VisualImage', N'U') IS NULL
CREATE TABLE ${SCHEMA}.VisualImage (
  [Key]   nvarchar(350) COLLATE Latin1_General_100_BIN2 NOT NULL PRIMARY KEY,
  MediaId uniqueidentifier NOT NULL REFERENCES ${SCHEMA}.MediaFile (Id)
);
GO

IF OBJECT_ID(N'${SCHEMA}.ArtworkMedia', N'U') IS NULL
CREATE TABLE ${SCHEMA}.ArtworkMedia (
  SlotId  varchar(2)       NOT NULL PRIMARY KEY,                             -- '1' .. '19'
  MediaId uniqueidentifier NOT NULL REFERENCES ${SCHEMA}.MediaFile (Id)
);
GO

-- Ordered photo list per gallery section (formerly Store.galleryPhotos).
-- Uses an int identity because (Key nvarchar(350) + Url nvarchar(400)) would
-- exceed SQL Server's 900-byte index key limit.
IF OBJECT_ID(N'${SCHEMA}.GalleryPhoto', N'U') IS NULL
CREATE TABLE ${SCHEMA}.GalleryPhoto (
  Id        int            IDENTITY(1, 1) PRIMARY KEY,
  [Key]     nvarchar(350)  COLLATE Latin1_General_100_BIN2 NOT NULL,
  MediaId   uniqueidentifier NOT NULL REFERENCES ${SCHEMA}.MediaFile (Id),
  SortOrder int            NOT NULL,
  CONSTRAINT UQ_GalleryPhoto UNIQUE ([Key], MediaId)
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_GalleryPhoto_Key_Order' AND object_id = OBJECT_ID(N'${SCHEMA}.GalleryPhoto'))
  CREATE INDEX IX_GalleryPhoto_Key_Order ON ${SCHEMA}.GalleryPhoto ([Key], SortOrder);
GO

-- Original photos hidden from a gallery (formerly Store.removedPhotos).
-- These are shipped assets such as '/api/art/1', not uploaded files.
IF OBJECT_ID(N'${SCHEMA}.RemovedPhoto', N'U') IS NULL
CREATE TABLE ${SCHEMA}.RemovedPhoto (
  [Key] nvarchar(350) COLLATE Latin1_General_100_BIN2 NOT NULL,
  Src   nvarchar(40)  COLLATE Latin1_General_100_BIN2 NOT NULL,
  CONSTRAINT PK_RemovedPhoto PRIMARY KEY ([Key], Src)
);
GO

-- Pages reset to their shipped defaults (formerly Store.restoredPages).
IF OBJECT_ID(N'${SCHEMA}.RestoredPage', N'U') IS NULL
CREATE TABLE ${SCHEMA}.RestoredPage (
  Page varchar(40) COLLATE Latin1_General_100_BIN2 NOT NULL PRIMARY KEY
);
GO

-- Section order/visibility per page (formerly Store.layouts).
IF OBJECT_ID(N'${SCHEMA}.PageLayoutBlock', N'U') IS NULL
CREATE TABLE ${SCHEMA}.PageLayoutBlock (
  Page      nvarchar(40)  COLLATE Latin1_General_100_BIN2 NOT NULL,
  BlockId   nvarchar(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [Type]    nvarchar(60)  NOT NULL,
  Hidden    bit           NOT NULL,
  SortOrder int           NOT NULL,
  CONSTRAINT PK_PageLayoutBlock PRIMARY KEY (Page, BlockId)
);
GO
