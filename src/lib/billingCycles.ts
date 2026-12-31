/**
 * The billing cycles a vendor can pick, and the maths behind each one.
 * Mirrors the API's BillingCycles helper (which sets the real charge)
 * and the web picker, so change all three together.
 *
 *   Quarterly   3 months   full price
 *   HalfYearly  6 months   full price
 *   Yearly      12 months  10% off
 *
 * Monthly is no longer sold (Dec 2026) but older subscriptions and
 * upgrade quotes still reference it, so it stays in the type.
 */
export type BillingCycle = "Monthly" | "Quarterly" | "HalfYearly" | "Yearly";

export const CYCLE_MONTHS: Record<BillingCycle, number> = {
  Monthly: 1,
  Quarterly: 3,
  HalfYearly: 6,
  Yearly: 12,
};

export const CYCLE_DISCOUNT_PERCENT: Record<BillingCycle, number> = {
  Monthly: 0,
  Quarterly: 0,
  HalfYearly: 0,
  Yearly: 10,
};

/** Full cycle price after the cycle discount, whole naira. */
export function priceForCycle(monthly: number, cycle: BillingCycle): number {
  if (monthly <= 0) return 0;
  return Math.round(
    monthly * CYCLE_MONTHS[cycle] * (1 - CYCLE_DISCOUNT_PERCENT[cycle] / 100),
  );
}

/** Naira saved against paying the monthly price for the same months. */
export function savingsForCycle(monthly: number, cycle: BillingCycle): number {
  if (monthly <= 0) return 0;
  return Math.max(0, monthly * CYCLE_MONTHS[cycle] - priceForCycle(monthly, cycle));
}

/** "/ quarter", "/ 6 months", "/ year" under the headline price. */
export function cyclePriceSuffix(cycle: BillingCycle): string {
  switch (cycle) {
    case "Monthly":
      return "/ month";
    case "Quarterly":
      return "/ quarter";
    case "HalfYearly":
      return "/ 6 months";
    default:
      return "/ year";
  }
}

/** "Billed every 3 months" style line on the order summary. */
export function cycleBilledLabel(cycle: string): string {
  switch (cycle) {
    case "Monthly":
      return "Billed monthly";
    case "Quarterly":
      return "Billed every 3 months";
    case "HalfYearly":
      return "Billed every 6 months";
    case "Yearly":
      return "Billed yearly";
    default:
      return `Billed ${cycle.toLowerCase()}`;
  }
}

/** Period noun for "renews every <noun>" copy. */
export function cycleNoun(cycle: string): string {
  switch (cycle) {
    case "Monthly":
      return "month";
    case "Quarterly":
      return "3 months";
    case "HalfYearly":
      return "6 months";
    case "Yearly":
      return "year";
    default:
      return cycle.toLowerCase();
  }
}

/** Friendly display name, e.g. on the success receipt. */
export function cycleDisplayName(cycle: string): string {
  switch (cycle) {
    case "HalfYearly":
      return "Every 6 months";
    case "Quarterly":
      return "Quarterly";
    case "Yearly":
      return "Yearly";
    case "Monthly":
      return "Monthly";
    default:
      return cycle;
  }
}

/** Human name for a cycle when all we have is its length in months
 *  (upgrade quotes report `newDuration`). */
export function cycleNameForMonths(months: number): string {
  if (months >= 12) return "yearly";
  if (months >= 6) return "6-month";
  if (months >= 3) return "quarterly";
  return "monthly";
}

export function monthsForCycle(cycle: BillingCycle): number {
  return CYCLE_MONTHS[cycle];
}

/** Renewal date if the cycle started today, as "January 5, 2027". */
export function nextRenewalDateLabel(cycle: string): string {
  const d = new Date();
  const months = (CYCLE_MONTHS as Record<string, number>)[cycle] ?? 1;
  d.setMonth(d.getMonth() + months);
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}
