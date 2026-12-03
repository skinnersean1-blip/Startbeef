export const MEMBERSHIP_FEE_RATE = 0.015;

// toPrecision strips float noise (5 * 0.015 * 100 = 7.4999…) so half-cents round up as expected.
export const membershipFeeFor = (amount: number) =>
  Math.round(Number((amount * MEMBERSHIP_FEE_RATE * 100).toPrecision(12))) / 100;
