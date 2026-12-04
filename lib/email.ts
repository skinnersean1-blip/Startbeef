import { Resend } from "resend";
import { prisma } from "@/lib/prisma";

let _resend: Resend | null = null;
function getResend() {
  if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set");
  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY);
  return _resend;
}

export const FROM = process.env.EMAIL_FROM || "Beef <onboarding@resend.dev>";
const BASE_URL = process.env.NEXTAUTH_URL || "https://startbeef.com";

type EmailMeta = string | { type: string; relatedId?: string };
type EmailPayload = { from: string; to: string | string[]; subject: string; html: string };

// The Resend SDK returns API errors instead of throwing, so every send must go through here:
// it logs the attempt (delivery is confirmed later by the Resend webhook) and turns errors into throws.
async function deliver(meta: EmailMeta, payload: EmailPayload) {
  const { type, relatedId } = typeof meta === "string" ? { type: meta, relatedId: undefined } : meta;
  const to = Array.isArray(payload.to) ? payload.to.join(", ") : payload.to;

  let resendId: string | null = null;
  let error: string | null = null;
  try {
    const result = await getResend().emails.send(payload);
    if (result.error) error = `${result.error.name}: ${result.error.message}`;
    else resendId = result.data?.id ?? null;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  try {
    await prisma.emailLog.create({
      data: { resendId, to, type, relatedId: relatedId ?? null, status: error ? "FAILED" : "SENT", error },
    });
  } catch (logErr) {
    console.error("Failed to write email log:", logErr);
  }

  if (error) throw new Error(`Email not sent (${type} to ${to}): ${error}`);
}

// ── Notification Preference Checker ───────────────────────────────────────────

async function shouldNotify(userId: string, notificationType: keyof NotificationPrefs): Promise<boolean> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { notificationPrefs: true }
    });

    if (!user) return false;

    const prefs: NotificationPrefs = JSON.parse(user.notificationPrefs || "{}");
    return prefs[notificationType] ?? true; // Default to true if preference not set
  } catch {
    return true; // Default to sending if we can't check
  }
}

type NotificationPrefs = {
  challengeAccepted?: boolean;
  newMessage?: boolean;
  judgmentComplete?: boolean;
  beefEndingSoon?: boolean;
};

// ── Email Verification ────────────────────────────────────────────────────────

export async function sendVerificationEmail(to: string, token: string) {
  const url = `${BASE_URL}/auth/verify-email?token=${token}`;
  await deliver("VERIFICATION", {
    from: FROM,
    to,
    subject: "Verify your Beef account",
    html: emailShell(
      "VERIFY YOUR ACCOUNT",
      `<p>Welcome to Beef. Click below to verify your email and unlock posting.</p>
       <p>This link expires in 24 hours.</p>
       ${bigButton(url, "VERIFY MY ACCOUNT")}
       <p style="color:#A89885;font-size:12px;">If you didn't sign up for Beef, ignore this email.</p>`
    ),
  });
}

// ── Password Reset ────────────────────────────────────────────────────────────

export async function sendPasswordResetEmail(to: string, token: string) {
  const url = `${BASE_URL}/auth/reset-password?token=${token}`;
  await deliver("PASSWORD_RESET", {
    from: FROM,
    to,
    subject: "Reset your Beef password",
    html: emailShell(
      "Reset your password",
      `<p>Someone requested a password reset for your Beef account. If that was you, click below.</p>
       <p>This link expires in 1 hour.</p>
       ${bigButton(url, "RESET PASSWORD")}
       <p style="color:#A89885;font-size:12px;">If you didn't request this, ignore this email — your password won't change.</p>`
    ),
  });
}

// ── User Transactional ────────────────────────────────────────────────────────

export async function sendBeefAcceptedEmail(
  challengerUserId: string,
  challengerEmail: string,
  beefId: string,
  claim: string,
  responderName: string
) {
  // Check if challenger wants this notification
  if (!(await shouldNotify(challengerUserId, "challengeAccepted"))) {
    return;
  }

  const url = `${BASE_URL}/beef/${beefId}`;
  await deliver("BEEF_ACCEPTED", {
    from: FROM,
    to: challengerEmail,
    subject: "Your Beef was accepted — it's ON",
    html: emailShell(
      "YOUR BEEF WAS ACCEPTED",
      `<p><strong>${responderName}</strong> just stepped into the arena.</p>
       <p style="border-left:3px solid #D4A574;padding-left:12px;color:#A89885;">"${truncate(claim, 160)}"</p>
       <p>The clock is running. Make your case — the judge is watching.</p>
       ${bigButton(url, "ENTER THE ARENA")}`
    ),
  });
}

export async function sendBeefAcceptanceConfirmationEmail(
  responderUserId: string,
  responderEmail: string,
  beefId: string,
  claim: string,
  challengerName: string
) {
  // Check if responder wants this notification
  if (!(await shouldNotify(responderUserId, "challengeAccepted"))) {
    return;
  }

  const url = `${BASE_URL}/beef/${beefId}`;
  await deliver("BEEF_ACCEPTED_CONFIRMATION", {
    from: FROM,
    to: responderEmail,
    subject: "You accepted the beef — it's ON",
    html: emailShell(
      "YOU ACCEPTED THE BEEF",
      `<p>You've stepped into the arena against <strong>${challengerName}</strong>.</p>
       <p style="border-left:3px solid #D4A574;padding-left:12px;color:#A89885;">"${truncate(claim, 160)}"</p>
       <p>The clock is running. Make your case — the judge is watching.</p>
       ${bigButton(url, "ENTER THE ARENA")}`
    ),
  });
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function sendInvitationEmail(opts: {
  to: string;
  inviterName: string;
  code: string;
  expiresAt: Date;
  note?: string;
  relatedId?: string;
}) {
  const { to, inviterName, code, expiresAt, note } = opts;
  const url = `${BASE_URL}/auth/signup?invite=${encodeURIComponent(code)}&email=${encodeURIComponent(to)}`;
  const expires = expiresAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  await deliver({ type: "INVITE", relatedId: opts.relatedId }, {
    from: FROM,
    to,
    subject: `${inviterName} invited you to Beef`,
    html: emailShell(
      "YOU'RE INVITED",
      `<p style="font-size:20px;font-weight:700;margin:0 0 16px;">Welcome to Beef.</p>
       <p><strong>${escapeHtml(inviterName)}</strong> thinks you can hold your own, so they used one of their invites on you.</p>
       ${note ? `<p style="border-left:3px solid #D4A574;padding-left:12px;color:#A89885;">"${escapeHtml(truncate(note, 280))}"</p>` : ""}
       <p>Beef is an invite-only arena for settling arguments. Post a claim, put money behind it, and go head to head with anyone who says you're wrong. An AI judge reads the whole debate and picks the winner, and the winner takes the pot.</p>
       <p>You can also back the side you think is right in other people's debates, or just watch it all go down.</p>
       ${bigButton(url, "ACCEPT YOUR INVITE")}
       <p style="color:#A89885;font-size:13px;">Your invite code is <strong style="color:#D4A574;font-family:monospace;letter-spacing:0.1em;">${escapeHtml(code)}</strong>. It works once and expires ${expires}.</p>
       <p style="color:#A89885;font-size:12px;">You must be 18 or older to join. If you weren't expecting this, you can ignore this email.</p>`
    ),
  });
}

export async function sendTimeCounterEmail(
  challengerUserId: string,
  challengerEmail: string,
  beefId: string,
  claim: string,
  responderName: string,
  originalHours: number,
  counterHours: number
) {
  if (!(await shouldNotify(challengerUserId, "challengeAccepted"))) return;

  const url = `${BASE_URL}/beef/${beefId}`;
  await deliver("TIME_COUNTER", {
    from: FROM,
    to: challengerEmail,
    subject: `${responderName} will take your beef with ${counterHours} hours on the clock`,
    html: emailShell(
      "COUNTER OFFER",
      `<p><strong>${escapeHtml(responderName)}</strong> wants to take your beef, but with <strong>${counterHours} hours</strong> on the clock instead of ${originalHours}.</p>
       <p style="border-left:3px solid #D4A574;padding-left:12px;color:#A89885;">"${escapeHtml(truncate(claim, 160))}"</p>
       <p>Accept and the clock starts right away. Decline and your challenge stays open.</p>
       ${bigButton(url, "REVIEW THE COUNTER")}`
    ),
  });
}

export async function sendBeefJudgedEmail(
  userId: string,
  userEmail: string,
  beefId: string,
  claim: string,
  won: boolean,
  payout: number
) {
  // Check if user wants this notification
  if (!(await shouldNotify(userId, "judgmentComplete"))) {
    return;
  }

  const url = `${BASE_URL}/beef/${beefId}`;
  const subject = won ? `You won $${payout.toFixed(2)} — the judge has spoken` : "The judge has ruled — better luck next time";
  await deliver("BEEF_JUDGED", {
    from: FROM,
    to: userEmail,
    subject,
    html: emailShell(
      won ? "⚖ JUDGMENT: YOU WIN" : "⚖ JUDGMENT: YOU LOSE",
      `<p style="border-left:3px solid #D4A574;padding-left:12px;color:#A89885;">"${truncate(claim, 160)}"</p>
       ${won
         ? `<p>The judge ruled in your favour. <strong style="color:#D4A574;">$${payout.toFixed(2)}</strong> has been added to your Bank.</p>`
         : `<p>The judge didn't see it your way this time. Study the decision and come back swinging.</p>`
       }
       ${bigButton(url, "SEE THE VERDICT")}`
    ),
  });
}

// ── Admin Notifications ───────────────────────────────────────────────────────

export async function sendAdminNewBeefEmail(beefId: string, claim: string, challengerName: string) {
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail) return;
  const url = `${BASE_URL}/beef/${beefId}`;
  await deliver("ADMIN_NEW_BEEF", {
    from: FROM,
    to: adminEmail,
    subject: `New Beef posted by ${challengerName}`,
    html: emailShell(
      "NEW BEEF POSTED",
      `<p><strong>${challengerName}</strong> just posted a new beef.</p>
       <p style="border-left:3px solid #D4A574;padding-left:12px;color:#A89885;">"${truncate(claim, 160)}"</p>
       ${bigButton(url, "VIEW BEEF")}`
    ),
  });
}

export async function sendGrandfatheredUserEmail(to: string, displayName: string, inviteCodes: string[]) {
  const url = `${BASE_URL}/dashboard`;
  await deliver("FOUNDING_MEMBER", {
    from: FROM,
    to,
    subject: "Your StartBeef Account Has Been Updated 🥩",
    html: emailShell(
      "ACCOUNT UPDATE",
      `<p>Hi <strong>${displayName}</strong>,</p>
       <p>As we transition to a private, invite-only debate club, your existing account has been updated:</p>
       <ul style="color:#F5F1ED;margin:16px 0;padding-left:20px;">
         <li>Free membership (no membership fee required)</li>
         <li>3 exclusive invitation codes</li>
         <li>Early access to invite friends</li>
       </ul>
       <p style="background:#2E231A;border:1px solid #3A2F28;padding:16px;margin:24px 0;font-family:monospace;font-size:14px;color:#D4A574;">
         <strong>Your Invitation Codes:</strong><br/>
         ${inviteCodes.map(code => `<span style="display:block;margin-top:8px;">${code}</span>`).join('')}
       </p>
       ${bigButton(url, "VIEW DASHBOARD")}
       <p style="color:#A89885;font-size:12px;">Share these codes with friends who would thrive in serious debate!</p>`
    ),
  });
}

export async function sendWelcomeWithInvitesEmail(to: string, displayName: string, inviteCodes: string[]) {
  const url = `${BASE_URL}/dashboard`;
  await deliver("WELCOME_INVITES", {
    from: FROM,
    to,
    subject: "Welcome to StartBeef! Here are your invitation codes 🥩",
    html: emailShell(
      "WELCOME TO STARTBEEF",
      `<p>Hi <strong>${displayName}</strong>,</p>
       <p>Welcome to StartBeef — where serious debate meets stakes. Your account is ready!</p>
       <p>As a member, you have <strong>3 exclusive invitation codes</strong> to share with friends:</p>
       <p style="background:#2E231A;border:1px solid #3A2F28;padding:16px;margin:24px 0;font-family:monospace;font-size:14px;color:#D4A574;">
         <strong>Your Invitation Codes:</strong><br/>
         ${inviteCodes.map(code => `<span style="display:block;margin-top:8px;">${code}</span>`).join('')}
       </p>
       ${bigButton(url, "GO TO DASHBOARD")}
       <p style="color:#A89885;font-size:12px;">Share these codes with friends who would thrive in serious intellectual debate!</p>
       <p style="color:#A89885;font-size:12px;margin-top:20px;">Next steps: Verify your email, add funds, and start your first debate.</p>`
    ),
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + "…" : s;
}

function bigButton(url: string, label: string) {
  return `<p style="text-align:center;margin:32px 0;">
    <a href="${url}" style="background:#FF6B47;color:#fff;font-weight:700;font-family:monospace;letter-spacing:0.1em;padding:14px 32px;text-decoration:none;display:inline-block;">${label}</a>
  </p>`;
}

function emailShell(heading: string, body: string) {
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#130E09;font-family:system-ui,sans-serif;color:#F5F1ED;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#130E09;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#2E231A;border:1px solid #3A2F28;max-width:600px;width:100%;">
        <tr><td style="padding:24px 32px;border-bottom:1px solid #3A2F28;">
          <span style="font-size:28px;font-weight:900;letter-spacing:-0.04em;color:#F5F1ED;">BEEF</span>
          <span style="font-size:10px;font-weight:700;letter-spacing:0.15em;color:#A89885;margin-left:12px;">TALK SHIT, MAKE MONEY</span>
        </td></tr>
        <tr><td style="padding:32px;">
          <p style="font-size:11px;font-weight:700;letter-spacing:0.15em;color:#D4A574;margin:0 0 16px;">${heading}</p>
          ${body}
        </td></tr>
        <tr><td style="padding:16px 32px;border-top:1px solid #3A2F28;">
          <p style="font-size:11px;color:#A89885;margin:0;">© 2026 BEEF. TALK SHIT, MAKE MONEY. — <a href="${BASE_URL}" style="color:#D4A574;text-decoration:none;">startbeef.com</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}
