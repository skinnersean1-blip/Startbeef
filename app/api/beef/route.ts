import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { categorizeClaim } from "@/lib/categorize";
import { tagActivity } from "@/lib/topics";
import { ANTE_MIN, ANTE_MAX } from "@/lib/stripe";
import { sendAdminNewBeefEmail } from "@/lib/email";
import { DEFAULT_BEEF_HOURS, MAX_BEEF_HOURS, MIN_BEEF_HOURS } from "@/lib/beefDuration";
import { membershipFeeFor } from "@/lib/fees";
import { z } from "zod";
import { inBackground } from "@/lib/background";

export const dynamic = "force-dynamic";

const createBeefSchema = z.object({
  claim:            z.string().min(10, "Claim must be at least 10 characters").max(500, "Claim must be under 500 characters"),
  ante:             z.number().min(ANTE_MIN, `Minimum ante is $${ANTE_MIN}`).max(ANTE_MAX, `Maximum ante is $${ANTE_MAX}`),
  challengerIsAnon: z.boolean().default(false),
  durationHours:    z.number().int().min(MIN_BEEF_HOURS, "Beefs must run at least 1 hour").max(MAX_BEEF_HOURS, "Beefs can't run longer than 24 hours").default(DEFAULT_BEEF_HOURS),
});

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const category = searchParams.get("category");
  const sort = searchParams.get("sort") || "new";

  // Handle multiple categories (comma-separated)
  const categories = category && category !== "ALL" ? category.split(",").filter(Boolean) : [];

  const where = categories.length > 0
    ? {
        status: "OPEN",
        OR: categories.map(cat => ({ categories: { contains: cat } }))
      }
    : { status: "OPEN" };

  const orderBy =
    sort === "hot" ? { totalPot: "desc" as const } :
    sort === "pot" ? { totalPot: "desc" as const } :
    { createdAt: "desc" as const };

  const beefs = await prisma.beef.findMany({
    where,
    orderBy,
    take: 20,
    include: {
      challenger: { select: { handle: true, username: true, wins: true, losses: true } },
    },
  });

  return NextResponse.json({ beefs });
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { claim, ante, challengerIsAnon, durationHours } = createBeefSchema.parse(body);

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { bankBalance: true, anonHandle: true },
    });

    // Nothing is charged until someone accepts, but an unfunded challenge could never go live.
    const needed = ante + membershipFeeFor(ante);
    if (!user || user.bankBalance < needed) {
      return NextResponse.json(
        { error: `You need $${needed.toFixed(2)} in your Bank to post this beef ($${ante} ante + 1.5% membership fee, charged when it goes live).` },
        { status: 400 }
      );
    }

    const categories = await categorizeClaim(claim);

    const beef = await prisma.beef.create({
      data: {
        claim,
        categories: JSON.stringify(categories),
        ante,
        totalPot: ante,
        status: "OPEN",
        challengerId: session.user.id,
        challengerIsAnon,
        durationHours,
      },
    });

    // Admin alert — fire and forget
    const challengerName = challengerIsAnon
      ? (user as any).anonHandle ?? "GHOST"
      : `@${session.user.handle || session.user.username}`;
    inBackground("topics:beef", () =>
      tagActivity({ type: "BEEF", id: beef.id, rootId: beef.id, userId: beef.challengerId, createdAt: beef.createdAt, text: claim })
    );
    inBackground("email:admin-new-beef", () => sendAdminNewBeefEmail(beef.id, claim, challengerName));

    const beefWithSelect = await prisma.beef.findUnique({
      where: { id: beef.id },
      select: {
        id: true,
        claim: true,
        categories: true,
        ante: true,
        status: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ beef: beefWithSelect }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0].message }, { status: 400 });
    }
    console.error("Create beef error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
