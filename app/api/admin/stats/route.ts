import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/admin";
import { ACCOUNTING_START, FEE_TYPES, realUserWhere, testUserWhere } from "@/lib/accounting";

export const dynamic = "force-dynamic";

const round2 = (n: number | null | undefined) => Math.round((n ?? 0) * 100) / 100;

async function sumTx(type: string | string[], period: "real" | "test") {
  const r = await prisma.transaction.aggregate({
    where: {
      type: Array.isArray(type) ? { in: type } : type,
      status: "COMPLETED",
      createdAt: period === "real" ? { gte: ACCOUNTING_START } : { lt: ACCOUNTING_START },
    },
    _sum: { amount: true },
  });
  return round2(r._sum.amount);
}

export async function GET(_req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!isAdmin(session?.user?.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [
    totalUsers,
    testUsers,
    totalBeefs,
    openBeefs,
    liveBeefs,
    completedBeefs,
    recentUsers,
    realBalances,
    testBalances,
    realLivePots,
    realPotVolume,
    testPotVolume,
    realBeefsStarted,
    sweptSinceStart,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: testUserWhere }),
    prisma.beef.count(),
    prisma.beef.count({ where: { status: "OPEN" } }),
    prisma.beef.count({ where: { status: "LIVE" } }),
    prisma.beef.count({ where: { status: "COMPLETED" } }),
    prisma.user.count({
      where: { createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } },
    }),
    prisma.user.aggregate({ where: realUserWhere, _sum: { bankBalance: true } }),
    prisma.user.aggregate({ where: testUserWhere, _sum: { bankBalance: true } }),
    prisma.beef.aggregate({
      where: { status: { in: ["LIVE", "JUDGING"] }, startedAt: { gte: ACCOUNTING_START } },
      _sum: { totalPot: true, sideVolume: true },
    }),
    prisma.beef.aggregate({ where: { startedAt: { gte: ACCOUNTING_START } }, _sum: { totalPot: true } }),
    prisma.beef.aggregate({ where: { startedAt: { lt: ACCOUNTING_START } }, _sum: { totalPot: true } }),
    prisma.beef.count({ where: { startedAt: { gte: ACCOUNTING_START } } }),
    sumTx("FEE_SWEEP", "real"),
  ]);

  const [realFees, realDeposits, realWithdrawals, testFees, testDeposits, testWithdrawals, testPayouts] =
    await Promise.all([
      sumTx(FEE_TYPES, "real"),
      sumTx("DEPOSIT", "real"),
      sumTx("WITHDRAWAL", "real"),
      sumTx(FEE_TYPES, "test"),
      sumTx("DEPOSIT", "test"),
      sumTx("WITHDRAWAL", "test"),
      sumTx("PAYOUT", "test"),
    ]);

  const userFunds = round2(realBalances._sum.bankBalance);
  const inPlay = round2((realLivePots._sum.totalPot ?? 0) + (realLivePots._sum.sideVolume ?? 0));

  const startedCount = openBeefs + liveBeefs + completedBeefs;
  const judgedRate = startedCount > 0 ? Math.round((completedBeefs / startedCount) * 100) : 100;

  return NextResponse.json({
    accountingStart: ACCOUNTING_START.toISOString(),
    engagement: {
      totalUsers,
      testUsers,
      totalBeefs,
      openBeefs,
      liveBeefs,
      completedBeefs,
      newUsersThisWeek: recentUsers,
      judgedRate,
    },
    real: {
      userFunds,
      inPlay,
      feesEarned: realFees,
      feesUntransferred: round2(realFees - sweptSinceStart),
      shouldBeInStripe: round2(userFunds + inPlay + realFees - sweptSinceStart),
      deposits: realDeposits,
      withdrawals: realWithdrawals,
      potVolume: round2(realPotVolume._sum.totalPot),
      beefsStarted: realBeefsStarted,
    },
    test: {
      testAccountBalances: round2(testBalances._sum.bankBalance),
      deposits: testDeposits,
      withdrawals: testWithdrawals,
      payouts: testPayouts,
      fees: testFees,
      potVolume: round2(testPotVolume._sum.totalPot),
    },
  });
}
