import { NextResponse } from "next/server";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { challengeCookie, rpID } from "@/lib/passkeys";

export const dynamic = "force-dynamic";

// No allowCredentials: the browser offers whichever Beef passkeys it holds (discoverable credentials).
export async function POST() {
  const options = await generateAuthenticationOptions({ rpID: rpID(), userVerification: "preferred" });
  const res = NextResponse.json(options);
  const c = challengeCookie("login", "", options.challenge);
  res.cookies.set(c.name, c.value, c.options);
  return res;
}
