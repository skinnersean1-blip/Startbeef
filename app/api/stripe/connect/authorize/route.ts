import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  createOnboardingLink,
  createRecipientAccount,
  forgetConnectAccount,
  retrieveConnectAccount,
} from "@/lib/stripeConnect";

export const dynamic = "force-dynamic";

// Create (if needed) the user's Stripe payout account and send them to Stripe's onboarding.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.redirect(new URL("/auth/signin", req.url));
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { email: true, handle: true, username: true, stripeConnectAccountId: true },
    });
    if (!user) {
      return NextResponse.redirect(new URL("/bank?connect_error=User not found", req.url));
    }

    let accountId = user.stripeConnectAccountId;

    // A stored ID this Stripe key can't see (deleted, test mode, other platform) would block onboarding forever.
    if (accountId && !(await retrieveConnectAccount(accountId))) {
      await forgetConnectAccount(session.user.id);
      accountId = null;
    }

    if (!accountId) {
      const account = await createRecipientAccount({
        userId: session.user.id,
        email: user.email,
        displayName: `@${user.handle || user.username}`,
      });
      accountId = account.id;
      await prisma.user.update({
        where: { id: session.user.id },
        data: { stripeConnectAccountId: accountId, stripeConnectOnboarded: false },
      });
    }

    const link = await createOnboardingLink(accountId);
    return NextResponse.redirect(link.url);
  } catch (err) {
    console.error("Stripe Connect authorize error:", err);
    return NextResponse.redirect(
      new URL(`/bank?connect_error=${encodeURIComponent(err instanceof Error ? err.message : "Connection failed")}`, req.url)
    );
  }
}
