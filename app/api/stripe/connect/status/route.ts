import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { forgetConnectAccount, isPayoutReady, retrieveConnectAccount } from "@/lib/stripeConnect";

export const dynamic = "force-dynamic";

// Reports whether the user's payout account is usable, checking with Stripe rather than trusting stored flags.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { stripeConnectAccountId: true, stripeConnectOnboarded: true },
  });
  if (!user?.stripeConnectAccountId) {
    return NextResponse.json({ connected: false, reconnectRequired: false });
  }

  let account;
  try {
    account = await retrieveConnectAccount(user.stripeConnectAccountId);
  } catch (err) {
    console.error("Stripe Connect status check failed:", err);
    // Stripe unreachable: fall back to the stored flag rather than disconnecting anyone.
    return NextResponse.json({ connected: user.stripeConnectOnboarded, reconnectRequired: false });
  }

  if (!account) {
    await forgetConnectAccount(session.user.id);
    return NextResponse.json({ connected: false, reconnectRequired: true });
  }

  const ready = isPayoutReady(account);
  if (ready !== user.stripeConnectOnboarded) {
    await prisma.user.update({ where: { id: session.user.id }, data: { stripeConnectOnboarded: ready } });
  }
  return NextResponse.json({ connected: ready, reconnectRequired: false, onboardingIncomplete: !ready });
}
