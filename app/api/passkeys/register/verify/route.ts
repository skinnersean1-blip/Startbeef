import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { verifyRegistrationResponse } from "@simplewebauthn/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { allowedOrigin, clearedChallengeCookie, readChallenge, rpID } from "@/lib/passkeys";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const challenge = readChallenge(req.headers.get("cookie"), "register", session.user.id);
  const origin = allowedOrigin(req.headers.get("origin"));
  if (!challenge || !origin) {
    return NextResponse.json({ error: "Passkey setup expired. Please try again." }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID(),
      requireUserVerification: false,
    });
  } catch (err) {
    console.error("Passkey registration verification failed:", err);
    return NextResponse.json({ error: "Couldn't verify that passkey. Please try again." }, { status: 400 });
  }
  if (!verification.verified) {
    return NextResponse.json({ error: "Couldn't verify that passkey. Please try again." }, { status: 400 });
  }

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const existing = await prisma.authenticator.findUnique({ where: { credentialID: credential.id } });
  if (existing) {
    return NextResponse.json({ error: "That passkey is already registered." }, { status: 409 });
  }

  await prisma.authenticator.create({
    data: {
      userId: session.user.id,
      credentialID: credential.id,
      credentialPublicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      transports: credential.transports ? JSON.stringify(credential.transports) : null,
    },
  });

  const res = NextResponse.json({ ok: true });
  res.cookies.set(clearedChallengeCookie.name, clearedChallengeCookie.value, clearedChallengeCookie.options);
  return res;
}
