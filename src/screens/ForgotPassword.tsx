import {
  View,
  Text,
  TouchableOpacity,
  StatusBar,
  Platform,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  Pressable,
} from "react-native";
import React, { useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import { useToast } from "react-native-toast-notifications";

import { RootStackParamList } from "../navigation/types";
import { initiatePasswordReset } from "../api/auth/auth.api";

type Props = NativeStackScreenProps<RootStackParamList, "ForgotPassword">;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Forgot password, step 1 of 2: collect the email and ask the API to
 * send a 6-digit code. The old version of this screen never called the
 * API and promised a "link" that was never sent; the API has only ever
 * emailed a code, so the copy and the next screen now say so.
 */
export default function ForgotPassword({ route, navigation }: Props) {
  const toast = useToast();
  const [email, setEmail] = useState(route.params?.email ?? "");
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);

  const cleaned = email.trim().toLowerCase();
  const isFormValid = EMAIL_RE.test(cleaned);

  const handleSend = async () => {
    if (!isFormValid || loading) return;
    if (Platform.OS === "ios") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    setLoading(true);
    try {
      await initiatePasswordReset(cleaned);
      if (Platform.OS === "ios") {
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
      }
      navigation.navigate("ResetPassword", { email: cleaned });
    } catch (err: any) {
      const message =
        err?.response?.data?.message ||
        err?.message ||
        "Couldn't send the reset code. Try again.";
      toast.show(message, { type: "danger" });
      if (Platform.OS === "ios") {
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50" edges={["top"]}>
      <StatusBar barStyle="dark-content" backgroundColor="#f9fafb" />

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
        >
          {/* Top bar */}
          <View className="px-6 pt-4">
            <View className="flex-row items-center justify-between">
              <TouchableOpacity
                onPress={() => navigation.goBack()}
                activeOpacity={0.7}
                className="w-10 h-10 bg-white border border-gray-200 rounded-full items-center justify-center"
              >
                <Ionicons name="arrow-back" size={20} color="#111827" />
              </TouchableOpacity>
              <Text
                className="text-[15px] text-gray-900"
                style={{ fontFamily: "PlusJakartaSans_700Bold" }}
              >
                Forgot password
              </Text>
              <View className="w-10 h-10" />
            </View>
          </View>

          {/* Hero */}
          <View className="items-center px-6 mt-8">
            <View
              className="w-16 h-16 rounded-3xl bg-blue-50 border border-blue-100 items-center justify-center mb-5"
              style={{
                shadowColor: "#2563eb",
                shadowOffset: { width: 0, height: 6 },
                shadowOpacity: 0.18,
                shadowRadius: 16,
                elevation: 4,
              }}
            >
              <Ionicons name="key-outline" size={28} color="#2563eb" />
            </View>
            <Text
              className="text-gray-900 text-center"
              style={{
                fontFamily: "PlusJakartaSans_700Bold",
                fontSize: 26,
                letterSpacing: -0.5,
                lineHeight: 32,
              }}
            >
              Reset your password
            </Text>
            <Text className="text-gray-500 text-[14.5px] mt-2 text-center leading-[21px] px-4">
              Enter the email on your account and we&apos;ll send a 6-digit
              code to set a new one.
            </Text>
          </View>

          {/* Card */}
          <View className="px-6 pt-8">
            <View
              className="bg-white rounded-3xl border border-gray-100 p-5"
              style={{
                shadowColor: "#0f172a",
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.04,
                shadowRadius: 12,
                elevation: 2,
              }}
            >
              <Text className="text-[13px] font-semibold text-gray-700 mb-2">
                Email
              </Text>
              <View
                className={`flex-row items-center rounded-2xl border bg-gray-50 px-4 ${
                  focused ? "border-blue-600 bg-white" : "border-gray-200"
                }`}
              >
                <Ionicons name="mail-outline" size={18} color="#9ca3af" />
                <TextInput
                  className="flex-1 ml-3 py-3 text-[15px] text-gray-900"
                  placeholder="you@company.com"
                  placeholderTextColor="#9CA3AF"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="send"
                  onSubmitEditing={handleSend}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  editable={!loading}
                  autoFocus
                />
              </View>

              <Pressable
                onPress={handleSend}
                disabled={!isFormValid || loading}
                className={`mt-5 h-12 rounded-2xl items-center justify-center flex-row gap-2 ${
                  isFormValid && !loading ? "bg-blue-600" : "bg-gray-200"
                }`}
                style={{
                  shadowColor: "#2563eb",
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: isFormValid && !loading ? 0.25 : 0,
                  shadowRadius: 8,
                  elevation: isFormValid && !loading ? 4 : 0,
                }}
              >
                {loading ? (
                  <>
                    <ActivityIndicator size="small" color="#fff" />
                    <Text className="text-[15px] font-bold text-white">
                      Sending code…
                    </Text>
                  </>
                ) : (
                  <>
                    <Text
                      className={`text-[15px] font-bold ${
                        isFormValid ? "text-white" : "text-gray-500"
                      }`}
                    >
                      Send code
                    </Text>
                    {isFormValid && (
                      <Ionicons name="arrow-forward" size={16} color="white" />
                    )}
                  </>
                )}
              </Pressable>

              <View className="flex-row items-center justify-center gap-1.5 mt-4">
                <Ionicons
                  name="shield-checkmark-outline"
                  size={13}
                  color="#94a3b8"
                />
                <Text className="text-[11.5px] text-gray-500">
                  The code expires after 10 minutes
                </Text>
              </View>
            </View>

            <View className="mt-7 items-center">
              <Text className="text-[14px] text-gray-500">
                Remembered it?{" "}
                <Text
                  className="text-blue-600 font-bold"
                  onPress={() => navigation.goBack()}
                >
                  Back to log in
                </Text>
              </Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
