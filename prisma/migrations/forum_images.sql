-- Photos and GIFs on message board posts and replies. Run each line on its own in the Turso console.
ALTER TABLE "ForumThread" ADD COLUMN "imageUrl" TEXT;
ALTER TABLE "ForumComment" ADD COLUMN "imageUrl" TEXT;
