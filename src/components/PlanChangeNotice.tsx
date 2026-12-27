import { useEffect, useMemo, useState } from "react";
import { View, Text, Pressable, ScrollView } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { BottomSheet } from "./BottomSheet";
import { useFeatures, useInvalidateFeatures } from "../hooks/useFeatures";
import {
  FALLBACK_TEMPLATE_ID,
  FEATURE_META,
  TEMPLATE_FEATURE_KEY_BY_ID,
} from "../lib/features";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const storageKey = (noticeKey: string) => `orderly:plan-change-notice:${noticeKey}`;

/** "Galactic storefront template" → "Galactic". */
const templateName = (featureKey: string) =>
  (FEATURE_META[featureKey as keyof typeof FEATURE_META]?.label ?? featureKey).replace(
    / storefront template$/i,
    "",
  );

/**
 * Shown once, right after a vendor moves from the free trial onto a paid
 * plan that includes less than the trial did. The trial grants every
 * feature and every template, so the first paid plan can drop the
 * storefront back to Carte and lock premium modules. Without an
 * explanation that reads as a bug. This says plainly what changed, why,
 * that nothing was deleted, and how to get it back. The list comes from
 * the live features set, so it never claims a loss the plan does not
 * cause. Dismissal is remembered per subscription.
 */
export default function PlanChangeNotice({
  active,
  subscribedAt,
  noticeKey,
  planName,
  templateId,
  onSeePlans,
}: {
  /** True only when the newest paid subscription directly follows a trial. */
  active: boolean;
  subscribedAt: string | null;
  noticeKey: string;
  planName: string;
  templateId: string | null | undefined;
  onSeePlans: () => void;
}) {
  const { has, isUnlimited, isTrial, isReady, isLoading } = useFeatures();
  const invalidateFeatures = useInvalidateFeatures();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (!active) return;
    const ageMs = subscribedAt
      ? Date.now() - new Date(subscribedAt).getTime()
      : Number.POSITIVE_INFINITY;
    if (!(ageMs < WEEK_MS)) return;
    // Compare against the new plan, not a cached trial answer.
    invalidateFeatures();
    let cancelled = false;
    AsyncStorage.getItem(storageKey(noticeKey))
      .then((v) => {
        if (!cancelled) setDismissed(v === "1");
      })
      .catch(() => {
        if (!cancelled) setDismissed(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, noticeKey, subscribedAt]);

  const ready = isReady && !isLoading;

  const lostFeatures = useMemo(() => {
    if (!ready || isUnlimited || isTrial) return [];
    return Object.entries(FEATURE_META)
      .filter(([key]) => !key.startsWith("template.") && !has(key))
      .map(([, meta]) => meta.label);
  }, [ready, isUnlimited, isTrial, has]);

  const templateChange = useMemo(() => {
    if (!ready || isUnlimited || isTrial) return null;
    if (!templateId || templateId === FALLBACK_TEMPLATE_ID) return null;
    const key = TEMPLATE_FEATURE_KEY_BY_ID[templateId];
    if (!key || has(key)) return null;
    return templateName(key);
  }, [ready, isUnlimited, isTrial, has, templateId]);

  const visible =
    active && !dismissed && ready && (lostFeatures.length > 0 || !!templateChange);

  const close = () => {
    setDismissed(true);
    AsyncStorage.setItem(storageKey(noticeKey), "1").catch(() => {});
  };

  const shown = lostFeatures.slice(0, 6);
  const more = lostFeatures.length - shown.length;

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title="A few things look different"
      subtitle={`Welcome to ${planName}`}
      height="78%"
    >
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 20 }}
        showsVerticalScrollIndicator={false}
      >
        <Text
          className="text-[14px] text-gray-600"
          style={{ fontFamily: "PlusJakartaSans_400Regular", lineHeight: 22 }}
        >
          Your free trial included every Orderly feature so you could try them
          all. {planName} includes a different set, so the items below are now
          paused. Nothing has been deleted: your settings, designs and content
          are kept and come straight back if you move to a plan that includes
          them.
        </Text>

        {templateChange && (
          <View className="mt-5 flex-row items-start gap-3 rounded-2xl border border-amber-100 bg-amber-50 p-4">
            <View className="mt-0.5 h-9 w-9 items-center justify-center rounded-xl bg-white">
              <Ionicons name="color-palette-outline" size={17} color="#b45309" />
            </View>
            <View className="flex-1">
              <Text
                className="text-[14px] text-gray-900"
                style={{ fontFamily: "PlusJakartaSans_700Bold" }}
              >
                Your storefront now uses the Carte template
              </Text>
              <Text
                className="mt-1 text-[12.5px] text-gray-600"
                style={{ fontFamily: "PlusJakartaSans_400Regular", lineHeight: 19 }}
              >
                You had {templateChange} applied. It is not part of {planName},
                so your public store shows Carte for now. Your choice is
                remembered and {templateChange} returns the moment your plan
                includes it.
              </Text>
            </View>
          </View>
        )}

        {shown.length > 0 && (
          <View className="mt-3 rounded-2xl border border-gray-100 bg-gray-50 p-4">
            <View className="flex-row items-center gap-3">
              <View className="h-9 w-9 items-center justify-center rounded-xl bg-white">
                <Ionicons name="lock-closed-outline" size={16} color="#4b5563" />
              </View>
              <Text
                className="text-[14px] text-gray-900"
                style={{ fontFamily: "PlusJakartaSans_700Bold" }}
              >
                Paused on {planName}
              </Text>
            </View>
            <View className="mt-3 gap-1.5">
              {shown.map((label) => (
                <View key={label} className="flex-row items-center gap-2">
                  <View className="h-1 w-1 rounded-full bg-gray-400" />
                  <Text
                    className="flex-1 text-[13px] text-gray-700"
                    style={{ fontFamily: "PlusJakartaSans_500Medium" }}
                    numberOfLines={1}
                  >
                    {label}
                  </Text>
                </View>
              ))}
              {more > 0 && (
                <Text
                  className="mt-1 text-[12px] text-gray-500"
                  style={{ fontFamily: "PlusJakartaSans_400Regular" }}
                >
                  and {more} more
                </Text>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      <View className="border-t border-gray-100 px-5 pt-3 pb-6 gap-2.5">
        <Pressable
          onPress={() => {
            close();
            onSeePlans();
          }}
          className="h-12 flex-row items-center justify-center gap-2 rounded-full bg-gray-900 active:bg-gray-800"
        >
          <Text
            className="text-[15px] text-white"
            style={{ fontFamily: "PlusJakartaSans_700Bold" }}
          >
            See plans with more
          </Text>
          <Ionicons name="arrow-forward" size={15} color="white" />
        </Pressable>
        <Pressable
          onPress={close}
          className="h-12 items-center justify-center rounded-full border border-gray-200 bg-white active:bg-gray-50"
        >
          <Text
            className="text-[15px] text-gray-800"
            style={{ fontFamily: "PlusJakartaSans_600SemiBold" }}
          >
            Got it, continue
          </Text>
        </Pressable>
      </View>
    </BottomSheet>
  );
}
