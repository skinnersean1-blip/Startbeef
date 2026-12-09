import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";

// IDs this platform key can never use: deleted, created in test mode, or under another platform account.
// Transfers say "No such destination"; account lookups say the key "does not have access to account …
// (or that account does not exist)" with code account_invalid.
export function isMissingStripeAccount(err: unknown) {
  const e = err as { code?: string; message?: string } | null;
  const message = e?.message ?? "";
  return (
    e?.code === "resource_missing" ||
    e?.code === "account_invalid" ||
    /no such (account|destination)/i.test(message) ||
    /does not have access to account|that account does not exist/i.test(message)
  );
}

export async function retrieveConnectAccount(accountId: string): Promise<Stripe.Account | null> {
  try {
    return await stripe.accounts.retrieve(accountId);
  } catch (err) {
    if (isMissingStripeAccount(err)) return null;
    throw err;
  }
}

export async function forgetConnectAccount(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { stripeConnectAccountId: null, stripeConnectOnboarded: false },
  });
}
