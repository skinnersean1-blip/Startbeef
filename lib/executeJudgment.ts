import { prisma } from "@/lib/prisma";
import { judgeBeef, type JudgeMessage } from "@/lib/judges";
import { sendBeefJudgedEmail } from "@/lib/email";

export async function executeJudgment(beefId: string): Promise<void> {
  const beef = await prisma.beef.findUnique({
    where: { id: beefId },
    include: {
      challenger: { select: { handle: true, username: true, email: true } },
      responder:  { select: { handle: true, username: true, email: true } },
      messages: {
        include: { user: { select: { handle: true, username: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!beef) throw new Error("Beef not found");

  const messages: JudgeMessage[] = beef.messages.map((m) => ({
    side: m.userId === beef.challengerId ? "CHALLENGER" : "RESPONDER",
    handle: m.user.handle || m.user.username,
    content: m.content,
    createdAt: m.createdAt.toISOString(),
  }));

  let result;
  try {
    result = await judgeBeef(beef.claim, messages);
  } catch (err) {
    await prisma.beef.update({ where: { id: beefId }, data: { status: "LIVE" } });
    throw err;
  }

  const winnerId = result.winner === "CHALLENGER" ? beef.challengerId : beef.responderId;
  const loserId  = result.winner === "CHALLENGER" ? beef.responderId  : beef.challengerId;

  // Winner gets full pot (membership fees already collected when beef went LIVE)
  const winnerPayout = beef.totalPot;

  await prisma.$transaction(async (tx) => {
    await tx.beef.update({
      where: { id: beefId },
      data: {
        status: "COMPLETED",
        winnerId: winnerId ?? null,
        judgeId: result.judgeId,
        judgeName: result.judgeName,
        judgeDecision: result.decision,
      },
    });

    if (winnerId) {
      await tx.user.update({
        where: { id: winnerId },
        data: {
          wins: { increment: 1 },
          bankBalance: { increment: winnerPayout },
          totalEarnings: { increment: winnerPayout },
        },
      });
      await tx.transaction.create({
        data: {
          userId: winnerId,
          type: "PAYOUT",
          amount: winnerPayout,
          status: "COMPLETED",
          relatedBeefId: beefId,
        },
      });
    }

    if (loserId) {
      await tx.user.update({ where: { id: loserId }, data: { losses: { increment: 1 } } });
    }
  });

  const challengerWon = result.winner === "CHALLENGER";

  // Send email notifications with error logging
  if (beef.challenger.email) {
    sendBeefJudgedEmail(beef.challenger.email, beefId, beef.claim, challengerWon, challengerWon ? winnerPayout : 0).catch((err) => {
      console.error(`Failed to send judgment email to challenger ${beef.challenger.email}:`, err);
    });
  }
  if (beef.responder?.email) {
    sendBeefJudgedEmail(beef.responder.email, beefId, beef.claim, !challengerWon, !challengerWon ? winnerPayout : 0).catch((err) => {
      console.error(`Failed to send judgment email to responder ${beef.responder.email}:`, err);
    });
  }
}
