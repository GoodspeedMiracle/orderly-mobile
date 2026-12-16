import { View, Text, TextInput, Pressable, ScrollView, Platform } from "react-native";
import { useEffect, useState } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";

import { BottomSheet, BottomSheetFooter } from "./BottomSheet";
import { formatNaira } from "../lib/format";

const PRESETS = [5, 10, 15, 20, 25, 50] as const;
export const MAX_DISCOUNT_PERCENT = 90;

const haptic = () => {
  if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
};

/**
 * Calculator-style sheet for typing one percentage. Used by the
 * Discounts screen for the store-wide value and for a product
 * selection alike; the copy adapts through props so the vendor always
 * reads what the number lands on.
 */
export function DiscountPercentSheet({
  visible,
  onClose,
  title,
  subtitle,
  initialValue,
  currentValue,
  samplePrice = 10000,
  sampleTitle,
  count = 1,
  scopeNote,
  applyLabel,
  removeLabel,
  loading = false,
  onApply,
  onRemove,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Pre-filled number when editing. */
  initialValue?: number | null;
  /** When > 0 the sheet offers a Remove action. */
  currentValue?: number | null;
  /** Price the live preview is worked on. */
  samplePrice?: number;
  sampleTitle?: string;
  /** How many products the value lands on (copy only). */
  count?: number;
  /** One line under the preview explaining the reach of the change. */
  scopeNote?: string;
  applyLabel?: string;
  removeLabel?: string;
  loading?: boolean;
  onApply: (pct: number) => void | Promise<void>;
  onRemove?: () => void | Promise<void>;
}) {
  const [value, setValue] = useState("");

  useEffect(() => {
    if (visible) {
      setValue(initialValue && initialValue > 0 ? String(initialValue) : "");
    }
  }, [visible, initialValue]);

  const parsed = Number(value);
  const isValid =
    Number.isFinite(parsed) && parsed >= 1 && parsed <= MAX_DISCOUNT_PERCENT;
  const discountNum = isValid ? parsed : 0;
  const sampleDiscounted = Math.round(samplePrice * (1 - discountNum / 100));
  const sampleSaved = samplePrice - sampleDiscounted;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      height="82%"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
      >
        <View
          className="mt-4 mb-5 rounded-3xl border border-gray-100 bg-white px-5 py-6 items-center"
          style={{
            shadowColor: "#0f172a",
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.05,
            shadowRadius: 12,
            elevation: 2,
          }}
        >
          <Text className="text-[11px] font-bold text-gray-400 uppercase tracking-[1.2px] mb-3">
            Percentage off
          </Text>
          <View className="flex-row items-baseline">
            <TextInput
              value={value}
              onChangeText={(v) => setValue(v.replace(/[^0-9.]/g, ""))}
              placeholder="0"
              keyboardType="numeric"
              className="text-[64px] font-extrabold text-gray-900 tracking-tight"
              style={{
                minWidth: 100,
                textAlign: "center",
                paddingVertical: 0,
                lineHeight: 72,
              }}
              placeholderTextColor="#cbd5e1"
              autoFocus
              maxLength={4}
            />
            <Text className="text-[36px] font-extrabold text-gray-300 tracking-tight ml-1">
              %
            </Text>
          </View>
          {value.length > 0 && !isValid && (
            <View className="flex-row items-center gap-1.5 mt-2">
              <Ionicons name="alert-circle" size={14} color="#dc2626" />
              <Text className="text-[11.5px] font-semibold text-rose-600">
                Enter a value between 1 and {MAX_DISCOUNT_PERCENT}
              </Text>
            </View>
          )}
        </View>

        <Text className="text-[11px] font-bold text-gray-400 uppercase tracking-[1.2px] mb-2">
          Quick picks
        </Text>
        <View className="flex-row flex-wrap gap-2 mb-5">
          {PRESETS.map((preset) => {
            const active = value === String(preset);
            return (
              <Pressable
                key={preset}
                onPress={() => {
                  haptic();
                  setValue(String(preset));
                }}
                className={`px-4 h-10 rounded-full border ${
                  active ? "bg-gray-900 border-gray-900" : "bg-white border-gray-200"
                }`}
                style={{ justifyContent: "center" }}
              >
                <Text
                  className={`text-[13px] font-bold ${
                    active ? "text-white" : "text-gray-700"
                  }`}
                >
                  {preset}%
                </Text>
              </Pressable>
            );
          })}
        </View>

        {discountNum > 0 ? (
          <View className="rounded-2xl bg-emerald-50 border border-emerald-100 px-4 py-4">
            <Text className="text-[11px] font-bold text-emerald-700 uppercase tracking-[1.2px] mb-2">
              Preview
            </Text>
            <Text className="text-[13px] text-emerald-900 leading-[20px]">
              {sampleTitle ? (
                <>
                  <Text className="font-extrabold">{sampleTitle}</Text> goes from{" "}
                </>
              ) : (
                <>A product priced at </>
              )}
              <Text className="font-extrabold">{formatNaira(samplePrice)}</Text>
              {sampleTitle ? " to " : " will sell for "}
              <Text className="font-extrabold">{formatNaira(sampleDiscounted)}</Text>
              {count > 1 ? `, and the other ${count - 1} follow.` : "."}
            </Text>
            <View className="flex-row items-center gap-2 mt-2">
              <View className="bg-emerald-600 px-2 py-0.5 rounded-full">
                <Text className="text-[10px] font-extrabold text-white tracking-wider">
                  −{discountNum}%
                </Text>
              </View>
              <Text className="text-[12px] text-emerald-800 font-semibold">
                Customer saves {formatNaira(sampleSaved)}
              </Text>
            </View>
          </View>
        ) : (
          <View className="rounded-2xl bg-gray-50 border border-gray-100 px-4 py-4 flex-row items-start gap-3">
            <Ionicons name="bulb-outline" size={18} color="#6b7280" />
            <Text className="text-[12px] text-gray-600 leading-[18px] flex-1">
              Pick a preset or type a number to see the new price before you
              save.
            </Text>
          </View>
        )}

        {scopeNote ? (
          <View className="bg-amber-50/60 border border-amber-100 rounded-2xl px-4 py-3 flex-row items-start gap-3 mt-3">
            <Ionicons name="information-circle-outline" size={16} color="#d97706" />
            <Text className="text-[12px] text-amber-800 leading-[18px] flex-1">
              {scopeNote}
            </Text>
          </View>
        ) : null}

        {onRemove && (currentValue ?? 0) > 0 && (
          <Pressable
            onPress={() => {
              haptic();
              void onRemove();
            }}
            disabled={loading}
            className="mt-3 h-12 rounded-2xl border border-rose-100 bg-white items-center justify-center flex-row gap-2 active:bg-rose-50"
          >
            <Ionicons name="trash-outline" size={15} color="#dc2626" />
            <Text className="text-rose-600 text-[14px] font-extrabold">
              {removeLabel ?? `Remove current ${currentValue}% discount`}
            </Text>
          </Pressable>
        )}
      </ScrollView>

      <BottomSheetFooter
        onCancel={onClose}
        onSave={() => {
          if (!isValid) return;
          haptic();
          void onApply(parsed);
        }}
        saveLabel={applyLabel ?? ((currentValue ?? 0) > 0 ? "Update discount" : "Apply discount")}
        loading={loading}
        saveDisabled={!isValid}
      />
    </BottomSheet>
  );
}
