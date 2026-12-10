import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { forgetConnectAccount, isPayoutReady, retrieveConnectAccount } from "@/lib/stripeConnect";

export const dynamic = "force-dynamic";

// Stripe sends the user back here after onboarding.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.redirect(new URL("/auth/signin", req.url));
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { stripeConnectAccountId: true },
    });
    if (!user?.stripeConnectAccountId) {
      return NextResponse.redirect(new URL("/bank?connect_error=No connected account found", req.url));
    }

    // Stripe usually activates transfers a few seconds after onboarding ends, so re-check briefly before reporting.
    let account = await retrieveConnectAccount(user.stripeConnectAccountId);
    for (let attempt = 0; account && !isPayoutReady(account) && attempt < 3; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      account = await retrieveConnectAccount(user.stripeConnectAccountId);
    }
    if (!account) {
      await forgetConnectAccount(session.user.id);
      return NextResponse.redirect(new URL("/bank?connect_error=Your payout account couldn't be found. Please connect again.", req.url));
    }

    if (isPayoutReady(account)) {
      await prisma.user.update({ where: { id: session.user.id }, data: { stripeConnectOnboarded: true } });
      return NextResponse.redirect(new URL("/bank?connect_success=true", req.url));
    }

    // Stripe can take a moment to activate capabilities after onboarding; the bank page re-checks on load.
    return NextResponse.redirect(
      new URL("/bank?connect_error=Stripe is still verifying your details, or a step is unfinished. Check back shortly, or click Connect to finish.", req.url)
    );
  } catch (err) {
    console.error("Stripe Connect callback error:", err);
    return NextResponse.redirect(
      new URL(`/bank?connect_error=${encodeURIComponent(err instanceof Error ? err.message : "Connection failed")}`, req.url)
    );
  }
}
