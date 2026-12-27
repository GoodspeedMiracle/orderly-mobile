import { ReactNode } from "react";
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleProp,
  ViewStyle,
  Platform,
  KeyboardAvoidingView,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Sheet title shown in the header. */
  title: string;
  /** Optional small caption shown under the title. */
  subtitle?: string;
  /** Sheet height as a percentage string ("85%") or fixed number. */
  height?: string | number;
  /** When true, the X close button is hidden. */
  hideClose?: boolean;
  /** Inner content. */
  children: ReactNode;
  /** Optional extra style for the inner wrapper. */
  style?: StyleProp<ViewStyle>;
  /** Optional right-side action in the header. */
  headerRight?: ReactNode;
}

/**
 * Premium bottom-sheet shell used for all storefront-edit drawers.
 * Provides:
 *   - dim backdrop with tap-to-dismiss
 *   - rounded top corners + drag handle
 *   - sticky header (title, subtitle, close)
 *   - flexible content slot
 *   - sticky footer support via <BottomSheetFooter />
 */
export function BottomSheet({
  visible,
  onClose,
  title,
  subtitle,
  height = "85%",
  hideClose,
  children,
  style,
  headerRight,
}: BottomSheetProps) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {/* Outer KAV lifts the whole sheet above the keyboard so the
          sticky footer (Save/Cancel) isn't covered when an input is
          focused. KAV measures its own frame, so inner KAV / KAS
          inside child sheets see zero remaining keyboard overlap and
          won't double-shift the layout. */}
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <View className="flex-1 bg-black/45 justify-end">
          <Pressable
            className="absolute inset-0"
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
          <View
            className="bg-white rounded-t-[24px] overflow-hidden"
            style={[
              {
                height: typeof height === "number" ? height : undefined,
                minHeight: 200,
                ...(typeof height === "string"
                  ? { maxHeight: "95%", height: undefined }
                  : {}),
              },
              typeof height === "string"
                ? ({ height } as ViewStyle)
                : null,
              style,
            ]}
          >
          {/* Drag handle */}
          <View className="items-center pt-2.5 pb-1">
            <View className="w-9 h-[4px] bg-gray-200 rounded-full" />
          </View>

          {/* Header */}
          <View className="flex-row items-center justify-between px-5 pt-2 pb-3 border-b border-gray-100">
            <View className="flex-1 pr-3">
              <Text
                style={{
                  fontFamily: "PlusJakartaSans_700Bold",
                  fontSize: 18,
                  color: "#0f172a",
                  letterSpacing: -0.4,
                }}
              >
                {title}
              </Text>
              {subtitle ? (
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_500Medium",
                    fontSize: 12,
                    color: "#94a3b8",
                    letterSpacing: -0.1,
                    marginTop: 2,
                  }}
                  numberOfLines={1}
                >
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <View className="flex-row items-center gap-2">
              {headerRight}
              {!hideClose && (
                <Pressable
                  onPress={onClose}
                  className="w-9 h-9 rounded-full items-center justify-center active:bg-gray-100"
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                >
                  <Ionicons name="close" size={20} color="#0f172a" />
                </Pressable>
              )}
            </View>
          </View>

          {children}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

interface BottomSheetFooterProps {
  onCancel: () => void;
  onSave: () => void | Promise<void>;
  saveLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  saveDisabled?: boolean;
}

/**
 * Standard sticky footer with Cancel + primary Save button.
 * Drop in at the bottom of a BottomSheet.
 */
export function BottomSheetFooter({
  onCancel,
  onSave,
  saveLabel = "Save changes",
  cancelLabel = "Cancel",
  loading,
  saveDisabled,
}: BottomSheetFooterProps) {
  return (
    <View
      className="flex-row items-center px-5 pt-3 pb-7 border-t border-gray-100 bg-white gap-3"
      style={{
        shadowColor: "#0f172a",
        shadowOffset: { width: 0, height: -3 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 6,
      }}
    >
      <Pressable
        onPress={onCancel}
        className="h-12 items-center justify-center bg-white active:bg-gray-50"
        style={{
          flex: 1,
          borderRadius: 12,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: "rgba(15, 23, 42, 0.18)",
        }}
      >
        <Text
          style={{
            fontFamily: "PlusJakartaSans_600SemiBold",
            fontSize: 15,
            color: "#0f172a",
            letterSpacing: -0.2,
          }}
        >
          {cancelLabel}
        </Text>
      </Pressable>
      <Pressable
        onPress={() => {
          if (loading || saveDisabled) return;
          if (Platform.OS === "ios") {
            // Subtle haptic on confirm without importing haptics here.
          }
          void onSave();
        }}
        disabled={loading || saveDisabled}
        className={`h-12 items-center justify-center ${
          loading || saveDisabled ? "bg-blue-300" : "bg-blue-600 active:bg-blue-700"
        }`}
        style={{ flex: 1.5, borderRadius: 12 }}
      >
        {loading ? (
          <View className="flex-row items-center gap-2">
            <ActivityIndicator size="small" color="#ffffff" />
            <Text
              style={{
                fontFamily: "PlusJakartaSans_600SemiBold",
                fontSize: 15,
                color: "#ffffff",
                letterSpacing: -0.2,
              }}
            >
              Saving…
            </Text>
          </View>
        ) : (
          <Text
            style={{
              fontFamily: "PlusJakartaSans_600SemiBold",
              fontSize: 15,
              color: "#ffffff",
              letterSpacing: -0.2,
            }}
          >
            {saveLabel}
          </Text>
        )}
      </Pressable>
    </View>
  );
}
