import {
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Platform,
  Linking,
} from "react-native";
import { useState, useEffect, useMemo } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import { ApiSubscriptionPlan } from "../api/vendor/vendor.types";
import { usePlans } from "../hooks/usePlans";
import SubscriptionLegalDisclosure from "./SubscriptionLegalDisclosure";

import {
  type BillingCycle,
  CYCLE_MONTHS,
  cyclePriceSuffix,
  priceForCycle,
  savingsForCycle,
} from "../lib/billingCycles";
import { anyPlanHasAppleProductFor } from "../lib/appleIapConfig";

type Props = {
  selectedPlan: { name: string; price: number };
  billingCycle: BillingCycle;
  setBillingCycle: (cycle: BillingCycle) => void;
  onContinue: (plan: ApiSubscriptionPlan, cycle: BillingCycle) => void;
  onClose: () => void;
  /** Whether the vendor's current plan is still in force. When false
   *  (lapsed / no subscription) every plan is selectable — there's no
   *  active period left to protect. Defaults to true to keep existing
   *  entry points safe. */
  currentPlanActive?: boolean;
};

const haptic = () => {
  if (Platform.OS === "ios") {
    Haptics.selectionAsync().catch(() => {});
  }
};

type IoniconName = keyof typeof Ionicons.glyphMap;

function planTone(plan: ApiSubscriptionPlan): {
  iconBg: string;
  iconColor: string;
  icon: IoniconName;
} {
  const name = plan.name.toLowerCase();
  if (plan.isPopular || name.includes("pro") || name.includes("premium")) {
    return { iconBg: "bg-blue-50", iconColor: "#2563eb", icon: "rocket" };
  }
  if (name.includes("enterprise")) {
    return { iconBg: "bg-violet-50", iconColor: "#7c3aed", icon: "diamond" };
  }
  if (name.includes("starter") || name.includes("basic") || name.includes("free")) {
    return { iconBg: "bg-emerald-50", iconColor: "#059669", icon: "leaf" };
  }
  return { iconBg: "bg-blue-50", iconColor: "#2563eb", icon: "shield-checkmark" };
}

export default function RenewSubscriptionStep({
  selectedPlan: initialPlan,
  billingCycle,
  setBillingCycle,
  onContinue,
  onClose,
  currentPlanActive = true,
}: Props) {
  // Plans now come from the TanStack-Query cache (pre-warmed by
  // AuthContext at login). When the cache is hot — which it almost
  // always is on this screen — `plans` arrives synchronously and
  // `isLoading` is false on first render: no spinner, no gap.
  // First-launch / cache-cold cases still see the loading state.
  const { data: plansData, isLoading } = usePlans();
  // The free plan is the floor trials fall onto, never something a
  // vendor buys, so it never appears in the picker. A plan with a
  // button link is sold over a conversation (WhatsApp); Android shows
  // it with a contact button, iOS hides it because Apple does not allow
  // linking out of the app to buy.
  const plans = useMemo(
    () =>
      // Plans without a fixed price stay in on Android (their card
      // shows the label and the CTA opens the contact link), sorted
      // after every priced plan. iOS hides every contact-sold plan.
      (plansData ?? [])
        .filter(
          (p) =>
            !p.isFreeFallback &&
            (p.price > 0 || !!p.customPriceLabel) &&
            !(Platform.OS === "ios" && (p.buttonLink || p.customPriceLabel))
        )
        .sort(
          (a, b) => Number(!!a.customPriceLabel) - Number(!!b.customPriceLabel)
        ),
    [plansData]
  );
  const loading = isLoading;
  const [selectedApiPlan, setSelectedApiPlan] =
    useState<ApiSubscriptionPlan | null>(null);

  // Lock the selected plan to whatever matches the initial plan
  // name the parent passed in, or default to the first plan. Re-runs
  // when the plans array first arrives from cache.
  useEffect(() => {
    if (!plans.length) return;
    setSelectedApiPlan((prev) => {
      if (prev) return prev;
      return plans.find((p) => p.name === initialPlan.name) ?? plans[0];
    });
  }, [plans, initialPlan.name]);

  const calculatedPrices = useMemo(() => {
    return plans.reduce((acc, plan) => {
      acc[plan.id] = { price: priceForCycle(plan.price, billingCycle) };
      return acc;
    }, {} as Record<string, { price: number }>);
  }, [plans, billingCycle]);

  // Which cycles to offer. Monthly is no longer sold (Dec 2026); the
  // shortest cycle is a quarter and Half-yearly sits between it and
  // the year. On iOS a cycle only appears once at least one plan has
  // an Apple product for it, because Apple is the only way to pay
  // there and a tab with nothing purchasable would dead-end.
  const cycleTabs = useMemo(() => {
    const tabs: { key: BillingCycle; label: string; badge: string | null }[] = [
      { key: "Quarterly", label: "Quarterly", badge: null },
      { key: "HalfYearly", label: "6 months", badge: null },
      { key: "Yearly", label: "Yearly", badge: "Save 10%" },
    ];
    if (Platform.OS !== "ios") return tabs;
    return tabs.filter(
      (t) => t.key === "Quarterly" || anyPlanHasAppleProductFor(plans, t.key),
    );
  }, [plans]);

  // If the selected cycle disappears (iOS without a product for it),
  // fall back to the first offered tab.
  useEffect(() => {
    if (!cycleTabs.some((t) => t.key === billingCycle)) {
      setBillingCycle(cycleTabs[0]?.key ?? "Quarterly");
    }
  }, [cycleTabs, billingCycle, setBillingCycle]);

  // Resolve the vendor's current plan from the loaded list using the
  // name passed in via `initialPlan`. Used to mark cheaper plans as
  // downgrades so they can't be selected mid-cycle — the existing
  // subscription would otherwise need a refund / proration we don't
  // currently calculate.
  const currentPlan = useMemo(
    () => plans.find((p) => p.name === initialPlan.name) ?? null,
    [plans, initialPlan.name]
  );

  const isDowngrade = (plan: ApiSubscriptionPlan): boolean => {
    // No gate when the current sub has lapsed — at that point the
    // vendor is effectively unsubscribed, so every plan is fair game.
    if (!currentPlanActive) return false;
    if (!currentPlan) return false;
    if (plan.id === currentPlan.id) return false;
    // No amount to compare on a custom-price plan, either side.
    if (plan.customPriceLabel || currentPlan.customPriceLabel) return false;
    return plan.price < currentPlan.price;
  };

  const handlePickPlan = (plan: ApiSubscriptionPlan) => {
    if (isDowngrade(plan)) {
      // Silently no-op — visual treatment communicates the lock; we
      // skip a toast here to keep the picker quiet during browsing.
      return;
    }
    if (currentPlanActive && currentPlan && plan.id === currentPlan.id) {
      // Same plan they're currently on — no point selecting. Once
      // the sub lapses this guard relaxes so they can renew.
      return;
    }
    haptic();
    setSelectedApiPlan(plan);
  };

  const contactLink = selectedApiPlan?.buttonLink?.trim() || null;

  const handleContinue = () => {
    if (!selectedApiPlan) return;
    if (Platform.OS === "ios") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    if (contactLink) {
      Linking.openURL(contactLink).catch(() => {});
      return;
    }
    onContinue(selectedApiPlan, billingCycle);
  };

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center px-5">
        <ActivityIndicator size="large" color="#2563eb" />
        <Text className="mt-3 text-[13px] text-gray-500">Loading plans…</Text>
      </View>
    );
  }

  const continuePrice = selectedApiPlan
    ? calculatedPrices[selectedApiPlan.id]?.price ?? selectedApiPlan.price
    : 0;

  return (
    <View className="flex-1">
      {/* Header */}
      <View className="bg-white px-5 pt-4 pb-3 border-b border-gray-100">
        <View className="flex-row items-start justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-[10.5px] font-extrabold uppercase tracking-[1.2px] text-blue-600">
              Step 1 of 2
            </Text>
            <Text className="text-[20px] font-extrabold text-gray-900 tracking-tight mt-0.5">
              Choose your plan
            </Text>
            <Text className="text-[12.5px] text-gray-500 mt-0.5">
              Pick what fits — switch anytime later.
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            className="w-9 h-9 rounded-full bg-gray-100 items-center justify-center active:bg-gray-200"
            hitSlop={6}
          >
            <Ionicons name="close" size={18} color="#374151" />
          </Pressable>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 20, paddingBottom: 24 }}
      >
        {/* Billing cycle pills */}
        <View className="flex-row bg-gray-100 rounded-2xl p-1 mb-5">
          {cycleTabs.map((tab) => {
            const isActive = billingCycle === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => {
                  haptic();
                  setBillingCycle(tab.key);
                }}
                className={`flex-1 h-12 rounded-xl items-center justify-center ${
                  isActive ? "bg-white" : ""
                }`}
                style={
                  isActive
                    ? {
                        shadowColor: "#0f172a",
                        shadowOffset: { width: 0, height: 1 },
                        shadowOpacity: 0.06,
                        shadowRadius: 3,
                        elevation: 1,
                      }
                    : undefined
                }
              >
                <Text
                  numberOfLines={1}
                  className={`text-[13px] font-bold ${
                    isActive ? "text-gray-900" : "text-gray-500"
                  }`}
                >
                  {tab.label}
                </Text>
                {/* Saving sits under the label so three pills fit a
                    narrow phone without the text wrapping. */}
                <Text
                  numberOfLines={1}
                  className={`mt-0.5 text-[10px] tracking-wide ${
                    tab.badge
                      ? `font-extrabold ${isActive ? "text-emerald-700" : "text-emerald-600/80"}`
                      : "font-semibold text-gray-400"
                  }`}
                >
                  {tab.badge ?? "Full price"}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Plan cards */}
        {plans.map((plan) => {
          const isSelected = selectedApiPlan?.id === plan.id;
          const priceInfo = calculatedPrices[plan.id] || { price: plan.price };
          const tone = planTone(plan);
          // Only mark a plan as "current" while the subscription is
          // still in force. Once it lapses, the vendor needs to be
          // able to re-pick the same plan to renew it, so the row
          // should render normally.
          const isCurrent = currentPlanActive && currentPlan?.id === plan.id;
          const downgrade = isDowngrade(plan);
          // Downgrades render disabled — vendor has to wait until the
          // current plan ends to pick a cheaper one. Same plan reads as
          // "Current" with no selection affordance. Both states stop
          // the press handler in handlePickPlan above.
          const disabled = downgrade || isCurrent;

          return (
            <Pressable
              key={plan.id}
              onPress={() => handlePickPlan(plan)}
              className={`relative rounded-3xl p-5 mb-7 border-2 ${
                isSelected && !disabled
                  ? "border-blue-600 bg-blue-50/40"
                  : "border-gray-100 bg-white"
              } ${disabled ? "opacity-60" : ""}`}
              style={{
                shadowColor: "#0f172a",
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: isSelected && !disabled ? 0.08 : 0.03,
                shadowRadius: 12,
                elevation: isSelected && !disabled ? 3 : 1,
              }}
            >
              {plan.isPopular && !disabled && (
                <View className="absolute -top-2.5 left-5 bg-gray-900 px-2.5 py-1 rounded-full flex-row items-center gap-1">
                  <Ionicons name="star" size={10} color="#fbbf24" />
                  <Text className="text-[9px] font-extrabold text-white tracking-wide uppercase">
                    Most popular
                  </Text>
                </View>
              )}
              {isCurrent && (
                <View className="absolute -top-2.5 left-5 bg-emerald-600 px-2.5 py-1 rounded-full flex-row items-center gap-1">
                  <Ionicons name="checkmark-circle" size={11} color="white" />
                  <Text className="text-[9px] font-extrabold text-white tracking-wide uppercase">
                    Current plan
                  </Text>
                </View>
              )}
              {downgrade && (
                <View className="absolute -top-2.5 left-5 bg-gray-200 px-2.5 py-1 rounded-full flex-row items-center gap-1">
                  <Ionicons name="lock-closed" size={10} color="#475569" />
                  <Text className="text-[9px] font-extrabold text-gray-700 tracking-wide uppercase">
                    Available at renewal
                  </Text>
                </View>
              )}

              <View className="flex-row items-start justify-between gap-3">
                <View className="flex-row items-start gap-3 flex-1 min-w-0">
                  {/* Icon disk + selection badge anchored to it. Keeping
                      the indicator on the left side frees the price column
                      on the right from any overlap regardless of price
                      length. */}
                  <View className="relative">
                    <View
                      className={`w-11 h-11 rounded-xl items-center justify-center ${tone.iconBg}`}
                    >
                      <Ionicons
                        name={tone.icon}
                        size={20}
                        color={tone.iconColor}
                      />
                    </View>
                    {isSelected && (
                      <View
                        className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-blue-600 items-center justify-center border-2 border-white"
                        style={{
                          shadowColor: "#2563eb",
                          shadowOffset: { width: 0, height: 2 },
                          shadowOpacity: 0.3,
                          shadowRadius: 4,
                          elevation: 3,
                        }}
                      >
                        <Ionicons name="checkmark" size={11} color="white" />
                      </View>
                    )}
                  </View>
                  <View className="flex-1 min-w-0">
                    <Text className="text-[16px] font-extrabold text-gray-900 mb-0.5">
                      {plan.name}
                    </Text>
                    {downgrade ? (
                      <Text className="text-[12px] text-gray-600 leading-[18px]">
                        You can switch to this plan once your current plan ends.
                      </Text>
                    ) : plan.description ? (
                      <Text className="text-[12px] text-gray-500 leading-[18px]">
                        {plan.description}
                      </Text>
                    ) : null}
                    {plan.buttonLink && !disabled ? (
                      <Text className="text-[11px] font-semibold text-blue-700 leading-[16px] mt-1">
                        We set this one up with you. Select it to get in touch.
                      </Text>
                    ) : null}
                  </View>
                </View>
                <View className="items-end">
                  {plan.customPriceLabel ? (
                    <>
                      <Text className="text-[20px] font-extrabold text-gray-900 tracking-tight">
                        {plan.customPriceLabel}
                      </Text>
                      <Text className="text-[10.5px] text-gray-500 mt-0.5">
                        priced per business
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text className="text-[20px] font-extrabold text-gray-900 tracking-tight">
                        ₦{priceInfo.price.toLocaleString()}
                      </Text>
                      <Text className="text-[10.5px] text-gray-500 mt-0.5">
                        {cyclePriceSuffix(billingCycle)}
                      </Text>
                    </>
                  )}
                  {/* Like-for-like monthly figure on the longer cycles, so
                      the vendor can compare cycles without doing the
                      division. */}
                  {billingCycle !== "Monthly" && plan.price > 0 && (
                    <Text className="text-[11px] font-semibold text-gray-600 mt-1">
                      ₦{Math.round(
                        priceInfo.price / CYCLE_MONTHS[billingCycle],
                      ).toLocaleString()}
                      <Text className="font-medium text-gray-400"> / month</Text>
                    </Text>
                  )}
                  {/* Savings reinforcement — vendors think in money, not
                      percentages, so show the naira saved against paying
                      the monthly price for the same months. */}
                  {savingsForCycle(plan.price, billingCycle) > 0 && (
                    <View className="mt-1.5 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-100">
                      <Text className="text-[10px] font-extrabold text-emerald-700 tracking-wide">
                        Save ₦{savingsForCycle(plan.price, billingCycle).toLocaleString()}
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              {plan.features && plan.features.length > 0 && (
                <View className="border-t border-gray-100 mt-4 pt-3">
                  {plan.features.map((feature, i) => (
                    <View
                      key={`${plan.id}-feature-${i}`}
                      className="flex-row items-start gap-2 py-1"
                    >
                      <View className="w-4 h-4 rounded-full bg-emerald-100 items-center justify-center mt-0.5">
                        <Ionicons
                          name="checkmark"
                          size={10}
                          color="#059669"
                        />
                      </View>
                      <Text
                        className="text-[12.5px] text-gray-700 leading-[18px] flex-1"
                        numberOfLines={2}
                      >
                        {feature}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </Pressable>
          );
        })}

        <View className="flex-row items-start gap-2 mt-2 px-2">
          <Ionicons name="lock-closed-outline" size={14} color="#94a3b8" />
          <Text className="text-[11.5px] text-gray-500 flex-1 leading-[18px]">
            Cancel or switch anytime. We won't surprise-bill you.
          </Text>
        </View>
      </ScrollView>

      {/* Sticky footer */}
      <View
        className="px-5 pt-3 pb-7 border-t border-gray-100 bg-white"
        style={{
          shadowColor: "#0f172a",
          shadowOffset: { width: 0, height: -3 },
          shadowOpacity: 0.04,
          shadowRadius: 8,
          elevation: 6,
        }}
      >
        {/* Apple 3.1.2(c) subscription disclosure — required to render
            alongside the CTA that commits the user to an auto-renewing
            purchase. Kept here in the sticky footer so it appears on
            every variant of this screen regardless of plan selection. */}
        <SubscriptionLegalDisclosure />
        <Pressable
          onPress={handleContinue}
          disabled={
            !selectedApiPlan ||
            // Defensive: if the user lands here with their current
            // plan or a downgrade somehow pre-selected (e.g. on a
            // first render before the plans list resolves), keep the
            // CTA disabled until they pick a real upgrade. Same-plan
            // gate only applies while the current sub is still in
            // force — lapsed subs can re-select the same plan.
            (currentPlanActive &&
              currentPlan != null &&
              selectedApiPlan.id === currentPlan.id) ||
            isDowngrade(selectedApiPlan)
          }
          className={`h-12 rounded-2xl items-center justify-center flex-row gap-2 ${
            !selectedApiPlan ||
            (currentPlanActive &&
              currentPlan != null &&
              selectedApiPlan.id === currentPlan.id) ||
            isDowngrade(selectedApiPlan)
              ? "bg-gray-200"
              : "bg-blue-600"
          }`}
          style={{
            shadowColor: "#2563eb",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: !selectedApiPlan ? 0 : 0.25,
            shadowRadius: 8,
            elevation: 4,
          }}
        >
          <Text
            className={`font-bold text-[15px] ${
              !selectedApiPlan ? "text-gray-400" : "text-white"
            }`}
          >
            {!selectedApiPlan
              ? "Select a plan"
              : contactLink
              ? selectedApiPlan.buttonText || "Contact us"
              : `Continue · ₦${continuePrice.toLocaleString()}`}
          </Text>
          {selectedApiPlan && (
            <Ionicons
              name={contactLink ? "open-outline" : "arrow-forward"}
              size={16}
              color="white"
            />
          )}
        </Pressable>
      </View>
    </View>
  );
}
