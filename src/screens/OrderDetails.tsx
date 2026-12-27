import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  Linking,
  Alert,
  ActivityIndicator,
  Modal,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import { NativeStackNavigationProp, NativeStackScreenProps } from "@react-navigation/native-stack";
import { useToast } from 'react-native-toast-notifications';
import Ionicons from "@expo/vector-icons/Ionicons";

import { useQueryClient } from "@tanstack/react-query";

import { RootStackParamList } from "../navigation/types";
import { Order } from "../api/vendor/vendor.types";
import { AppImage } from "../components/AppImage";
import { ScreenHeader } from "../components/ScreenHeader";
import { resolveChannel } from "../lib/orderChannels";
import {
  confirmManualPayment,
  rejectManualPayment,
  updateOrderStatusByBatch,
  listOrderActivity,
  deleteOfflineOrder,
} from "../api/vendor/vendor.api";
import { CHANNELS } from "../lib/orderChannels";
import { OrderActivity } from "../api/vendor/vendor.types";
import { AlertDialog } from "../components/AlertDialog";
import { useStaffPermissions } from "../hooks/useStaffPermissions";
import { STAFF_PERMISSIONS } from "../lib/staffPermissions";
import { formatRelativeTime, parseBackendDate } from "../lib/format";
import { useVendor } from "../../context/VendorContext";

type ScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  "OrderDetails"
>;
type Props = NativeStackScreenProps<RootStackParamList, "OrderDetails">;
type OrderDetailsRouteProp = Props['route'];

// Returns true when a hex color is light enough that it'd disappear on
// the white card background — used to decide whether the swatch needs
// a thin border. Standard luminance approximation; covers white/cream/
// pastel cases without going overboard.
const isLightHex = (hex: string): boolean => {
  const value = (hex || "").replace("#", "");
  if (value.length !== 6) return false;
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return false;
  return (r * 0.299 + g * 0.587 + b * 0.114) > 200;
};

// Normalises a phone number to E.164 digits (no plus, no spaces) so
// `tel:` and WhatsApp links resolve consistently regardless of how the
// customer typed it. Default dial code is Nigeria (234) since that's
// where Orderly's vendors operate; pass another code if needed.
//
// Handles every common input shape:
//   "+2348061234567"      → "2348061234567"
//   "002348061234567"     → "2348061234567"
//   "0806 123 4567"       → "2348061234567"
//   "08061234567"         → "2348061234567"
//   "8061234567"          → "2348061234567"
//   "2348061234567"       → "2348061234567"  (already E.164)
const normalizePhone = (raw: string, defaultDialCode = "234"): string => {
  if (!raw) return "";
  // Keep only digits + a leading + (any other characters — spaces, dashes,
  // parentheses, the literal word "ext" — are stripped).
  const cleaned = raw.trim().replace(/[^\d+]/g, "");
  if (!cleaned) return "";
  if (cleaned.startsWith("+")) return cleaned.slice(1);
  if (cleaned.startsWith("00")) return cleaned.slice(2);
  if (cleaned.startsWith("0")) return defaultDialCode + cleaned.slice(1);
  // No prefix at all. If it already looks like an international number
  // (>= 11 digits), trust it — otherwise prepend the default country code.
  if (cleaned.length >= 11) return cleaned;
  return defaultDialCode + cleaned;
};

export type OrderStatus = "Pending" | "Paid" | "Shipped";

// Renders an audit row's headline. Status changes carry the new status
// in their metadata blob; we surface that inline ("Marked as Shipped")
// so the timeline reads naturally rather than as opaque event keys.
const auditTitle = (a: OrderActivity): string => {
  if (a.action === "payment_confirmed") return "Payment confirmed";
  if (a.action === "payment_rejected") return "Payment rejected";
  if (a.action === "status_changed") {
    let nextStatus = "";
    if (a.metadata) {
      try {
        nextStatus = (JSON.parse(a.metadata)?.newStatus as string) ?? "";
      } catch {
        // Bad JSON — fall back to the plain title.
      }
    }
    if (nextStatus.toLowerCase() === "dispatched") return "Marked as shipped";
    if (nextStatus.toLowerCase() === "delivered") return "Marked as delivered";
    if (nextStatus) return `Status changed to ${nextStatus}`;
    return "Status updated";
  }
  return a.action;
};

// Resolves to the UI status from both backend fields. Order-line status
// takes precedence for shipped states (Dispatched / Delivered) — that's
// driven by the vendor's own actions on the order. Otherwise we fall
// back to payment status (success → Paid, anything else → Pending).
const mapStatus = (order: Pick<Order, "status" | "orderStatus">): OrderStatus => {
  const lineStatus = (order.orderStatus || "").toLowerCase();
  if (lineStatus === "dispatched" || lineStatus === "delivered") return "Shipped";

  switch ((order.status || "").toLowerCase()) {
    case "success":
    case "paid":
      return "Paid";
    case "pending":
    case "pending_vendor_manual_confirmation":
    case "pending_whatsapp_handoff":
    default:
      return "Pending";
  }
};

// Status visual tones — keeps color decisions in one place instead of
// inline className gymnastics, and makes the chip / dot / action pill
// all share the same accent per status.
const STATUS_TONE: Record<
  OrderStatus,
  { dot: string; bg: string; border: string; text: string; accent: string }
> = {
  Paid: {
    dot: "bg-emerald-500",
    bg: "bg-emerald-50",
    border: "border-emerald-100",
    text: "text-emerald-700",
    accent: "#059669",
  },
  Pending: {
    dot: "bg-amber-500",
    bg: "bg-amber-50",
    border: "border-amber-100",
    text: "text-amber-700",
    accent: "#d97706",
  },
  Shipped: {
    dot: "bg-violet-500",
    bg: "bg-violet-50",
    border: "border-violet-100",
    text: "text-violet-700",
    accent: "#262826",
  },
};

// Forward action — the next status the vendor would advance to.
const getNextAction = (status: OrderStatus) => {
  switch (status) {
    case "Pending":
      return {
        label: "Mark as Paid",
        next: "Paid" as OrderStatus,
        icon: "checkmark-circle-outline" as const,
      };
    case "Paid":
      return {
        label: "Mark as Shipped",
        next: "Shipped" as OrderStatus,
        icon: "bicycle-outline" as const,
      };
    default:
      return null; // Shipped is the final state — no forward action.
  }
};

// Backward action — lets the vendor undo a mistaken status change.
// Pending has no previous step; the rest revert one step on the journey.
const getPrevAction = (status: OrderStatus) => {
  switch (status) {
    case "Paid":
      return { label: "Move back to Pending", prev: "Pending" as OrderStatus };
    case "Shipped":
      return { label: "Move back to Paid", prev: "Paid" as OrderStatus };
    default:
      return null;
  }
};

// Linear progression a healthy order moves through.
// Shared card chrome, identical to the dashboard: one radius, one
// hairline border, one faint shadow.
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

// Quiet sentence-case section title shared with the dashboard.
function SectionTitle({ children }: { children: React.ReactNode }) {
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

// Splits "₦27,000.00" so the kobo can be set smaller and lighter.
const splitMoney = (formatted: string) => {
  const dot = formatted.lastIndexOf(".");
  return dot === -1
    ? { whole: formatted, minor: "" }
    : { whole: formatted.slice(0, dot), minor: formatted.slice(dot) };
};

// Soft monogram tints: pale wash + darker letterform of the same hue.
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

const STATUS_JOURNEY: OrderStatus[] = ["Pending", "Paid", "Shipped"];

/**
 * How one captured answer reads on a vendor's phone.
 *
 * Booleans travel as "true"/"false" and dates as ISO because that's what
 * round-trips cleanly. Neither is what a baker should be squinting at
 * over her first coffee, so both become English here.
 *
 * Read entirely off the snapshot on the answer row, never from the live
 * question, so an order from months ago still reads correctly after she
 * renamed or deleted the question that produced it.
 */
const formatAnswerValue = (answer: {
  fieldType?: string;
  value?: string | null;
}): string => {
  const raw = (answer.value ?? "").trim();
  if (!raw) return "—";

  if (answer.fieldType === "boolean") return raw === "true" ? "Yes" : "No";

  if (answer.fieldType === "date") {
    const parsed = new Date(`${raw}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString("en-NG", {
        weekday: "short",
        day: "numeric",
        month: "long",
      });
    }
  }

  return raw;
};

const formatNgn = (amount: number) =>
  `₦${Number(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const getInitials = (name: string): string => {
  if (!name) return "??";
  const nameParts = name.trim().split(/\s+/);
  if (nameParts.length === 1) {
    return nameParts[0].slice(0, 2).toUpperCase();
  }
  return (
    nameParts[0].charAt(0).toUpperCase() +
    nameParts[nameParts.length - 1].charAt(0).toUpperCase()
  );
};

export default function OrderDetailsScreen() {
   const toast = useToast();

  const navigation = useNavigation<ScreenNavigationProp>();
  const route = useRoute<OrderDetailsRouteProp>();
  // Guard against the screen being navigated to without an order — this
  // happens when an in-app notification with route="OrderDetails" lands
  // here but didn't ship the full order object (e.g. only an order
  // reference). Hooks below MUST still run unconditionally, so we keep
  // a possibly-empty `order` and fall back to a placeholder UI; the
  // effect bounces the user back to Orders so they pick from the list.
  const order = route.params?.order;
  const safeOrder = order ?? ({} as Order);
  const qc = useQueryClient();
  const perms = useStaffPermissions();
  const { storeData } = useVendor();

  // Order-scope answers only; the per-item ones are nested under their
  // own line further down.
  const orderAnswers = (safeOrder.answers ?? []).filter(
    (answer: any) => !answer.orderRequestId,
  );

  // The first date answer is the due date. First, rather than matching a
  // label like "delivery date", because vendors name these themselves —
  // a baker's is "Event date", a tailor's is "Needed by" — and matching
  // on wording we don't control would only work for the vendors who
  // happened to pick ours.
  const dueDate = orderAnswers.find(
    (answer: any) =>
      answer.fieldType === "date" && (answer.value ?? "").trim() !== "",
  );

  const [status, setStatus] = useState<OrderStatus>(mapStatus(safeOrder));
  // Disables the action buttons while a status-change request is in
  // flight so a double-tap doesn't fire two API calls.
  const [statusUpdating, setStatusUpdating] = useState(false);
  // Server refusals and network failures surface in a dialog. A toast
  // disappears in two seconds and sits under the bottom bar, which is
  // how a vendor ends up tapping Mark as Paid, watching nothing
  // happen, and never learning why.
  const [actionError, setActionError] = useState<string | null>(null);

  // Two-step flow for confirming a manual payment:
  //   1. confirmManualPaidOpen — "Are you sure?" popover before we hit
  //      the API. Mark-as-paid is consequential (the customer will get a
  //      WhatsApp confirmation right after), so we don't fire it on a
  //      stray tap.
  //   2. paymentConfirmedOpen — "Payment confirmed!" success modal with
  //      a one-tap shortcut to message the buyer on WhatsApp.
  // Online-paid orders skip both — they're already auto-confirmed.
  const [confirmManualPaidOpen, setConfirmManualPaidOpen] = useState(false);
  const [paymentConfirmedOpen, setPaymentConfirmedOpen] = useState(false);

  // Permission gates — vendors and admins always pass; staff only
  // surface actions they're entitled to perform. The forward action
  // (Mark as Paid / Mark as Shipped) maps to the corresponding write
  // permission; the backward action depends on which step we're undoing
  // (Paid → Pending = reject, Shipped → Paid = status update).
  const canConfirmPayment = perms.has(STAFF_PERMISSIONS.ORDERS_CONFIRM);
  const canRejectPayment = perms.has(STAFF_PERMISSIONS.ORDERS_REJECT);
  const canUpdateStatus = perms.has(STAFF_PERMISSIONS.ORDERS_UPDATE_STATUS);

  // Audit timeline for the order. Refetched after each successful
  // status change so the new entry appears immediately.
  const [activity, setActivity] = useState<OrderActivity[]>([]);
  const refreshActivity = React.useCallback(async () => {
    if (!safeOrder.id) return;
    try {
      const rows = await listOrderActivity(safeOrder.id);
      setActivity(rows);
    } catch {
      // Timeline is best-effort — failures don't block the screen.
    }
  }, [safeOrder.id]);
  React.useEffect(() => {
    refreshActivity();
  }, [refreshActivity]);

  // Whether this order originated from a flow where the vendor confirms
  // the payment themselves — either the direct-bank-transfer flow
  // (`pending_vendor_manual_confirmation`) or a WhatsApp handoff
  // (`pending_whatsapp_handoff`). Both surface the Confirm/Reject
  // prompts; Paystack-confirmed orders don't need them.
  const isManualPayment =
    (safeOrder.status || "").toLowerCase() === "pending_vendor_manual_confirmation" ||
    (safeOrder.status || "").toLowerCase() === "pending_whatsapp_handoff" ||
    safeOrder.isManualEntry === true;

  // Invalidates the orders list so the next open of the Orders screen
  // pulls fresh data. We invalidate by prefix instead of an exact key
  // so paid + unpaid + every page get refetched together.
  const invalidateOrders = () => {
    qc.invalidateQueries({ queryKey: ["orders"] });
  };

  // ── Manual (offline) order edit / delete ──────────────────────────
  // Only manually-entered orders expose these — real storefront orders
  // stay locked (and the backend rejects edits/deletes on them). Edit
  // reuses the LogOrder form in edit mode; delete removes the entry.
  const isManualEntry = safeOrder.isManualEntry === true;

  // Mirrors the server rule for /payment/confirm-payment: only money
  // collected off-platform can be marked paid by hand. A card checkout
  // the customer never finished is confirmed by Paystack, not here, so
  // offering the button would only produce a refusal.
  const canManuallyConfirm =
    isManualPayment ||
    !!storeData?.transferDirectlyToVendor ||
    !!storeData?.whatsappCheckoutEnabled;
  const [deleting, setDeleting] = useState(false);

  const handleEditOrder = () => {
    const channelKey = CHANNELS.some((c) => c.key === safeOrder.channel)
      ? (safeOrder.channel as string)
      : "other";
    navigation.navigate("LogOrder", {
      edit: {
        batchId: safeOrder.id,
        channel: channelKey,
        customerName: safeOrder.buyerName ?? "",
        customerPhone: safeOrder.buyerPhone ?? "",
        customerEmail: safeOrder.buyerEmail ?? "",
        markAsPaid: (safeOrder.status || "").toLowerCase() === "success",
        items: (safeOrder.catalogItems ?? []).map((it: any) => ({
          id: it.id,
          title: it.name,
          price: it.price,
          image: it.image,
          quantity: it.quantity,
        })),
      },
    });
  };

  const handleDeleteOrder = () => {
    Alert.alert(
      "Delete this order?",
      "This removes the offline sale from your records and reports. This can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeleting(true);
            try {
              await deleteOfflineOrder(safeOrder.id);
              invalidateOrders();
              toast.show("Order deleted", { type: "success" });
              navigation.goBack();
            } catch (e: any) {
              toast.show(e?.message ?? "Couldn't delete the order.", {
                type: "danger",
              });
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
  };

  // Returns true on success, false on failure. The optional `silent` flag
  // suppresses the success toast — used when the caller is going to show
  // a richer success UI (e.g. a "Payment confirmed!" modal) instead.
  // Errors still toast either way; we never want a silent failure.
  const advanceTo = async (
    next: OrderStatus,
    opts?: { silent?: boolean }
  ): Promise<boolean> => {
    if (statusUpdating) return false;
    setStatusUpdating(true);
    const previous = status;
    // Optimistic flip — reverted on error so the UI doesn't lie.
    setStatus(next);

    try {
      if (next === "Paid") {
        // Pending → Paid: only valid for manual bank-transfer orders.
        // Confirms the payment server-side which flips Payment.Status to
        // success and moves the order into the paid bucket.
        if (!safeOrder.orderNumber) {
          throw new Error("Missing payment reference for this order.");
        }
        await confirmManualPayment(safeOrder.orderNumber);
        if (!opts?.silent) {
          toast.show("Order marked as paid", { type: "success" });
        }
      } else if (next === "Shipped") {
        // Paid → Shipped: flip every OrderRequest line under this batch
        // to Dispatched. The mobile concept of "shipped" maps to the
        // backend's `Dispatched` enum value.
        await updateOrderStatusByBatch(safeOrder.id, "Dispatched");
        if (!opts?.silent) {
          toast.show("Order marked as shipped", { type: "success" });
        }
      }
      invalidateOrders();
      refreshActivity();
      return true;
    } catch (err: any) {
      setStatus(previous);
      setActionError(err?.message || "Couldn't update the order. Please try again.");
      return false;
    } finally {
      setStatusUpdating(false);
    }
  };

  const revertTo = async (prev: OrderStatus) => {
    if (statusUpdating) return;
    setStatusUpdating(true);
    const previous = status;
    setStatus(prev);

    try {
      if (prev === "Pending") {
        // Paid → Pending: only meaningful for manual orders. We treat
        // this as a vendor reject — the customer's bank transfer didn't
        // actually come through, so the order is voided.
        if (!isManualPayment) {
          throw new Error("Paid online orders can't be moved back to pending.");
        }
        if (!safeOrder.orderNumber) {
          throw new Error("Missing payment reference for this order.");
        }
        await rejectManualPayment(safeOrder.orderNumber, "Reverted from Paid");
        toast.show("Order moved back to pending", { type: "success" });
      } else if (prev === "Paid") {
        // Shipped → Paid: order request returns to Confirmed (the state
        // a paid-but-not-yet-dispatched order sits in).
        await updateOrderStatusByBatch(safeOrder.id, "Confirmed");
        toast.show("Order moved back to paid", { type: "success" });
      }
      invalidateOrders();
      refreshActivity();
    } catch (err: any) {
      setStatus(previous);
      setActionError(err?.message || "Couldn't update the order");
    } finally {
      setStatusUpdating(false);
    }
  };

  useEffect(() => {
    if (!order) {
      toast.show("Open the order from the Orders list", { type: "warning" });
      // Replace the bad route so the back stack stays clean.
      navigation.replace("Orders" as any);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  if (!order) {
    return (
      <SafeAreaView className="flex-1 bg-gray-50" edges={["top"]}>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#2563eb" />
        </View>
      </SafeAreaView>
    );
  }

  const action = getNextAction(status);
  const prevAction = getPrevAction(status);

  const handleCall = () => {
    if (!order.buyerPhone) {
      toast.show("No phone number available", { type: "warning" });
      return;
    }
    const phone = normalizePhone(order.buyerPhone);
    if (!phone) {
      toast.show("Phone number looks invalid", { type: "warning" });
      return;
    }
    // Prepending the + makes the dialler treat it as an international
    // number on iOS regardless of the SIM region — important for
    // diaspora vendors calling Nigerian customers (or vice versa).
    Linking.openURL(`tel:+${phone}`).catch(() => {
      toast.show("Couldn't open phone app", { type: "warning" });
    });
  };

  // Opens WhatsApp to the buyer. Optional `prefill` is URL-encoded into the
  // `text` param so the message is queued in the chat composer for the
  // vendor to review and send. Using a single helper for both the generic
  // "open chat" and the post-confirmation "Let them know" flow keeps the
  // deep-link / web-fallback logic in one place.
  const openBuyerWhatsApp = async (prefill?: string) => {
    if (!order.buyerPhone) {
      toast.show("No phone number available", { type: "warning" });
      return;
    }
    const phone = normalizePhone(order.buyerPhone);
    if (!phone) {
      toast.show("Phone number looks invalid", { type: "warning" });
      return;
    }
    const textParam = prefill ? `&text=${encodeURIComponent(prefill)}` : "";
    // WhatsApp's deep-link spec requires international digits with NO
    // leading + and NO spaces — exactly what `normalizePhone` returns.
    // Try the app deep link first; fall back to wa.me which handles
    // both "open the app" and "show install prompt" gracefully when
    // WhatsApp isn't installed.
    const deepLink = `whatsapp://send?phone=${phone}${textParam}`;
    const webLink = `https://wa.me/${phone}${prefill ? `?text=${encodeURIComponent(prefill)}` : ""}`;
    try {
      const canOpen = await Linking.canOpenURL(deepLink);
      if (canOpen) {
        await Linking.openURL(deepLink);
        return;
      }
    } catch {
      // canOpenURL rejected — fall through to web fallback.
    }
    try {
      await Linking.openURL(webLink);
    } catch {
      toast.show("Couldn't open WhatsApp", { type: "warning" });
    }
  };

  const handleWhatsApp = () => openBuyerWhatsApp();

  // "Let them know" — opens the buyer's WhatsApp with a pre-drafted
  // payment-confirmed message. Only used after a manual payment confirm,
  // since online payments already auto-receipt the buyer.
  //
  // Emoji choice notes: we deliberately stick to a tiny set of basic
  // single-codepoint emojis (👋 ✅ 📦 🙏) — these have been part of the
  // Unicode emoji standard since v1.0/6.0, render reliably across every
  // WhatsApp client, and survive a URL-encode round-trip cleanly. Newer
  // composite/sequence emojis (e.g. ZWJ-joined ones) have shown up as
  // "?" on older Android devices in past integrations, so we avoid them.
  const handleWhatsAppNotify = () => {
    const firstName = (order.buyerName || "").trim().split(/\s+/)[0] || "there";
    const storeName = (storeData?.storeName || "").trim();
    const ref = order.orderNumber ? `#${order.orderNumber}` : "";
    const total = formatNgn(order.totalPrice);

    const greeting = storeName
      ? `Hi ${firstName}! 👋 This is ${storeName}.`
      : `Hi ${firstName}! 👋`;
    const orderLine = ref
      ? `Payment of ${total} received for order ${ref} - thank you!`
      : `Payment of ${total} received - thank you!`;
    const signoff = storeName
      ? `Thanks for choosing ${storeName}! 🙏`
      : `Thanks for choosing us! 🙏`;

    const message =
      `${greeting}\n\n` +
      `✅ ${orderLine}\n\n` +
      `📦 We're processing your order now and we'll keep you posted on next steps.\n\n` +
      signoff;

    openBuyerWhatsApp(message);
  };

  const avatarTint = getAvatarTint(order.buyerName);
  const initials = getInitials(order.buyerName);
  const tone = STATUS_TONE[status];
  const isPaid = status === "Paid" || status === "Shipped";
  const journeyIndex = STATUS_JOURNEY.indexOf(status);
  const subtotal = order.totalPrice - (order.deliveryCharge || 0);

  const formattedDate = new Date(order.createdAt).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  // Sales-channel meta — present only when the vendor logged the order
  // offline (WhatsApp, walk-in, etc). Storefront orders return null and
  // the badge in the hero falls back to nothing rendered.
  const orderChannelMeta = resolveChannel(order.channel);

  return (
    <View className="bg-gray-50 flex-1">
      <ScreenHeader title="Order Details" />

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 140 }}
      >
        {/* === HERO ===
            Flat surface in the deep brand azure used on the dashboard.
            Hierarchy from type alone: no decorative shapes, no pills. */}
        <View
          className="mx-5 mt-4 mb-4"
          style={{
            borderRadius: 20,
            backgroundColor: "#0957a5",
            paddingHorizontal: 20,
            paddingTop: 18,
            paddingBottom: 20,
            shadowColor: "#0f172a",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.1,
            shadowRadius: 10,
            elevation: 2,
          }}
        >
          <View className="flex-row items-center justify-between">
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                marginRight: 12,
                fontFamily: "PlusJakartaSans_500Medium",
                fontSize: 13,
                color: "rgba(255, 255, 255, 0.78)",
                letterSpacing: -0.1,
              }}
            >
              Order #{order.orderNumber}
            </Text>
            <View className="flex-row items-center" style={{ flexShrink: 0 }}>
              <View
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: tone.accent === "#262826" ? "#c4b5fd" : "#ffffff",
                  marginRight: 6,
                }}
              />
              <Text
                style={{
                  fontFamily: "PlusJakartaSans_600SemiBold",
                  fontSize: 13,
                  color: "#ffffff",
                  letterSpacing: -0.1,
                }}
              >
                {status}
              </Text>
            </View>
          </View>

          {(() => {
            const money = splitMoney(formatNgn(order.totalPrice));
            return (
              <View className="flex-row items-baseline" style={{ marginTop: 18 }}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{
                    fontFamily: "PlusJakartaSans_700Bold",
                    fontSize: 34,
                    lineHeight: 40,
                    letterSpacing: -1.2,
                    color: "#ffffff",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {money.whole}
                </Text>
                {!!money.minor && (
                  <Text
                    style={{
                      fontFamily: "PlusJakartaSans_600SemiBold",
                      fontSize: 17,
                      lineHeight: 40,
                      letterSpacing: -0.3,
                      color: "rgba(255, 255, 255, 0.6)",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {money.minor}
                  </Text>
                )}
              </View>
            );
          })()}

          <Text
            numberOfLines={1}
            style={{
              marginTop: 4,
              fontFamily: "PlusJakartaSans_500Medium",
              fontSize: 12,
              color: "rgba(255, 255, 255, 0.72)",
              letterSpacing: -0.1,
            }}
          >
            {formattedDate}
            {orderChannelMeta ? "  ·  " : ""}
            {orderChannelMeta ? (
              <Ionicons name={orderChannelMeta.icon} size={11} color="#ffffff" />
            ) : null}
            {orderChannelMeta ? ` Logged via ${orderChannelMeta.short}` : ""}
          </Text>
        </View>

        {/* === STATUS JOURNEY STEPPER ===
            Monochrome: done steps fill dark, the current step is a ring,
            upcoming steps are hairline circles. Colour is reserved for
            the status dot in the hero. */}
        {journeyIndex >= 0 && (
          <View className="px-5 mb-4">
            <View
              className="bg-white"
              style={[CARD_STYLE, { paddingHorizontal: 20, paddingVertical: 16 }]}
            >
              <View className="flex-row items-center">
                {STATUS_JOURNEY.map((step, idx) => {
                  const isDone = idx < journeyIndex;
                  const isCurrent = idx === journeyIndex;
                  return (
                    <React.Fragment key={step}>
                      <View className="items-center" style={{ width: 64 }}>
                        <View
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 11,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: isDone ? "#0f172a" : "#ffffff",
                            borderWidth: isDone ? 0 : isCurrent ? 1.5 : StyleSheet.hairlineWidth,
                            borderColor: isCurrent ? "#0f172a" : HAIRLINE,
                          }}
                        >
                          {isDone ? (
                            <Ionicons name="checkmark" size={13} color="#ffffff" />
                          ) : isCurrent ? (
                            <View
                              style={{
                                width: 7,
                                height: 7,
                                borderRadius: 3.5,
                                backgroundColor: "#0f172a",
                              }}
                            />
                          ) : null}
                        </View>
                        <Text
                          style={{
                            marginTop: 8,
                            fontFamily: isCurrent
                              ? "PlusJakartaSans_600SemiBold"
                              : "PlusJakartaSans_500Medium",
                            fontSize: 12,
                            letterSpacing: -0.1,
                            color: isDone || isCurrent ? "#0f172a" : "#94a3b8",
                          }}
                        >
                          {step}
                        </Text>
                      </View>
                      {idx < STATUS_JOURNEY.length - 1 && (
                        <View
                          style={{
                            flex: 1,
                            height: StyleSheet.hairlineWidth,
                            marginHorizontal: 4,
                            marginTop: -22,
                            backgroundColor:
                              idx < journeyIndex ? "rgba(15, 23, 42, 0.45)" : HAIRLINE,
                          }}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </View>
            </View>
          </View>
        )}

        {/* === CUSTOMER === */}
        <View className="px-5 mb-4">
          <View style={{ marginBottom: 8, paddingLeft: 4 }}><SectionTitle>Customer</SectionTitle></View>

          <View
            className="bg-white overflow-hidden"
            style={CARD_STYLE}
          >
            <View style={{ paddingHorizontal: 16, paddingTop: 16 }} className="flex-row items-center">
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: avatarTint.bg,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_700Bold",
                    fontSize: 14,
                    color: avatarTint.fg,
                    letterSpacing: 0.2,
                  }}
                >
                  {initials}
                </Text>
              </View>
              <View className="flex-1 ml-3 min-w-0">
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: "PlusJakartaSans_600SemiBold",
                    fontSize: 16,
                    color: "#0f172a",
                    letterSpacing: -0.3,
                  }}
                >
                  {order.buyerName}
                </Text>
                <Text style={[META_TEXT, { marginTop: 2 }]}>
                  {order.fulfillmentType === "delivery" ? "Delivery order" : "Pickup order"}
                </Text>
              </View>
            </View>

            {/* Contact actions: identical neutral buttons. Only the
                WhatsApp glyph keeps its brand green. */}
            <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 }} className="flex-row gap-2">
              {(
                [
                  { key: "call", label: "Call", icon: "call-outline" as const, color: "#0f172a", onPress: handleCall },
                  { key: "wa", label: "WhatsApp", icon: "logo-whatsapp" as const, color: "#16a34a", onPress: handleWhatsApp },
                  ...(order.buyerEmail
                    ? [{
                        key: "mail",
                        label: "Email",
                        icon: "mail-outline" as const,
                        color: "#0f172a",
                        onPress: () =>
                          Linking.openURL(`mailto:${order.buyerEmail}`).catch(() => {
                            toast.show("Couldn't open email app", { type: "warning" });
                          }),
                      }]
                    : []),
                ]
              ).map((btn) => (
                <Pressable
                  key={btn.key}
                  onPress={btn.onPress}
                  className="flex-1 flex-row items-center justify-center active:bg-gray-50"
                  style={{
                    height: 42,
                    borderRadius: 12,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: "rgba(15, 23, 42, 0.18)",
                    backgroundColor: "#ffffff",
                    gap: 6,
                  }}
                >
                  <Ionicons name={btn.icon} size={15} color={btn.color} />
                  <Text
                    style={{
                      fontFamily: "PlusJakartaSans_600SemiBold",
                      fontSize: 13,
                      color: "#0f172a",
                      letterSpacing: -0.1,
                    }}
                  >
                    {btn.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Email row */}
            {order.buyerEmail ? (
              <View
                className="flex-row items-center"
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: HAIRLINE,
                }}
              >
                <Text style={[META_TEXT, { width: 56 }]}>Email</Text>
                <Text numberOfLines={1} style={[BODY_TEXT, { flex: 1 }]}>
                  {order.buyerEmail}
                </Text>
              </View>
            ) : null}

            {/* Delivery address */}
            {order.fulfillmentType === "delivery" ? (
              <View
                className="flex-row items-start"
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: HAIRLINE,
                }}
              >
                <Text style={[META_TEXT, { width: 56, marginTop: 1 }]}>Deliver to</Text>
                <View className="flex-1 min-w-0">
                  <Text style={[BODY_TEXT, { color: "#0f172a", lineHeight: 19 }]}>
                    {order.deliveryAddress}
                  </Text>
                  {(order.lga || order.state) && (
                    <Text style={[META_TEXT, { marginTop: 2 }]}>
                      {order.lga ? `${order.lga}, ` : ""}
                      {order.state}
                    </Text>
                  )}
                </View>
              </View>
            ) : null}
          </View>
        </View>

        {/* === WHEN IT'S NEEDED ===
            Pinned above the items in the largest type on the screen, and
            only rendered when the vendor actually asks for a date. It is
            the one fact here that decides what she does today — sitting
            it in a list next to "is this a gift" would be the difference
            between a cake being baked and not. */}
        {dueDate ? (
          <View className="px-5 mb-4">
            <View className="flex-row items-center bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3.5">
              <Ionicons name="calendar" size={20} color="#d97706" />
              <View className="ml-3 flex-1 min-w-0">
                <Text style={[META_TEXT, { color: "#b45309" }]}>{dueDate.label}</Text>
                <Text className="text-[17px] font-extrabold text-amber-950 tracking-tight mt-0.5">
                  {formatAnswerValue(dueDate)}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        {/* === ITEMS === */}
        <View className="px-5 mb-4">
          <View className="flex-row items-center justify-between mb-2 pl-1">
            <SectionTitle>Items</SectionTitle>
            <Text style={META_TEXT}>
              {order.catalogItems.length} {order.catalogItems.length === 1 ? "item" : "items"}
            </Text>
          </View>

          <View
            className="bg-white overflow-hidden"
            style={CARD_STYLE}
          >
            {order.catalogItems.map((item: any, index: number) => (
              <View
                key={item.id || index}
                className="px-4 py-3.5 flex-row"
                style={{
                  borderTopWidth: index > 0 ? StyleSheet.hairlineWidth : 0,
                  borderTopColor: HAIRLINE,
                }}
              >
                <View
                  className="mr-3 overflow-hidden"
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 12,
                    backgroundColor: "#f1f5f9",
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: HAIRLINE,
                  }}
                >
                  <AppImage
                    uri={item.image}
                    style={{ width: "100%", height: "100%" }}
                  />
                </View>

                <View className="flex-1 justify-center min-w-0">
                  <Text
                    numberOfLines={2}
                    style={{
                      fontFamily: "PlusJakartaSans_600SemiBold",
                      fontSize: 14,
                      color: "#0f172a",
                      letterSpacing: -0.2,
                      marginBottom: 3,
                    }}
                  >
                    {item.name}
                  </Text>
                  <View className="flex-row items-center gap-1.5 flex-wrap">
                    <Text style={META_TEXT}>Qty {item.quantity}</Text>
                    {item.size ? (
                      <View style={{ backgroundColor: "#f1f5f9", paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                        <Text style={[META_TEXT, { color: "#475569" }]}>{item.size}</Text>
                      </View>
                    ) : null}
                    {item.color ? (
                      <View className="flex-row items-center gap-1 bg-gray-50 border border-gray-100 pl-1 pr-2 py-0.5 rounded-md">
                        <View
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: 6,
                            backgroundColor: item.color,
                            borderWidth: isLightHex(item.color) ? 1 : 0,
                            borderColor: "#e5e7eb",
                          }}
                        />
                        <Text className="text-[11px] font-semibold text-gray-600">
                          Color
                        </Text>
                      </View>
                    ) : null}
                    {/* Vendor-defined options for this line. Only ever
                        populated on the new system, so these never
                        collide with the size/colour chips above. */}
                    {(item.selectedOptions ?? []).map(
                      (option: any, oi: number) => (
                        <View
                          key={`${option.type}-${option.value}-${oi}`}
                          style={{ backgroundColor: "#f1f5f9", paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}
                        >
                          <Text style={[META_TEXT, { color: "#475569" }]}>{option.value}</Text>
                        </View>
                      ),
                    )}
                  </View>

                  {/* What the customer said about THIS item. Two cakes
                      in one order each carry their own, which is why
                      these are asked per product rather than once. */}
                  {(item.answers ?? []).length > 0 && (
                    <View className="mt-2 pl-2.5 border-l-2 border-gray-100">
                      {item.answers.map((answer: any, ai: number) => (
                        <View
                          key={`${answer.label}-${ai}`}
                          className="flex-row gap-1.5 mb-0.5"
                        >
                          <Text className="text-[11px] text-gray-400">
                            {answer.label}:
                          </Text>
                          <Text
                            className="text-[11px] font-semibold text-gray-700 flex-1"
                            numberOfLines={3}
                          >
                            {formatAnswerValue(answer)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                <View className="justify-center items-end pl-2">
                  <Text style={STRONG_TEXT}>{formatNgn(item.price * item.quantity)}</Text>
                  {item.quantity > 1 && (
                    <Text style={[META_TEXT, { marginTop: 2 }]}>{formatNgn(item.price)} each</Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* === FROM THE CUSTOMER ===
            Everything they told the vendor at checkout, in the order she
            asked it. Rendered from the snapshot on each answer, so it
            still reads correctly long after she edits the question. */}
        {(orderAnswers.length > 0 || order.customerNote) && (
          <View className="px-5 mb-4">
            <View style={{ marginBottom: 8, paddingLeft: 4 }}><SectionTitle>From the customer</SectionTitle></View>

            <View
              className="bg-white overflow-hidden px-4 py-3.5"
              style={CARD_STYLE}
            >
              {orderAnswers.map((answer: any, index: number) => (
                <View
                  key={`${answer.label}-${index}`}
                  className={index > 0 ? "mt-2.5" : ""}
                >
                  <Text className="text-[11px] text-gray-400">
                    {answer.label}
                  </Text>
                  <Text className="text-[13.5px] font-semibold text-gray-900 mt-0.5">
                    {formatAnswerValue(answer)}
                  </Text>
                </View>
              ))}

              {order.customerNote ? (
                <View
                  className={
                    orderAnswers.length > 0
                      ? "mt-3 pt-3 border-t border-gray-100"
                      : ""
                  }
                >
                  <Text className="text-[11px] text-gray-400">Their note</Text>
                  <Text className="text-[13.5px] text-gray-900 mt-0.5 leading-5">
                    {order.customerNote}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        )}

        {/* === PAYMENT SUMMARY === */}
        <View className="px-5 mb-4">
          <View style={{ marginBottom: 8, paddingLeft: 4 }}><SectionTitle>Payment summary</SectionTitle></View>

          <View
            className="bg-white overflow-hidden"
            style={CARD_STYLE}
          >
            <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14 }}>
              <View className="flex-row items-center justify-between">
                <Text style={BODY_TEXT}>Subtotal</Text>
                <Text style={STRONG_TEXT}>{formatNgn(subtotal)}</Text>
              </View>
              {order.deliveryCharge > 0 && (
                <View className="flex-row items-center justify-between" style={{ marginTop: 10 }}>
                  <Text style={BODY_TEXT}>Delivery</Text>
                  <Text style={STRONG_TEXT}>{formatNgn(order.deliveryCharge)}</Text>
                </View>
              )}
            </View>

            <View
              className="flex-row items-baseline justify-between"
              style={{
                paddingHorizontal: 20,
                paddingVertical: 14,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: HAIRLINE,
              }}
            >
              <Text
                style={{
                  fontFamily: "PlusJakartaSans_600SemiBold",
                  fontSize: 14,
                  color: "#0f172a",
                  letterSpacing: -0.2,
                }}
              >
                Total
              </Text>
              {(() => {
                const money = splitMoney(formatNgn(order.totalPrice));
                return (
                  <View className="flex-row items-baseline">
                    <Text
                      style={{
                        fontFamily: "PlusJakartaSans_700Bold",
                        fontSize: 22,
                        letterSpacing: -0.7,
                        color: "#0f172a",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {money.whole}
                    </Text>
                    {!!money.minor && (
                      <Text
                        style={{
                          fontFamily: "PlusJakartaSans_600SemiBold",
                          fontSize: 13,
                          letterSpacing: -0.2,
                          color: "#94a3b8",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {money.minor}
                      </Text>
                    )}
                  </View>
                );
              })()}
            </View>

            <View
              className="flex-row items-center justify-between"
              style={{
                paddingHorizontal: 20,
                paddingVertical: 12,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: HAIRLINE,
              }}
            >
              <Text style={BODY_TEXT}>Payment</Text>
              <View className="flex-row items-center">
                {/* Auto-confirmed note explains why there is no undo for
                    online payments. */}
                {isPaid && !isManualPayment ? (
                  <Text style={[META_TEXT, { marginRight: 10 }]}>Auto-confirmed</Text>
                ) : null}
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: isPaid ? "#059669" : "#d97706",
                    marginRight: 6,
                  }}
                />
                <Text style={[BODY_TEXT, { color: "#0f172a", fontFamily: "PlusJakartaSans_600SemiBold" }]}>
                  {isPaid ? "Paid" : "Pending"}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* "Let them know" — only after a *manual* payment confirmation.
            Online payments already auto-receipt, so this CTA would be
            redundant there. Persistent (not just a one-shot post-confirm
            toast) so vendors can re-open it if they close the app or want
            to resend. */}
        {isPaid 
        //&& isManualPayment 
        && order.buyerPhone ? (
          <View className="mx-5 mt-4">
            <Pressable
              onPress={handleWhatsAppNotify}
              className="rounded-2xl overflow-hidden flex-row items-center px-4 py-4 active:opacity-90"
              style={{
                backgroundColor: "#ecfdf5",
                borderWidth: 1,
                borderColor: "#a7f3d0",
              }}
            >
              <View
                className="w-11 h-11 rounded-full items-center justify-center mr-3"
                style={{ backgroundColor: "#25D366" }}
              >
                <Ionicons name="logo-whatsapp" size={22} color="white" />
              </View>
              <View className="flex-1">
                <Text className="text-[14px] font-extrabold tracking-tight text-emerald-900">
                  Let {((order.buyerName || "").trim().split(/\s+/)[0]) || "them"} know
                </Text>
                <Text className="text-[11.5px] text-emerald-800/80 mt-0.5">
                  Send a quick WhatsApp confirming payment received and that the order is being processed
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#047857" />
            </Pressable>
          </View>
        ) : null}

        {/* Audit timeline — who did what to this order. Hidden when no
            activity is recorded yet (e.g. brand-new order). */}
        {activity.length > 0 && (
          <View className="mx-5 mt-4">
            <View style={{ marginBottom: 8, paddingLeft: 4 }}><SectionTitle>Activity</SectionTitle></View>
            <View className="bg-white overflow-hidden" style={CARD_STYLE}>
              {activity.slice(0, 5).map((a, i) => (
                <View
                  key={a.id}
                  className={`flex-row items-start px-4 py-3 ${
                    i !== Math.min(activity.length, 5) - 1
                      ? "border-b border-gray-100"
                      : ""
                  }`}
                >
                  <View
                    className="w-7 h-7 rounded-full items-center justify-center mr-3 mt-0.5"
                    style={{
                      backgroundColor:
                        a.action === "payment_confirmed"
                          ? "#ecfdf5"
                          : a.action === "payment_rejected"
                          ? "#fef2f2"
                          : "#eff6ff",
                    }}
                  >
                    <Ionicons
                      name={
                        a.action === "payment_confirmed"
                          ? "checkmark-circle-outline"
                          : a.action === "payment_rejected"
                          ? "close-circle-outline"
                          : "swap-horizontal-outline"
                      }
                      size={14}
                      color={
                        a.action === "payment_confirmed"
                          ? "#047857"
                          : a.action === "payment_rejected"
                          ? "#b91c1c"
                          : "#1d4ed8"
                      }
                    />
                  </View>
                  <View className="flex-1 min-w-0">
                    <Text
                      className="text-[13px] text-gray-900"
                      style={{ fontFamily: "PlusJakartaSans_700Bold" }}
                      numberOfLines={1}
                    >
                      {auditTitle(a)}
                    </Text>
                    <Text
                      className="text-[11.5px] text-gray-500 mt-0.5"
                      numberOfLines={1}
                    >
                      {a.actorName ? `${a.actorName} · ` : ""}
                      {formatRelativeTime(parseBackendDate(a.createdAt))}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Manage entry — edit / delete, ONLY for manually-logged offline
            orders. Real storefront orders never show this. */}
        {isManualEntry && (
          <View className="mx-5 mt-4 mb-2">
            <View style={{ marginBottom: 8, paddingLeft: 4 }}><SectionTitle>Manage entry</SectionTitle></View>
            <View className="flex-row gap-3">
              <Pressable
                onPress={handleEditOrder}
                disabled={deleting}
                className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-gray-200 bg-white py-3.5 active:bg-gray-50"
              >
                <Ionicons name="create-outline" size={18} color="#111827" />
                <Text
                  className="text-[13.5px] text-gray-900"
                  style={{ fontFamily: "PlusJakartaSans_700Bold" }}
                >
                  Edit order
                </Text>
              </Pressable>
              <Pressable
                onPress={handleDeleteOrder}
                disabled={deleting}
                className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-white py-3.5 active:bg-rose-50"
              >
                {deleting ? (
                  <ActivityIndicator size="small" color="#e11d48" />
                ) : (
                  <Ionicons name="trash-outline" size={18} color="#e11d48" />
                )}
                <Text
                  className="text-[13.5px] text-rose-600"
                  style={{ fontFamily: "PlusJakartaSans_700Bold" }}
                >
                  Delete
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>

      {/* === FLOATING ACTION BAR ===
          Forward action advances the order one step. Backward action lets
          the vendor undo a mistake, gated behind a confirm so a stray tap
          on the bottom of the screen doesn't silently rewind status.
          Each action is gated by a permission claim — staff without the
          relevant permission don't see the button at all. */}
      {(() => {
        // Forward action: Pending→Paid needs orders.confirm,
        // Paid→Shipped needs orders.update_status. Anything else means
        // the action shouldn't render for this user.
        const forwardAllowed =
          action?.next === "Paid"
            ? canConfirmPayment && canManuallyConfirm
            : action?.next === "Shipped"
            ? canUpdateStatus
            : true;

        // Backward action: Paid→Pending uses the manual-reject endpoint
        // (orders.reject). Shipped→Paid uses status update.
        const backwardAllowed =
          prevAction?.prev === "Pending"
            ? canRejectPayment && isManualPayment
            : prevAction?.prev === "Paid"
            ? canUpdateStatus
            : false;

        const showForward = !!action && forwardAllowed;
        const showBackward = !!prevAction && backwardAllowed;
        const awaitingCardPayment =
          status === "Pending" && canConfirmPayment && !canManuallyConfirm;
        if (!showForward && !showBackward) {
          if (!awaitingCardPayment) return null;
          return (
            <View
              className="absolute bottom-0 left-0 right-0 px-5 pt-3 pb-7 bg-white border-t border-gray-100"
              style={{
                shadowColor: "#0f172a",
                shadowOffset: { width: 0, height: -4 },
                shadowOpacity: 0.06,
                shadowRadius: 12,
                elevation: 12,
              }}
            >
              <View
                className="flex-row items-center"
                style={{
                  height: 52,
                  borderRadius: 14,
                  paddingHorizontal: 16,
                  backgroundColor: "#f1f5f9",
                }}
              >
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: "#d97706",
                    marginRight: 10,
                  }}
                />
                <View className="flex-1 min-w-0">
                  <Text
                    style={{
                      fontFamily: "PlusJakartaSans_600SemiBold",
                      fontSize: 13,
                      color: "#0f172a",
                      letterSpacing: -0.1,
                    }}
                  >
                    Awaiting card payment
                  </Text>
                  <Text numberOfLines={1} style={[META_TEXT, { marginTop: 1 }]}>
                    Moves to Paid automatically once the customer pays.
                  </Text>
                </View>
              </View>
            </View>
          );
        }

        return (
        <View
          className="absolute bottom-0 left-0 right-0 px-5 pt-3 pb-7 bg-white border-t border-gray-100"
          style={{
            shadowColor: "#0f172a",
            shadowOffset: { width: 0, height: -4 },
            shadowOpacity: 0.06,
            shadowRadius: 12,
            elevation: 12,
          }}
        >
          <View className="flex-row gap-2">
            {showBackward && prevAction ? (
              <Pressable
                disabled={statusUpdating}
                onPress={() => {
                  Alert.alert(
                    "Move order back?",
                    `This will set the order status back to ${prevAction.prev}. Use this if you marked the order ${status} by mistake.`,
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Move back",
                        style: "destructive",
                        onPress: () => revertTo(prevAction.prev),
                      },
                    ]
                  );
                }}
                className={`${
                  showForward ? "" : "flex-1"
                } rounded-2xl py-4 px-4 flex-row items-center justify-center gap-1.5 border border-gray-200 bg-white active:bg-gray-50 ${
                  statusUpdating ? "opacity-50" : ""
                }`}
              >
                <Ionicons name="arrow-undo" size={15} color="#475569" />
                <Text className="text-gray-700 font-extrabold text-[13.5px]">
                  {showForward ? "Undo" : prevAction.label}
                </Text>
              </Pressable>
            ) : null}

            {showForward && action ? (
              <Pressable
                disabled={statusUpdating}
                onPress={() => {
                  // Manual mark-as-paid runs through the confirm popover
                  // → success modal flow so the vendor double-checks
                  // before the customer gets a WhatsApp confirmation.
                  // Mark-as-shipped (and any non-manual mark-as-paid,
                  // though that's currently impossible) goes through
                  // immediately.
                  if (action.next === "Paid" && isManualPayment) {
                    setConfirmManualPaidOpen(true);
                  } else {
                    advanceTo(action.next);
                  }
                }}
                className={`flex-1 rounded-2xl py-4 flex-row items-center justify-center gap-2 active:opacity-90 ${
                  statusUpdating ? "opacity-60" : ""
                }`}
                style={{
                  backgroundColor: STATUS_TONE[action.next].accent,
                }}
              >
                {statusUpdating ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <>
                    {action.icon ? (
                      <Ionicons name={action.icon} size={18} color="white" />
                    ) : null}
                    <Text className="text-white font-extrabold text-[15px] tracking-tight">
                      {action.label}
                    </Text>
                  </>
                )}
              </Pressable>
            ) : null}
          </View>
        </View>
        );
      })()}

      <AlertDialog
        visible={actionError != null}
        onClose={() => setActionError(null)}
        title="Couldn't update the order"
        message={actionError ?? ""}
        severity="error"
        primaryAction={{ label: "OK", onPress: () => setActionError(null), primary: true }}
      />

      {/* === CONFIRM MANUAL PAYMENT POPOVER ===
          Defensive step before flipping a manual order to Paid. Vendors
          should reach this only after eyeballing their bank app and
          confirming the transfer cleared. We use a custom Modal (not
          Alert.alert) so the visual is on-brand and consistent with the
          success modal that follows. */}
      <Modal
        visible={confirmManualPaidOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!statusUpdating) setConfirmManualPaidOpen(false);
        }}
      >
        <Pressable
          onPress={() => {
            if (!statusUpdating) setConfirmManualPaidOpen(false);
          }}
          className="flex-1 items-center justify-center px-6"
          style={{ backgroundColor: "rgba(15,23,42,0.55)" }}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            className="w-full bg-white rounded-3xl p-6"
            style={{
              shadowColor: "#0f172a",
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.2,
              shadowRadius: 24,
              elevation: 12,
            }}
          >
            <View
              className="w-12 h-12 rounded-full items-center justify-center self-center mb-4"
              style={{ backgroundColor: "#fef3c7" }}
            >
              <Ionicons name="cash-outline" size={22} color="#b45309" />
            </View>
            <Text className="text-center text-[18px] font-extrabold text-gray-900 tracking-tight">
              Confirm payment received?
            </Text>
            <Text className="text-center text-[13px] text-gray-600 mt-2 leading-[19px]">
              Make sure {formatNgn(order.totalPrice)} has cleared in your bank account before confirming. The customer will get a WhatsApp confirmation right after.
            </Text>

            <View className="flex-row gap-2 mt-5">
              <Pressable
                onPress={() => {
                  if (!statusUpdating) setConfirmManualPaidOpen(false);
                }}
                disabled={statusUpdating}
                className={`flex-1 h-12 rounded-2xl items-center justify-center border border-gray-200 bg-white active:bg-gray-50 ${
                  statusUpdating ? "opacity-50" : ""
                }`}
              >
                <Text className="text-gray-700 font-extrabold text-[14px]">
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  const ok = await advanceTo("Paid", { silent: true });
                  setConfirmManualPaidOpen(false);
                  if (ok) setPaymentConfirmedOpen(true);
                }}
                disabled={statusUpdating}
                className={`flex-1 h-12 rounded-2xl items-center justify-center flex-row gap-2 ${
                  statusUpdating ? "opacity-60" : ""
                }`}
                style={{ backgroundColor: "#059669" }}
              >
                {statusUpdating ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={16} color="white" />
                    <Text className="text-white font-extrabold text-[14px]">
                      Confirm
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* === PAYMENT CONFIRMED SUCCESS MODAL ===
          Celebratory acknowledgement after a manual confirm + a one-tap
          shortcut to message the buyer on WhatsApp. The persistent
          in-page CTA ("Let them know") still hangs around afterwards in
          case the vendor wants to resend. */}
      <Modal
        visible={paymentConfirmedOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPaymentConfirmedOpen(false)}
      >
        <Pressable
          onPress={() => setPaymentConfirmedOpen(false)}
          className="flex-1 items-center justify-center px-6"
          style={{ backgroundColor: "rgba(15,23,42,0.55)" }}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            className="w-full bg-white rounded-3xl p-6"
            style={{
              shadowColor: "#0f172a",
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.2,
              shadowRadius: 24,
              elevation: 12,
            }}
          >
            <View
              className="w-14 h-14 rounded-full items-center justify-center self-center mb-4"
              style={{ backgroundColor: "#d1fae5" }}
            >
              <Ionicons name="checkmark-circle" size={32} color="#059669" />
            </View>
            <Text className="text-center text-[19px] font-extrabold text-gray-900 tracking-tight">
              Payment confirmed!
            </Text>
            <Text className="text-center text-[13px] text-gray-600 mt-2 leading-[19px]">
              {order.orderNumber ? `Order #${order.orderNumber} is now ` : "This order is now "}
              marked as paid and ready to be processed.
            </Text>

            {order.buyerPhone ? (
              <Pressable
                onPress={() => {
                  setPaymentConfirmedOpen(false);
                  handleWhatsAppNotify();
                }}
                className="mt-5 h-13 rounded-2xl flex-row items-center justify-center gap-2 px-4 py-4"
                style={{
                  backgroundColor: "#25D366",
                  shadowColor: "#25D366",
                  shadowOffset: { width: 0, height: 6 },
                  shadowOpacity: 0.25,
                  shadowRadius: 12,
                  elevation: 6,
                }}
              >
                <Ionicons name="logo-whatsapp" size={18} color="white" />
                <Text className="text-white font-extrabold text-[14.5px] tracking-tight">
                  Let {((order.buyerName || "").trim().split(/\s+/)[0]) || "them"} know on WhatsApp
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => setPaymentConfirmedOpen(false)}
              className="mt-3 h-12 rounded-2xl items-center justify-center"
            >
              <Text className="text-gray-500 font-bold text-[13.5px]">
                Done
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
