import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { generateRegistrationOptions } from "@simplewebauthn/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { RP_NAME, challengeCookie, rpID } from "@/lib/passkeys";

export const dynamic = "force-dynamic";

export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, username: true, handle: true, authenticators: { select: { credentialID: true, transports: true } } },
  });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rpID(),
    userID: new TextEncoder().encode(user.id),
    userName: user.email ?? user.username,
    userDisplayName: `@${user.handle || user.username}`,
    attestationType: "none",
    excludeCredentials: user.authenticators.map((a) => ({
      id: a.credentialID,
      transports: a.transports ? JSON.parse(a.transports) : undefined,
    })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });

  const res = NextResponse.json(options);
  const c = challengeCookie("register", user.id, options.challenge);
  res.cookies.set(c.name, c.value, c.options);
  return res;
}
