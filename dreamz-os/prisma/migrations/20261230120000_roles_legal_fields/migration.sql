-- Roles & fields for the final round: Trainer + Reception roles, legal.* permission,
-- reception lead fields (language level, fee received), document folder path.
-- Additive only.

ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "targetLanguage" TEXT;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "languageLevel" TEXT;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "feeReceivedAmount" DECIMAL(12,2);
ALTER TABLE "Document" ADD COLUMN IF NOT EXISTS "folder" TEXT;

-- legal.* permission (legal & compliance vault)
INSERT INTO "Permission" ("id", "key", "description")
VALUES ('perm-legal-vault', 'legal.*', 'Legal & compliance vault')
ON CONFLICT ("key") DO NOTHING;

-- New approved roles
INSERT INTO "Role" ("id", "name", "description", "isSystem", "createdAt", "updatedAt")
VALUES
  ('role-trainer', 'Trainer', 'Trainer: CRM, Academy student entry/attendance/assessments, documents, legal', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('role-reception', 'Reception', 'Reception: trainer access plus immigration lead intake (language level, fee received)', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;

-- Helper: ensure every permission key we reference exists (no-op when already present).
INSERT INTO "Permission" ("id", "key", "description")
SELECT 'perm-sync-' || replace(k, '.', '-'), k, k
FROM unnest(ARRAY['crm.*','pipelines.*','immigration.*','academy.*','mbbs.*','education.*','infra.*','foundation.*','hrms.*','finance.*','documents.*','reports.*','settings.*','admin.*','calls.*','calls.read','calls.manage','legal.*']) AS k
ON CONFLICT ("key") DO NOTHING;

-- Trainer grants
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "Role" r JOIN "Permission" p ON p."key" IN ('crm.*','academy.*','documents.*','legal.*','reports.*')
WHERE r."name" = 'Trainer'
ON CONFLICT DO NOTHING;

-- Reception grants (trainer + immigration)
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "Role" r JOIN "Permission" p ON p."key" IN ('crm.*','academy.*','documents.*','legal.*','reports.*','immigration.*')
WHERE r."name" = 'Reception'
ON CONFLICT DO NOTHING;

-- Team Leader: add immigration, academy, legal
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "Role" r JOIN "Permission" p ON p."key" IN ('immigration.*','academy.*','legal.*')
WHERE r."name" = 'Team Leader'
ON CONFLICT DO NOTHING;

-- MD / CEO: add legal.*, remove admin.* (only Super Admin has god mode)
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "Role" r JOIN "Permission" p ON p."key" = 'legal.*'
WHERE r."name" IN ('MD', 'CEO')
ON CONFLICT DO NOTHING;

DELETE FROM "RolePermission" rp
USING "Role" r, "Permission" p
WHERE rp."roleId" = r."id" AND rp."permissionId" = p."id"
  AND r."name" IN ('MD', 'CEO') AND p."key" = 'admin.*';

-- Standard Employee: leads + own tasks + attendance only (no documents)
DELETE FROM "RolePermission" rp
USING "Role" r, "Permission" p
WHERE rp."roleId" = r."id" AND rp."permissionId" = p."id"
  AND r."name" = 'Employee' AND p."key" = 'documents.*';
