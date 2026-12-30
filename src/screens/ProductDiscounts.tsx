import {
  View,
  Text,
  Pressable,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Platform,
  Alert,
} from "react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import { useToast } from "react-native-toast-notifications";

import { ScreenHeader } from "../components/ScreenHeader";
import { FeatureLockedView } from "../components/FeatureLockedView";
import { useFeatures } from "../hooks/useFeatures";
import { FEATURES } from "../lib/features";
import { AppImage } from "../components/AppImage";
import { BottomSheet } from "../components/BottomSheet";
import ProductPickerSheet from "../components/ProductPickerSheet";
import { DiscountPercentSheet } from "../components/DiscountPercentSheet";
import { useVendor } from "../../context/VendorContext";
import { useInvalidateProducts } from "../hooks/useProducts";
import { formatNaira } from "../lib/format";
import {
  applyCategoryDiscount,
  applyGlobalDiscount,
  applyProductDiscountBulk,
  clearProductDiscounts,
  getProductDiscounts,
} from "../api/vendor/vendor.api";
import type {
  CategoryDiscountSummary,
  ProductDiscountOverview,
  ProductDiscountRow,
} from "../api/vendor/vendor.types";

const cardShadow = {
  shadowColor: "#0f172a",
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.05,
  shadowRadius: 14,
  elevation: 2,
} as const;

const haptic = () => {
  if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
};

const discounted = (price: number, pct: number) =>
  Math.max(0, Math.round(price * (1 - pct / 100)));

type SheetTarget =
  | { kind: "store" }
  | { kind: "add"; ids: string[] }
  | { kind: "edit"; ids: string[]; current: number | null }
  | { kind: "category"; category: CategoryDiscountSummary };

/**
 * Discounts — store-wide and per product. Mirrors web
 * /vendor/product-discounts.
 *
 *   - Store-wide card: one percentage off every product.
 *   - Product list: every product carrying its own percentage. Tap rows
 *     to select several, then change or remove them together from the
 *     bar at the bottom. The pencil edits one.
 *   - "Discount products": pick products (search + tick, paged through
 *     the whole catalog), type the percentage once, saved through the
 *     bulk endpoint.
 *   - "By category": pick one of the vendor's categories, type the
 *     percentage once, and every product in it gets it.
 *
 * A product's own discount replaces the store-wide one; they never
 * stack. The API applies the same rule at checkout.
 */
export default function ProductDiscounts() {
  const toast = useToast();
  const { storeData, fetchVendorData } = useVendor();
  // Plan gate on the editor. Discounts already applied keep showing on
  // the storefront on a lower plan; the write endpoints reject too.
  const { has, isReady } = useFeatures();
  const locked = isReady && !has(FEATURES.PRODUCT_DISCOUNTS);
  const invalidateProducts = useInvalidateProducts();

  const [overview, setOverview] = useState<ProductDiscountOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);

  const load = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setOverview(await getProductDiscounts());
    } catch (err: any) {
      toast.show(err?.message || "Couldn't load discounts", { type: "danger" });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([load(true), fetchVendorData()]);
    setRefreshing(false);
  }, [load, fetchVendorData]);

  // Store-wide value: the store record is the source of truth and the
  // overview echoes it. Prefer whichever is fresher.
  const storePct =
    overview?.storeWidePercent ?? (Number(storeData?.discountOnAllProducts) || 0);
  const products = overview?.products ?? [];
  const categories = overview?.categories ?? [];
  const ownCount = products.length;
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const selectedRows = useMemo(
    () => Array.from(selected).map((id) => byId.get(id)).filter(Boolean) as ProductDiscountRow[],
    [selected, byId],
  );

  const toggle = (id: string) => {
    haptic();
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** One write path for add / edit / remove. `pct` 0 removes. */
  const writeBulk = async (ids: string[], pct: number) => {
    if (saving) return false;
    setSaving(true);
    try {
      const r = await applyProductDiscountBulk({ catalogItemIds: ids, discountValue: pct });
      // Optimistic shape; the reload replaces it with server truth
      // (titles, images for products added from the picker).
      setOverview((prev) => {
        if (!prev) return prev;
        const idSet = new Set(ids);
        return {
          ...prev,
          products: prev.products
            .filter((p) => !(pct <= 0 && idSet.has(p.id)))
            .map((p) => (idSet.has(p.id) ? { ...p, percentDiscount: pct } : p)),
        };
      });
      setSelected((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      toast.show(r.message, { type: "success" });
      invalidateProducts();
      void load(true);
      return true;
    } catch (err: any) {
      toast.show(err?.message || "Couldn't update the discount", { type: "danger" });
      return false;
    } finally {
      setSaving(false);
    }
  };

  /** Category write. The affected products aren't known client-side, so
   *  the list is reloaded from the server rather than patched. */
  const writeCategory = async (categoryId: number, pct: number) => {
    if (saving) return false;
    setSaving(true);
    try {
      const r = await applyCategoryDiscount({ categoryId, discountValue: pct });
      setSelected(new Set());
      toast.show(r.message, { type: "success" });
      invalidateProducts();
      await load(true);
      return true;
    } catch (err: any) {
      toast.show(err?.message || "Couldn't update the discount", { type: "danger" });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const writeStoreWide = async (pct: number) => {
    if (saving) return false;
    setSaving(true);
    try {
      await applyGlobalDiscount(pct);
      setOverview((prev) => (prev ? { ...prev, storeWidePercent: pct > 0 ? pct : null } : prev));
      toast.show(pct > 0 ? `${pct}% off every product` : "Store-wide discount removed", {
        type: "success",
      });
      invalidateProducts();
      await fetchVendorData();
      return true;
    } catch (err: any) {
      toast.show(err?.message || "Couldn't update the discount", { type: "danger" });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const confirmRemoveAll = () => {
    haptic();
    Alert.alert(
      "Remove every product discount?",
      `${ownCount} ${ownCount === 1 ? "product goes" : "products go"} back to the store-wide discount${
        storePct > 0 ? ` of ${storePct}%` : ""
      }. Nothing else changes.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove all",
          style: "destructive",
          onPress: async () => {
            setSaving(true);
            try {
              const r = await clearProductDiscounts();
              setOverview((prev) => (prev ? { ...prev, products: [] } : prev));
              setSelected(new Set());
              toast.show(r.message, { type: "success" });
              invalidateProducts();
              void load(true);
            } catch (err: any) {
              toast.show(err?.message || "Couldn't remove the discounts", { type: "danger" });
            } finally {
              setSaving(false);
            }
          },
        },
      ],
    );
  };

  const confirmRemoveSelection = () => {
    haptic();
    const n = selected.size;
    Alert.alert(
      `Remove discount from ${n} ${n === 1 ? "product" : "products"}?`,
      storePct > 0
        ? `They go back to the store-wide ${storePct}% discount.`
        : "They go back to full price.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => void writeBulk(Array.from(selected), 0),
        },
      ],
    );
  };

  // Sheet copy for whichever target is open.
  const productSheet = sheet && (sheet.kind === "add" || sheet.kind === "edit") ? sheet : null;
  const categorySheet = sheet?.kind === "category" ? sheet.category : null;
  const sheetRows = productSheet
    ? (productSheet.ids.map((id) => byId.get(id)).filter(Boolean) as ProductDiscountRow[])
    : [];
  const sheetCount = productSheet ? productSheet.ids.length : 0;

  return (
    <View className="flex-1 bg-gray-50">
      <ScreenHeader title="Discounts" />

      {locked ? (
        <FeatureLockedView
          feature={FEATURES.PRODUCT_DISCOUNTS}
          headline="Discounts are a plan feature"
        />
      ) : loading && !overview ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#2563eb" />
        </View>
      ) : (
        <>
          <ScrollView
            className="flex-1"
            contentContainerStyle={{ padding: 16, paddingBottom: 140 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          >
            {/* ── Store-wide ───────────────────────────────── */}
            <View
              className="rounded-3xl bg-gray-950 px-5 py-5 overflow-hidden"
              style={{
                shadowColor: "#0f172a",
                shadowOffset: { width: 0, height: 14 },
                shadowOpacity: 0.25,
                shadowRadius: 24,
                elevation: 6,
              }}
            >
              <View
                pointerEvents="none"
                className="absolute -right-10 -top-16 w-48 h-48 rounded-full"
                style={{ backgroundColor: storePct > 0 ? "#34d399" : "#60a5fa", opacity: 0.18 }}
              />
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <View className="w-9 h-9 rounded-xl bg-white/10 items-center justify-center">
                    <Ionicons name="storefront-outline" size={17} color="#fff" />
                  </View>
                  <Text className="text-[11px] font-bold uppercase tracking-[1.2px] text-white/60">
                    Store-wide discount
                  </Text>
                </View>
                <View
                  className={`px-2.5 py-1 rounded-full ${
                    storePct > 0 ? "bg-emerald-400/20" : "bg-white/10"
                  }`}
                >
                  <Text
                    className={`text-[10px] font-extrabold uppercase tracking-wider ${
                      storePct > 0 ? "text-emerald-300" : "text-white/60"
                    }`}
                  >
                    {storePct > 0 ? "Live" : "Off"}
                  </Text>
                </View>
              </View>

              <View className="flex-row items-end mt-5">
                <Text
                  className="text-white text-[54px] leading-[56px] tracking-tight"
                  style={{ fontFamily: "PlusJakartaSans_800ExtraBold" }}
                >
                  {storePct}
                </Text>
                <Text
                  className="text-white/50 text-[26px] leading-[44px] ml-0.5"
                  style={{ fontFamily: "PlusJakartaSans_800ExtraBold" }}
                >
                  %
                </Text>
              </View>
              <Text className="text-[12.5px] text-white/60 mt-1">
                off every product without its own discount
              </Text>

              <View className="flex-row gap-2 mt-5">
                <Pressable
                  onPress={() => {
                    haptic();
                    setSheet({ kind: "store" });
                  }}
                  className="h-10 px-4 rounded-full bg-white items-center justify-center flex-row gap-1.5 active:bg-gray-100"
                >
                  <Ionicons name={storePct > 0 ? "pencil" : "add"} size={14} color="#111827" />
                  <Text className="text-gray-900 text-[12.5px] font-extrabold">
                    {storePct > 0 ? "Change" : "Set a discount"}
                  </Text>
                </Pressable>
                {storePct > 0 && (
                  <Pressable
                    onPress={() => {
                      haptic();
                      Alert.alert(
                        "Remove the store-wide discount?",
                        "Products with their own discount keep it. Everything else goes back to full price.",
                        [
                          { text: "Cancel", style: "cancel" },
                          { text: "Remove", style: "destructive", onPress: () => void writeStoreWide(0) },
                        ],
                      );
                    }}
                    disabled={saving}
                    className="h-10 px-4 rounded-full border border-white/20 items-center justify-center flex-row gap-1.5 active:bg-white/10"
                  >
                    <Ionicons name="refresh-outline" size={14} color="#fff" />
                    <Text className="text-white text-[12.5px] font-bold">Remove</Text>
                  </Pressable>
                )}
              </View>
            </View>

            {/* ── Overview + rule ───────────────────────────── */}
            <View className="bg-white rounded-3xl border border-gray-100 p-4 mt-4" style={cardShadow}>
              <View className="flex-row items-center">
                <View className="w-10 h-10 rounded-xl bg-blue-50 items-center justify-center mr-3">
                  <Ionicons name="pricetags-outline" size={18} color="#2563eb" />
                </View>
                <View className="flex-1">
                  <Text
                    className="text-gray-900 text-[20px] leading-[24px]"
                    style={{ fontFamily: "PlusJakartaSans_800ExtraBold" }}
                  >
                    {ownCount}
                    <Text className="text-gray-400 text-[13px]"> of {overview?.totalProducts ?? 0}</Text>
                  </Text>
                  <Text className="text-[12px] text-gray-500">
                    {ownCount === 1 ? "product has its own discount" : "products have their own discount"}
                  </Text>
                </View>
              </View>
              <View className="bg-gray-50 rounded-2xl px-3.5 py-3 mt-3">
                <Text className="text-[12px] text-gray-600 leading-[18px]">
                  A product&apos;s own discount{" "}
                  <Text className="font-bold text-gray-900">replaces</Text> the store-wide one.
                  The two never stack, so the price on the card is the price at checkout.
                </Text>
              </View>
            </View>

            {/* ── Product list ──────────────────────────────── */}
            <View className="flex-row items-end justify-between mt-6 mb-2 px-1">
              <View className="flex-1 pr-3">
                <Text
                  className="text-gray-900 text-[15px]"
                  style={{ fontFamily: "PlusJakartaSans_700Bold" }}
                >
                  Products with their own discount
                </Text>
                {ownCount > 0 && (
                  <Text className="text-[11.5px] text-gray-500 mt-0.5">
                    Tap rows to select several, then change or remove them together.
                  </Text>
                )}
              </View>
              {ownCount > 0 && (
                <Pressable
                  onPress={confirmRemoveAll}
                  disabled={saving}
                  hitSlop={6}
                  className="h-8 px-3 rounded-full border border-gray-200 bg-white items-center justify-center active:bg-rose-50"
                >
                  <Text className="text-[11.5px] font-bold text-gray-600">Remove all</Text>
                </Pressable>
              )}
            </View>

            {ownCount === 0 ? (
              <View className="bg-white rounded-3xl border border-gray-100 items-center px-8 py-12" style={cardShadow}>
                <View className="w-14 h-14 rounded-2xl bg-blue-50 items-center justify-center mb-4">
                  <Ionicons name="pricetags-outline" size={22} color="#2563eb" />
                </View>
                <Text
                  className="text-gray-900 text-[15px] text-center"
                  style={{ fontFamily: "PlusJakartaSans_700Bold" }}
                >
                  No product-specific discounts yet
                </Text>
                <Text className="text-gray-500 text-[12.5px] mt-1.5 text-center leading-[18px]">
                  Pick a few products, or a whole category, type a percentage once, and it
                  lands on all of them. Great for clearing stock or pushing a new line.
                </Text>
                <View className="flex-row flex-wrap justify-center gap-2 mt-5">
                  <Pressable
                    onPress={() => {
                      haptic();
                      setPickerOpen(true);
                    }}
                    className="h-10 px-5 rounded-full bg-blue-600 items-center justify-center flex-row gap-1.5 active:bg-blue-700"
                  >
                    <Ionicons name="add" size={16} color="#fff" />
                    <Text className="text-white font-bold text-[13px]">Discount products</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      haptic();
                      setCategoryOpen(true);
                    }}
                    className="h-10 px-4 rounded-full border border-gray-200 bg-white items-center justify-center flex-row gap-1.5 active:bg-gray-50"
                  >
                    <Ionicons name="layers-outline" size={15} color="#111827" />
                    <Text className="text-gray-900 font-bold text-[13px]">By category</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View className="bg-white rounded-3xl border border-gray-100 overflow-hidden" style={cardShadow}>
                {products.map((p, idx) => {
                  const active = selected.has(p.id);
                  const now = discounted(p.price, p.percentDiscount);
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() => toggle(p.id)}
                      className={`flex-row items-center px-4 py-3 ${
                        idx !== products.length - 1 ? "border-b border-gray-100" : ""
                      } ${active ? "bg-blue-50/60" : "active:bg-gray-50"}`}
                    >
                      <View
                        className={`w-5 h-5 rounded-full items-center justify-center mr-3 ${
                          active ? "bg-blue-600" : "border border-gray-300 bg-white"
                        }`}
                      >
                        {active && <Ionicons name="checkmark" size={12} color="#fff" />}
                      </View>
                      <View className="w-11 h-11 rounded-xl bg-gray-100 overflow-hidden mr-3">
                        {p.image ? (
                          <AppImage uri={p.image} style={{ width: "100%", height: "100%" }} />
                        ) : (
                          <View className="w-full h-full items-center justify-center">
                            <Ionicons name="cube-outline" size={16} color="#94a3b8" />
                          </View>
                        )}
                      </View>
                      <View className="flex-1 min-w-0 pr-2">
                        <Text
                          className="text-[13.5px] text-gray-900"
                          numberOfLines={1}
                          style={{ fontFamily: "PlusJakartaSans_700Bold" }}
                        >
                          {p.title}
                        </Text>
                        <View className="flex-row items-center gap-2 mt-0.5">
                          <Text className="text-[12px] font-bold text-gray-900">{formatNaira(now)}</Text>
                          <Text className="text-[12px] text-gray-400 line-through">
                            {formatNaira(p.price)}
                          </Text>
                          {p.catalogCategoryName ? (
                            <Text className="text-[11.5px] text-gray-400 flex-shrink" numberOfLines={1}>
                              · {p.catalogCategoryName}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      <View className="bg-emerald-50 px-2 py-0.5 rounded-full mr-1">
                        <Text className="text-[11px] font-extrabold text-emerald-700">
                          −{p.percentDiscount}%
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          haptic();
                          setSheet({ kind: "edit", ids: [p.id], current: p.percentDiscount });
                        }}
                        hitSlop={8}
                        className="w-8 h-8 rounded-full items-center justify-center active:bg-gray-100"
                        accessibilityLabel={`Change discount on ${p.title}`}
                      >
                        <Ionicons name="pencil-outline" size={15} color="#9ca3af" />
                      </Pressable>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </ScrollView>

          {/* ── Selection bar / FAB ───────────────────────── */}
          {selected.size > 0 ? (
            <View
              className="absolute left-4 right-4 bottom-8 rounded-2xl bg-gray-900 flex-row items-center px-3 py-2.5"
              style={{
                shadowColor: "#0f172a",
                shadowOffset: { width: 0, height: 10 },
                shadowOpacity: 0.3,
                shadowRadius: 18,
                elevation: 8,
                gap: 8,
              }}
            >
              <Text className="flex-1 text-white text-[13px] font-semibold" numberOfLines={1}>
                {selected.size} selected
              </Text>
              <Pressable
                onPress={() => {
                  haptic();
                  setSheet({
                    kind: "edit",
                    ids: Array.from(selected),
                    current:
                      selectedRows.length > 0 &&
                      selectedRows.every((r) => r.percentDiscount === selectedRows[0].percentDiscount)
                        ? selectedRows[0].percentDiscount
                        : null,
                  });
                }}
                className="h-9 px-3.5 rounded-full bg-white items-center justify-center flex-row gap-1.5 active:bg-gray-100"
              >
                <Ionicons name="pricetag-outline" size={13} color="#111827" />
                <Text className="text-gray-900 text-[12.5px] font-extrabold">Change</Text>
              </Pressable>
              <Pressable
                onPress={confirmRemoveSelection}
                disabled={saving}
                className="h-9 px-3.5 rounded-full border border-white/20 items-center justify-center flex-row gap-1.5 active:bg-white/10"
              >
                <Ionicons name="trash-outline" size={13} color="#fff" />
                <Text className="text-white text-[12.5px] font-bold">Remove</Text>
              </Pressable>
              <Pressable
                onPress={() => setSelected(new Set())}
                hitSlop={8}
                className="w-9 h-9 rounded-full items-center justify-center active:bg-white/10"
                accessibilityLabel="Clear selection"
              >
                <Ionicons name="close" size={16} color="rgba(255,255,255,0.75)" />
              </Pressable>
            </View>
          ) : (
            <View
              pointerEvents="box-none"
              className="absolute bottom-8 right-5 left-5 flex-row items-center justify-end"
              style={{ gap: 10 }}
            >
              <Pressable
                onPress={() => {
                  haptic();
                  setCategoryOpen(true);
                }}
                className="rounded-full bg-white border border-gray-200 flex-row items-center justify-center px-4 active:bg-gray-50"
                style={{
                  height: 52,
                  gap: 6,
                  shadowColor: "#0f172a",
                  shadowOffset: { width: 0, height: 6 },
                  shadowOpacity: 0.12,
                  shadowRadius: 10,
                  elevation: 4,
                }}
              >
                <Ionicons name="layers-outline" size={17} color="#111827" />
                <Text className="text-gray-900 font-bold text-[13.5px]">By category</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  haptic();
                  setPickerOpen(true);
                }}
                className="rounded-full bg-blue-600 flex-row items-center justify-center px-5"
                style={{
                  height: 52,
                  gap: 6,
                  shadowColor: "#2563eb",
                  shadowOffset: { width: 0, height: 6 },
                  shadowOpacity: 0.3,
                  shadowRadius: 10,
                  elevation: 6,
                }}
              >
                <Ionicons name="add" size={20} color="white" />
                <Text className="text-white font-bold text-[14px]">Discount products</Text>
              </Pressable>
            </View>
          )}
        </>
      )}

      {/* ── Flows ────────────────────────────────────────── */}
      {pickerOpen && (
        <ProductPickerSheet
          selectedIds={[]}
          title="Discount products"
          subtitle="Tick the products, then set the percentage once"
          doneLabel="Next"
          showDiscounts
          onClose={() => setPickerOpen(false)}
          onChange={(ids) => {
            if (ids.length > 0) setSheet({ kind: "add", ids });
          }}
        />
      )}

      <DiscountPercentSheet
        visible={sheet?.kind === "store"}
        onClose={() => setSheet(null)}
        title="Store-wide discount"
        subtitle="Off every product without its own discount"
        initialValue={storePct}
        currentValue={storePct}
        count={1}
        scopeNote="Products with their own discount keep it. This changes everything else."
        applyLabel={storePct > 0 ? "Update discount" : "Apply to every product"}
        removeLabel={`Remove current ${storePct}% discount`}
        loading={saving}
        onApply={async (pct) => {
          if (await writeStoreWide(pct)) setSheet(null);
        }}
        onRemove={async () => {
          if (await writeStoreWide(0)) setSheet(null);
        }}
      />

      <DiscountPercentSheet
        visible={productSheet != null}
        onClose={() => setSheet(null)}
        title={productSheet?.kind === "add" ? "Set the discount" : "Change the discount"}
        subtitle={
          sheetCount > 0
            ? `Applies to ${sheetCount} ${sheetCount === 1 ? "product" : "products"}${
                productSheet?.kind === "edit" && productSheet.current == null && sheetCount > 1
                  ? " with different discounts today"
                  : ""
              }`
            : undefined
        }
        initialValue={productSheet?.kind === "edit" ? productSheet.current : null}
        currentValue={productSheet?.kind === "edit" ? productSheet.current ?? 1 : 0}
        samplePrice={sheetRows[0]?.price ?? 10000}
        sampleTitle={sheetRows[0]?.title}
        count={sheetCount}
        scopeNote={
          storePct > 0
            ? `This replaces the store-wide ${storePct}% on ${sheetCount === 1 ? "this product" : "these products"}. Everything else keeps it.`
            : undefined
        }
        applyLabel={`Apply to ${sheetCount} ${sheetCount === 1 ? "product" : "products"}`}
        removeLabel="Remove their own discount"
        loading={saving}
        onApply={async (pct) => {
          if (productSheet && (await writeBulk(productSheet.ids, pct))) setSheet(null);
        }}
        onRemove={
          productSheet?.kind === "edit"
            ? async () => {
                if (await writeBulk(productSheet.ids, 0)) setSheet(null);
              }
            : undefined
        }
      />

      <DiscountPercentSheet
        visible={categorySheet != null}
        onClose={() => setSheet(null)}
        title={categorySheet ? `Discount ${categorySheet.name}` : "Discount category"}
        subtitle={
          categorySheet
            ? `Every product in this category, ${categorySheet.productCount} today${
                categorySheet.discountedCount > 0
                  ? `, ${categorySheet.discountedCount} already discounted`
                  : ""
              }`
            : undefined
        }
        initialValue={null}
        currentValue={categorySheet && categorySheet.discountedCount > 0 ? 1 : 0}
        count={categorySheet?.productCount ?? 1}
        scopeNote={
          categorySheet
            ? `Products in ${categorySheet.name} that already carry their own discount move to this one too${
                storePct > 0 ? `, and it replaces the store-wide ${storePct}% on all of them` : ""
              }.`
            : undefined
        }
        applyLabel={categorySheet ? `Apply to ${categorySheet.name}` : "Apply"}
        removeLabel="Remove their own discounts"
        loading={saving}
        onApply={async (pct) => {
          if (categorySheet && (await writeCategory(categorySheet.id, pct))) setSheet(null);
        }}
        onRemove={
          categorySheet && categorySheet.discountedCount > 0
            ? async () => {
                if (await writeCategory(categorySheet.id, 0)) setSheet(null);
              }
            : undefined
        }
      />

      <CategoryPickerSheet
        visible={categoryOpen}
        categories={categories}
        onClose={() => setCategoryOpen(false)}
        onPick={(category) => {
          setCategoryOpen(false);
          // Let the picker's modal finish closing before the next sheet
          // slides in; two RN modals animating at once can drop one.
          setTimeout(() => setSheet({ kind: "category", category }), 250);
        }}
      />
    </View>
  );
}

/* ── Category picker ─────────────────────────────────────────── */

function CategoryPickerSheet({
  visible,
  categories,
  onClose,
  onPick,
}: {
  visible: boolean;
  categories: CategoryDiscountSummary[];
  onClose: () => void;
  onPick: (category: CategoryDiscountSummary) => void;
}) {
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Discount a category"
      subtitle="One percentage for every product in it"
      height={categories.length > 5 ? "80%" : undefined}
      style={categories.length > 5 ? undefined : { maxHeight: "80%" }}
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
      >
        {categories.length === 0 ? (
          <View className="items-center px-6 py-12">
            <View className="w-14 h-14 rounded-2xl bg-gray-100 items-center justify-center mb-4">
              <Ionicons name="layers-outline" size={22} color="#6b7280" />
            </View>
            <Text
              className="text-gray-900 text-[15px] text-center"
              style={{ fontFamily: "PlusJakartaSans_700Bold" }}
            >
              No categories yet
            </Text>
            <Text className="text-gray-500 text-[12.5px] mt-1.5 text-center leading-[18px]">
              Group your products into categories from the Products screen, then come back
              here to discount a whole group at once.
            </Text>
          </View>
        ) : (
          categories.map((c) => {
            const empty = c.productCount === 0;
            return (
              <Pressable
                key={c.id}
                onPress={() => {
                  if (empty) return;
                  haptic();
                  onPick(c);
                }}
                disabled={empty}
                className={`flex-row items-center bg-white rounded-2xl border border-gray-100 px-3 py-3 mb-2 active:bg-gray-50 ${
                  empty ? "opacity-50" : ""
                }`}
              >
                <View className="w-10 h-10 rounded-xl bg-gray-100 items-center justify-center mr-3">
                  <Ionicons name="layers-outline" size={17} color="#6b7280" />
                </View>
                <View className="flex-1 min-w-0 pr-2">
                  <Text
                    className="text-[13.5px] text-gray-900"
                    numberOfLines={1}
                    style={{ fontFamily: "PlusJakartaSans_700Bold" }}
                  >
                    {c.name}
                  </Text>
                  <Text className="text-[12px] text-gray-500 mt-0.5">
                    {empty
                      ? "No products yet"
                      : `${c.productCount} ${c.productCount === 1 ? "product" : "products"}`}
                    {c.discountedCount > 0 ? (
                      <Text className="text-emerald-700"> · {c.discountedCount} discounted</Text>
                    ) : null}
                  </Text>
                </View>
                {!empty && <Ionicons name="chevron-forward" size={16} color="#cbd5e1" />}
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </BottomSheet>
  );
}
