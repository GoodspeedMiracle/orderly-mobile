import {
  View,
  Text,
  Pressable,
  StatusBar,
  ActivityIndicator,
  ScrollView,
  RefreshControl,
  Platform,
  Modal,
} from "react-native";
import { useCallback, useMemo, useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import { useToast } from "react-native-toast-notifications";

import { RootStackParamList } from "../navigation/types";
import { AppNotification, NotificationType } from "../api/vendor/vendor.types";
import {
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "../api/vendor/vendor.api";
import {
  useNotifications,
  useInvalidateNotifications,
} from "../hooks/useNotifications";
import { formatRelativeTime, parseBackendDate } from "../lib/format";
import { ScreenHeader } from "../components/ScreenHeader";

type ScreenNavigationProp = NativeStackNavigationProp<RootStackParamList>;

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

interface TypeStyle {
  icon: IoniconName;
  iconColor: string;
  iconBg: string;
  label: string;
}

// Quiet palette. Each type keeps a faint tint on its disk so the list is
// scannable, but nothing shouts: the row is carried by typography, the
// way a Twitter or Instagram activity feed does it.
const TYPE_STYLES: Record<string, TypeStyle> = {
  order: { icon: "bag-handle-outline", iconColor: "#0f766e", iconBg: "#ecfdf5", label: "Order" },
  stock: { icon: "cube-outline", iconColor: "#b45309", iconBg: "#fffbeb", label: "Stock" },
  payout: { icon: "wallet-outline", iconColor: "#15803d", iconBg: "#f0fdf4", label: "Payout" },
  performance: { icon: "trending-up-outline", iconColor: "#1d4ed8", iconBg: "#eff6ff", label: "Insight" },
  subscription: { icon: "sparkles-outline", iconColor: "#6d28d9", iconBg: "#f5f3ff", label: "Plan" },
};
const FALLBACK_STYLE: TypeStyle = {
  icon: "notifications-outline",
  iconColor: "#374151",
  iconBg: "#f3f4f6",
  label: "Update",
};
const styleFor = (type: NotificationType) =>
  TYPE_STYLES[type as string] ?? FALLBACK_STYLE;

const ROUTE_FALLBACK: Record<string, keyof RootStackParamList> = {
  order: "Orders",
  stock: "ProductsList",
  payout: "PayoutSettings",
  performance: "ReportsAnalytics",
  subscription: "SubscriptionBilling",
};

// Same date-group logic Orders uses, kept consistent across the app so
// the section headers feel familiar.
const getDateGroup = (iso: string) => {
  const today = new Date();
  const created = parseBackendDate(iso);
  const diffDays =
    (today.getTime() - created.getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays < 1) return "Today";
  if (diffDays < 2) return "Yesterday";
  if (diffDays < 7) return "This week";
  if (diffDays < 30) return "This month";
  return "Earlier";
};
const SECTION_ORDER = ["Today", "Yesterday", "This week", "This month", "Earlier"];

const haptic = () => {
  if (Platform.OS === "ios") {
    Haptics.selectionAsync().catch(() => {});
  }
};

export default function Notifications() {
  const toast = useToast();
  const navigation = useNavigation<ScreenNavigationProp>();

  // React Query handles caching, background refresh, and observer-based
  // gcTime — reopening this screen feels instant when the cache is warm
  // (within staleTime). The first paint also blocks for far less time
  // because we ask for 20 rows instead of 50.
  const { data, isPending, refetch } = useNotifications(20);
  const invalidateNotifications = useInvalidateNotifications();

  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<"all" | "unread">("all");
  const [markingAllRead, setMarkingAllRead] = useState(false);

  // Local optimistic overrides — applied on top of the server list so
  // tapping a row to mark-as-read updates instantly without waiting for
  // refetch. Keyed by notification id; value is the new isRead bit.
  const [readOverrides, setReadOverrides] = useState<Record<string, true>>({});

  // Detail-view modal — opened when the vendor taps a notification
  // that has no actionable `route` (e.g. broadcast announcements). The
  // tap UI on the row trims long messages to 3 lines; the modal lets
  // them read the full body without an intermediate screen.
  const [detail, setDetail] = useState<AppNotification | null>(null);

  const notifications: AppNotification[] = useMemo(() => {
    const rows = data?.data ?? [];
    if (Object.keys(readOverrides).length === 0) return rows;
    return rows.map((n) =>
      readOverrides[n.id] ? { ...n, isRead: true } : n
    );
  }, [data?.data, readOverrides]);

  const onPullRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  const filteredNotifications = useMemo(
    () =>
      activeFilter === "unread"
        ? notifications.filter((n) => !n.isRead)
        : notifications,
    [notifications, activeFilter]
  );

  const sections = useMemo(() => {
    const grouped: Record<string, AppNotification[]> = {};
    filteredNotifications.forEach((n) => {
      const key = getDateGroup(n.createdAt);
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(n);
    });
    return SECTION_ORDER.filter((g) => grouped[g]?.length).map((title) => ({
      title,
      data: grouped[title],
    }));
  }, [filteredNotifications]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const handleMarkAllRead = async () => {
    if (markingAllRead || unreadCount === 0) return;
    haptic();
    try {
      setMarkingAllRead(true);
      await markAllNotificationsAsRead();
      // Optimistic local update — flip every loaded row to read
      // immediately. Then invalidate so the next fetch reflects the
      // server truth (also clears the badge cache).
      const allIds = notifications.reduce<Record<string, true>>((acc, n) => {
        acc[n.id] = true;
        return acc;
      }, {});
      setReadOverrides((prev) => ({ ...prev, ...allIds }));
      invalidateNotifications();
      toast.show("All caught up", { type: "success" });
    } catch (err: any) {
      toast.show(err?.message || "Couldn't mark all as read", {
        type: "danger",
      });
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleNotificationPress = async (notification: AppNotification) => {
    haptic();
    if (!notification.isRead) {
      setReadOverrides((prev) => ({ ...prev, [notification.id]: true }));
      markNotificationAsRead(notification.id, notification.kind ?? "notification")
        .then(() => invalidateNotifications())
        .catch(() => {
          // Best-effort — local override already in place; the next
          // refetch will reconcile.
        });
    }

    const route =
      notification.route ||
      ROUTE_FALLBACK[notification.type as string] ||
      null;

    // No actionable destination (typical for broadcasts and general
    // announcements) — open the detail modal so the vendor can read
    // the full message instead of being stuck with the truncated row.
    if (!route) {
      setDetail(notification);
      return;
    }

    let params: any = undefined;
    if (notification.routeParams) {
      try {
        params = JSON.parse(notification.routeParams);
      } catch {
        // Bad JSON — navigate without params.
      }
    }
    navigation.navigate(route as any, params);
  };

  const renderRow = (item: AppNotification, isLast: boolean) => {
    const style = styleFor(item.type);
    const isUnread = !item.isRead;

    // Feed-style row: full width, hairline separators, no card chrome.
    // Unread is carried by weight and a single small dot beside the
    // time. Nothing else changes between read and unread.
    return (
      <Pressable
        key={item.id}
        onPress={() => handleNotificationPress(item)}
        className="active:bg-gray-50"
      >
        <View className="flex-row px-5 py-4">
          <View
            className="w-11 h-11 rounded-full items-center justify-center mr-3.5"
            style={{ backgroundColor: style.iconBg }}
          >
            <Ionicons name={style.icon} size={19} color={style.iconColor} />
          </View>

          <View className="flex-1 min-w-0">
            <View className="flex-row items-start justify-between gap-3">
              <Text
                className="flex-1 text-[15px] text-gray-900"
                numberOfLines={2}
                style={{
                  fontFamily: isUnread
                    ? "PlusJakartaSans_700Bold"
                    : "PlusJakartaSans_600SemiBold",
                  lineHeight: 20,
                  letterSpacing: -0.2,
                }}
              >
                {item.title}
              </Text>
              <View className="flex-row items-center gap-1.5 pt-[3px]">
                {isUnread && (
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 4,
                      backgroundColor: "#0080ff",
                    }}
                  />
                )}
                <Text
                  className="text-[12px] text-gray-400"
                  style={{
                    fontFamily: "PlusJakartaSans_500Medium",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {formatRelativeTime(item.createdAt)}
                </Text>
              </View>
            </View>
            <Text
              className="text-[13.5px] mt-[3px]"
              numberOfLines={2}
              style={{
                color: isUnread ? "#374151" : "#6b7280",
                lineHeight: 19,
                fontFamily: "PlusJakartaSans_400Regular",
              }}
            >
              {item.message}
            </Text>
          </View>
        </View>
        {!isLast && <View className="h-px bg-gray-100 ml-[76px]" />}
      </Pressable>
    );
  };

  // Text tabs with a short underline, the way social feeds switch
  // between All and Mentions. No pills, no counters in bubbles.
  const Tabs = (
    <View className="flex-row border-b border-gray-100 bg-white px-5">
      {(
        [
          { key: "all", label: "All" },
          { key: "unread", label: unreadCount > 0 ? `Unread (${unreadCount})` : "Unread" },
        ] as const
      ).map((tab) => {
        const isActive = activeFilter === tab.key;
        return (
          <Pressable
            key={tab.key}
            onPress={() => {
              haptic();
              setActiveFilter(tab.key);
            }}
            className="mr-7 pt-3 pb-0"
            hitSlop={{ top: 6, bottom: 6 }}
          >
            <Text
              className="text-[14.5px]"
              style={{
                color: isActive ? "#111827" : "#9ca3af",
                fontFamily: isActive
                  ? "PlusJakartaSans_700Bold"
                  : "PlusJakartaSans_600SemiBold",
                fontVariant: ["tabular-nums"],
              }}
            >
              {tab.label}
            </Text>
            <View
              className="mt-2.5 rounded-full"
              style={{
                height: 2.5,
                backgroundColor: isActive ? "#111827" : "transparent",
              }}
            />
          </Pressable>
        );
      })}
    </View>
  );

  const MarkAllRead =
    unreadCount > 0 ? (
      <Pressable
        onPress={handleMarkAllRead}
        disabled={markingAllRead}
        hitSlop={8}
        className="h-9 px-1 justify-center active:opacity-60"
      >
        {markingAllRead ? (
          <ActivityIndicator size="small" color="#0080ff" />
        ) : (
          <Text
            className="text-[13.5px]"
            style={{ color: "#0080ff", fontFamily: "PlusJakartaSans_600SemiBold" }}
          >
            Mark all read
          </Text>
        )}
      </Pressable>
    ) : null;

  const EmptyState = (
    <View className="items-center px-10 pt-24">
      <View className="w-14 h-14 rounded-full items-center justify-center mb-5 bg-gray-100">
        <Ionicons
          name={activeFilter === "unread" ? "checkmark-done-outline" : "notifications-outline"}
          size={24}
          color="#374151"
        />
      </View>
      <Text
        className="text-gray-900 text-[17px] mb-1.5"
        style={{ fontFamily: "PlusJakartaSans_700Bold", letterSpacing: -0.2 }}
      >
        {activeFilter === "unread" ? "You're all caught up" : "Nothing here yet"}
      </Text>
      <Text
        className="text-gray-500 text-center text-[13.5px] leading-[20px]"
        style={{ fontFamily: "PlusJakartaSans_400Regular" }}
      >
        {activeFilter === "unread"
          ? "New activity will show up here as it happens."
          : "Orders, payouts and anything that needs your attention will appear here."}
      </Text>
    </View>
  );

  // Only show the full-screen spinner on the very first load — once the
  // cache has anything, we render the list (possibly stale) and let
  // background refetch update in place.
  if (isPending && !data) {
    return (
      <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
        <StatusBar barStyle="dark-content" backgroundColor="#fff" />
        <ScreenHeader title="Notifications" />
        <View className="flex-1 justify-center items-center">
          <ActivityIndicator size="small" color="#111827" />
        </View>
      </SafeAreaView>
    );
  }

  const detailStyle = detail ? styleFor(detail.type) : null;

  return (
    <View className="flex-1 bg-white">
      <StatusBar barStyle="dark-content" backgroundColor="#fff" />
      <ScreenHeader title="Notifications" right={MarkAllRead} />
      {Tabs}

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onPullRefresh}
            tintColor="#111827"
          />
        }
      >
        {sections.length === 0
          ? EmptyState
          : sections.map((section) => (
              <View key={section.title}>
                <Text
                  className="px-5 pt-5 pb-1 text-[15px] text-gray-900"
                  style={{ fontFamily: "PlusJakartaSans_700Bold", letterSpacing: -0.2 }}
                >
                  {section.title}
                </Text>
                {section.data.map((item, idx) =>
                  renderRow(item, idx === section.data.length - 1),
                )}
              </View>
            ))}
      </ScrollView>

      {/* Detail sheet for notifications with no destination (broadcasts
          and announcements). Slides up from the bottom and shows the
          full message in plain, quiet typography. */}
      <Modal
        visible={detail != null}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={() => setDetail(null)}
      >
        <View className="flex-1 justify-end">
          <Pressable
            className="absolute inset-0"
            style={{ backgroundColor: "rgba(17, 24, 39, 0.45)" }}
            onPress={() => setDetail(null)}
          />
          {detail && detailStyle ? (
            <SafeAreaView
              edges={["bottom"]}
              className="bg-white rounded-t-[28px]"
              style={{ maxHeight: "85%" }}
            >
              <View className="items-center pt-2.5 pb-1">
                <View className="w-9 h-1 rounded-full bg-gray-200" />
              </View>

              <View className="px-6 pt-4 pb-3 flex-row items-start justify-between">
                <View className="flex-row items-center gap-3 flex-1 pr-3">
                  <View
                    className="w-10 h-10 rounded-full items-center justify-center"
                    style={{ backgroundColor: detailStyle.iconBg }}
                  >
                    <Ionicons
                      name={detailStyle.icon}
                      size={18}
                      color={detailStyle.iconColor}
                    />
                  </View>
                  <View className="flex-1">
                    <Text
                      className="text-[12.5px] text-gray-500"
                      style={{ fontFamily: "PlusJakartaSans_500Medium" }}
                    >
                      {detailStyle.label}
                    </Text>
                    <Text
                      className="text-[12.5px] text-gray-400"
                      style={{
                        fontFamily: "PlusJakartaSans_500Medium",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {formatRelativeTime(detail.createdAt)}
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => setDetail(null)}
                  hitSlop={10}
                  className="w-8 h-8 rounded-full items-center justify-center bg-gray-100 active:bg-gray-200"
                >
                  <Ionicons name="close" size={16} color="#374151" />
                </Pressable>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 8 }}
              >
                <Text
                  className="text-[21px] text-gray-900 mb-3"
                  style={{
                    fontFamily: "PlusJakartaSans_700Bold",
                    lineHeight: 27,
                    letterSpacing: -0.4,
                  }}
                >
                  {detail.title}
                </Text>
                <Text
                  className="text-[15.5px] text-gray-700"
                  style={{ fontFamily: "PlusJakartaSans_400Regular", lineHeight: 24 }}
                >
                  {detail.message}
                </Text>
              </ScrollView>

              <View className="px-6 pt-4 pb-3">
                <Pressable
                  onPress={() => setDetail(null)}
                  className="h-12 rounded-full bg-gray-900 items-center justify-center active:bg-gray-800"
                >
                  <Text
                    className="text-white text-[15px]"
                    style={{ fontFamily: "PlusJakartaSans_600SemiBold" }}
                  >
                    Done
                  </Text>
                </Pressable>
              </View>
            </SafeAreaView>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}
