import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { FORUM_MAX_IMAGES, forumImageFields, isForumImageUrl } from "@/lib/forumMedia";
import { inBackground } from "@/lib/background";
import { tagActivity } from "@/lib/topics";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const cursor = searchParams.get("cursor");

  try {
    const threads = await prisma.forumThread.findMany({
      take: 20,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { createdAt: "desc" },
      include: {
        author: { select: { handle: true, username: true, isAnonymous: true, anonHandle: true } },
        _count: { select: { comments: true } },
      },
    });

    const nextCursor = threads.length === 20 ? threads[threads.length - 1].id : null;
    return NextResponse.json({ threads, nextCursor });
  } catch (err: any) {
    console.error("GET /api/forum error:", err);
    return NextResponse.json({ threads: [], nextCursor: null, error: err?.message }, { status: 500 });
  }
}

const createSchema = z
  .object({
    title:    z.string().min(4).max(200),
    body:     z.string().max(5000).default(""),
    imageUrl: z.string().refine(isForumImageUrl, "Invalid image").optional(),
    imageUrls: z.array(z.string().refine(isForumImageUrl, "Invalid image")).max(FORUM_MAX_IMAGES).optional(),
  })
  .transform((d) => ({ ...d, images: d.imageUrls ?? (d.imageUrl ? [d.imageUrl] : []) }))
  .refine((d) => d.body.trim().length > 0 || d.images.length > 0, { message: "Add some text or a photo" });

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = createSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid post" }, { status: 400 });
  }
  const { title, body: threadBody, images } = parsed.data;

  try {
    const thread = await prisma.forumThread.create({
      data: { title, body: threadBody, ...forumImageFields(images), authorId: session.user.id },
      include: {
        author: { select: { handle: true, username: true, isAnonymous: true, anonHandle: true } },
        _count: { select: { comments: true } },
      },
    });
    inBackground("topics:thread", () =>
      tagActivity({
        type: "THREAD", id: thread.id, rootId: thread.id, userId: thread.authorId, createdAt: thread.createdAt,
        text: `${title}\n\n${threadBody}`, imageUrls: images,
      })
    );
    return NextResponse.json({ thread }, { status: 201 });
  } catch (err: any) {
    console.error("POST /api/forum error:", err);
    return NextResponse.json({ error: err?.message ?? "Failed to create thread" }, { status: 500 });
  }
}
