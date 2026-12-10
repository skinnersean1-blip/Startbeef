import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";

type RecipientAccount = Stripe.V2.Core.Account;

// IDs this platform key can never use: deleted, created in test mode, or under another platform account.
// Transfers say "No such destination"; v1 lookups say the key "does not have access to account …
// (or that account does not exist)" with code account_invalid; v2 lookups return 404.
export function isMissingStripeAccount(err: unknown) {
  const e = err as { code?: string; message?: string; statusCode?: number } | null;
  const message = e?.message ?? "";
  return (
    e?.statusCode === 404 ||
    e?.code === "resource_missing" ||
    e?.code === "account_invalid" ||
    /no such (account|destination)/i.test(message) ||
    /does not have access to account|that account does not exist/i.test(message)
  );
}

export async function retrieveConnectAccount(accountId: string): Promise<RecipientAccount | null> {
  try {
    return await stripe.v2.core.accounts.retrieve(accountId, { include: ["configuration.recipient", "requirements"] });
  } catch (err) {
    if (isMissingStripeAccount(err)) return null;
    throw err;
  }
}

// Withdrawals only need the account to accept our transfers. The payouts capability (Stripe → user's bank)
// can't be requested at creation and is handled by Stripe's onboarding, so it isn't required here.
export function isPayoutReady(account: RecipientAccount) {
  return account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status === "active";
}

// Stripe no longer allows legacy `type: "express"` accounts with the platform liable for losses, so payout
// accounts are Accounts v2 recipients that only receive transfers. For a recipient-only account Stripe
// requires the platform ("application") as both fees and losses collector. Loss exposure is small because
// these accounts never take card payments, so they can't be hit by chargebacks.
export async function createRecipientAccount(opts: { userId: string; email: string | null; displayName: string }) {
  return stripe.v2.core.accounts.create({
    contact_email: opts.email ?? undefined,
    display_name: opts.displayName,
    dashboard: "express",
    configuration: {
      recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
    },
    // Stripe requires the country before the recipient configuration. Beef pays out in USD to US players only.
    identity: { country: "us", entity_type: "individual" },
    defaults: {
      currency: "usd",
      // Stripe asks every payout account for a website or description; players have neither, so supply it.
      profile: {
        product_description: "Individual who receives payouts of debate winnings and earnings from the Beef platform (startbeef.com).",
      },
      responsibilities: { fees_collector: "application", losses_collector: "application" },
    },
    metadata: { userId: opts.userId },
  });
}

export async function createOnboardingLink(accountId: string) {
  const base = process.env.NEXTAUTH_URL;
  return stripe.v2.core.accountLinks.create({
    account: accountId,
    use_case: {
      type: "account_onboarding",
      account_onboarding: {
        configurations: ["recipient"],
        refresh_url: `${base}/api/stripe/connect/authorize`,
        return_url: `${base}/api/stripe/connect/callback`,
      },
    },
  });
}

export async function forgetConnectAccount(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { stripeConnectAccountId: null, stripeConnectOnboarded: false },
  });
}
