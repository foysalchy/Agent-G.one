-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_HumanTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "by" TEXT NOT NULL DEFAULT '',
    "runId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'TASK',
    "leadId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" DATETIME,
    CONSTRAINT "HumanTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_HumanTask" ("by", "createdAt", "details", "doneAt", "id", "priority", "projectId", "runId", "status", "title") SELECT "by", "createdAt", "details", "doneAt", "id", "priority", "projectId", "runId", "status", "title" FROM "HumanTask";
DROP TABLE "HumanTask";
ALTER TABLE "new_HumanTask" RENAME TO "HumanTask";
CREATE INDEX "HumanTask_projectId_status_idx" ON "HumanTask"("projectId", "status");
CREATE TABLE "new_Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "workspaceId" TEXT NOT NULL,
    "autoMode" BOOLEAN NOT NULL DEFAULT false,
    "meetingsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "browserEnabled" BOOLEAN NOT NULL DEFAULT false,
    "runTokenLimit" INTEGER NOT NULL DEFAULT 0,
    "dailyClickTarget" INTEGER NOT NULL DEFAULT 0,
    "company" TEXT NOT NULL DEFAULT '',
    "secrets" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Project_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Project" ("autoMode", "browserEnabled", "createdAt", "dailyClickTarget", "description", "id", "meetingsEnabled", "name", "runTokenLimit", "secrets", "workspaceId") SELECT "autoMode", "browserEnabled", "createdAt", "dailyClickTarget", "description", "id", "meetingsEnabled", "name", "runTokenLimit", "secrets", "workspaceId" FROM "Project";
DROP TABLE "Project";
ALTER TABLE "new_Project" RENAME TO "Project";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
