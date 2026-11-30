import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/admin";

export const dynamic = "force-dynamic";

// COMMISSION is the pre-membership-fee name for the same revenue (old 1% sidecard fee).
const FEE_TYPES = ["MEMBERSHIP_FEE", "COMMISSION"];
// Sweeps are platform ledger entries, not tied to a user's bank history.
const SWEEP_TYPE = "FEE_SWEEP";
const PLATFORM_USER_ID = "PLATFORM";

const monthKey = (d: Date) => d.toISOString().slice(0, 7);
const round2 = (n: number) => Math.round(n * 100) / 100;

async function getMonths() {
  const [fees, sweeps] = await Promise.all([
    prisma.transaction.findMany({
      where: { type: { in: FEE_TYPES }, status: "COMPLETED" },
      select: { amount: true, createdAt: true },
    }),
    prisma.transaction.findMany({
      where: { type: SWEEP_TYPE, userId: PLATFORM_USER_ID },
      select: { amount: true, paymentId: true, createdAt: true },
    }),
  ]);

  const months = new Map<string, { earned: number; feeCount: number; transferred: number; lastTransferredAt: Date | null }>();
  const get = (key: string) => {
    if (!months.has(key)) months.set(key, { earned: 0, feeCount: 0, transferred: 0, lastTransferredAt: null });
    return months.get(key)!;
  };

  for (const f of fees) {
    const m = get(monthKey(f.createdAt));
    m.earned += f.amount;
    m.feeCount += 1;
  }
  for (const s of sweeps) {
    if (!s.paymentId) continue;
    const m = get(s.paymentId);
    m.transferred += s.amount;
    if (!m.lastTransferredAt || s.createdAt > m.lastTransferredAt) m.lastTransferredAt = s.createdAt;
  }

  const current = monthKey(new Date());
  return [...months.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, m]) => ({
      month,
      earned: round2(m.earned),
      feeCount: m.feeCount,
      transferred: round2(m.transferred),
      owed: round2(m.earned - m.transferred),
      lastTransferredAt: m.lastTransferredAt,
      isCurrentMonth: month === current,
    }));
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!isAdmin(session?.user?.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const months = await getMonths();
  const closed = months.filter((m) => !m.isCurrentMonth);
  return NextResponse.json({
    months,
    totals: {
      earned: round2(months.reduce((s, m) => s + m.earned, 0)),
      transferred: round2(months.reduce((s, m) => s + m.transferred, 0)),
      owedFromClosedMonths: round2(closed.reduce((s, m) => s + Math.max(m.owed, 0), 0)),
    },
  });
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!isAdmin(session?.user?.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { month } = await req.json().catch(() => ({}));
  if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "month must look like 2026-11" }, { status: 400 });
  }
  if (month >= monthKey(new Date())) {
    return NextResponse.json({ error: "Only finished months can be marked as transferred" }, { status: 400 });
  }

  const row = (await getMonths()).find((m) => m.month === month);
  if (!row || row.owed <= 0) {
    return NextResponse.json({ error: "Nothing owed for that month" }, { status: 409 });
  }

  await prisma.transaction.create({
    data: {
      userId: PLATFORM_USER_ID,
      type: SWEEP_TYPE,
      amount: row.owed,
      status: "COMPLETED",
      paymentProvider: "bank_transfer",
      paymentId: month,
    },
  });

  console.log(`[ADMIN] ${session?.user?.email} marked $${row.owed} of ${month} fees as transferred to operations`);
  return NextResponse.json({ ok: true, month, amount: row.owed });
}
