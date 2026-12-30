import {
  View,
  Text,
  Pressable,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  RefreshControl,
  Platform,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Ionicons, Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { RootStackParamList } from "../navigation/types";
import { getStorePerformanceReport } from "../api/vendor/vendor.api";
import { getExpenseRangeSummary } from "../api/vendor/invoice.api";
import { rangeForKey, type RangeKey } from "../lib/dateRanges";
import {
  BestSellingProduct,
  TopCustomer,
  StorePerformanceReportData,
} from "../api/vendor/vendor.types";
import { CustomDateRangeModal } from "../components/CustomDateRangeModal";
import { FeaturePaywallSheet } from "../components/FeaturePaywallSheet";
import { useFeatures } from "../hooks/useFeatures";
import { type FeatureKey } from "../lib/features";
import { RANGE_FEATURE, VIEW_FEATURE } from "../lib/analyticsGates";

type ScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  "ReportsAnalytics"
>;

interface Props {
  navigation: ScreenNavigationProp;
}

type AnalyticsView = "sales" | "growth" | "customers";
// Calendar-anchored periods, matching the web Reports screen and the
// mobile Home duration picker. "custom" defers the {from, to} bounds to
// user-picked dates from the date-range modal.
type Period = RangeKey;

const PERIODS: { label: string; value: Period }[] = [
  // This month leads because it is the default window, so the active
  // chip is always visible without scrolling the rail.
  { label: "This month", value: "thismonth" },
  { label: "Today", value: "today" },
  { label: "Yesterday", value: "yesterday" },
  { label: "This week", value: "thisweek" },
  { label: "Last week", value: "lastweek" },
  { label: "Last month", value: "lastmonth" },
  { label: "Last year", value: "lastyear" },
  { label: "Custom", value: "custom" },
];

// ---- Formatting helpers ----------------------------------------------------

const formatCurrency = (n: number | null | undefined) =>
  `₦${(n ?? 0).toLocaleString("en-NG")}`;

// "−₦1,200" for a loss, "₦1,200" otherwise.
const formatSigned = (n: number) =>
  n < 0 ? `−${formatCurrency(Math.abs(n))}` : formatCurrency(n);

const pluralise = (n: number, noun: string) =>
  `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Splits "₦27,000.00" so the kobo can be set smaller and lighter.
const splitMoney = (formatted: string) => {
  const dot = formatted.lastIndexOf(".");
  return dot === -1
    ? { whole: formatted, minor: "" }
    : { whole: formatted.slice(0, dot), minor: formatted.slice(dot) };
};

// ---- Shared chrome (matches Home, Orders and Order details) ----------------

const CARD_STYLE = {
  borderRadius: 20,
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: "rgba(15, 23, 42, 0.10)",
  shadowColor: "#0f172a",
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.03,
  shadowRadius: 8,
  elevation: 1,
} as const;
const HAIRLINE = "rgba(15, 23, 42, 0.10)";

const META_TEXT = {
  fontFamily: "PlusJakartaSans_500Medium",
  fontSize: 12,
  color: "#94a3b8",
  letterSpacing: -0.1,
} as const;
const BODY_TEXT = {
  fontFamily: "PlusJakartaSans_500Medium",
  fontSize: 13,
  color: "#475569",
  letterSpacing: -0.1,
} as const;
const STRONG_TEXT = {
  fontFamily: "PlusJakartaSans_600SemiBold",
  fontSize: 14,
  color: "#0f172a",
  letterSpacing: -0.2,
  fontVariant: ["tabular-nums"] as ("tabular-nums")[],
} as const;
const STAT_TEXT = {
  fontFamily: "PlusJakartaSans_700Bold",
  fontSize: 16,
  color: "#0f172a",
  letterSpacing: -0.4,
  fontVariant: ["tabular-nums"] as ("tabular-nums")[],
} as const;
const RANK_TEXT = {
  fontFamily: "PlusJakartaSans_600SemiBold",
  fontSize: 12,
  color: "#94a3b8",
  width: 16,
  textAlign: "center" as const,
  fontVariant: ["tabular-nums"] as ("tabular-nums")[],
} as const;
const HERO_META = {
  fontFamily: "PlusJakartaSans_500Medium",
  fontSize: 12,
  color: "rgba(255,255,255,0.68)",
  letterSpacing: -0.1,
} as const;

// Quiet sentence-case section title shared with the dashboard.
function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Text
      style={{
        fontFamily: "PlusJakartaSans_600SemiBold",
        fontSize: 13,
        color: "#64748b",
        letterSpacing: -0.1,
      }}
    >
      {children}
    </Text>
  );
}

const AVATAR_TINTS: Array<{ bg: string; fg: string }> = [
  { bg: "#e0ecff", fg: "#1d4ed8" },
  { bg: "#d9f5ea", fg: "#047857" },
  { bg: "#fde8e8", fg: "#b91c1c" },
  { bg: "#ece8ff", fg: "#6d28d9" },
  { bg: "#ffe9dc", fg: "#c2410c" },
  { bg: "#fde4f0", fg: "#be185d" },
  { bg: "#d8f3f1", fg: "#0f766e" },
  { bg: "#f0e6ff", fg: "#7e22ce" },
  { bg: "#fbf1cf", fg: "#a16207" },
];
const getAvatarTint = (name: string) => {
  if (!name) return AVATAR_TINTS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_TINTS[Math.abs(hash) % AVATAR_TINTS.length];
};

const calculateGrowthPct = (current: number, previous: number): number => {
  if (!isFinite(previous) || previous === 0) {
    return current === 0 ? 0 : 100;
  }
  return ((current - previous) / Math.abs(previous)) * 100;
};

const haptic = () => {
  if (Platform.OS === "ios") {
    Haptics.selectionAsync().catch(() => {});
  }
};

const fmtShortDate = (d: Date) =>
  d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

const periodLabel = (
  p: Period,
  customFrom?: Date | null,
  customTo?: Date | null
): string => {
  if (p === "custom") {
    if (customFrom && customTo) {
      return `${fmtShortDate(customFrom)} – ${fmtShortDate(customTo)}`;
    }
    return "custom range";
  }
  const labels: Record<Exclude<Period, "custom">, string> = {
    today: "today",
    yesterday: "yesterday",
    thisweek: "this week",
    thismonth: "this month",
    lastweek: "last week",
    lastmonth: "last month",
    lastyear: "last year",
  };
  return labels[p];
};

// ---- Screen ----------------------------------------------------------------

export default function ReportsAnalytics({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const [activeView, setActiveView] = useState<AnalyticsView>("sales");
  const [period, setPeriod] = useState<Period>("thismonth");

  // Plan gates: each section tab and each period pill has its own key
  // (set per plan in the admin). Locked pills and tabs stay visible with
  // a padlock and open the paywall instead of switching.
  const { has, isReady } = useFeatures();
  const [paywallFeature, setPaywallFeature] = useState<FeatureKey | null>(null);
  const viewAllowed = (v: AnalyticsView) => !isReady || has(VIEW_FEATURE[v]);
  const periodAllowed = (p: Period) => !isReady || has(RANGE_FEATURE[p]);

  // If the plan does not include the default window or the default
  // tab, move to the first one it does include, so the screen never
  // sits on a locked selection.
  useEffect(() => {
    if (!isReady) return;
    if (!periodAllowed(period)) {
      const first = PERIODS.find((p) => p.value !== "custom" && periodAllowed(p.value))
        ?? PERIODS.find((p) => periodAllowed(p.value));
      if (first && first.value !== "custom") setPeriod(first.value);
    }
    if (!viewAllowed(activeView)) {
      const firstView = (["sales", "growth", "customers"] as AnalyticsView[]).find(viewAllowed);
      if (firstView) setActiveView(firstView);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, has]);
  const [data, setData] = useState<StorePerformanceReportData | null>(null);
  const [expensesTotal, setExpensesTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Custom-range state — only used when `period === "custom"`. Default
  // to a 30-day rolling window so the picker has sensible initial
  // values whenever the user first taps Custom.
  const [customFrom, setCustomFrom] = useState<Date>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [customTo, setCustomTo] = useState<Date>(() => {
    const d = new Date();
    d.setHours(23, 59, 59, 999);
    return d;
  });
  const [customModalVisible, setCustomModalVisible] = useState(false);

  // Resolves a calendar preset ("today" / "thismonth" / … / "custom")
  // into the precise `{from, to}` window the backend expects.
  // Centralising this keeps `fetchReport` and `onRefresh` in lockstep —
  // there's no way for the two to drift on, say, end-of-day handling.
  const resolveWindow = useCallback(
    (
      p: Period,
      cFrom: Date,
      cTo: Date
    ): { from: Date; to: Date } => {
      if (p === "custom") {
        // Re-normalise bounds so the picker's date-only selection
        // captures the entire start-day and end-day in local time.
        const from = new Date(cFrom);
        from.setHours(0, 0, 0, 0);
        const to = new Date(cTo);
        to.setHours(23, 59, 59, 999);
        return { from, to };
      }
      // Calendar preset — shared with Home and the web Reports screen.
      return rangeForKey(p);
    },
    []
  );

  const fetchReport = useCallback(
    async (p: Period, cFrom: Date, cTo: Date, isRefresh = false) => {
      if (!isRefresh) setLoading(true);
      try {
        const { from, to } = resolveWindow(p, cFrom, cTo);
        // Revenue report + matching-window expenses in parallel, so the
        // hero can show Revenue → Expenses → Net profit for the SAME
        // period. Expenses failing must not blank out the whole screen.
        const [result, expenseSummary] = await Promise.all([
          getStorePerformanceReport(from.toISOString(), to.toISOString()),
          getExpenseRangeSummary(from.toISOString(), to.toISOString()).catch(
            () => ({ total: 0, byCategory: [] })
          ),
        ]);
        setData(result);
        setExpensesTotal(expenseSummary?.total ?? 0);
      } catch (error) {
        console.error("Failed to fetch report:", error);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [resolveWindow]
  );

  useEffect(() => {
    fetchReport(period, customFrom, customTo);
  }, [period, customFrom, customTo, fetchReport]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchReport(period, customFrom, customTo, true);
  }, [period, customFrom, customTo, fetchReport]);

  const handlePeriodTap = (p: Period) => {
    haptic();
    if (!periodAllowed(p)) {
      setPaywallFeature(RANGE_FEATURE[p]);
      return;
    }
    if (p === "custom") {
      // Tapping "Custom" always opens the picker — even if `custom` is
      // already the active preset — so the vendor can adjust the
      // window without first switching to another preset and back.
      setCustomModalVisible(true);
      return;
    }
    if (p === period) return;
    setPeriod(p);
  };

  const handleCustomApply = useCallback((from: Date, to: Date) => {
    haptic();
    setCustomFrom(from);
    setCustomTo(to);
    setPeriod("custom");
    setCustomModalVisible(false);
  }, []);

  // ---- Derived metrics -----------------------------------------------------

  const sales = data?.sales;
  const totalRevenue = sales?.totalRevenue ?? 0;
  const netProfit = totalRevenue - expensesTotal;
  const totalOrders = sales?.totalOrders ?? 0;
  const totalCustomers = sales?.totalCustomers ?? 0;
  const avgOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;
  const revenuePerCustomer =
    totalCustomers > 0 ? Math.round(totalRevenue / totalCustomers) : 0;
  const ordersPerCustomer =
    totalCustomers > 0 ? totalOrders / totalCustomers : 0;
  const totalVisits = sales?.totalVisits ?? 0;

  // Period-over-period revenue delta for the hero — the signature analytics
  // "▲ 12% vs last month" cue. Only presets with a clean immediate predecessor
  // in `growthTrend` qualify; other ranges hide the badge rather than invent a
  // comparison. No extra network cost — this reuses growthTrend.
  const heroDelta = useMemo(() => {
    const t = data?.growthTrend;
    if (!t) return null;
    const pairs: Partial<
      Record<Period, { cur: number; prev: number; label: string }>
    > = {
      today: { cur: t.today.totalRevenue, prev: t.yesterday.totalRevenue, label: "yesterday" },
      thisweek: { cur: t.currentWeek.totalRevenue, prev: t.lastWeek.totalRevenue, label: "last week" },
      thismonth: { cur: t.currentMonth.totalRevenue, prev: t.lastMonth.totalRevenue, label: "last month" },
    };
    const pair = pairs[period];
    if (!pair) return null;
    return { pct: calculateGrowthPct(pair.cur, pair.prev), label: pair.label };
  }, [data?.growthTrend, period]);

  const bestSellers = useMemo<BestSellingProduct[]>(
    () => sales?.bestSellingProducts ?? [],
    [sales?.bestSellingProducts]
  );
  const topProduct = bestSellers[0];

  const topCustomers = useMemo<TopCustomer[]>(
    () => sales?.topCustomers ?? [],
    [sales?.topCustomers]
  );

  // ---- Render --------------------------------------------------------------

  const revenueMoney = splitMoney(formatCurrency(totalRevenue));
  const heroPeriod = periodLabel(period, customFrom, customTo);

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: "#f8fafc" }} edges={["top"]}>
      <StatusBar barStyle="dark-content" backgroundColor="#f8fafc" />

      {/* Top bar */}
      <View className="px-5 pt-3 pb-2 flex-row items-center justify-between">
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
          hitSlop={8}
          className="w-10 h-10 bg-white rounded-full items-center justify-center"
          style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: HAIRLINE }}
        >
          <Ionicons name="arrow-back" size={20} color="#0f172a" />
        </TouchableOpacity>
        <Text
          style={{
            fontFamily: "PlusJakartaSans_700Bold",
            fontSize: 17,
            color: "#0f172a",
            letterSpacing: -0.3,
          }}
        >
          Analytics
        </Text>
        <View className="w-10 h-10" />
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#0957a5"
          />
        }
      >
        {/* Hero: the one number that matters, on the brand blue. */}
        <View
          className="mx-5 mt-2 overflow-hidden"
          style={{ backgroundColor: "#0957a5", borderRadius: 20 }}
        >
          <View style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 18 }}>
            <Text style={HERO_META}>Revenue · {heroPeriod}</Text>

            <View className="flex-row items-baseline" style={{ marginTop: 6 }}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  fontFamily: "PlusJakartaSans_700Bold",
                  fontSize: 36,
                  lineHeight: 42,
                  letterSpacing: -1.4,
                  color: "#ffffff",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {loading ? "—" : revenueMoney.whole}
              </Text>
              {!loading && !!revenueMoney.minor && (
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_600SemiBold",
                    fontSize: 18,
                    lineHeight: 42,
                    letterSpacing: -0.4,
                    color: "rgba(255,255,255,0.6)",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {revenueMoney.minor}
                </Text>
              )}
            </View>

            {/* Trend and volume read as one quiet line of text. */}
            <View className="flex-row items-center flex-wrap" style={{ marginTop: 6, minHeight: 18 }}>
              {!loading && heroDelta && (
                <>
                  <Feather
                    name={heroDelta.pct >= 0 ? "arrow-up-right" : "arrow-down-right"}
                    size={13}
                    color="#ffffff"
                  />
                  <Text
                    style={{
                      fontFamily: "PlusJakartaSans_600SemiBold",
                      fontSize: 12,
                      color: "#ffffff",
                      marginLeft: 3,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {Math.abs(heroDelta.pct).toFixed(1)}%
                  </Text>
                  <Text style={[HERO_META, { marginLeft: 5 }]}>vs {heroDelta.label}</Text>
                  <Text style={[HERO_META, { marginHorizontal: 6 }]}>·</Text>
                </>
              )}
              {!loading && (
                <Text style={HERO_META}>
                  {pluralise(totalOrders, "order")} · {pluralise(totalCustomers, "customer")}
                </Text>
              )}
            </View>

            {/* Revenue, expenses and profit for the same window. */}
            <View
              className="flex-row"
              style={{
                marginTop: 18,
                paddingTop: 14,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: "rgba(255,255,255,0.22)",
              }}
            >
              <HeroStat label="Revenue" value={loading ? "—" : formatCurrency(totalRevenue)} />
              <HeroStat
                label="Expenses"
                value={
                  loading
                    ? "—"
                    : expensesTotal > 0
                    ? `−${formatCurrency(expensesTotal)}`
                    : formatCurrency(0)
                }
                divider
              />
              <HeroStat
                label="Net profit"
                value={loading ? "—" : formatSigned(netProfit)}
                divider
              />
            </View>
          </View>
        </View>

        {/* Period chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="mt-4"
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
        >
          {PERIODS.map((p) => {
            const isActive = period === p.value;
            const isLocked = !periodAllowed(p.value);
            return (
              <Pressable
                key={p.value}
                onPress={() => handlePeriodTap(p.value)}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 999,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  backgroundColor: isActive ? "#0f172a" : "#ffffff",
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: isActive ? "#0f172a" : HAIRLINE,
                }}
              >
                {isLocked && (
                  <Ionicons name="lock-closed" size={11} color="#94a3b8" />
                )}
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_600SemiBold",
                    fontSize: 13,
                    letterSpacing: -0.1,
                    color: isActive ? "#ffffff" : isLocked ? "#94a3b8" : "#334155",
                  }}
                >
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Traffic and conversion: stays above the tabs so it is always in view. */}
        {!loading && (
          <View className="px-5" style={{ marginTop: 24 }}>
            <SectionTitle>Traffic and conversion</SectionTitle>
            <View style={{ marginTop: 10 }}>
              <ConversionCard
                visits={totalVisits}
                orders={totalOrders}
                revenue={totalRevenue}
              />
            </View>
          </View>
        )}

        {/* Segmented control: Sales / Growth / Customers */}
        <View
          className="mx-5 flex-row"
          style={{
            marginTop: 24,
            padding: 3,
            borderRadius: 12,
            backgroundColor: "#e8edf3",
          }}
        >
          {(
            [
              { id: "sales", label: "Sales" },
              { id: "growth", label: "Growth" },
              { id: "customers", label: "Customers" },
            ] as { id: AnalyticsView; label: string }[]
          ).map((tab) => {
            const isActive = activeView === tab.id;
            const isLocked = !viewAllowed(tab.id);
            return (
              <Pressable
                key={tab.id}
                onPress={() => {
                  haptic();
                  if (isLocked) {
                    setPaywallFeature(VIEW_FEATURE[tab.id]);
                    return;
                  }
                  setActiveView(tab.id);
                }}
                className="flex-1 items-center justify-center"
                style={{
                  paddingVertical: 9,
                  borderRadius: 10,
                  flexDirection: "row",
                  gap: 5,
                  backgroundColor: isActive ? "#ffffff" : "transparent",
                  shadowColor: "#0f172a",
                  shadowOffset: { width: 0, height: 1 },
                  shadowOpacity: isActive ? 0.06 : 0,
                  shadowRadius: 3,
                  elevation: isActive ? 1 : 0,
                }}
              >
                {isLocked && (
                  <Ionicons name="lock-closed" size={11} color="#94a3b8" />
                )}
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_600SemiBold",
                    fontSize: 13,
                    letterSpacing: -0.1,
                    color: isActive ? "#0f172a" : isLocked ? "#94a3b8" : "#64748b",
                  }}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Body */}
        <View className="px-5" style={{ marginTop: 16 }}>
          {loading ? (
            <View
              className="bg-white items-center justify-center"
              style={[CARD_STYLE, { paddingVertical: 48 }]}
            >
              <ActivityIndicator size="small" color="#0957a5" />
              <Text style={[META_TEXT, { marginTop: 10 }]}>Loading your numbers</Text>
            </View>
          ) : (
            <>
              {activeView === "sales" && (
                <SalesView
                  totalOrders={totalOrders}
                  totalCustomers={totalCustomers}
                  avgOrderValue={avgOrderValue}
                  ordersPerCustomer={ordersPerCustomer}
                  bestSellers={bestSellers}
                  periodText={heroPeriod}
                />
              )}
              {activeView === "growth" && <GrowthView data={data} />}
              {activeView === "customers" && (
                <CustomersView
                  totalCustomers={totalCustomers}
                  revenuePerCustomer={revenuePerCustomer}
                  ordersPerCustomer={ordersPerCustomer}
                  topCustomers={topCustomers}
                  periodText={heroPeriod}
                />
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* Sticky download action */}
      <View
        className="px-5 pt-3 bg-white"
        style={{
          paddingBottom: Math.max(insets.bottom, 14),
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: HAIRLINE,
        }}
      >
        <TouchableOpacity
          onPress={() => {
            haptic();
            navigation.navigate("ReportDownload");
          }}
          activeOpacity={0.85}
          className="flex-row items-center justify-center"
          style={{
            backgroundColor: "#2563eb",
            borderRadius: 14,
            paddingVertical: 15,
            gap: 8,
          }}
          accessibilityLabel="Download a report"
        >
          <Ionicons name="download-outline" size={18} color="#ffffff" />
          <Text
            style={{
              fontFamily: "PlusJakartaSans_600SemiBold",
              fontSize: 15,
              color: "#ffffff",
              letterSpacing: -0.2,
            }}
          >
            Download a report
          </Text>
        </TouchableOpacity>
        <Text style={[META_TEXT, { textAlign: "center", marginTop: 8 }]}>
          Branded PDF or Excel for any week or month
        </Text>
      </View>

      <CustomDateRangeModal
        visible={customModalVisible}
        onClose={() => setCustomModalVisible(false)}
        onBack={() => setCustomModalVisible(false)}
        initialFrom={customFrom}
        initialTo={customTo}
        onApply={handleCustomApply}
      />

      <FeaturePaywallSheet
        visible={paywallFeature != null}
        feature={paywallFeature}
        onClose={() => setPaywallFeature(null)}
      />
    </SafeAreaView>
  );
}

// ---- Views -----------------------------------------------------------------

function SalesView({
  totalOrders,
  totalCustomers,
  avgOrderValue,
  ordersPerCustomer,
  bestSellers,
  periodText,
}: {
  totalOrders: number;
  totalCustomers: number;
  avgOrderValue: number;
  ordersPerCustomer: number;
  bestSellers: BestSellingProduct[];
  periodText: string;
}) {
  return (
    <View>
      {/* Revenue, expenses and profit already live in the hero, so this
          grid only carries what the hero does not. */}
      <StatGrid
        items={[
          { label: "Orders", value: totalOrders.toLocaleString() },
          { label: "Customers", value: totalCustomers.toLocaleString() },
          { label: "Average order", value: formatCurrency(avgOrderValue) },
          { label: "Orders per customer", value: ordersPerCustomer.toFixed(1) },
        ]}
      />

      <View className="flex-row items-baseline justify-between" style={{ marginTop: 24, marginBottom: 10 }}>
        <SectionTitle>Top products</SectionTitle>
        <Text style={META_TEXT}>{capitalise(periodText)}</Text>
      </View>

      <View className="bg-white overflow-hidden" style={CARD_STYLE}>
        {bestSellers.length === 0 ? (
          <EmptyState
            icon="cube-outline"
            title="No sales yet in this period"
            body="Once orders start coming in, your best sellers will show up here."
          />
        ) : (
          bestSellers.map((p, i) => (
            <RankedProductRow
              key={p.productId || `${p.productName}-${i}`}
              rank={i + 1}
              product={p}
              first={i === 0}
            />
          ))
        )}
      </View>
    </View>
  );
}

function GrowthView({ data }: { data: StorePerformanceReportData | null }) {
  const trend = data?.growthTrend;

  const items = [
    {
      title: "Today vs yesterday",
      current: trend?.today?.totalRevenue ?? 0,
      previous: trend?.yesterday?.totalRevenue ?? 0,
    },
    {
      title: "This week vs last week",
      current: trend?.currentWeek?.totalRevenue ?? 0,
      previous: trend?.lastWeek?.totalRevenue ?? 0,
    },
    {
      title: "This month vs last month",
      current: trend?.currentMonth?.totalRevenue ?? 0,
      previous: trend?.lastMonth?.totalRevenue ?? 0,
    },
    {
      title: "This year vs last year",
      current: trend?.currentYear?.totalRevenue ?? 0,
      previous: trend?.lastYear?.totalRevenue ?? 0,
    },
  ];

  return (
    <View>
      <View className="flex-row items-baseline justify-between" style={{ marginBottom: 10 }}>
        <SectionTitle>Revenue compared</SectionTitle>
        <Text style={META_TEXT}>Current vs previous</Text>
      </View>
      <View className="bg-white overflow-hidden" style={CARD_STYLE}>
        {items.map((item, i) => (
          <GrowthRow key={item.title} {...item} first={i === 0} />
        ))}
      </View>
    </View>
  );
}

function CustomersView({
  totalCustomers,
  revenuePerCustomer,
  ordersPerCustomer,
  topCustomers,
  periodText,
}: {
  totalCustomers: number;
  revenuePerCustomer: number;
  ordersPerCustomer: number;
  topCustomers: TopCustomer[];
  periodText: string;
}) {
  const shown = topCustomers.slice(0, 5);
  return (
    <View>
      <StatGrid
        columns={3}
        items={[
          { label: "Customers", value: totalCustomers.toLocaleString() },
          { label: "Per customer", value: formatCurrency(revenuePerCustomer) },
          { label: "Orders each", value: ordersPerCustomer.toFixed(1) },
        ]}
      />

      <View className="flex-row items-baseline justify-between" style={{ marginTop: 24, marginBottom: 10 }}>
        <SectionTitle>Top customers</SectionTitle>
        <Text style={META_TEXT}>{capitalise(periodText)}</Text>
      </View>

      <View className="bg-white overflow-hidden" style={CARD_STYLE}>
        {shown.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="No customers yet in this period"
            body="Once shoppers start placing orders, your top spenders will show up here."
          />
        ) : (
          shown.map((c, i) => (
            <RankedCustomerRow key={`${c.name}-${i}`} rank={i + 1} customer={c} first={i === 0} />
          ))
        )}
      </View>
    </View>
  );
}

// ---- Rows ------------------------------------------------------------------

function RankedProductRow({
  rank,
  product,
  first,
}: {
  rank: number;
  product: BestSellingProduct;
  first: boolean;
}) {
  const productRevenue = product.totalQuantitySold * product.unitPrice;
  const meta = [
    `${product.totalQuantitySold} sold`,
    `${formatCurrency(product.unitPrice)} each`,
    product.category || "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View
      className="flex-row items-center"
      style={{
        paddingHorizontal: 18,
        paddingVertical: 14,
        gap: 14,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: HAIRLINE,
      }}
    >
      <Text style={RANK_TEXT}>{rank}</Text>
      <View className="flex-1 min-w-0">
        <Text style={STRONG_TEXT} numberOfLines={1}>
          {product.productName}
        </Text>
        <Text style={[META_TEXT, { marginTop: 3 }]} numberOfLines={1}>
          {meta}
        </Text>
      </View>
      <Text style={STRONG_TEXT}>{formatCurrency(productRevenue)}</Text>
    </View>
  );
}

function RankedCustomerRow({
  rank,
  customer,
  first,
}: {
  rank: number;
  customer: TopCustomer;
  first: boolean;
}) {
  // Primary: name when set, else email, else "N/A". The sub-line never
  // repeats whatever the primary already shows.
  const rawName = (customer.name || "").trim();
  const rawEmail = (customer.email || "").trim();
  const rawPhone = (customer.phoneNumber || "").trim();
  const hasName = rawName.length > 0;
  const hasEmail = rawEmail.length > 0;
  const primary = hasName ? rawName : hasEmail ? rawEmail : "N/A";

  const subParts: string[] = [];
  if (rawPhone) subParts.push(rawPhone);
  if (hasName && hasEmail) subParts.push(rawEmail);
  const subline = subParts.join(" · ");

  const initials = (() => {
    if (!hasName && !hasEmail) return "?";
    if (hasName) {
      const parts = rawName.split(/\s+/).filter(Boolean);
      if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return rawEmail.slice(0, 2).toUpperCase();
  })();
  const tint = getAvatarTint(primary);

  return (
    <View
      className="flex-row items-center"
      style={{
        paddingHorizontal: 18,
        paddingVertical: 13,
        gap: 12,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: HAIRLINE,
      }}
    >
      <Text style={RANK_TEXT}>{rank}</Text>
      <View
        className="items-center justify-center"
        style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: tint.bg }}
      >
        <Text
          style={{
            fontFamily: "PlusJakartaSans_700Bold",
            fontSize: 12,
            color: tint.fg,
            letterSpacing: -0.2,
          }}
        >
          {initials}
        </Text>
      </View>
      <View className="flex-1 min-w-0">
        <Text style={STRONG_TEXT} numberOfLines={1}>
          {primary}
        </Text>
        <Text style={[META_TEXT, { marginTop: 3 }]} numberOfLines={1}>
          {[subline, pluralise(customer.totalOrders, "order")].filter(Boolean).join(" · ")}
        </Text>
      </View>
      <Text style={STRONG_TEXT}>{formatCurrency(customer.totalAmount)}</Text>
    </View>
  );
}

function GrowthRow({
  title,
  current,
  previous,
  first,
}: {
  title: string;
  current: number;
  previous: number;
  first: boolean;
}) {
  const growth = calculateGrowthPct(current, previous);
  const flat = current === previous;
  const up = growth >= 0;
  const max = Math.max(current, previous, 1);

  return (
    <View
      style={{
        paddingHorizontal: 18,
        paddingVertical: 15,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: HAIRLINE,
      }}
    >
      <View className="flex-row items-center justify-between">
        <Text style={STRONG_TEXT}>{title}</Text>
        {flat ? (
          <Text style={META_TEXT}>No change</Text>
        ) : (
          <View className="flex-row items-center">
            <Feather
              name={up ? "arrow-up-right" : "arrow-down-right"}
              size={13}
              color={up ? "#15803d" : "#b91c1c"}
            />
            <Text
              style={{
                fontFamily: "PlusJakartaSans_600SemiBold",
                fontSize: 12,
                color: up ? "#15803d" : "#b91c1c",
                marginLeft: 3,
                fontVariant: ["tabular-nums"],
              }}
            >
              {Math.abs(growth).toFixed(1)}%
            </Text>
          </View>
        )}
      </View>
      <Text style={[META_TEXT, { marginTop: 3 }]}>
        {formatCurrency(current)} now · {formatCurrency(previous)} before
      </Text>

      {/* Two thin bars on one scale: dark is now, grey is before. */}
      <View style={{ marginTop: 10, gap: 4 }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: "#f1f5f9", overflow: "hidden" }}>
          <View
            style={{
              height: "100%",
              borderRadius: 2,
              width: `${(current / max) * 100}%`,
              backgroundColor: "#0f172a",
            }}
          />
        </View>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: "#f1f5f9", overflow: "hidden" }}>
          <View
            style={{
              height: "100%",
              borderRadius: 2,
              width: `${(previous / max) * 100}%`,
              backgroundColor: "#cbd5e1",
            }}
          />
        </View>
      </View>
    </View>
  );
}

// ---- Reusable bits ---------------------------------------------------------

/** Label over value inside the blue hero, with an optional left hairline. */
function HeroStat({
  label,
  value,
  divider,
}: {
  label: string;
  value: string;
  divider?: boolean;
}) {
  return (
    <View
      className="flex-1"
      style={
        divider
          ? {
              paddingLeft: 14,
              marginLeft: 14,
              borderLeftWidth: StyleSheet.hairlineWidth,
              borderLeftColor: "rgba(255,255,255,0.22)",
            }
          : undefined
      }
    >
      <Text style={HERO_META}>{label}</Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{
          fontFamily: "PlusJakartaSans_600SemiBold",
          fontSize: 15,
          letterSpacing: -0.3,
          color: "#ffffff",
          marginTop: 3,
          fontVariant: ["tabular-nums"],
        }}
      >
        {value}
      </Text>
    </View>
  );
}

/** One white card of equal cells, hairline separated, label over value. */
function StatGrid({
  items,
  columns = 2,
}: {
  items: { label: string; value: string }[];
  columns?: 2 | 3;
}) {
  const rows: { label: string; value: string }[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));

  return (
    <View className="bg-white overflow-hidden" style={CARD_STYLE}>
      {rows.map((row, r) => (
        <View
          key={r}
          className="flex-row"
          style={{
            borderTopWidth: r === 0 ? 0 : StyleSheet.hairlineWidth,
            borderTopColor: HAIRLINE,
          }}
        >
          {row.map((cell, c) => (
            <View
              key={cell.label}
              className="flex-1"
              style={{
                paddingHorizontal: 18,
                paddingVertical: 16,
                borderLeftWidth: c === 0 ? 0 : StyleSheet.hairlineWidth,
                borderLeftColor: HAIRLINE,
              }}
            >
              <Text style={META_TEXT} numberOfLines={1}>
                {cell.label}
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  fontFamily: "PlusJakartaSans_700Bold",
                  fontSize: columns === 3 ? 17 : 19,
                  letterSpacing: -0.5,
                  color: "#0f172a",
                  marginTop: 4,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {cell.value}
              </Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * Visits to orders, with the conversion rate as the headline. Built only
 * from real report data, so it never invents a trend.
 */
function ConversionCard({
  visits,
  orders,
  revenue,
}: {
  visits: number;
  orders: number;
  revenue: number;
}) {
  const conversionRate = visits > 0 ? (orders / visits) * 100 : 0;
  const revenuePerVisit = visits > 0 ? Math.round(revenue / visits) : 0;
  // Keep a sliver visible so a non-zero order count never renders as an
  // invisible bar; cap at 100% for the rare orders > visits edge.
  const ordersWidth =
    visits > 0 ? Math.min(Math.max((orders / visits) * 100, 2), 100) : 0;

  return (
    <View className="bg-white" style={[CARD_STYLE, { paddingHorizontal: 18, paddingVertical: 18 }]}>
      {visits === 0 ? (
        <EmptyState
          icon="eye-off-outline"
          title="No store visits tracked yet"
          body="Traffic to your storefront in this period will show up here."
          compact
        />
      ) : (
        <>
          <View className="flex-row items-baseline">
            <Text
              style={{
                fontFamily: "PlusJakartaSans_700Bold",
                fontSize: 30,
                lineHeight: 36,
                letterSpacing: -1.1,
                color: "#0f172a",
                fontVariant: ["tabular-nums"],
              }}
            >
              {conversionRate.toFixed(1)}%
            </Text>
            <Text style={[META_TEXT, { marginLeft: 8 }]}>of visitors bought</Text>
          </View>

          <View style={{ marginTop: 16, gap: 12 }}>
            <FunnelRow label="Visits" value={visits} width={100} color="#cbd5e1" />
            <FunnelRow label="Orders" value={orders} width={ordersWidth} color="#0957a5" />
          </View>

          <View
            className="flex-row"
            style={{
              marginTop: 16,
              paddingTop: 14,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: HAIRLINE,
            }}
          >
            <View className="flex-1">
              <Text style={META_TEXT}>Store visits</Text>
              <Text style={[STAT_TEXT, { marginTop: 3 }]}>{visits.toLocaleString()}</Text>
            </View>
            <View
              className="flex-1"
              style={{
                paddingLeft: 14,
                marginLeft: 14,
                borderLeftWidth: StyleSheet.hairlineWidth,
                borderLeftColor: HAIRLINE,
              }}
            >
              <Text style={META_TEXT}>Revenue per visit</Text>
              <Text style={[STAT_TEXT, { marginTop: 3 }]}>{formatCurrency(revenuePerVisit)}</Text>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

/** One labelled bar in the conversion funnel. */
function FunnelRow({
  label,
  value,
  width,
  color,
}: {
  label: string;
  value: number;
  width: number;
  color: string;
}) {
  return (
    <View>
      <View className="flex-row justify-between" style={{ marginBottom: 6 }}>
        <Text style={BODY_TEXT}>{label}</Text>
        <Text style={STRONG_TEXT}>{value.toLocaleString()}</Text>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: "#f1f5f9", overflow: "hidden" }}>
        <View
          style={{ height: "100%", borderRadius: 3, width: `${width}%`, backgroundColor: color }}
        />
      </View>
    </View>
  );
}

function EmptyState({
  icon,
  title,
  body,
  compact,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  compact?: boolean;
}) {
  return (
    <View className="items-center" style={{ paddingVertical: compact ? 14 : 40, paddingHorizontal: 24 }}>
      <Ionicons name={icon} size={22} color="#94a3b8" />
      <Text style={[BODY_TEXT, { color: "#334155", marginTop: 10 }]}>{title}</Text>
      <Text style={[META_TEXT, { marginTop: 4, textAlign: "center", maxWidth: 260 }]}>{body}</Text>
    </View>
  );
}
