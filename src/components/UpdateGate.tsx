import { useState } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Linking,
  Platform,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useVersionGate } from "../hooks/useVersionGate";

// A bare "apps.apple.com/..." in config would make Linking.openURL fail
// silently, so always hand the OS a full URL.
const normaliseStoreUrl = (url: string) => {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || /^itms-apps:/i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
};

/**
 * Renders the force-update UI on top of the app.
 * - "hard": full-screen, non-dismissable. The user must update to continue.
 * - "soft": dismissable sheet nudging an update, once per session.
 * - "none"/checking: renders nothing.
 * Drop this once near the app root, AFTER the navigator, so it overlays.
 */
export default function UpdateGate() {
  const { action, storeUrl, message, latestVersion, checking } = useVersionGate();
  const [softDismissed, setSoftDismissed] = useState(false);

  const openStore = () => {
    const url = normaliseStoreUrl(storeUrl);
    if (url) Linking.openURL(url).catch(() => {});
  };

  if (checking) return null;

  const storeName = Platform.OS === "android" ? "Google Play" : "the App Store";
  const versionLine = latestVersion ? `Version ${latestVersion} is on ${storeName}.` : "";

  if (action === "hard") {
    return (
      <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
        <View style={styles.hardBackdrop}>
          <View style={styles.card}>
            <View style={styles.iconDisc}>
              <Ionicons name="arrow-up" size={20} color="#0f172a" />
            </View>
            <Text style={styles.title}>Update required</Text>
            <Text style={styles.body}>
              {message ||
                `This version of Orderly is no longer supported. Update to keep using the app. ${versionLine}`.trim()}
            </Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={openStore} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>Update now</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  }

  if (action === "soft" && !softDismissed) {
    return (
      <Modal
        visible
        transparent
        animationType="slide"
        onRequestClose={() => setSoftDismissed(true)}
      >
        <View style={styles.softBackdrop}>
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <Text style={styles.title}>Update available</Text>
            <Text style={styles.body}>
              {message ||
                `A newer Orderly with the latest improvements is ready. ${versionLine}`.trim()}
            </Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={openStore} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>Update</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => setSoftDismissed(true)}
              activeOpacity={0.7}
            >
              <Text style={styles.secondaryBtnText}>Not now</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  }

  return null;
}

const HAIRLINE = "rgba(15, 23, 42, 0.10)";

const styles = StyleSheet.create({
  hardBackdrop: {
    flex: 1,
    backgroundColor: "#0957a5",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  softBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "flex-end",
  },
  card: {
    width: "100%",
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 24,
  },
  sheet: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 10,
    paddingBottom: 34,
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#e2e8f0",
    marginBottom: 20,
  },
  iconDisc: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    fontFamily: "PlusJakartaSans_700Bold",
    fontSize: 20,
    letterSpacing: -0.4,
    color: "#0f172a",
    marginBottom: 8,
  },
  body: {
    fontFamily: "PlusJakartaSans_500Medium",
    fontSize: 14,
    lineHeight: 21,
    letterSpacing: -0.1,
    color: "#475569",
    marginBottom: 20,
  },
  primaryBtn: {
    backgroundColor: "#2563eb",
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: "center",
  },
  primaryBtnText: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 15,
    letterSpacing: -0.2,
    color: "#ffffff",
  },
  secondaryBtn: {
    marginTop: 8,
    paddingVertical: 14,
    alignItems: "center",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HAIRLINE,
  },
  secondaryBtnText: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 15,
    letterSpacing: -0.2,
    color: "#334155",
  },
});
