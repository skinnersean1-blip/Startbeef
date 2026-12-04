import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendInvitationEmail } from "@/lib/email";

export const dynamic = "force-dynamic";

const RESEND_COOLDOWN_MS = 60 * 1000;

const schema = z.object({
  invitationId: z.string().min(1),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  note: z.string().trim().max(280, "Keep the note under 280 characters").optional(),
});

// Inviter emails one of their own unused codes to a friend.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const { invitationId, email, note } = parsed.data;

  const invitation = await prisma.invitation.findUnique({ where: { id: invitationId } });
  if (!invitation || invitation.inviterId !== session.user.id) {
    return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
  }
  if (invitation.status !== "PENDING" || invitation.expiresAt <= new Date()) {
    return NextResponse.json({ error: "This invitation has already been used or has expired" }, { status: 409 });
  }
  // A code is earmarked for one person once emailed; it can be resent to them but not redirected.
  if (invitation.sentToEmail && invitation.sentToEmail !== email) {
    return NextResponse.json({ error: `This invite was already sent to ${invitation.sentToEmail}. You can resend it to them.` }, { status: 409 });
  }
  if (invitation.sentAt && Date.now() - invitation.sentAt.getTime() < RESEND_COOLDOWN_MS) {
    return NextResponse.json({ error: "Give it a minute before sending this invite again" }, { status: 429 });
  }

  const [inviter, existing] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.user.id }, select: { email: true, handle: true, username: true } }),
    prisma.user.findUnique({ where: { email }, select: { id: true } }),
  ]);
  if (inviter?.email?.toLowerCase() === email) {
    return NextResponse.json({ error: "That's your own email" }, { status: 400 });
  }
  if (existing) {
    return NextResponse.json({ error: "That person is already a Beef member" }, { status: 409 });
  }

  try {
    await sendInvitationEmail({
      to: email,
      inviterName: `@${inviter?.handle || inviter?.username || "a member"}`,
      code: invitation.code,
      expiresAt: invitation.expiresAt,
      note: note || undefined,
      relatedId: invitation.id,
    });
  } catch (err) {
    console.error("Failed to send invitation email:", err);
    return NextResponse.json({ error: "Our email service couldn't send that invite. Try again later, or copy the link instead." }, { status: 502 });
  }

  const sentAt = new Date();
  await prisma.invitation.update({ where: { id: invitationId }, data: { sentToEmail: email, sentAt } });
  return NextResponse.json({ ok: true, sentToEmail: email, sentAt });
}
