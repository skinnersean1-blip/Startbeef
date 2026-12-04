import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isTestAccount } from "@/lib/accounting";
import { MAX_BEEF_HOURS } from "@/lib/beefDuration";
import { membershipFeeFor } from "@/lib/fees";
import { sendTimeCounterEmail } from "@/lib/email";
import { inBackground } from "@/lib/background";

export const dynamic = "force-dynamic";

const COUNTER_TTL_MS = 24 * 60 * 60 * 1000;

// Would-be responder asks for more time than the challenger set.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: beefId } = await params;
  const body = await req.json().catch(() => ({}));
  const hours = Number(body.hours);
  const isAnon = Boolean(body.isAnon);

  const beef = await prisma.beef.findUnique({
    where: { id: beefId },
    include: { challenger: { select: { id: true, email: true } } },
  });
  if (!beef) return NextResponse.json({ error: "Beef not found" }, { status: 404 });
  if (beef.status !== "OPEN" || beef.responderId) {
    return NextResponse.json({ error: "This beef is no longer open" }, { status: 409 });
  }
  if (beef.challengerId === session.user.id) {
    return NextResponse.json({ error: "You can't counter your own beef" }, { status: 400 });
  }
  if (!Number.isInteger(hours) || hours <= beef.durationHours || hours > MAX_BEEF_HOURS) {
    return NextResponse.json(
      { error: `Counter with more than ${beef.durationHours} and at most ${MAX_BEEF_HOURS} hours.` },
      { status: 400 }
    );
  }

  const responder = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { email: true, bankBalance: true, handle: true, username: true, anonHandle: true, isAnonymous: true },
  });
  if (!responder) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (isTestAccount(beef.challenger.email) || isTestAccount(responder.email)) {
    return NextResponse.json({ error: "This challenge is closed to new responders." }, { status: 409 });
  }
  const needed = beef.ante + membershipFeeFor(beef.ante);
  if (responder.bankBalance < needed) {
    return NextResponse.json(
      { error: `You need $${needed.toFixed(2)} in your Bank to take this beef, so make sure it's funded before countering.` },
      { status: 400 }
    );
  }

  const expiresAt = new Date(Date.now() + COUNTER_TTL_MS);
  const existing = await prisma.beefOffer.findFirst({
    where: { beefId, fromId: session.user.id, type: "TIME", status: "PENDING" },
  });
  const offer = existing
    ? await prisma.beefOffer.update({ where: { id: existing.id }, data: { amount: hours, isAnon, expiresAt } })
    : await prisma.beefOffer.create({
        data: { beefId, fromId: session.user.id, type: "TIME", amount: hours, isAnon, expiresAt },
      });

  if (beef.challenger.email) {
    const responderName = (isAnon || responder.isAnonymous)
      ? (responder.anonHandle ?? "A ghost")
      : `@${responder.handle || responder.username}`;
    const to = beef.challenger.email;
    inBackground("email:time-counter", () =>
      sendTimeCounterEmail(beef.challengerId, to, beefId, beef.claim, responderName, beef.durationHours, hours));
  }

  return NextResponse.json({ offer: { id: offer.id, hours, expiresAt } }, { status: existing ? 200 : 201 });
}

// Would-be responder withdraws their counter.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: beefId } = await params;
  const { count } = await prisma.beefOffer.updateMany({
    where: { beefId, fromId: session.user.id, type: "TIME", status: "PENDING" },
    data: { status: "EXPIRED" },
  });
  if (count === 0) return NextResponse.json({ error: "No pending counter to withdraw" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
