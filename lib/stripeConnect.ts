import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";

// Stripe answers "No such account/destination" for accounts deleted, created in test mode, or under another
// platform account — i.e. IDs this platform key can never use.
export function isMissingStripeAccount(err: unknown) {
  const e = err as { code?: string; message?: string } | null;
  return e?.code === "resource_missing" || /no such (account|destination)/i.test(e?.message ?? "");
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
