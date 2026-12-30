import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { FEATURE_META, type FeatureKey } from "../lib/features";
import { FeaturePaywallSheet } from "./FeaturePaywallSheet";

/**
 * Full-screen locked state for a module whose feature key the plan does
 * not grant (Customers, Discounts, Wholesale pricing). Same layout as
 * the Coupons screen's locked state so every locked module reads the
 * same way: padlock, one-line headline, the feature description from
 * FEATURE_META, and a button that opens the paywall sheet.
 */
export function FeatureLockedView({
  feature,
  headline,
}: {
  feature: FeatureKey;
  /** e.g. "Your customer list is a plan feature". */
  headline: string;
}) {
  const [paywallOpen, setPaywallOpen] = useState(false);
  const meta = FEATURE_META[feature];

  return (
    <View className="flex-1 items-center justify-center px-8">
      <View className="w-14 h-14 rounded-2xl bg-blue-50 items-center justify-center mb-4">
        <Ionicons name="lock-closed" size={22} color="#2563eb" />
      </View>
      <Text
        className="text-gray-900 text-[16px] text-center"
        style={{ fontFamily: "PlusJakartaSans_700Bold" }}
      >
        {headline}
      </Text>
      <Text className="text-gray-500 text-[13px] mt-1.5 text-center leading-[19px]">
        {meta.description}
      </Text>
      <Pressable
        onPress={() => setPaywallOpen(true)}
        className="h-10 mt-5 px-5 rounded-full bg-blue-600 items-center justify-center"
      >
        <Text className="text-white font-bold text-[13px]">See upgrade options</Text>
      </Pressable>

      <FeaturePaywallSheet
        visible={paywallOpen}
        feature={feature}
        onClose={() => setPaywallOpen(false)}
      />
    </View>
  );
}
