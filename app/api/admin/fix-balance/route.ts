import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!isAdmin(session?.user?.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { userEmail, newBalance, reason } = await req.json();

  if (!userEmail || newBalance === undefined) {
    return NextResponse.json(
      { error: "userEmail and newBalance are required" },
      { status: 400 }
    );
  }

  const user = await prisma.user.findUnique({
    where: { email: userEmail },
    select: { id: true, email: true, bankBalance: true, username: true },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const oldBalance = user.bankBalance;

  // Update balance
  const updated = await prisma.user.update({
    where: { email: userEmail },
    data: { bankBalance: newBalance },
  });

  // Create transaction record for audit trail
  await prisma.transaction.create({
    data: {
      userId: user.id,
      type: "ADMIN_ADJUSTMENT",
      amount: newBalance - oldBalance,
      status: "COMPLETED",
    },
  });

  console.log(
    `[ADMIN] Balance adjusted for ${userEmail}: $${oldBalance} → $${newBalance} (${reason || "no reason provided"})`
  );

  return NextResponse.json({
    success: true,
    user: {
      email: user.email,
      username: user.username,
      oldBalance,
      newBalance,
    },
    adjustment: newBalance - oldBalance,
    reason: reason || "Admin adjustment",
  });
}
