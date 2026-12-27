import { View, Text, Pressable, ScrollView } from "react-native";
import { useEffect, useState } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useVendor } from "../../context/VendorContext";
import { BottomSheet, BottomSheetFooter } from "./BottomSheet";

interface Props {
  visible: boolean;
  onClose: () => void;
}

/**
 * Storefront display currencies. Prices stay in naira everywhere the
 * vendor sees them and in every payout; this only lets customers
 * *view* prices in another currency, converted at Orderly's rate.
 * Mirrors the web's manage-storefront "Currencies" section; the codes
 * must match the API's StorefrontCurrencies list.
 */

interface CurrencyOption {
  code: string;
  flag: string;
  name: string;
  symbol: string;
}

const BASE: CurrencyOption = { code: "NGN", flag: "🇳🇬", name: "Nigerian Naira", symbol: "₦" };
const FOREIGN: CurrencyOption[] = [
  { code: "USD", flag: "🇺🇸", name: "US Dollar", symbol: "$" },
  { code: "GBP", flag: "🇬🇧", name: "British Pound", symbol: "£" },
];

export default function CurrenciesModal({ visible, onClose }: Props) {
  const { updateVendorSettings, storeData } = useVendor();
  const [selected, setSelected] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setSelected((storeData?.displayCurrencies ?? []).map((c) => c.toUpperCase()));
    setEnabled(storeData?.currencySwitcherEnabled !== false);
  }, [visible, storeData?.displayCurrencies, storeData?.currencySwitcherEnabled]);

  const toggle = (code: string) =>
    setSelected((cur) =>
      cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code],
    );

  const handleSave = async () => {
    if (!storeData) return;
    setSaving(true);
    try {
      await updateVendorSettings({
        displayCurrencies: selected,
        currencySwitcherEnabled: enabled,
      });
      onClose();
    } catch (e) {
      console.error("Failed to save currencies:", e);
    } finally {
      setSaving(false);
    }
  };

  const Row = ({
    option,
    on,
    locked,
    onPress,
  }: {
    option: CurrencyOption;
    on: boolean;
    locked?: boolean;
    onPress?: () => void;
  }) => (
    <Pressable
      onPress={onPress}
      disabled={locked}
      className={`flex-row items-center rounded-2xl border px-4 py-4 mb-3 ${
        on ? "border-[#0080ff] bg-blue-50/60" : "border-gray-200 bg-white"
      }`}
    >
      <View className="w-12 h-12 rounded-xl bg-white border border-gray-100 items-center justify-center mr-3.5">
        <Text style={{ fontSize: 26 }}>{option.flag}</Text>
      </View>
      <View className="flex-1 pr-3">
        <Text className="text-[16px] font-bold text-gray-900">{option.name}</Text>
        <Text className="text-[12.5px] text-gray-500 mt-0.5">
          {option.code} · {option.symbol}
          {locked ? " · Always on" : ""}
        </Text>
      </View>
      {locked ? (
        <View className="rounded-full bg-gray-900 px-2.5 py-1">
          <Text className="text-[10px] font-extrabold tracking-wide text-white">BASE</Text>
        </View>
      ) : (
        <View
          className={`w-[46px] h-[28px] rounded-full p-[3px] ${on ? "bg-[#0080ff]" : "bg-gray-200"}`}
        >
          <View
            className={`w-[22px] h-[22px] rounded-full bg-white ${on ? "ml-auto" : ""}`}
            style={{
              shadowColor: "#0f172a",
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.15,
              shadowRadius: 2,
              elevation: 2,
            }}
          />
        </View>
      )}
    </Pressable>
  );

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Currencies"
      subtitle="What customers can view prices in"
      height="80%"
    >
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28 }}
        showsVerticalScrollIndicator={false}
      >
        <Text className="text-[12.5px] leading-5 text-gray-500 mb-4">
          Your prices stay in naira and you are always paid in naira. Switching a
          currency on adds it to a picker on your storefront, so customers abroad
          can see what things cost in money they know.
        </Text>

        <Pressable
          onPress={() => setEnabled((v) => !v)}
          className={`flex-row items-center rounded-2xl border-2 px-4 py-4 mb-4 ${
            enabled ? "border-emerald-200 bg-emerald-50/50" : "border-gray-200 bg-white"
          }`}
        >
          <View
            className={`w-12 h-12 rounded-xl items-center justify-center mr-3.5 ${
              enabled ? "bg-emerald-100" : "bg-gray-100"
            }`}
          >
            <Ionicons
              name={enabled ? "eye-outline" : "eye-off-outline"}
              size={22}
              color={enabled ? "#059669" : "#6b7280"}
            />
          </View>
          <View className="flex-1 pr-3">
            <Text className="text-[15px] font-bold text-gray-900">
              Show currency picker on storefront
            </Text>
            <Text className="text-[12px] leading-[17px] text-gray-500 mt-0.5">
              {enabled
                ? "Visitors see a flag pill in your header."
                : "Hidden. Everyone sees naira only."}
            </Text>
          </View>
          <View
            className={`w-[46px] h-[28px] rounded-full p-[3px] ${enabled ? "bg-[#0080ff]" : "bg-gray-200"}`}
          >
            <View className={`w-[22px] h-[22px] rounded-full bg-white ${enabled ? "ml-auto" : ""}`} />
          </View>
        </Pressable>

        <View style={{ opacity: enabled ? 1 : 0.45 }} pointerEvents={enabled ? "auto" : "none"}>
        <Row option={BASE} on locked />

        <View className="flex-row items-center gap-3 my-1.5">
          <View className="flex-1 h-px bg-gray-100" />
          <Text className="text-[10.5px] font-bold tracking-[0.12em] text-gray-400 uppercase">
            Also show
          </Text>
          <View className="flex-1 h-px bg-gray-100" />
        </View>

        <View className="mt-3">
          {FOREIGN.map((o) => (
            <Row
              key={o.code}
              option={o}
              on={selected.includes(o.code)}
              onPress={() => toggle(o.code)}
            />
          ))}
        </View>

        </View>

        <View className="flex-row items-start gap-2.5 rounded-2xl bg-gray-50 border border-gray-100 px-4 py-3.5 mt-2">
          <Ionicons name="information-circle-outline" size={18} color="#6b7280" />
          <Text className="flex-1 text-[12px] leading-[18px] text-gray-500">
            Conversions use Orderly's daily rate. At checkout the customer still
            pays the naira amount; their bank converts it at its own rate.
          </Text>
        </View>
      </ScrollView>

      <BottomSheetFooter
        onCancel={onClose}
        onSave={handleSave}
        loading={saving}
        saveLabel="Save currencies"
      />
    </BottomSheet>
  );
}
