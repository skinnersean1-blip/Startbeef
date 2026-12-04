import { prisma } from "@/lib/prisma";
import { sendBeefAcceptedEmail, sendBeefAcceptanceConfirmationEmail } from "@/lib/email";
import { notifyBeefAccepted } from "@/lib/push";
import { isTestAccount } from "@/lib/accounting";
import { isValidBeefHours } from "@/lib/beefDuration";
import { membershipFeeFor } from "@/lib/fees";
import { inBackground } from "@/lib/background";

export type StartBeefResult =
  | { ok: true; beef: { id: string; status: string; endsAt: Date | null } }
  | { ok: false; status: number; error: string };

class StartBeefConflict extends Error {}

// Takes the beef from OPEN to LIVE: charges both players ante + membership fee and starts the clock.
export async function startBeef(opts: {
  beefId: string;
  responderId: string;
  responderIsAnon: boolean;
  durationHours: number;
  acceptedOfferId?: string;
}): Promise<StartBeefResult> {
  const { beefId, responderId, responderIsAnon, durationHours, acceptedOfferId } = opts;

  if (!isValidBeefHours(durationHours)) {
    return { ok: false, status: 400, error: "Beefs must run between 1 and 24 hours." };
  }

  const beef = await prisma.beef.findUnique({
    where: { id: beefId },
    include: {
      challenger: {
        select: { id: true, email: true, handle: true, username: true, anonHandle: true, isAnonymous: true, bankBalance: true },
      },
    },
  });
  if (!beef) return { ok: false, status: 404, error: "Beef not found" };
  if (beef.status !== "OPEN" || beef.responderId) return { ok: false, status: 409, error: "This beef is no longer open" };
  if (beef.challengerId === responderId) return { ok: false, status: 400, error: "You can't accept your own beef" };

  const responder = await prisma.user.findUnique({
    where: { id: responderId },
    select: { id: true, email: true, handle: true, username: true, anonHandle: true, isAnonymous: true, bankBalance: true },
  });
  if (!responder) return { ok: false, status: 404, error: "Responder not found" };

  // Test accounts hold play money; letting them into a money beef would turn it into real winnings.
  if (isTestAccount(beef.challenger.email) || isTestAccount(responder.email)) {
    return { ok: false, status: 409, error: "This challenge is closed to new responders." };
  }

  const membershipFee = membershipFeeFor(beef.ante);
  const totalDeduction = beef.ante + membershipFee;
  if (responder.bankBalance < totalDeduction) {
    return {
      ok: false,
      status: 400,
      error: `${acceptedOfferId ? "The responder needs" : "You need"} $${totalDeduction.toFixed(2)} in the Bank to start this beef ($${beef.ante} ante + $${membershipFee.toFixed(2)} membership fee).`,
    };
  }
  if (beef.challenger.bankBalance < totalDeduction) {
    return {
      ok: false,
      status: 409,
      error: `${acceptedOfferId ? "You need" : "The challenger needs"} $${totalDeduction.toFixed(2)} in the Bank to start this beef.`,
    };
  }

  const now = new Date();
  const endsAt = new Date(now.getTime() + durationHours * 60 * 60 * 1000);

  try {
    await prisma.$transaction(async (tx) => {
      // Conditional update so two simultaneous accepts can't both start the beef.
      const claimed = await tx.beef.updateMany({
        where: { id: beefId, status: "OPEN", responderId: null },
        data: {
          responderId,
          responderIsAnon,
          status: "LIVE",
          totalPot: beef.ante * 2,
          durationHours,
          startedAt: now,
          endsAt,
        },
      });
      if (claimed.count === 0) throw new StartBeefConflict();

      for (const userId of [responderId, beef.challengerId]) {
        await tx.user.update({ where: { id: userId }, data: { bankBalance: { decrement: totalDeduction } } });
        await tx.transaction.create({
          data: { userId, type: "ANTE", amount: beef.ante, status: "COMPLETED", relatedBeefId: beefId },
        });
        await tx.transaction.create({
          data: { userId, type: "MEMBERSHIP_FEE", amount: membershipFee, status: "COMPLETED", relatedBeefId: beefId },
        });
      }

      // Close out any time counter-offers: the accepted one (if any) wins, the rest are declined.
      await tx.beefOffer.updateMany({
        where: { beefId, type: "TIME", status: "PENDING" },
        data: { status: "REJECTED" },
      });
      if (acceptedOfferId) {
        await tx.beefOffer.update({ where: { id: acceptedOfferId }, data: { status: "ACCEPTED" } });
      }
    });
  } catch (err) {
    if (err instanceof StartBeefConflict) return { ok: false, status: 409, error: "This beef is no longer open" };
    throw err;
  }

  const responderName = (responderIsAnon || responder.isAnonymous)
    ? (responder.anonHandle ?? "GHOST")
    : `@${responder.handle || responder.username}`;
  const challengerName = (beef.challengerIsAnon || beef.challenger.isAnonymous)
    ? (beef.challenger.anonHandle ?? "GHOST")
    : `@${beef.challenger.handle || beef.challenger.username}`;

  if (beef.challenger.email) {
    const to = beef.challenger.email;
    inBackground("email:beef-accepted", () => sendBeefAcceptedEmail(beef.challenger.id, to, beefId, beef.claim, responderName));
  }
  if (responder.email) {
    const to = responder.email;
    inBackground("email:acceptance-confirmation", () => sendBeefAcceptanceConfirmationEmail(responder.id, to, beefId, beef.claim, challengerName));
  }
  inBackground("push:beef-accepted", () => notifyBeefAccepted(beefId, beef.challengerId));

  return { ok: true, beef: { id: beefId, status: "LIVE", endsAt } };
}
