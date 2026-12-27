import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { useVendor } from "../../context/VendorContext";
import { RootStackParamList } from "../navigation/types";

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Mode = "free" | "parked";

const IS_IOS = Platform.OS === "ios";

const haptic = () => {
  if (IS_IOS) Haptics.selectionAsync().catch(() => {});
};

// Once per app launch per store + situation. A fresh launch shows it
// again while the condition holds, which is the point: the vendor
// should always know why their store looks the way it does.
const shownThisLaunch = new Set<string>();

/**
 * Plan status modal on Home. Two situations, one surface:
 *
 *   free    The trial ended and the store now sits on the Free plan.
 *           Spells out what changed (theme back to Carte, Orderly logo
 *           in place of theirs, advanced sections hidden, a monthly
 *           order cap) so nobody wonders where the trial features went.
 *
 *   parked  Nobody from the store opened Orderly for two months, so the
 *           storefront was moved to draft. One tap turns it back on.
 *
 * iOS copy stays neutral (no purchase nudges, guideline 3.1.3); Android
 * gets the "See plans" route into the in-app Paystack flow.
 */
export function PlanStatusModal() {
  const navigation = useNavigation<Nav>();
  const { storeData, updateVendorSettings } = useVendor();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  const sub = storeData?.storeSubscription;
  const storeId = storeData?.storeId;
  const parked = !!sub?.unpublishedForInactivityAtUtc && storeData?.isPublished === false;
  const free = !!sub?.isFree && !!sub?.demotedToFreeAtUtc;
  const mode: Mode | null = parked ? "parked" : free ? "free" : null;

  useEffect(() => {
    if (!mode || !storeId) return;
    const key = `${storeId}:${mode}`;
    if (shownThisLaunch.has(key)) return;
    shownThisLaunch.add(key);
    // Let Home's first paint settle before the modal comes in.
    const t = setTimeout(() => setVisible(true), 700);
    return () => clearTimeout(t);
  }, [mode, storeId]);

  if (!mode) return null;

  const dismiss = () => {
    if (busy) return;
    haptic();
    setVisible(false);
  };

  const seePlans = () => {
    haptic();
    setVisible(false);
    setTimeout(() => {
      if (IS_IOS) {
        navigation.navigate("SubscriptionBilling" as any, {});
        return;
      }
      navigation.navigate("SubscriptionFlow", { currentPlanActive: false } as any);
    }, 280);
  };

  const republish = async () => {
    haptic();
    setBusy(true);
    try {
      await updateVendorSettings({ isPublished: true } as any);
      setVisible(false);
    } catch {
      // updateVendorSettings already logs; keep the modal so they can retry.
    } finally {
      setBusy(false);
    }
  };

  const planName = sub?.planName ?? "Free";
  const limit = sub?.monthlyOrderLimit ?? null;
  const used = sub?.ordersThisMonth ?? 0;
  const capPct = limit && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

  const heroBg = mode === "parked" ? "#0f172a" : "#194eb8";

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      statusBarTranslucent
      onRequestClose={dismiss}
    >
      <View className="flex-1 bg-black/60 justify-center px-5">
        <View
          className="bg-white rounded-3xl overflow-hidden"
          style={{
            shadowColor: "#0f172a",
            shadowOffset: { width: 0, height: 12 },
            shadowOpacity: 0.25,
            shadowRadius: 24,
            elevation: 12,
          }}
        >
          {/* Hero */}
          <View className="px-6 pt-7 pb-6" style={{ backgroundColor: heroBg }}>
            <View
              style={{
                position: "absolute",
                top: -50,
                right: -40,
                width: 180,
                height: 180,
                borderRadius: 90,
                backgroundColor: "rgba(255,255,255,0.10)",
              }}
            />
            <View
              style={{
                position: "absolute",
                bottom: -60,
                left: -30,
                width: 160,
                height: 160,
                borderRadius: 80,
                backgroundColor: "rgba(255,255,255,0.06)",
              }}
            />
            <Pressable
              onPress={dismiss}
              hitSlop={8}
              className="absolute right-4 top-4 w-9 h-9 rounded-full bg-white/15 items-center justify-center"
            >
              <Ionicons name="close" size={18} color="rgba(255,255,255,0.9)" />
            </Pressable>

            <View className="flex-row items-center gap-2 mb-3">
              <View className="w-9 h-9 rounded-2xl bg-white/15 items-center justify-center border border-white/20">
                <Ionicons
                  name={mode === "parked" ? "moon" : "sparkles"}
                  size={17}
                  color="#fde68a"
                />
              </View>
              <Text className="text-[10.5px] font-extrabold uppercase tracking-[1.6px] text-white/75">
                {mode === "parked" ? "Store paused" : `You're on the ${planName} plan`}
              </Text>
            </View>

            <Text
              className="text-white text-[23px] tracking-tight"
              style={{ fontFamily: "PlusJakartaSans_700Bold", lineHeight: 29 }}
            >
              {mode === "parked"
                ? "Your storefront is in draft."
                : "Your trial has ended. Here's what changed."}
            </Text>
            <Text className="text-white/85 text-[13.5px] mt-2 leading-[19px]">
              {mode === "parked"
                ? "Nobody from your store opened Orderly for two months, so we moved your storefront to draft. Customers can't see it until you turn it back on. Nothing has been deleted."
                : IS_IOS
                ? "Your store is still live and everything you built is safe. Premium features from the trial are paused on this plan, and the theme you picked returns automatically with a plan that includes it."
                : "Your store is still live and everything you built is safe. Premium features from the trial are paused until you choose a plan, and the theme you picked comes back the moment your plan includes it."}
            </Text>
          </View>

          {/* Body */}
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={{ maxHeight: 300 }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 4 }}
          >
            {mode === "free" ? (
              <>
                <Row
                  icon="color-palette-outline"
                  title="Theme"
                  body="Premium themes are paused; your storefront uses Carte for now. Your pick is remembered and restored with a plan that includes it."
                />
                <Row
                  icon="image-outline"
                  title="Logo"
                  body="The Orderly logo shows on your storefront in place of your own until your plan includes custom branding."
                />
                <Row
                  icon="bag-handle-outline"
                  title="Orders"
                  body={
                    limit && limit > 0
                      ? `Up to ${limit} orders a month on this plan. You've used ${used} so far.`
                      : "Order taking continues as normal."
                  }
                  meter={limit && limit > 0 ? capPct : undefined}
                />
              </>
            ) : (
              <>
                <Row
                  icon="power-outline"
                  title="Turn it back on any time"
                  body="Switching your store on makes it live again instantly, with all your products and settings intact."
                />
                {free && (
                  <Row
                    icon="sparkles-outline"
                    title={`You're on the ${planName} plan`}
                    body="Premium features from your trial are paused on this plan."
                  />
                )}
              </>
            )}
          </ScrollView>

          {/* CTAs */}
          <View className="px-5 pt-4 pb-5 bg-white">
            {mode === "parked" ? (
              <>
                <Pressable
                  onPress={republish}
                  disabled={busy}
                  className="h-12 rounded-2xl bg-blue-600 items-center justify-center flex-row gap-2 active:bg-blue-700"
                  style={{
                    opacity: busy ? 0.7 : 1,
                    shadowColor: "#2563eb",
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.25,
                    shadowRadius: 10,
                    elevation: 4,
                  }}
                >
                  {busy ? (
                    <ActivityIndicator color="white" />
                  ) : (
                    <Ionicons name="power" size={15} color="white" />
                  )}
                  <Text className="text-white font-bold text-[15px]">
                    Turn my store back on
                  </Text>
                </Pressable>
                <Pressable
                  onPress={dismiss}
                  disabled={busy}
                  className="h-11 items-center justify-center mt-1"
                >
                  <Text className="text-[13.5px] font-semibold text-gray-600">
                    Keep it in draft for now
                  </Text>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  onPress={IS_IOS ? dismiss : seePlans}
                  className="h-12 rounded-2xl bg-blue-600 items-center justify-center flex-row gap-2 active:bg-blue-700"
                  style={{
                    shadowColor: "#2563eb",
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.25,
                    shadowRadius: 10,
                    elevation: 4,
                  }}
                >
                  {!IS_IOS && <Ionicons name="rocket" size={15} color="white" />}
                  <Text className="text-white font-bold text-[15px]">
                    {IS_IOS ? "Got it" : "See plans"}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={IS_IOS ? seePlans : dismiss}
                  className="h-11 items-center justify-center mt-1"
                >
                  <Text className="text-[13.5px] font-semibold text-gray-600">
                    {IS_IOS ? "View subscription" : `Continue on ${planName}`}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function Row({
  icon,
  title,
  body,
  meter,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  body: string;
  meter?: number;
}) {
  const barColor =
    meter != null && meter >= 100 ? "#f43f5e" : meter != null && meter >= 75 ? "#f59e0b" : "#2563eb";
  return (
    <View className="flex-row items-start rounded-2xl border border-gray-100 bg-gray-50 px-3.5 py-3 mb-2.5">
      <View className="w-9 h-9 rounded-xl bg-white border border-gray-100 items-center justify-center mr-3 mt-0.5">
        <Ionicons name={icon} size={16} color="#2563eb" />
      </View>
      <View className="flex-1">
        <Text className="text-[13.5px] font-extrabold text-gray-900 tracking-tight">
          {title}
        </Text>
        <Text className="text-[12.5px] text-gray-600 mt-0.5 leading-[17px]">{body}</Text>
        {meter != null && (
          <View className="mt-2 h-1.5 rounded-full bg-gray-200 overflow-hidden">
            <View
              style={{ width: `${meter}%`, height: "100%", borderRadius: 999, backgroundColor: barColor }}
            />
          </View>
        )}
        {meter != null && meter >= 100 && (
          <Text className="mt-1.5 text-[11.5px] font-semibold text-rose-700">
            Limit reached. New orders resume next month.
          </Text>
        )}
      </View>
    </View>
  );
}
