import { NextResponse } from "next/server";
import { getHotTopics } from "@/lib/topics";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ topics: await getHotTopics(10) });
  } catch (err) {
    // Before the topic tables exist the row simply stays hidden.
    console.error("GET /api/topics/hot:", err);
    return NextResponse.json({ topics: [] });
  }
}
