import { View, Text, Pressable, ScrollView, TextInput, StyleSheet, Platform } from "react-native";
import { useEffect, useMemo, useState } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import { useVendor } from "../../context/VendorContext";
import { setWhatsappCheckoutNumber } from "../api/vendor/vendor.api";
import {
  formatWhatsappNumber,
  normaliseWhatsappNumber,
  resolveWhatsappNumber,
} from "../lib/whatsappNumber";
import { BottomSheet, BottomSheetFooter } from "./BottomSheet";

interface Props {
  visible: boolean;
  onClose: () => void;
}

/**
 * Storefront WhatsApp chat button. Two decisions, saved together:
 *
 *   1. Show the floating button on the storefront. On for every store
 *      by default; off removes it from every page.
 *   2. Which number it opens. Blank falls back to the store phone, then
 *      the account phone, in the same order the API uses. The number is
 *      the one WhatsApp checkout also hands customers to.
 *
 * Whatever the vendor types (+234…, 0805…, 805…) is normalised exactly
 * as the API does it and echoed back before saving, so there is never a
 * surprise about where customers land.
 */

const HAIRLINE = "rgba(15, 23, 42, 0.10)";
const CARD_STYLE = {
  borderRadius: 20,
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: HAIRLINE,
  backgroundColor: "#ffffff",
  shadowColor: "#0f172a",
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.03,
  shadowRadius: 8,
  elevation: 1,
} as const;
const META_TEXT = {
  fontFamily: "PlusJakartaSans_500Medium",
  fontSize: 12,
  color: "#94a3b8",
  letterSpacing: -0.1,
} as const;
const BODY_TEXT = {
  fontFamily: "PlusJakartaSans_500Medium",
  fontSize: 13,
  lineHeight: 19,
  color: "#475569",
  letterSpacing: -0.1,
} as const;
const ROW_TITLE = {
  fontFamily: "PlusJakartaSans_600SemiBold",
  fontSize: 15,
  color: "#0f172a",
  letterSpacing: -0.2,
} as const;

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <Text
      style={{
        fontFamily: "PlusJakartaSans_600SemiBold",
        fontSize: 13,
        color: "#64748b",
        letterSpacing: -0.1,
        marginBottom: 8,
        marginTop: 20,
        paddingHorizontal: 4,
      }}
    >
      {children}
    </Text>
  );
}

/** Crafted switch: 46×28 track, 22px knob, no native control. */
function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <Pressable
      onPress={() => {
        if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
        onToggle();
      }}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      style={{
        width: 46,
        height: 28,
        borderRadius: 14,
        padding: 3,
        backgroundColor: on ? "#2563eb" : "#e2e8f0",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          backgroundColor: "#ffffff",
          alignSelf: on ? "flex-end" : "flex-start",
          shadowColor: "#0f172a",
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: 0.18,
          shadowRadius: 2,
          elevation: 2,
        }}
      />
    </Pressable>
  );
}

export default function WhatsappChatModal({ visible, onClose }: Props) {
  const { updateVendorSettings, storeData } = useVendor();
  const [enabled, setEnabled] = useState(true);
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const storedEnabled = storeData?.whatsappContactEnabled !== false;
  const storedDedicated = storeData?.whatsappCheckoutNumber?.trim() || null;

  useEffect(() => {
    if (!visible) return;
    setEnabled(storedEnabled);
    setInput(storedDedicated ? formatWhatsappNumber(storedDedicated) : "");
    setError(null);
  }, [visible, storedEnabled, storedDedicated]);

  // What a blank field falls back to, same order as the API.
  const fallback = useMemo(
    () => resolveWhatsappNumber([storeData?.phone, storeData?.userPhoneNumber]),
    [storeData?.phone, storeData?.userPhoneNumber],
  );

  const typed = input.trim();
  const normalised = typed ? normaliseWhatsappNumber(typed) : null;
  const invalid = typed.length > 0 && normalised == null;
  const effective = normalised ?? (typed ? null : fallback);
  const numberChanged = (normalised ?? null) !== (storedDedicated ?? null);
  const isDirty = enabled !== storedEnabled || numberChanged;

  const handleSave = async () => {
    if (!storeData || invalid) return;
    setSaving(true);
    setError(null);
    try {
      if (numberChanged) {
        await setWhatsappCheckoutNumber(normalised);
      }
      // Always goes through the shared update so the context refetches
      // and the resolved number on the Manage store row refreshes.
      await updateVendorSettings({ whatsappContactEnabled: enabled });
      onClose();
    } catch (e: any) {
      setError(e?.message || "Couldn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="WhatsApp chat"
      subtitle="A chat button on your storefront"
      height="82%"
    >
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[BODY_TEXT, { marginBottom: 16 }]}>
          A green WhatsApp button sits bottom-right on every page of your store.
          Customers tap it and land in a chat with you, with a short greeting that
          names your store.
        </Text>

        {/* On / off */}
        <View style={CARD_STYLE}>
          <View
            className="flex-row items-center"
            style={{ paddingHorizontal: 16, paddingVertical: 14 }}
          >
            <Ionicons
              name="logo-whatsapp"
              size={20}
              color={enabled ? "#0f172a" : "#94a3b8"}
              style={{ width: 24, marginRight: 12 }}
            />
            <View className="flex-1 min-w-0" style={{ paddingRight: 12 }}>
              <Text style={ROW_TITLE}>Show chat button</Text>
              <Text style={[META_TEXT, { marginTop: 2 }]}>
                {enabled ? "Every page except checkout" : "Hidden from your storefront"}
              </Text>
            </View>
            <Toggle on={enabled} onToggle={() => setEnabled((v) => !v)} />
          </View>
        </View>

        {/* Number */}
        <View style={{ opacity: enabled ? 1 : 0.45 }} pointerEvents={enabled ? "auto" : "none"}>
          <SectionTitle>Number customers reach</SectionTitle>
          <View style={[CARD_STYLE, { paddingHorizontal: 16, paddingVertical: 14 }]}>
            <View
              className="flex-row items-center"
              style={{
                height: 46,
                borderRadius: 12,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: invalid ? "#fca5a5" : "rgba(15, 23, 42, 0.18)",
                paddingHorizontal: 12,
                backgroundColor: "#ffffff",
              }}
            >
              <Ionicons name="logo-whatsapp" size={17} color="#25D366" style={{ marginRight: 10 }} />
              <TextInput
                value={input}
                onChangeText={(t) => {
                  setInput(t);
                  if (error) setError(null);
                }}
                placeholder={
                  fallback ? `Blank uses ${formatWhatsappNumber(fallback)}` : "e.g. +234 805 904 1385"
                }
                placeholderTextColor="#94a3b8"
                keyboardType="phone-pad"
                autoComplete="tel"
                returnKeyType="done"
                style={{
                  flex: 1,
                  height: 46,
                  fontFamily: "PlusJakartaSans_600SemiBold",
                  fontSize: 15,
                  color: "#0f172a",
                  letterSpacing: -0.2,
                  paddingVertical: 0,
                }}
              />
              {typed.length > 0 && (
                <Pressable onPress={() => setInput("")} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color="#cbd5e1" />
                </Pressable>
              )}
            </View>

            <View className="flex-row items-start" style={{ marginTop: 10 }}>
              {invalid ? (
                <>
                  <Ionicons name="alert-circle-outline" size={14} color="#b91c1c" style={{ marginTop: 2, marginRight: 6 }} />
                  <Text style={[BODY_TEXT, { flex: 1, fontSize: 12, lineHeight: 17, color: "#b91c1c" }]}>
                    We can't recognise this number. Include the country code, like +234 805 904 1385.
                  </Text>
                </>
              ) : effective ? (
                <>
                  <View
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: "#059669",
                      marginTop: 6,
                      marginRight: 8,
                    }}
                  />
                  <Text style={[BODY_TEXT, { flex: 1, fontSize: 12, lineHeight: 17 }]}>
                    Customers will message{" "}
                    <Text style={{ fontFamily: "PlusJakartaSans_600SemiBold", color: "#0f172a" }}>
                      {formatWhatsappNumber(effective)}
                    </Text>
                    {!typed && fallback ? " (your store phone)" : ""}.
                  </Text>
                </>
              ) : (
                <>
                  <Ionicons name="alert-circle-outline" size={14} color="#b45309" style={{ marginTop: 2, marginRight: 6 }} />
                  <Text style={[BODY_TEXT, { flex: 1, fontSize: 12, lineHeight: 17, color: "#b45309" }]}>
                    No usable number on file. Add the one you have WhatsApp installed on,
                    or the button stays hidden.
                  </Text>
                </>
              )}
            </View>

            <Text style={[META_TEXT, { marginTop: 12, lineHeight: 17 }]}>
              Any format works: +234 805…, 0805…, or 805…. We keep the digits WhatsApp
              needs. This is also the number WhatsApp checkout uses.
            </Text>
          </View>
        </View>

        {error ? (
          <View
            className="flex-row items-start"
            style={{
              marginTop: 16,
              paddingHorizontal: 14,
              paddingVertical: 12,
              borderRadius: 14,
              backgroundColor: "#fef2f2",
            }}
          >
            <Ionicons name="alert-circle-outline" size={16} color="#b91c1c" style={{ marginTop: 1, marginRight: 8 }} />
            <Text style={[BODY_TEXT, { flex: 1, color: "#b91c1c" }]}>{error}</Text>
          </View>
        ) : null}
      </ScrollView>

      <BottomSheetFooter
        onCancel={onClose}
        onSave={handleSave}
        loading={saving}
        saveDisabled={!isDirty || invalid}
        saveLabel="Save"
      />
    </BottomSheet>
  );
}
