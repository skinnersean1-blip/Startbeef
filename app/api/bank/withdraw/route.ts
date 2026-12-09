import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { stripe, ANTE_MIN } from "@/lib/stripe";
import { isTestAccount } from "@/lib/accounting";
import { forgetConnectAccount, isMissingStripeAccount } from "@/lib/stripeConnect";
import crypto from "crypto";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { amount } = await req.json();
  const dollars = Number(amount);

  if (!dollars || dollars < ANTE_MIN) {
    return NextResponse.json({ error: `Minimum withdrawal is $${ANTE_MIN}` }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      bankBalance: true,
      stripeConnectAccountId: true,
      stripeConnectOnboarded: true,
      email: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  if (isTestAccount(user.email)) {
    return NextResponse.json({ error: "Test accounts can't withdraw." }, { status: 403 });
  }

  if (!user.stripeConnectAccountId || !user.stripeConnectOnboarded) {
    return NextResponse.json({
      error: "Please connect your Stripe account first to enable withdrawals."
    }, { status: 400 });
  }

  const withdrawal = Math.round(dollars * 100) / 100;

  // Reserve the money first so two simultaneous withdrawals can't both pass a balance check.
  const reserved = await prisma.user.updateMany({
    where: { id: session.user.id, bankBalance: { gte: withdrawal } },
    data: { bankBalance: { decrement: withdrawal } },
  });
  if (reserved.count === 0) {
    return NextResponse.json({ error: "Insufficient balance" }, { status: 400 });
  }
  const refund = () =>
    prisma.user.update({ where: { id: session.user.id }, data: { bankBalance: { increment: withdrawal } } });

  let transferId: string;
  try {
    const transfer = await stripe.transfers.create(
      {
        amount: Math.round(withdrawal * 100),
        currency: "usd",
        destination: user.stripeConnectAccountId,
        description: `Withdrawal for ${user.email || session.user.id}`,
        metadata: { userId: session.user.id },
      },
      { idempotencyKey: `withdraw-${session.user.id}-${crypto.randomUUID()}` }
    );
    transferId = transfer.id;
  } catch (err) {
    await refund();
    console.error("Withdrawal transfer failed:", err);
    if (isMissingStripeAccount(err)) {
      await forgetConnectAccount(session.user.id);
      return NextResponse.json(
        { error: "Your payout account couldn't be found on Stripe, so it's been disconnected. Connect it again to withdraw. Your balance hasn't changed." },
        { status: 409 }
      );
    }
    if ((err as { code?: string }).code === "balance_insufficient") {
      return NextResponse.json(
        { error: "Withdrawals are briefly unavailable while recent deposits finish clearing. Your balance hasn't changed; please try again in a few days." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Stripe couldn't process this withdrawal. Your balance hasn't changed; please try again later." },
      { status: 502 }
    );
  }

  try {
    await prisma.transaction.create({
      data: {
        userId: session.user.id,
        type: "WITHDRAWAL",
        amount: withdrawal,
        status: "COMPLETED",
        paymentProvider: "stripe",
        paymentId: transferId,
      },
    });
  } catch (err) {
    // The money already moved; don't report failure, but make the missing ledger row visible.
    console.error(`Withdrawal ${transferId} succeeded but its transaction record failed:`, err);
  }

  return NextResponse.json({
    success: true,
    message: "Withdrawal sent to your Stripe account. It will reach your bank on Stripe's normal payout schedule.",
  });
}
