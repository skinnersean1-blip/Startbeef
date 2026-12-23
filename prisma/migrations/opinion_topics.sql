-- Opinion mining: topics, mentions and scans (lib/topics.ts). Run each line on its own in the Turso console.
CREATE TABLE "Topic" ("id" TEXT NOT NULL PRIMARY KEY, "slug" TEXT NOT NULL, "name" TEXT NOT NULL, "pinned" BOOLEAN NOT NULL DEFAULT false, "hidden" BOOLEAN NOT NULL DEFAULT false, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "TopicMention" ("id" TEXT NOT NULL PRIMARY KEY, "topicId" TEXT NOT NULL, "userId" TEXT, "sourceType" TEXT NOT NULL, "sourceId" TEXT NOT NULL, "rootId" TEXT NOT NULL, "sentiment" TEXT, "evidence" INTEGER, "createdAt" DATETIME NOT NULL, CONSTRAINT "TopicMention_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic" ("id") ON DELETE CASCADE ON UPDATE CASCADE);
CREATE TABLE "OpinionScan" ("id" TEXT NOT NULL PRIMARY KEY, "sourceType" TEXT NOT NULL, "sourceId" TEXT NOT NULL, "categories" TEXT NOT NULL DEFAULT '[]', "evidence" INTEGER, "analyzedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX "Topic_slug_key" ON "Topic"("slug");
CREATE INDEX "TopicMention_createdAt_idx" ON "TopicMention"("createdAt");
CREATE INDEX "TopicMention_rootId_idx" ON "TopicMention"("rootId");
CREATE UNIQUE INDEX "TopicMention_topicId_sourceType_sourceId_key" ON "TopicMention"("topicId", "sourceType", "sourceId");
CREATE UNIQUE INDEX "OpinionScan_sourceType_sourceId_key" ON "OpinionScan"("sourceType", "sourceId");
