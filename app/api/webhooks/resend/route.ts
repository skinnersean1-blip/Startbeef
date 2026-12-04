import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const TOLERANCE_SECONDS = 5 * 60;

// Resend signs webhooks with Svix: base64(HMAC-SHA256(secret, `${id}.${timestamp}.${body}`)).
function verifySignature(body: string, id: string, timestamp: string, signatureHeader: string, secret: string) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > TOLERANCE_SECONDS) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signatureHeader.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}

// Later events never downgrade a final outcome (e.g. a late "delayed" after "delivered").
const FINAL = new Set(["DELIVERED", "BOUNCED", "COMPLAINED", "FAILED"]);

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook secret not configured" }, { status: 500 });

  const body = await req.text();
  const id = req.headers.get("svix-id");
  const timestamp = req.headers.get("svix-timestamp");
  const signature = req.headers.get("svix-signature");
  if (!id || !timestamp || !signature || !verifySignature(body, id, timestamp, signature, secret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: { type?: string; created_at?: string; data?: { email_id?: string; bounce?: { message?: string }; failed?: { reason?: string } } };
  try {
    event = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const emailId = event.data?.email_id;
  if (!emailId || !event.type) return NextResponse.json({ received: true });

  const log = await prisma.emailLog.findUnique({ where: { resendId: emailId } });
  if (!log) return NextResponse.json({ received: true }); // sent before logging existed, or by another app

  const at = event.created_at ? new Date(event.created_at) : new Date();
  const update: { status?: string; error?: string | null; openedAt?: Date } = {};
  switch (event.type) {
    case "email.delivered":
      if (log.status !== "BOUNCED" && log.status !== "COMPLAINED") update.status = "DELIVERED";
      break;
    case "email.delivery_delayed":
      if (!FINAL.has(log.status)) update.status = "DELAYED";
      break;
    case "email.bounced":
      update.status = "BOUNCED";
      update.error = event.data?.bounce?.message ?? "Bounced";
      break;
    case "email.complained":
      update.status = "COMPLAINED";
      update.error = "Recipient marked this email as spam";
      break;
    case "email.failed":
      update.status = "FAILED";
      update.error = event.data?.failed?.reason ?? "Failed to send";
      break;
    case "email.opened":
    case "email.clicked":
      if (!log.openedAt) update.openedAt = at;
      break;
  }

  if (Object.keys(update).length) await prisma.emailLog.update({ where: { id: log.id }, data: update });
  return NextResponse.json({ received: true });
}
