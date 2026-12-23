-- Up to 4 photos/GIFs per message board post and reply. Run each line on its own in the Turso console.
ALTER TABLE "ForumThread" ADD COLUMN "imageUrls" TEXT;
ALTER TABLE "ForumComment" ADD COLUMN "imageUrls" TEXT;
