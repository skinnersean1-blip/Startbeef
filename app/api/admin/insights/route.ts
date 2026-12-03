import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { getInsights, type InsightsPeriod } from "@/lib/insights";

export const dynamic = "force-dynamic";

const PERIODS: InsightsPeriod[] = ["day", "week", "ytd", "all"];

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!isAdmin(session?.user?.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const p = req.nextUrl.searchParams.get("period") as InsightsPeriod | null;
  const period = p && PERIODS.includes(p) ? p : "all";
  return NextResponse.json(await getInsights(period));
}
