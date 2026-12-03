-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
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
    "template" TEXT NOT NULL DEFAULT '',
    "secrets" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Project_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Project" ("autoMode", "browserEnabled", "company", "createdAt", "dailyClickTarget", "description", "id", "meetingsEnabled", "name", "runTokenLimit", "secrets", "workspaceId") SELECT "autoMode", "browserEnabled", "company", "createdAt", "dailyClickTarget", "description", "id", "meetingsEnabled", "name", "runTokenLimit", "secrets", "workspaceId" FROM "Project";
DROP TABLE "Project";
ALTER TABLE "new_Project" RENAME TO "Project";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
