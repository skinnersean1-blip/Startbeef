export const MIN_BEEF_HOURS = 1;
export const MAX_BEEF_HOURS = 24;
export const DEFAULT_BEEF_HOURS = 1;

export function isValidBeefHours(h: unknown): h is number {
  return Number.isInteger(h) && (h as number) >= MIN_BEEF_HOURS && (h as number) <= MAX_BEEF_HOURS;
}

export function formatHours(h: number) {
  return `${h} hour${h === 1 ? "" : "s"}`;
}
