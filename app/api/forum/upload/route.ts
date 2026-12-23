import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { authOptions } from "@/lib/auth";
import { FORUM_IMAGE_MAX_BYTES, FORUM_IMAGE_TYPES } from "@/lib/forumMedia";

export const dynamic = "force-dynamic";

// Lets the post form hide the photo button until a Blob store is connected in Vercel.
export async function GET() {
  return NextResponse.json({ enabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN) });
}

// Issues a short-lived token so the browser uploads the image straight to Vercel Blob. Files never pass
// through this function, which keeps them clear of the serverless request-size limit.
export async function POST(req: NextRequest) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: "Photo uploads aren't set up yet." }, { status: 503 });
  }

  const body = (await req.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) throw new Error("Sign in to upload photos");
        if (!pathname.startsWith("forum/")) throw new Error("Invalid upload path");
        return {
          allowedContentTypes: FORUM_IMAGE_TYPES,
          maximumSizeInBytes: FORUM_IMAGE_MAX_BYTES,
          addRandomSuffix: true,
          tokenPayload: session.user.id,
        };
      },
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Upload failed" }, { status: 400 });
  }
}
