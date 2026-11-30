import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendBeefAcceptedEmail, sendBeefAcceptanceConfirmationEmail } from "@/lib/email";
import { notifyBeefAccepted } from "@/lib/push";
import { stripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

const MEMBERSHIP_FEE_RATE = 0.015;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const responderIsAnon = Boolean(body.responderIsAnon);
  const beef = await prisma.beef.findUnique({
    where: { id },
    include: {
      challenger: {
        select: {
          id: true,
          email: true,
          handle: true,
          username: true,
          anonHandle: true,
          isAnonymous: true,
          bankBalance: true,
        }
      }
    },
  });

  if (!beef) return NextResponse.json({ error: "Beef not found" }, { status: 404 });
  if (beef.status !== "OPEN") return NextResponse.json({ error: "This beef is no longer open" }, { status: 409 });
  if (beef.challengerId === session.user.id) return NextResponse.json({ error: "You can't accept your own beef" }, { status: 400 });
  if (beef.responderId) return NextResponse.json({ error: "This beef already has a responder" }, { status: 409 });

  const membershipFee = parseFloat((beef.ante * MEMBERSHIP_FEE_RATE).toFixed(2));
  const totalDeduction = beef.ante + membershipFee;

  const responder = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      handle: true,
      username: true,
      anonHandle: true,
      isAnonymous: true,
      bankBalance: true,
    },
  });

  if (!responder) {
    return NextResponse.json({ error: "Responder not found" }, { status: 404 });
  }
  if (responder.bankBalance < totalDeduction) {
    return NextResponse.json(
      { error: `You need $${totalDeduction.toFixed(2)} in your Bank to accept this beef ($${beef.ante} ante + $${membershipFee.toFixed(2)} membership fee).` },
      { status: 400 }
    );
  }
  if (beef.challenger.bankBalance < totalDeduction) {
    return NextResponse.json(
      { error: "The challenger no longer has enough in their Bank to cover this beef." },
      { status: 409 }
    );
  }

  const now = new Date();
  const endsAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const [updated] = await prisma.$transaction([
    prisma.beef.update({
      where: { id },
      data: {
        responderId: session.user.id,
        responderIsAnon,
        status: "LIVE",
        totalPot: beef.ante * 2,
        startedAt: now,
        endsAt,
      },
      select: { id: true, status: true, endsAt: true },
    }),
    prisma.user.update({
      where: { id: session.user.id },
      data: { bankBalance: { decrement: totalDeduction } },
    }),
    prisma.user.update({
      where: { id: beef.challengerId },
      data: { bankBalance: { decrement: totalDeduction } },
    }),
    ...[session.user.id, beef.challengerId].flatMap((userId) => [
      prisma.transaction.create({
        data: { userId, type: "ANTE", amount: beef.ante, status: "COMPLETED", relatedBeefId: id },
      }),
      prisma.transaction.create({
        data: { userId, type: "MEMBERSHIP_FEE", amount: membershipFee, status: "COMPLETED", relatedBeefId: id },
      }),
    ]),
  ]);

  if (process.env.BEEF_OPERATIONS_ACCOUNT_ID && membershipFee > 0) {
    stripe.transfers.create({
      amount: Math.round(membershipFee * 2 * 100),
      currency: "usd",
      destination: process.env.BEEF_OPERATIONS_ACCOUNT_ID,
      description: `Membership fees - Beef ${id}`,
      metadata: { beefId: id, type: "membership_fee", feePerUser: membershipFee.toString() },
    }).catch((err) => console.error("Failed to transfer membership fees:", err));
  }

  const responderName = (responderIsAnon || responder.isAnonymous)
    ? (responder.anonHandle ?? "GHOST")
    : `@${responder.handle || responder.username}`;

  const challengerName = (beef.challengerIsAnon || beef.challenger.isAnonymous)
    ? (beef.challenger.anonHandle ?? "GHOST")
    : `@${beef.challenger.handle || beef.challenger.username}`;

  if (beef.challenger.email) {
    sendBeefAcceptedEmail(
      beef.challenger.id,
      beef.challenger.email,
      id,
      beef.claim,
      responderName
    ).catch((err) => console.error("Failed to send beef accepted email:", err));
  }

  if (responder.email) {
    sendBeefAcceptanceConfirmationEmail(
      responder.id,
      responder.email,
      id,
      beef.claim,
      challengerName
    ).catch((err) => console.error("Failed to send acceptance confirmation email:", err));
  }

  notifyBeefAccepted(id, beef.challengerId).catch(() => {});

  return NextResponse.json({ beef: updated });
}
