import crypto from "crypto";
import type { WebAuthnCredential } from "@simplewebauthn/server";

export const RP_NAME = "Beef";
const CHALLENGE_COOKIE = "beef_pk_challenge";
const CHALLENGE_TTL_SECONDS = 5 * 60;

// Passkeys are bound to the registrable domain, so they work on both startbeef.com and www.startbeef.com.
export function rpID() {
  if (process.env.PASSKEY_RP_ID) return process.env.PASSKEY_RP_ID;
  const host = new URL(process.env.NEXTAUTH_URL || "http://localhost:3000").hostname;
  return host.replace(/^www\./, "");
}

// The browser-reported origin must belong to our domain; it's then passed to the verifier as the expected origin.
export function allowedOrigin(origin: string | null | undefined): string | null {
  if (!origin) return null;
  try {
    const u = new URL(origin);
    const id = rpID();
    const onDomain = u.hostname === id || u.hostname.endsWith(`.${id}`);
    const secure = u.protocol === "https:" || (u.hostname === "localhost" && u.protocol === "http:");
    return onDomain && secure ? u.origin : null;
  } catch {
    return null;
  }
}

type Purpose = "register" | "login";

function sign(purpose: Purpose, subject: string, challenge: string, exp: number) {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET is not set");
  return crypto.createHmac("sha256", secret).update(`${purpose}:${subject}:${challenge}:${exp}`).digest("base64url");
}

// Stateless challenge storage: an HMAC-signed, short-lived cookie bound to the purpose (and user, for registration).
export function challengeCookie(purpose: Purpose, subject: string, challenge: string) {
  const exp = Math.floor(Date.now() / 1000) + CHALLENGE_TTL_SECONDS;
  return {
    name: CHALLENGE_COOKIE,
    value: `${purpose}.${challenge}.${exp}.${sign(purpose, subject, challenge, exp)}`,
    options: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict" as const,
      path: "/",
      maxAge: CHALLENGE_TTL_SECONDS,
    },
  };
}

export const clearedChallengeCookie = { name: CHALLENGE_COOKIE, value: "", options: { path: "/", maxAge: 0 } };

export function readChallenge(cookieHeader: string | null | undefined, purpose: Purpose, subject: string): string | null {
  if (!cookieHeader) return null;
  const raw = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${CHALLENGE_COOKIE}=`))
    ?.slice(CHALLENGE_COOKIE.length + 1);
  if (!raw) return null;
  const [p, challenge, expStr, sig] = decodeURIComponent(raw).split(".");
  const exp = Number(expStr);
  if (p !== purpose || !challenge || !sig || !Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  const expected = Buffer.from(sign(purpose, subject, challenge, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? challenge : null;
}

export function toWebAuthnCredential(row: { credentialID: string; credentialPublicKey: string; counter: number; transports: string | null }): WebAuthnCredential {
  return {
    id: row.credentialID,
    publicKey: new Uint8Array(Buffer.from(row.credentialPublicKey, "base64url")),
    counter: row.counter,
    transports: row.transports ? JSON.parse(row.transports) : undefined,
  };
}
