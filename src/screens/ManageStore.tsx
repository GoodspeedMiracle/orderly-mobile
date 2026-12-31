import {
  View,
  Text,
  Pressable,
  ScrollView,
  Platform,
  Linking,
  Alert,
  Clipboard,
  ActivityIndicator,
  StyleSheet,
} from "react-native";
import { useState, useMemo } from "react";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import Svg, { Circle } from "react-native-svg";

import { RootStackParamList } from "../navigation/types";
import { useVendor } from "../../context/VendorContext";
import { ScreenHeader } from "../components/ScreenHeader";
import { AppImage } from "../components/AppImage";

import HeroSectionModal from "../components/HeroSectionModal";
import AboutSectionModal from "../components/AboutSectionModal";
import StoreLogoModal from "../components/StoreLogoModal";
import BrandAssetsModal from "../components/BrandAssetsModal";
import ThemeLayoutModal from "../components/ThemeAndLayout";
import TypographyModal from "../components/TypographyModal";
import CurrenciesModal from "../components/CurrenciesModal";
import WhatsappChatModal from "../components/WhatsappChatModal";
import { formatWhatsappNumber } from "../lib/whatsappNumber";
import ContactUsSectionModal from "../components/ContactUsModal";
import CustomerReviewsModal from "../components/CustomerReviewsModal";
import FeaturedProductsModal from "../components/FeaturedProductsModal";
import PopularCategoriesModal from "../components/PopularCategoriesModal";
import PromoSocialModal from "../components/PromoSocialModal";
import WhyChooseUsModal from "../components/WhyChooseUsModal";
import { FeaturePaywallSheet } from "../components/FeaturePaywallSheet";
import { useFeatures } from "../hooks/useFeatures";
import { FEATURES, FeatureKey } from "../lib/features";

type ScreenNavigationProp = NativeStackNavigationProp<RootStackParamList>;

type TabKey = "sections" | "branding";

type SectionTone = "blue" | "purple" | "emerald" | "pink" | "orange" | "cyan";

// Shared card chrome, identical to the rest of the app.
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
const META_TEXT = {
  fontFamily: "PlusJakartaSans_500Medium",
  fontSize: 12,
  color: "#94a3b8",
  letterSpacing: -0.1,
} as const;

function SectionTitle({ children, top }: { children: React.ReactNode; top?: boolean }) {
  return (
    <Text
      style={{
        fontFamily: "PlusJakartaSans_600SemiBold",
        fontSize: 13,
        color: "#64748b",
        letterSpacing: -0.1,
        marginBottom: 8,
        marginTop: top ? 24 : 0,
        paddingHorizontal: 4,
      }}
    >
      {children}
    </Text>
  );
}

interface SectionRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  tone: SectionTone;
  configured: boolean;
  preview?: React.ReactNode;
  onPress: () => void;
  /** When true, the row replaces the SET/EMPTY badge with an UPGRADE pill,
   *  dims the icon, and lets the parent intercept the tap to surface a
   *  paywall instead of opening the underlying editor. The press handler
   *  itself is unchanged — gate the action in the parent's onPress. */
  locked?: boolean;
  /** First row in a group draws no top hairline. */
  first?: boolean;
}

function SectionRow({
  icon,
  title,
  subtitle,
  configured,
  preview,
  onPress,
  locked,
  first,
}: SectionRowProps) {
  const handlePress = () => {
    if (Platform.OS === "ios") {
      Haptics.selectionAsync().catch(() => {});
    }
    onPress();
  };

  return (
    <Pressable onPress={handlePress} className="active:bg-gray-50" style={{ paddingLeft: 16, paddingRight: 12 }}>
      <View
        className="flex-row items-center"
        style={{
          paddingVertical: 14,
          borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
          borderTopColor: HAIRLINE,
        }}
      >
        <Ionicons
          name={icon}
          size={19}
          color={locked ? "#cbd5e1" : "#0f172a"}
          style={{ width: 24, marginRight: 12 }}
        />

        <View className="flex-1 min-w-0">
          <Text
            numberOfLines={1}
            style={{
              fontFamily: "PlusJakartaSans_600SemiBold",
              fontSize: 15,
              color: locked ? "#64748b" : "#0f172a",
              letterSpacing: -0.2,
            }}
          >
            {title}
          </Text>
          <Text numberOfLines={1} style={[META_TEXT, { marginTop: 2 }]}>
            {subtitle}
          </Text>
        </View>

        {preview ? <View style={{ marginLeft: 12 }}>{preview}</View> : null}

        {/* Status reads as a value on the right, like a settings row. */}
        <View className="flex-row items-center" style={{ marginLeft: 12 }}>
          {locked ? (
            <>
              <Ionicons name="lock-closed-outline" size={12} color="#94a3b8" />
              <Text style={[META_TEXT, { marginLeft: 4 }]}>Upgrade</Text>
            </>
          ) : (
            <>
              <View
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: configured ? "#059669" : "#cbd5e1",
                  marginRight: 6,
                }}
              />
              <Text style={[META_TEXT, { color: configured ? "#475569" : "#94a3b8" }]}>
                {configured ? "Set" : "Not set"}
              </Text>
            </>
          )}
          <Ionicons name="chevron-forward" size={15} color="#cbd5e1" style={{ marginLeft: 6 }} />
        </View>
      </View>
    </Pressable>
  );
}

/**
 * Circular setup-completion indicator shown in the store identity card.
 * Turns emerald once every available section is configured. Purely a
 * summary of `configured` flags — carries no logic of its own.
 */
function CompletionRing({
  pct,
  size = 48,
  stroke = 3.5,
}: {
  pct: number;
  size?: number;
  stroke?: number;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  const complete = clamped >= 100;
  const color = complete ? "#059669" : "#0f172a";

  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="rgba(15, 23, 42, 0.08)"
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          fill="none"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View className="absolute items-center justify-center">
        {complete ? (
          <Ionicons name="checkmark" size={18} color={color} />
        ) : (
          <Text
            style={{
              fontFamily: "PlusJakartaSans_700Bold",
              fontSize: 12,
              color,
              letterSpacing: -0.3,
              fontVariant: ["tabular-nums"],
            }}
          >
            {clamped}%
          </Text>
        )}
      </View>
    </View>
  );
}

export default function ManageStoreScreen() {
  const navigation = useNavigation<ScreenNavigationProp>();
  const [activeTab, setActiveTab] = useState<TabKey>("sections");
  const [heroVisible, setHeroVisible] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showContactUsModal, setShowContactUsModal] = useState(false);
  const [showBrandAssetsModal, setShowBrandAssetsModal] = useState(false);
  const [showStoreLogoModal, setShowStoreLogoModal] = useState(false);
  const [showThemeLayoutModal, setShowThemeLayoutModal] = useState(false);
  const [showTypographyModal, setShowTypographyModal] = useState(false);
  const [showCurrenciesModal, setShowCurrenciesModal] = useState(false);
  const [showWhatsappChatModal, setShowWhatsappChatModal] = useState(false);
  // Advanced storefront content (Grace template). Each section is a
  // standalone bottom-sheet editor that mutates one slice of
  // `storeFrontJson` and saves through the shared
  // `updateVendorSettings` path used by the other modals above.
  const [showReviewsModal, setShowReviewsModal] = useState(false);
  const [showFeaturedModal, setShowFeaturedModal] = useState(false);
  const [showCategoriesModal, setShowCategoriesModal] = useState(false);
  const [showPromoSocialModal, setShowPromoSocialModal] = useState(false);
  const [showWhyChooseUsModal, setShowWhyChooseUsModal] = useState(false);
  const [paywallFeature, setPaywallFeature] = useState<FeatureKey | null>(null);

  const { storeData, updateVendorSettings } = useVendor();
  // Local state for the publish toggle. The context's `loading` flag is
  // global and flips on every vendor refetch, which made this button
  // spin whenever any section editor saved.
  const [publishing, setPublishing] = useState(false);
  const { has: hasFeature } = useFeatures();
  const canUseLogo = hasFeature(FEATURES.STORE_LOGO);
  const canUseTypography = hasFeature(FEATURES.TYPOGRAPHY);
  const canUseCurrencies = hasFeature(FEATURES.STORE_CURRENCIES);
  const canUseWhatsappChat = hasFeature(FEATURES.STORE_WHATSAPP_CHAT);
  // Gates the four "Advanced Content" rows (Reviews / Featured /
  // Categories / Promo & Social) as a single bundle — the feature
  // copy in FEATURE_META already lists all four together so vendors
  // on the lower plan see one paywall that explains the whole set
  // instead of being nibbled by four separate locked rows.
  const canUseAdvancedSetup = hasFeature(FEATURES.STORE_ADVANCED_SETUP);

  const heroConfigured = useMemo(() => {
    const arr = (storeData as any)?.storeFrontJson?.heroArr;
    return Array.isArray(arr) && arr.length > 0;
  }, [storeData]);
  const aboutConfigured = useMemo(() => {
    const json = (storeData as any)?.storeFrontJson;
    return !!(json?.aboutTitle || json?.aboutBody);
  }, [storeData]);
  const contactConfigured = useMemo(() => {
    return !!(storeData as any)?.storeFrontJson?.contactSection;
  }, [storeData]);
  const reviewsConfigured = useMemo(() => {
    const arr = (storeData as any)?.storeFrontJson?.testimonials;
    return Array.isArray(arr) && arr.length > 0;
  }, [storeData]);
  const featuredConfigured = useMemo(() => {
    const arr = (storeData as any)?.storeFrontJson?.featuredProductIds;
    return Array.isArray(arr) && arr.length > 0;
  }, [storeData]);
  const categoriesConfigured = useMemo(() => {
    const arr = (storeData as any)?.storeFrontJson?.popularCategories;
    return Array.isArray(arr) && arr.length > 0;
  }, [storeData]);
  const promoSocialConfigured = useMemo(() => {
    const json: any = (storeData as any)?.storeFrontJson;
    const hasPromo = !!(json?.promoBar?.text ?? "").trim();
    const social = json?.socialLinks ?? {};
    const hasSocial = Object.values(social).some(
      (v) => typeof v === "string" && v.trim().length > 0,
    );
    return hasPromo || hasSocial;
  }, [storeData]);
  const whyChooseUsConfigured = useMemo(() => {
    const arr = (storeData as any)?.storeFrontJson?.whyChooseUs;
    return Array.isArray(arr) && arr.length > 0;
  }, [storeData]);
  const themeConfigured = !!storeData?.templateId;
  const typographyConfigured = !!(storeData as any)?.storeFrontJson?.fontFamily;
  const currenciesConfigured = (storeData?.displayCurrencies?.length ?? 0) > 0;
  const currencyPickerHidden = storeData?.currencySwitcherEnabled === false;
  const whatsappChatHidden = storeData?.whatsappContactEnabled === false;
  const whatsappChatNumber = storeData?.whatsappContactNumber ?? null;
  const logoConfigured = !!storeData?.logoUrl;
  const brandConfigured = !!(
    storeData?.primaryColor ||
    storeData?.secondaryColor ||
    storeData?.accentColor
  );

  // Single source of truth for progress. Each item declares whether it's
  // `available` on the vendor's plan — locked upsell rows are excluded so a
  // vendor is never scored against features they can't use. `done`/`total`
  // count only available items; the tab counters and the identity-card
  // completion ring both derive from these so the numbers can never disagree.
  const tally = (
    items: { configured: boolean; available: boolean }[],
  ) => {
    const available = items.filter((i) => i.available);
    return { done: available.filter((i) => i.configured).length, total: available.length };
  };

  const sectionsTally = tally([
    { configured: heroConfigured, available: true },
    { configured: aboutConfigured, available: true },
    { configured: contactConfigured, available: true },
    { configured: reviewsConfigured, available: canUseAdvancedSetup },
    { configured: featuredConfigured, available: canUseAdvancedSetup },
    { configured: categoriesConfigured, available: canUseAdvancedSetup },
    { configured: promoSocialConfigured, available: canUseAdvancedSetup },
    { configured: whyChooseUsConfigured, available: canUseAdvancedSetup },
  ]);
  const brandingTally = tally([
    { configured: themeConfigured, available: true },
    { configured: typographyConfigured, available: canUseTypography },
    { configured: logoConfigured, available: canUseLogo },
    // Brand Assets always counts as done and stays in the total — vendors who
    // fiddle with colors tend to pick bad ones, so we never nudge them here.
    { configured: true, available: true },
  ]);

  const totalDone = sectionsTally.done + brandingTally.done;
  const totalItems = sectionsTally.total + brandingTally.total;
  const completionPct = totalItems ? (totalDone / totalItems) * 100 : 0;

  const isPublished = !!storeData?.isPublished;
  // Prefer the vendor's custom domain when an admin has marked their
  // DomainOrder as Active (which stamps `customDomain` +
  // `hasCustomDomain` server-side). Otherwise fall back to the
  // `{slug}.orderlystores.com` form. The fallback ensures the screen
  // never blanks out during cutover or for vendors who never bought a
  // domain.
  const customDomain = storeData?.customDomain?.trim() || null;
  const hasCustomDomain = !!storeData?.hasCustomDomain;
  const activeUrlHost =
    customDomain && hasCustomDomain
      ? customDomain
      : storeData?.slugUrl
        ? `${storeData.slugUrl}.orderlystores.com`
        : null;
  const storeUrl = activeUrlHost ?? "yourstore.orderlystores.com";

  const openStoreFrontLink = () => {
    if (activeUrlHost) {
      Linking.openURL(`https://${activeUrlHost}/`).catch((err) =>
        console.error("Couldn't load page", err)
      );
    }
  };

  const handleCopyLink = () => {
    if (activeUrlHost) {
      Clipboard.setString(`https://${activeUrlHost}/`);
      if (Platform.OS === "ios") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => {}
        );
      }
      Alert.alert("Copied", "Store link copied to clipboard");
    }
  };

  const handleTogglePublish = async () => {
    if (publishing) return;
    if (Platform.OS === "ios") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    setPublishing(true);
    try {
      await updateVendorSettings({ isPublished: !isPublished });
    } catch (e) {
      console.error("Failed to toggle publish state:", e);
    } finally {
      setPublishing(false);
    }
  };

  const handleTabChange = (tab: TabKey) => {
    if (Platform.OS === "ios") {
      Haptics.selectionAsync().catch(() => {});
    }
    setActiveTab(tab);
  };

  return (
    <View className="flex-1 bg-gray-50">
      <ScreenHeader
        title="Manage store"
        right={
          <Pressable
            onPress={openStoreFrontLink}
            className="flex-row items-center h-9 active:bg-gray-50"
            style={{
              paddingLeft: 12,
              paddingRight: 10,
              borderRadius: 10,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: "rgba(15, 23, 42, 0.18)",
              gap: 5,
            }}
            hitSlop={6}
          >
            <Text
              style={{
                fontFamily: "PlusJakartaSans_600SemiBold",
                fontSize: 13,
                color: "#0f172a",
                letterSpacing: -0.1,
              }}
            >
              Preview
            </Text>
            <Ionicons name="open-outline" size={13} color="#64748b" />
          </Pressable>
        }
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 140 }}
      >
        {/* Store identity */}
        <View className="mx-5 mt-4 mb-5 bg-white overflow-hidden" style={CARD_STYLE}>
          <View style={{ paddingHorizontal: 20, paddingVertical: 18 }} className="flex-row items-center">
            {logoConfigured ? (
              <View
                className="overflow-hidden"
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 14,
                  backgroundColor: "#f1f5f9",
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: HAIRLINE,
                  marginRight: 14,
                }}
              >
                <AppImage
                  uri={storeData?.logoUrl ?? null}
                  style={{ width: "100%", height: "100%" }}
                />
              </View>
            ) : (
              <View
                className="items-center justify-center"
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 14,
                  backgroundColor: "#e0ecff",
                  marginRight: 14,
                }}
              >
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_700Bold",
                    fontSize: 20,
                    color: "#1d4ed8",
                    letterSpacing: -0.3,
                  }}
                >
                  {(storeData?.storeName || "M").trim().charAt(0).toUpperCase()}
                </Text>
              </View>
            )}

            <View className="flex-1 min-w-0" style={{ paddingRight: 12 }}>
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: "PlusJakartaSans_700Bold",
                  fontSize: 18,
                  color: "#0f172a",
                  letterSpacing: -0.4,
                }}
              >
                {storeData?.storeName || "My Store"}
              </Text>
              <View className="flex-row items-center" style={{ marginTop: 4 }}>
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: isPublished ? "#059669" : "#cbd5e1",
                    marginRight: 6,
                  }}
                />
                <Text style={[META_TEXT, { color: "#475569" }]}>
                  {isPublished ? "Live" : "Offline"}
                </Text>
              </View>
            </View>

            <View className="items-center">
              <CompletionRing pct={completionPct} />
              <Text style={[META_TEXT, { marginTop: 4, fontVariant: ["tabular-nums"] }]}>
                {totalDone}/{totalItems} set
              </Text>
            </View>
          </View>

          {/* URL row */}
          <View
            className="flex-row items-center"
            style={{
              paddingLeft: 20,
              paddingRight: 8,
              paddingVertical: 8,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: HAIRLINE,
            }}
          >
            <Text
              numberOfLines={1}
              ellipsizeMode="middle"
              style={{
                flex: 1,
                fontFamily: "PlusJakartaSans_500Medium",
                fontSize: 13,
                color: "#475569",
                letterSpacing: -0.1,
              }}
            >
              {storeUrl}
            </Text>
            <Pressable
              onPress={handleCopyLink}
              className="w-9 h-9 items-center justify-center rounded-full active:bg-gray-100"
              hitSlop={6}
            >
              <Ionicons name="copy-outline" size={16} color="#0f172a" />
            </Pressable>
            <Pressable
              onPress={openStoreFrontLink}
              className="w-9 h-9 items-center justify-center rounded-full active:bg-gray-100"
              hitSlop={6}
            >
              <Ionicons name="open-outline" size={16} color="#0f172a" />
            </Pressable>
          </View>
        </View>

        {/* Tab pills */}
        <View className="px-5 mb-4">
          <View className="flex-row p-1" style={{ backgroundColor: "#eef2f6", borderRadius: 14 }}>
            {(
              [
                {
                  key: "sections" as const,
                  label: "Sections",
                  count: sectionsTally.done,
                  total: sectionsTally.total,
                },
                {
                  key: "branding" as const,
                  label: "Branding",
                  count: brandingTally.done,
                  total: brandingTally.total,
                },
              ]
            ).map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => handleTabChange(tab.key)}
                  className={`flex-1 flex-row items-center justify-center gap-2 h-10 ${
                    isActive ? "bg-white" : ""
                  }`}
                  style={[
                    { borderRadius: 11 },
                    isActive
                      ? {
                          shadowColor: "#0f172a",
                          shadowOffset: { width: 0, height: 1 },
                          shadowOpacity: 0.06,
                          shadowRadius: 3,
                          elevation: 1,
                        }
                      : null,
                  ]}
                >
                  <Text
                    style={{
                      fontFamily: "PlusJakartaSans_600SemiBold",
                      fontSize: 14,
                      color: isActive ? "#0f172a" : "#64748b",
                      letterSpacing: -0.2,
                    }}
                  >
                    {tab.label}
                  </Text>
                  <Text
                    style={[META_TEXT, { color: isActive ? "#64748b" : "#94a3b8", fontVariant: ["tabular-nums"] }]}
                  >
                    {tab.count}/{tab.total}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Section / Branding list */}
        <View className="px-5">
          {activeTab === "sections" ? (
            <>
              <SectionTitle>Storefront content</SectionTitle>
              <View className="bg-white overflow-hidden" style={CARD_STYLE}>

              <SectionRow
                first
                icon="image-outline"
                title="Hero Section"
                subtitle="The first thing every visitor sees"
                tone="blue"
                configured={heroConfigured}
                onPress={() => setHeroVisible(true)}
              />

              <SectionRow
                icon="information-circle-outline"
                title="About Us"
                subtitle="Tell your story and build trust"
                tone="purple"
                configured={aboutConfigured}
                onPress={() => setShowAboutModal(true)}
              />

              <SectionRow
                icon="call-outline"
                title="Contact Us"
                subtitle="How customers can reach you"
                tone="emerald"
                configured={contactConfigured}
                onPress={() => setShowContactUsModal(true)}
              />

              {/* Advanced storefront content — Grace template slots.
                  Vendors on basic templates can still set these; the
                  data is ignored until they switch to a richer
                  template. */}
              </View>
              <SectionTitle top>Advanced content</SectionTitle>
              <View className="bg-white overflow-hidden" style={CARD_STYLE}>

              <SectionRow
                first
                icon="chatbubble-ellipses-outline"
                title="Customer Reviews"
                subtitle={
                  canUseAdvancedSetup
                    ? "Quotes that build trust at a glance"
                    : "Available on a higher plan"
                }
                tone="purple"
                configured={canUseAdvancedSetup && reviewsConfigured}
                locked={!canUseAdvancedSetup}
                onPress={() => {
                  if (!canUseAdvancedSetup) {
                    setPaywallFeature(FEATURES.STORE_ADVANCED_SETUP);
                    return;
                  }
                  setShowReviewsModal(true);
                }}
              />

              <SectionRow
                icon="star-outline"
                title="Featured Products"
                subtitle={
                  canUseAdvancedSetup
                    ? "Pick up to 3 to highlight"
                    : "Available on a higher plan"
                }
                tone="orange"
                configured={canUseAdvancedSetup && featuredConfigured}
                locked={!canUseAdvancedSetup}
                onPress={() => {
                  if (!canUseAdvancedSetup) {
                    setPaywallFeature(FEATURES.STORE_ADVANCED_SETUP);
                    return;
                  }
                  setShowFeaturedModal(true);
                }}
              />

              <SectionRow
                icon="grid-outline"
                title="Popular Categories"
                subtitle={
                  canUseAdvancedSetup
                    ? "Surface up to 6 category tiles"
                    : "Available on a higher plan"
                }
                tone="cyan"
                configured={canUseAdvancedSetup && categoriesConfigured}
                locked={!canUseAdvancedSetup}
                onPress={() => {
                  if (!canUseAdvancedSetup) {
                    setPaywallFeature(FEATURES.STORE_ADVANCED_SETUP);
                    return;
                  }
                  setShowCategoriesModal(true);
                }}
              />

              <SectionRow
                icon="megaphone-outline"
                title="Promo Bar & Social"
                subtitle={
                  canUseAdvancedSetup
                    ? "Top strip text and footer social links"
                    : "Available on a higher plan"
                }
                tone="pink"
                configured={canUseAdvancedSetup && promoSocialConfigured}
                locked={!canUseAdvancedSetup}
                onPress={() => {
                  if (!canUseAdvancedSetup) {
                    setPaywallFeature(FEATURES.STORE_ADVANCED_SETUP);
                    return;
                  }
                  setShowPromoSocialModal(true);
                }}
              />

              <SectionRow
                icon="ribbon-outline"
                title="Why Choose Us"
                subtitle={
                  canUseAdvancedSetup
                    ? "Up to 4 short promises shown below the hero"
                    : "Available on a higher plan"
                }
                tone="emerald"
                configured={canUseAdvancedSetup && whyChooseUsConfigured}
                locked={!canUseAdvancedSetup}
                onPress={() => {
                  if (!canUseAdvancedSetup) {
                    setPaywallFeature(FEATURES.STORE_ADVANCED_SETUP);
                    return;
                  }
                  setShowWhyChooseUsModal(true);
                }}
              />
              </View>
            </>
          ) : (
            <>
              <SectionTitle>Brand and theme</SectionTitle>
              <View className="bg-white overflow-hidden" style={CARD_STYLE}>

              <SectionRow
                first
                icon="color-palette-outline"
                title="Theme & Layout"
                subtitle="Choose how your storefront looks"
                tone="pink"
                configured={themeConfigured}
                onPress={() => setShowThemeLayoutModal(true)}
              />

              <SectionRow
                icon="text-outline"
                title="Typography"
                subtitle={
                  canUseTypography
                    ? "The font your whole storefront uses"
                    : "Available on a higher plan"
                }
                tone="cyan"
                configured={canUseTypography && typographyConfigured}
                locked={!canUseTypography}
                onPress={() => {
                  if (!canUseTypography) {
                    setPaywallFeature(FEATURES.TYPOGRAPHY);
                    return;
                  }
                  setShowTypographyModal(true);
                }}
              />

              <SectionRow
                icon="cash-outline"
                title="Currencies"
                subtitle={
                  currencyPickerHidden
                    ? "Picker hidden · naira only"
                    : currenciesConfigured
                      ? `Naira plus ${storeData!.displayCurrencies!.join(", ")}`
                      : "Let customers view prices in $ or £"
                }
                tone="emerald"
                configured={currenciesConfigured}
                locked={!canUseCurrencies}
                onPress={() => {
                  if (!canUseCurrencies) {
                    setPaywallFeature(FEATURES.STORE_CURRENCIES);
                    return;
                  }
                  setShowCurrenciesModal(true);
                }}
              />

              <SectionRow
                icon="logo-whatsapp"
                title="WhatsApp chat"
                subtitle={
                  whatsappChatHidden
                    ? "Button hidden"
                    : whatsappChatNumber
                      ? `Customers reach ${formatWhatsappNumber(whatsappChatNumber)}`
                      : "Add a number to show the chat button"
                }
                tone="emerald"
                configured={!whatsappChatHidden && !!whatsappChatNumber}
                locked={!canUseWhatsappChat}
                onPress={() => {
                  if (!canUseWhatsappChat) {
                    setPaywallFeature(FEATURES.STORE_WHATSAPP_CHAT);
                    return;
                  }
                  setShowWhatsappChatModal(true);
                }}
              />

              <SectionRow
                icon="image-outline"
                title="Store Logo"
                subtitle={
                  canUseLogo
                    ? "Upload your brand mark"
                    : "Available on a higher plan"
                }
                tone="orange"
                configured={canUseLogo && logoConfigured}
                locked={!canUseLogo}
                preview={
                  canUseLogo && logoConfigured ? (
                    <View className="w-9 h-9 rounded-lg overflow-hidden bg-gray-50 border border-gray-100">
                      <AppImage
                        uri={storeData?.logoUrl ?? null}
                        style={{ width: "100%", height: "100%" }}
                      />
                    </View>
                  ) : null
                }
                onPress={() => {
                  if (!canUseLogo) {
                    setPaywallFeature(FEATURES.STORE_LOGO);
                    return;
                  }
                  setShowStoreLogoModal(true);
                }}
              />

              <SectionRow
                icon="brush-outline"
                title="Brand Assets"
                subtitle="Pick your primary brand colors"
                tone="cyan"
                configured={true}
                preview={
                  brandConfigured ? (
                    <View className="flex-row -space-x-1.5">
                      {[
                        storeData?.primaryColor,
                        storeData?.secondaryColor,
                        storeData?.accentColor,
                      ]
                        .filter(Boolean)
                        .slice(0, 3)
                        .map((c, i) => (
                          <View
                            key={`${c}-${i}`}
                            className="w-5 h-5 rounded-full border-2 border-white"
                            style={{ backgroundColor: c as string }}
                          />
                        ))}
                    </View>
                  ) : null
                }
                onPress={() => setShowBrandAssetsModal(true)}
              />
              </View>
            </>
          )}
        </View>
      </ScrollView>

      {/* Sticky publish CTA */}
      <View
        className="absolute bottom-0 left-0 right-0 bg-white border-t border-gray-100 px-5 pt-3 pb-6"
        style={{
          shadowColor: "#0f172a",
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.06,
          shadowRadius: 12,
          elevation: 12,
        }}
      >
        {!isPublished && (
          <View className="flex-row items-center justify-center gap-1.5 mb-2.5">
            <Ionicons
              name={completionPct >= 100 ? "checkmark-circle" : "information-circle-outline"}
              size={14}
              color={completionPct >= 100 ? "#059669" : "#9ca3af"}
            />
            <Text style={META_TEXT}>
              {completionPct >= 100
                ? "Everything is set. You are ready to go live."
                : "You can publish now and keep refining later."}
            </Text>
          </View>
        )}

        <Pressable
          onPress={handleTogglePublish}
          disabled={publishing}
          className={`flex-row items-center justify-center ${
            publishing ? "opacity-70" : "active:opacity-85"
          }`}
          style={{
            height: 52,
            borderRadius: 14,
            // Solid fills only: a filled dark button for the quieter
            // action, brand blue for publish. Outlined read as a label.
            backgroundColor: isPublished ? "#0f172a" : "#2563eb",
          }}
        >
          {publishing ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text
              style={{
                fontFamily: "PlusJakartaSans_600SemiBold",
                fontSize: 15,
                color: "#ffffff",
                letterSpacing: -0.2,
              }}
            >
              {isPublished ? "Take store offline" : "Publish store"}
            </Text>
          )}
        </Pressable>
      </View>

      {/* Modals */}
      <HeroSectionModal
        visible={heroVisible}
        onClose={() => setHeroVisible(false)}
        initialData={(storeData as any)?.storeFrontJson?.heroArr}
      />
      <AboutSectionModal
        visible={showAboutModal}
        onClose={() => setShowAboutModal(false)}
        initialTitle={(storeData as any)?.storeFrontJson?.aboutTitle}
        initialBody={(storeData as any)?.storeFrontJson?.aboutBody}
      />
      <ContactUsSectionModal
        visible={showContactUsModal}
        onClose={() => setShowContactUsModal(false)}
        initialContact={(storeData as any)?.storeFrontJson?.contactSection}
      />
      <BrandAssetsModal
        visible={showBrandAssetsModal}
        onClose={() => setShowBrandAssetsModal(false)}
        initialPrimary={storeData?.primaryColor}
        initialSecondary={storeData?.secondaryColor}
        initialAccent={storeData?.accentColor}
      />
      <StoreLogoModal
        visible={showStoreLogoModal}
        onClose={() => setShowStoreLogoModal(false)}
        initialLogo={storeData?.logoUrl}
      />
      <ThemeLayoutModal
        visible={showThemeLayoutModal}
        onClose={() => setShowThemeLayoutModal(false)}
        initialTemplateId={storeData?.templateId}
      />

      <TypographyModal
        visible={showTypographyModal}
        onClose={() => setShowTypographyModal(false)}
      />

      <CurrenciesModal
        visible={showCurrenciesModal}
        onClose={() => setShowCurrenciesModal(false)}
      />

      <WhatsappChatModal
        visible={showWhatsappChatModal}
        onClose={() => setShowWhatsappChatModal(false)}
      />

      {/* Paywall — opened when a vendor taps a gated section their plan
          doesn't include (currently the Store Logo row). */}
      <FeaturePaywallSheet
        visible={paywallFeature != null}
        onClose={() => setPaywallFeature(null)}
        feature={paywallFeature}
      />

      {/* Advanced storefront content modals — Grace template slots. */}
      <CustomerReviewsModal
        visible={showReviewsModal}
        onClose={() => setShowReviewsModal(false)}
      />
      <FeaturedProductsModal
        visible={showFeaturedModal}
        onClose={() => setShowFeaturedModal(false)}
      />
      <PopularCategoriesModal
        visible={showCategoriesModal}
        onClose={() => setShowCategoriesModal(false)}
      />
      <PromoSocialModal
        visible={showPromoSocialModal}
        onClose={() => setShowPromoSocialModal(false)}
      />
      <WhyChooseUsModal
        visible={showWhyChooseUsModal}
        onClose={() => setShowWhyChooseUsModal(false)}
      />
    </View>
  );
}
