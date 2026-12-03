-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AgentUsage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "cost" REAL NOT NULL DEFAULT 0,
    CONSTRAINT "AgentUsage_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_AgentUsage" ("agentId", "id", "runId", "tokensIn", "tokensOut") SELECT "agentId", "id", "runId", "tokensIn", "tokensOut" FROM "AgentUsage";
DROP TABLE "AgentUsage";
ALTER TABLE "new_AgentUsage" RENAME TO "AgentUsage";
CREATE INDEX "AgentUsage_agentId_idx" ON "AgentUsage"("agentId");
CREATE UNIQUE INDEX "AgentUsage_runId_agentId_key" ON "AgentUsage"("runId", "agentId");
CREATE TABLE "new_Run" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "result" TEXT,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "costUsd" REAL NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    CONSTRAINT "Run_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Run" ("createdAt", "finishedAt", "goal", "id", "projectId", "result", "source", "status", "tokensIn", "tokensOut") SELECT "createdAt", "finishedAt", "goal", "id", "projectId", "result", "source", "status", "tokensIn", "tokensOut" FROM "Run";
DROP TABLE "Run";
ALTER TABLE "new_Run" RENAME TO "Run";
CREATE TABLE "new_Workspace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creditUsd" REAL NOT NULL DEFAULT 0,
    "creditBaseline" REAL NOT NULL DEFAULT 0,
    "secrets" TEXT NOT NULL DEFAULT ''
);
INSERT INTO "new_Workspace" ("createdAt", "creditBaseline", "creditUsd", "id", "name") SELECT "createdAt", "creditBaseline", "creditUsd", "id", "name" FROM "Workspace";
DROP TABLE "Workspace";
ALTER TABLE "new_Workspace" RENAME TO "Workspace";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
