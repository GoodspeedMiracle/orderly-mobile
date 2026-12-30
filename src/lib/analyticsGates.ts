import { FEATURES, type FeatureKey } from "./features";
import type { RangeKey } from "./dateRanges";

/**
 * Reports gating. Each section tab and each period pill has its own
 * feature key so an admin can say, per plan, which views and windows
 * it includes. Mirrors the web `src/admin/analytics-gates.ts`.
 */
export type AnalyticsView = "sales" | "growth" | "customers";

export const VIEW_FEATURE: Record<AnalyticsView, FeatureKey> = {
  sales: FEATURES.ANALYTICS_SALES,
  growth: FEATURES.ANALYTICS_GROWTH,
  customers: FEATURES.ANALYTICS_CUSTOMERS,
};

export const RANGE_FEATURE: Record<RangeKey, FeatureKey> = {
  today: FEATURES.ANALYTICS_RANGE_TODAY,
  yesterday: FEATURES.ANALYTICS_RANGE_YESTERDAY,
  thisweek: FEATURES.ANALYTICS_RANGE_THIS_WEEK,
  lastweek: FEATURES.ANALYTICS_RANGE_LAST_WEEK,
  thismonth: FEATURES.ANALYTICS_RANGE_THIS_MONTH,
  lastmonth: FEATURES.ANALYTICS_RANGE_LAST_MONTH,
  lastyear: FEATURES.ANALYTICS_RANGE_LAST_YEAR,
  custom: FEATURES.ANALYTICS_RANGE_CUSTOM,
};
