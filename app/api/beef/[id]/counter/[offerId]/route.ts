import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { startBeef } from "@/lib/startBeef";

export const dynamic = "force-dynamic";

// Challenger accepts (starts the beef with the countered clock) or declines a time counter-offer.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; offerId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: beefId, offerId } = await params;
  const { action } = await req.json().catch(() => ({}));
  if (action !== "accept" && action !== "decline") {
    return NextResponse.json({ error: "action must be accept or decline" }, { status: 400 });
  }

  const offer = await prisma.beefOffer.findUnique({
    where: { id: offerId },
    include: { beef: { select: { challengerId: true, status: true } } },
  });
  if (!offer || offer.beefId !== beefId || offer.type !== "TIME") {
    return NextResponse.json({ error: "Counter-offer not found" }, { status: 404 });
  }
  if (offer.beef.challengerId !== session.user.id) {
    return NextResponse.json({ error: "Only the challenger can answer a counter-offer" }, { status: 403 });
  }
  if (offer.status !== "PENDING" || offer.expiresAt <= new Date()) {
    return NextResponse.json({ error: "This counter-offer is no longer active" }, { status: 409 });
  }

  if (action === "decline") {
    await prisma.beefOffer.update({ where: { id: offerId }, data: { status: "REJECTED" } });
    return NextResponse.json({ ok: true });
  }

  const result = await startBeef({
    beefId,
    responderId: offer.fromId,
    responderIsAnon: offer.isAnon,
    durationHours: offer.amount,
    acceptedOfferId: offerId,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ beef: result.beef });
}
