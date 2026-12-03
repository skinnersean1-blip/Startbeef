import type { Prisma } from "@prisma/client";

// Everything before this moment ran with test-mode money (antes never deducted,
// Stripe test deposits). Real books start here; earlier activity is "test financials".
export const ACCOUNTING_START = new Date("2026-12-03T20:00:00.000Z");

// Seed/test accounts use @test.beef or @test.com addresses. They stay visible on the
// site but are excluded from real financials and can't join new money beefs.
const TEST_EMAIL_FRAGMENT = "@test.";

export function isTestAccount(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().includes(TEST_EMAIL_FRAGMENT);
}

export const testUserWhere: Prisma.UserWhereInput = { email: { contains: TEST_EMAIL_FRAGMENT } };

export const realUserWhere: Prisma.UserWhereInput = {
  OR: [{ email: null }, { NOT: { email: { contains: TEST_EMAIL_FRAGMENT } } }],
};

export const FEE_TYPES = ["MEMBERSHIP_FEE", "COMMISSION"];
