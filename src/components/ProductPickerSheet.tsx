import {
  View,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
  FlatList,
} from "react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";

import { useProducts } from "../hooks/useProducts";
import { AppImage } from "./AppImage";
import { formatNaira } from "../lib/format";

/**
 * Pick products from the whole catalog.
 *
 * Deliberately the same interaction as the product picker in Log order:
 * a full screen, a search box at the top, a list of rows, tap a row and
 * it ticks. A vendor who has ever logged an offline order already knows
 * this screen, so there is nothing new to learn.
 *
 * The list is paged, not capped: a vendor with 200 products can walk
 * every page without typing a search, and the ticks carry across pages.
 *
 * Selections are held locally and only handed back on Done, so a vendor
 * who taps through six products and changes their mind can close without
 * having half-applied the change.
 */
const PAGE_SIZE = 30;

export default function ProductPickerSheet({
  selectedIds,
  onClose,
  onChange,
  title = "Pick products",
  subtitle = "This question shows on the ones you tick",
  doneLabel = "Done",
  showDiscounts = false,
}: {
  selectedIds: string[];
  onClose: () => void;
  onChange: (ids: string[]) => void;
  /** Header copy. Defaults describe the order-questions use. */
  title?: string;
  subtitle?: string;
  /** Verb on the footer button, e.g. "Next" when a step follows. */
  doneLabel?: string;
  /** Show the discount a product already carries on its row, so the
   *  vendor can see what is on and knowingly override it. */
  showDiscounts?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  // Mounted only while open, so the initial selection is just initial
  // state — no reset effect, and no chance of going stale between
  // openings.
  const [picked, setPicked] = useState<string[]>(selectedIds);
  const listRef = useRef<FlatList>(null);

  // 300ms matches the Log order picker: short enough to feel instant,
  // long enough to collapse a typing burst into one request. A new
  // search always starts from page 1.
  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedSearch(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(handle);
  }, [query]);

  const {
    data: productsData,
    isPending: isLoading,
    isFetching,
  } = useProducts({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
  });

  const products = useMemo(
    () => productsData?.data ?? [],
    [productsData?.data],
  );
  const totalCount = productsData?.totalCount ?? 0;
  const totalPages = Math.max(
    1,
    productsData?.totalPages ?? Math.ceil(totalCount / PAGE_SIZE),
  );
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  const pickedOnPage = products.filter((p) => pickedSet.has(p.id)).length;
  const pageFullySelected = products.length > 0 && pickedOnPage === products.length;

  const toggle = (id: string) =>
    setPicked((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );

  const toggleAllOnPage = () =>
    setPicked((prev) => {
      const ids = products.map((p) => p.id);
      if (pageFullySelected) {
        const drop = new Set(ids);
        return prev.filter((id) => !drop.has(id));
      }
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return Array.from(next);
    });

  const goTo = (next: number) => {
    const clamped = Math.min(totalPages, Math.max(1, next));
    if (clamped === page) return;
    setPage(clamped);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const rangeStart = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(page * PAGE_SIZE, totalCount);

  return (
    <View className="absolute inset-0 bg-white">
      <SafeAreaView edges={["top"]} className="flex-1">
        <View className="bg-white px-5 py-3 border-b border-gray-100 flex-row items-center">
          <Pressable
            onPress={onClose}
            hitSlop={8}
            className="w-10 h-10 rounded-full items-center justify-center bg-gray-50 mr-3 active:bg-gray-100"
          >
            <Ionicons name="close" size={20} color="#111827" />
          </Pressable>
          <View className="flex-1 min-w-0">
            <Text
              className="text-[16px] text-gray-900"
              style={{ fontFamily: "PlusJakartaSans_700Bold" }}
            >
              {title}
            </Text>
            <Text className="text-[11.5px] text-gray-500">{subtitle}</Text>
          </View>
        </View>

        <View className="px-4 pt-3">
          <View className="flex-row items-center bg-white rounded-2xl border border-gray-100 px-3 py-2.5">
            <Ionicons name="search" size={16} color="#94a3b8" />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search products"
              placeholderTextColor="#9ca3af"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              className="flex-1 ml-2 text-[14px] text-gray-900"
              style={{ fontFamily: "PlusJakartaSans_500Medium" }}
            />
            {isFetching && query.trim().length > 0 ? (
              <ActivityIndicator size="small" color="#94a3b8" />
            ) : query.length > 0 ? (
              <Pressable
                onPress={() => setQuery("")}
                hitSlop={8}
                className="w-6 h-6 rounded-full bg-gray-100 items-center justify-center"
              >
                <Ionicons name="close" size={12} color="#64748b" />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Page summary + select-all for the page, so the vendor always
            knows where they are in the catalog. */}
        {!isLoading && totalCount > 0 && (
          <View className="flex-row items-center justify-between px-5 pt-3 pb-1">
            <Pressable
              onPress={toggleAllOnPage}
              hitSlop={6}
              className="flex-row items-center gap-2 active:opacity-70"
            >
              <View
                className={`w-[18px] h-[18px] rounded-full items-center justify-center ${
                  pageFullySelected ? "bg-blue-600" : "border border-gray-300 bg-white"
                }`}
              >
                {pageFullySelected && (
                  <Ionicons name="checkmark" size={11} color="#fff" />
                )}
              </View>
              <Text className="text-[12px] font-semibold text-gray-600">
                {pageFullySelected ? "Unselect page" : "Select page"}
              </Text>
            </Pressable>
            <Text className="text-[11.5px] text-gray-500">
              {rangeStart}–{rangeEnd} of {totalCount}
            </Text>
          </View>
        )}

        {isLoading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator size="large" color="#2563eb" />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={products}
            keyExtractor={(item) => item.id}
            style={{ opacity: isFetching ? 0.6 : 1 }}
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingTop: 10,
              paddingBottom: 24,
            }}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const active = pickedSet.has(item.id);
              const own = Number(item.percentDiscount ?? 0);
              return (
                <Pressable
                  onPress={() => toggle(item.id)}
                  className={`flex-row items-center bg-white rounded-2xl border px-3 py-2.5 mb-2 active:bg-gray-50 ${
                    active ? "border-blue-200 bg-blue-50/40" : "border-gray-100"
                  }`}
                >
                  <View className="w-12 h-12 rounded-xl bg-gray-100 overflow-hidden mr-3">
                    {item.image ? (
                      <AppImage
                        uri={item.image}
                        style={{ width: "100%", height: "100%" }}
                      />
                    ) : (
                      <View className="w-full h-full items-center justify-center">
                        <Ionicons name="cube-outline" size={18} color="#94a3b8" />
                      </View>
                    )}
                  </View>
                  <View className="flex-1 min-w-0 pr-2">
                    <Text
                      className="text-[13.5px] text-gray-900"
                      numberOfLines={1}
                      style={{ fontFamily: "PlusJakartaSans_700Bold" }}
                    >
                      {item.title}
                    </Text>
                    <Text className="text-[12px] text-gray-500 mt-0.5" numberOfLines={1}>
                      {formatNaira(item.price)}
                      {item.catalogCategoryName ? (
                        <Text className="text-gray-400"> · {item.catalogCategoryName}</Text>
                      ) : null}
                    </Text>
                  </View>
                  {showDiscounts && own > 0 && (
                    <View className="bg-emerald-50 px-2 py-0.5 rounded-full mr-2">
                      <Text className="text-[11px] font-extrabold text-emerald-700">
                        −{own}%
                      </Text>
                    </View>
                  )}
                  <View
                    className={`w-7 h-7 rounded-full items-center justify-center ${
                      active ? "bg-blue-600" : "border border-gray-200"
                    }`}
                  >
                    {active && (
                      <Ionicons name="checkmark" size={14} color="#fff" />
                    )}
                  </View>
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <View className="items-center justify-center py-12">
                <Ionicons name="cube-outline" size={28} color="#cbd5e1" />
                <Text className="text-[13px] text-gray-500 mt-2">
                  {debouncedSearch
                    ? `No products match "${debouncedSearch}".`
                    : "You haven't added any products yet."}
                </Text>
              </View>
            }
          />
        )}

        {/* Pager. Only when there is more than one page, so a small
            catalog keeps the simple picker it always had. */}
        {!isLoading && totalPages > 1 && (
          <View className="flex-row items-center justify-between px-5 py-2.5 border-t border-gray-100 bg-white">
            <Pressable
              onPress={() => goTo(page - 1)}
              disabled={page <= 1 || isFetching}
              className={`h-9 flex-row items-center pl-2 pr-3.5 rounded-full border border-gray-200 active:bg-gray-50 ${
                page <= 1 ? "opacity-40" : ""
              }`}
            >
              <Ionicons name="chevron-back" size={16} color="#374151" />
              <Text className="text-[12.5px] font-bold text-gray-700 ml-0.5">Previous</Text>
            </Pressable>
            <Text className="text-[12px] font-semibold text-gray-500">
              Page {page} of {totalPages}
            </Text>
            <Pressable
              onPress={() => goTo(page + 1)}
              disabled={page >= totalPages || isFetching}
              className={`h-9 flex-row items-center pl-3.5 pr-2 rounded-full border border-gray-200 active:bg-gray-50 ${
                page >= totalPages ? "opacity-40" : ""
              }`}
            >
              <Text className="text-[12.5px] font-bold text-gray-700 mr-0.5">Next</Text>
              <Ionicons name="chevron-forward" size={16} color="#374151" />
            </Pressable>
          </View>
        )}

        <View className="bg-white px-5 py-4 border-t border-gray-100">
          <Pressable
            onPress={() => {
              onChange(picked);
              onClose();
            }}
            className="rounded-xl bg-gray-900 py-3.5 items-center active:bg-gray-800"
          >
            <Text
              className="text-[14px] text-white"
              style={{ fontFamily: "PlusJakartaSans_700Bold" }}
            >
              {picked.length === 0
                ? doneLabel
                : `${doneLabel} · ${picked.length} product${
                    picked.length === 1 ? "" : "s"
                  }`}
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}
