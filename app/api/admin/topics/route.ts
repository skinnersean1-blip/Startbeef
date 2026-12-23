import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { getTopicStats, tagActivity, tagBet, untaggedActivity } from "@/lib/topics";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BATCH = 6;

async function guard() {
  const session = await getServerSession(authOptions);
  return isAdmin(session?.user?.email);
}

export async function GET(req: NextRequest) {
  if (!(await guard())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const days = Number(req.nextUrl.searchParams.get("days")) || 7;
  const [topics, pending] = await Promise.all([
    getTopicStats({ windowDays: Math.min(Math.max(days, 1), 365), includeHidden: true }),
    untaggedActivity(0),
  ]);
  return NextResponse.json({ topics, untagged: pending.remaining, aiEnabled: Boolean(process.env.ANTHROPIC_API_KEY) });
}

export async function POST(req: NextRequest) {
  if (!(await guard())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { action, id, value } = await req.json();

  if (action === "pin" || action === "hide") {
    if (typeof id !== "string") return NextResponse.json({ error: "Missing topic" }, { status: 400 });
    await prisma.topic.update({ where: { id }, data: action === "pin" ? { pinned: Boolean(value) } : { hidden: Boolean(value) } });
    return NextResponse.json({ ok: true });
  }

  // Reads a few older posts per call; the admin page calls this until nothing is left.
  if (action === "backfill") {
    if (!process.env.ANTHROPIC_API_KEY) {
      return NextResponse.json({ error: "ANTHROPIC_API_KEY isn't set, so posts can't be read yet." }, { status: 503 });
    }
    const { items } = await untaggedActivity(BATCH);
    const results = await Promise.all(items.map((a) => tagActivity(a)));
    const failed = results.filter((ok) => !ok).length;
    const { remaining } = await untaggedActivity(0);
    // Side bets copy their Beef's topics, so they're filled in once every Beef has been read.
    if (remaining === 0) {
      const bets = await prisma.sidecard.findMany({ select: { id: true, beefId: true, userId: true, createdAt: true } });
      for (const bet of bets) await tagBet(bet);
    }
    return NextResponse.json({ tagged: results.length - failed, failed, remaining });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
