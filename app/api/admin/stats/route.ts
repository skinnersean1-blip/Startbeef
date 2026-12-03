import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/admin";
import { ACCOUNTING_START, FEE_TYPES, realUserWhere, testUserWhere } from "@/lib/accounting";
import { formatDay, reportingPeriods } from "@/lib/businessTime";
import { getDebateActivity } from "@/lib/insights";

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

// "Money played" = antes paid when beefs went live + side bets placed, by real accounts in the real books.
async function getMoneyInPlay() {
  const testIds = (await prisma.user.findMany({ where: testUserWhere, select: { id: true } })).map((u) => u.id);
  const realChallenger = { challenger: realUserWhere };
  const periods = reportingPeriods();

  const played = async (from: Date, to: Date) => {
    const start = from < ACCOUNTING_START ? ACCOUNTING_START : from;
    if (start >= to) return { total: 0, antes: 0, sideBets: 0, beefsStarted: 0 };
    const window = { gte: start, lt: to };
    const [byType, beefsStarted] = await Promise.all([
      prisma.transaction.groupBy({
        by: ["type"],
        where: { type: { in: ["ANTE", "SIDECARD"] }, status: "COMPLETED", createdAt: window, userId: { notIn: testIds } },
        _sum: { amount: true },
      }),
      prisma.beef.count({ where: { startedAt: window, ...realChallenger } }),
    ]);
    const antes = round2(byType.find((r) => r.type === "ANTE")?._sum.amount);
    const sideBets = round2(byType.find((r) => r.type === "SIDECARD")?._sum.amount);
    return { total: round2(antes + sideBets), antes, sideBets, beefsStarted };
  };

  const [live, open, yesterday, lastWeek, ytd] = await Promise.all([
    prisma.beef.aggregate({
      where: { status: { in: ["LIVE", "JUDGING"] }, ...realChallenger },
      _sum: { totalPot: true, sideVolume: true },
      _count: true,
    }),
    prisma.beef.aggregate({ where: { status: "OPEN", ...realChallenger }, _sum: { ante: true }, _count: true }),
    played(periods.yesterday.from, periods.yesterday.to),
    played(periods.lastWeek.from, periods.lastWeek.to),
    played(periods.ytd.from, periods.ytd.to),
  ]);

  const livePots = round2(live._sum.totalPot);
  const liveSideBets = round2(live._sum.sideVolume);
  const openAntes = round2(open._sum.ante);
  const lastDayOfWeek = new Date(periods.lastWeek.to.getTime() - 1);

  return {
    current: {
      total: round2(livePots + liveSideBets + openAntes),
      livePots,
      liveSideBets,
      liveBeefs: live._count,
      openAntes,
      openBeefs: open._count,
    },
    yesterday: { ...yesterday, label: formatDay(periods.yesterday.from) },
    lastWeek: { ...lastWeek, label: `${formatDay(periods.lastWeek.from)} – ${formatDay(lastDayOfWeek)}` },
    ytd: {
      ...ytd,
      label: periods.ytd.from < ACCOUNTING_START ? `Since ${formatDay(ACCOUNTING_START)} (production start)` : `Since ${formatDay(periods.ytd.from)}`,
    },
  };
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

  const [moneyInPlay, debateActivity] = await Promise.all([getMoneyInPlay(), getDebateActivity()]);

  const userFunds = round2(realBalances._sum.bankBalance);
  const inPlay = round2((realLivePots._sum.totalPot ?? 0) + (realLivePots._sum.sideVolume ?? 0));

  const startedCount = openBeefs + liveBeefs + completedBeefs;
  const judgedRate = startedCount > 0 ? Math.round((completedBeefs / startedCount) * 100) : 100;

  return NextResponse.json({
    accountingStart: ACCOUNTING_START.toISOString(),
    moneyInPlay,
    debateActivity,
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
