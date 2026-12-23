import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { FORUM_MAX_IMAGES, forumImageFields, isForumImageUrl } from "@/lib/forumMedia";
import { inBackground } from "@/lib/background";
import { tagActivity } from "@/lib/topics";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    content:   z.string().max(2000).default(""),
    imageUrl:  z.string().refine(isForumImageUrl, "Invalid image").optional(),
    imageUrls: z.array(z.string().refine(isForumImageUrl, "Invalid image")).max(FORUM_MAX_IMAGES).optional(),
    parentId:  z.string().nullish(),
    textColor: z.string().optional(),
    fontStyle: z.string().optional(),
  })
  .transform((d) => ({ ...d, images: d.imageUrls ?? (d.imageUrl ? [d.imageUrl] : []) }))
  .refine((d) => d.content.trim().length > 0 || d.images.length > 0, { message: "Add some text or a photo" });

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: threadId } = await params;
  const thread = await prisma.forumThread.findUnique({ where: { id: threadId } });
  if (!thread) return NextResponse.json({ error: "Thread not found" }, { status: 404 });

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid reply" }, { status: 400 });
  }
  const { content, images, parentId, textColor, fontStyle } = parsed.data;

  const comment = await prisma.forumComment.create({
    data: {
      threadId,
      authorId: session.user.id,
      content,
      ...forumImageFields(images),
      parentId: parentId ?? null,
      textColor: textColor ?? null,
      fontStyle: fontStyle ?? null,
    },
    include: {
      author: { select: { id: true, handle: true, username: true, isAnonymous: true, anonHandle: true } },
    },
  });

  inBackground("topics:comment", () =>
    tagActivity({
      type: "COMMENT", id: comment.id, rootId: threadId, userId: comment.authorId, createdAt: comment.createdAt,
      text: content, imageUrls: images, context: `Thread: ${thread.title}\n\n${thread.body}`,
    })
  );

  return NextResponse.json({ comment }, { status: 201 });
}
