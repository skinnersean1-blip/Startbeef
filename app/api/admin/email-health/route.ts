import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAdmin } from "@/lib/admin";
import { FROM } from "@/lib/email";

export const dynamic = "force-dynamic";

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
// Resend normally reports delivery within seconds; no word after this long means something is off.
const CONFIRMATION_GRACE_MS = 30 * 60 * 1000;

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!isAdmin(session?.user?.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const since = new Date(Date.now() - WINDOW_MS);
  const graceCutoff = new Date(Date.now() - CONFIRMATION_GRACE_MS);
  const unconfirmedWhere = { status: "SENT", createdAt: { lt: graceCutoff } };

  const [byStatus, unconfirmed, problems, everConfirmed] = await Promise.all([
    prisma.emailLog.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: true }),
    prisma.emailLog.count({ where: { ...unconfirmedWhere, createdAt: { gte: since, lt: graceCutoff } } }),
    prisma.emailLog.findMany({
      where: {
        createdAt: { gte: since },
        OR: [{ status: { in: ["FAILED", "BOUNCED", "COMPLAINED", "DELAYED"] } }, unconfirmedWhere],
      },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { id: true, to: true, type: true, status: true, error: true, createdAt: true },
    }),
    prisma.emailLog.count({ where: { status: { in: ["DELIVERED", "BOUNCED", "COMPLAINED", "DELAYED"] } } }),
  ]);

  const count = (s: string) => byStatus.find((r) => r.status === s)?._count ?? 0;
  const total = byStatus.reduce((n, r) => n + r._count, 0);
  const delivered = count("DELIVERED");
  const rejected = count("FAILED");
  const bounced = count("BOUNCED") + count("COMPLAINED");
  const delayed = count("DELAYED");

  const warnings: string[] = [];
  if (!process.env.RESEND_API_KEY) warnings.push("RESEND_API_KEY is not set, so no email can be sent.");
  if (/resend\.dev/i.test(FROM)) {
    warnings.push(`Emails are sent from ${FROM}, Resend's sandbox address, which only delivers to the Resend account owner. Verify startbeef.com in Resend and set EMAIL_FROM.`);
  }
  if (!process.env.RESEND_WEBHOOK_SECRET) {
    warnings.push("RESEND_WEBHOOK_SECRET is not set, so delivery confirmations can't be received. Add a webhook in Resend pointing to /api/webhooks/resend.");
  } else if (everConfirmed === 0 && total > 0) {
    warnings.push("No delivery confirmations have arrived from Resend yet. Check the webhook is set up and its events include email.delivered and email.bounced.");
  }

  return NextResponse.json({
    windowDays: 7,
    from: FROM,
    total,
    delivered,
    deliveryRate: total ? Math.round((delivered / total) * 100) : null,
    notDelivered: rejected + bounced + delayed + unconfirmed,
    rejected,
    bounced,
    delayed,
    unconfirmed,
    pending: count("SENT") - unconfirmed,
    warnings,
    problems: problems.map((p) => ({
      ...p,
      status: p.status === "SENT" ? "UNCONFIRMED" : p.status,
      error: p.status === "SENT" ? "No delivery confirmation from Resend after 30 minutes" : p.error,
    })),
  });
}
