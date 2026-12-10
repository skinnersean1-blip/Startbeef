import speakeasy from "speakeasy";
import { prisma } from "./prisma";

// Thrown from the credentials provider so the sign-in form knows to ask for a code. NextAuth passes the
// message through as `result.error`.
export const TWO_FACTOR_REQUIRED = "2FA_REQUIRED";
export const TWO_FACTOR_INVALID = "2FA_INVALID";

// Checks an authenticator code, or a one-time backup code (which is used up on success).
export async function verifyTwoFactorCode(
  user: { id: string; twoFactorSecret: string | null; backupCodes: string | null },
  rawCode: string
) {
  const code = rawCode.replace(/\s/g, "");
  if (!code || !user.twoFactorSecret) return false;

  const totpOk = speakeasy.totp.verify({
    secret: user.twoFactorSecret,
    encoding: "base32",
    token: code,
    window: 2, // allow clock skew
    algorithm: "sha1",
  });
  if (totpOk) return true;

  let backupCodes: string[] = [];
  try {
    backupCodes = JSON.parse(user.backupCodes || "[]");
  } catch {
    return false;
  }
  if (!backupCodes.includes(code)) return false;

  // Only succeed if the code is still unused, so two simultaneous sign-ins can't both spend it.
  const { count } = await prisma.user.updateMany({
    where: { id: user.id, backupCodes: user.backupCodes },
    data: { backupCodes: JSON.stringify(backupCodes.filter((c) => c !== code)) },
  });
  return count === 1;
}
