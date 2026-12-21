import {
  View,
  Text,
  TouchableOpacity,
  StatusBar,
  TextInput,
  ActivityIndicator,
  Pressable,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
} from "react-native";
import React, { useState, useRef, useEffect, useCallback } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Haptics from "expo-haptics";
import { useToast } from "react-native-toast-notifications";

import { RootStackParamList } from "../navigation/types";
import {
  initiatePasswordReset,
  validatePasswordResetCode,
  completePasswordReset,
} from "../api/auth/auth.api";

type Props = NativeStackScreenProps<RootStackParamList, "ResetPassword">;

const RESEND_COOLDOWN_S = 30;
const CODE_LENGTH = 6;
const MIN_PASSWORD = 8;

const haptic = (kind: "tap" | "success" | "error") => {
  if (Platform.OS !== "ios") return;
  if (kind === "tap") {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  } else {
    Haptics.notificationAsync(
      kind === "success"
        ? Haptics.NotificationFeedbackType.Success
        : Haptics.NotificationFeedbackType.Error
    ).catch(() => {});
  }
};

const errorText = (err: any, fallback: string) =>
  err?.response?.data?.message || err?.message || fallback;

const maskEmail = (email: string) => {
  if (!email) return "";
  const [local, domain] = email.split("@");
  if (!domain) return email;
  if (local.length <= 2) return `${local[0]}•@${domain}`;
  return `${local[0]}${"•".repeat(Math.min(local.length - 2, 4))}${local.slice(
    -1
  )}@${domain}`;
};

/** Isolated so its 1Hz tick never re-renders the code cells. */
function ResendTimer({ onResend }: { onResend: () => Promise<void> }) {
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_S);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (cooldown > 0) {
    return (
      <Text className="text-[13px] text-gray-500">
        Didn&apos;t get it? Resend in{" "}
        <Text className="font-bold text-gray-900">{cooldown}s</Text>
      </Text>
    );
  }

  return (
    <Pressable
      onPress={async () => {
        if (sending) return;
        if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
        setSending(true);
        try {
          await onResend();
          setCooldown(RESEND_COOLDOWN_S);
        } catch {
          // Stay tappable so the vendor can retry at once.
        } finally {
          setSending(false);
        }
      }}
      hitSlop={8}
      disabled={sending}
    >
      {sending ? (
        <View className="flex-row items-center gap-1.5">
          <ActivityIndicator size="small" color="#2563eb" />
          <Text className="text-[13px] text-blue-600 font-extrabold">
            Sending…
          </Text>
        </View>
      ) : (
        <Text className="text-[13px] text-blue-600 font-extrabold">
          Resend code
        </Text>
      )}
    </Pressable>
  );
}

function Caret() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const t = setInterval(() => setVisible((v) => !v), 530);
    return () => clearInterval(t);
  }, []);
  return (
    <View
      style={{
        width: 2,
        height: 24,
        backgroundColor: "#2563eb",
        borderRadius: 1,
        opacity: visible ? 1 : 0,
      }}
    />
  );
}

function PrimaryButton({
  label,
  busyLabel,
  enabled,
  busy,
  onPress,
}: {
  label: string;
  busyLabel: string;
  enabled: boolean;
  busy: boolean;
  onPress: () => void;
}) {
  const live = enabled && !busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={!live}
      className={`h-12 rounded-2xl items-center justify-center flex-row gap-2 ${
        live ? "bg-blue-600" : "bg-gray-200"
      }`}
      style={{
        shadowColor: "#2563eb",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: live ? 0.25 : 0,
        shadowRadius: 8,
        elevation: live ? 4 : 0,
      }}
    >
      {busy ? (
        <>
          <ActivityIndicator size="small" color="#fff" />
          <Text className="text-[15px] font-bold text-white">{busyLabel}</Text>
        </>
      ) : (
        <>
          <Text
            className={`text-[15px] font-bold ${
              enabled ? "text-white" : "text-gray-500"
            }`}
          >
            {label}
          </Text>
          {enabled && (
            <Ionicons name="arrow-forward" size={16} color="white" />
          )}
        </>
      )}
    </Pressable>
  );
}

/**
 * Forgot password, step 2 of 2, in two stages on one screen:
 *   "code"     → enter the 6-digit code the API emailed; confirmed via
 *                /auth/validate-password-reset-request.
 *   "password" → choose the new password; saved via
 *                /auth/update-new-reset-password with the same code.
 * Replaces the old mock-up, which asked for a "current password" and
 * faked success with a timer.
 */
export default function ResetPassword({ route, navigation }: Props) {
  const toast = useToast();
  const { email } = route.params;

  const [stage, setStage] = useState<"code" | "password">("code");

  // Code stage
  const [code, setCode] = useState("");
  const hiddenInputRef = useRef<TextInput>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [codeErrored, setCodeErrored] = useState(false);
  const [verifying, setVerifying] = useState(false);

  // Password stage
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<
    "password" | "confirm" | null
  >(null);
  const [saving, setSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (stage !== "code") return;
      const t = setTimeout(() => hiddenInputRef.current?.focus(), 80);
      return () => clearTimeout(t);
    }, [stage])
  );

  const handleCodeChange = (text: string) => {
    setCode(text.replace(/[^0-9]/g, "").slice(0, CODE_LENGTH));
    if (codeErrored) setCodeErrored(false);
  };

  const handleVerify = async () => {
    if (code.length !== CODE_LENGTH || verifying) return;
    haptic("tap");
    setVerifying(true);
    try {
      await validatePasswordResetCode(email, code);
      haptic("success");
      setStage("password");
    } catch (err: any) {
      toast.show(errorText(err, "That code didn't work. Try again."), {
        type: "danger",
      });
      setCodeErrored(true);
      haptic("error");
      setCode("");
      hiddenInputRef.current?.focus();
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    try {
      await initiatePasswordReset(email);
      setCode("");
      setCodeErrored(false);
      hiddenInputRef.current?.focus();
      toast.show("A fresh code is on its way.", { type: "success" });
    } catch (err: any) {
      toast.show(errorText(err, "Couldn't resend the code. Try again."), {
        type: "danger",
      });
      throw err;
    }
  };

  const passwordLongEnough = password.length >= MIN_PASSWORD;
  const passwordsMatch = confirm.length > 0 && confirm === password;
  const canSave = passwordLongEnough && passwordsMatch;

  const handleSave = async () => {
    if (!canSave || saving) return;
    haptic("tap");
    setSaving(true);
    try {
      await completePasswordReset(email, code, password);
      haptic("success");
      toast.show("Password updated. Log in with your new password.", {
        type: "success",
      });
      navigation.navigate("Login");
    } catch (err: any) {
      toast.show(errorText(err, "Couldn't update the password. Try again."), {
        type: "danger",
      });
      haptic("error");
    } finally {
      setSaving(false);
    }
  };

  const isCodeComplete = code.length === CODE_LENGTH;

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
          contentContainerStyle={{ paddingBottom: 24 }}
        >
          {/* Top bar */}
          <View className="px-6 pt-4">
            <View className="flex-row items-center justify-between">
              <TouchableOpacity
                onPress={() =>
                  stage === "password" ? setStage("code") : navigation.goBack()
                }
                activeOpacity={0.7}
                className="w-10 h-10 bg-white border border-gray-200 rounded-full items-center justify-center"
              >
                <Ionicons name="arrow-back" size={20} color="#111827" />
              </TouchableOpacity>
              <Text
                className="text-[15px] text-gray-900"
                style={{ fontFamily: "PlusJakartaSans_700Bold" }}
              >
                Reset password
              </Text>
              <View className="w-10 h-10" />
            </View>

            {/* Step indicator */}
            <View className="flex-row items-center justify-center gap-2 mt-5">
              <View className="h-1.5 w-8 rounded-full bg-blue-600" />
              <View
                className={`h-1.5 w-8 rounded-full ${
                  stage === "password" ? "bg-blue-600" : "bg-gray-200"
                }`}
              />
            </View>
          </View>

          {stage === "code" ? (
            <>
              {/* Hero */}
              <View className="items-center px-6 mt-6">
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
                  <Ionicons name="mail-open-outline" size={28} color="#2563eb" />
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
                  Check your email
                </Text>
                <Text className="text-gray-500 text-[14.5px] mt-2 text-center leading-[21px]">
                  We sent a 6-digit code to{"\n"}
                  <Text className="text-gray-900 font-bold">
                    {maskEmail(email)}
                  </Text>
                </Text>
              </View>

              {/* Code cells with a transparent input layered on top */}
              <View className="px-6 mt-8">
                <View style={{ position: "relative", height: 58 }}>
                  <View className="flex-row justify-between">
                    {Array.from({ length: CODE_LENGTH }).map((_, i) => {
                      const digit = code[i] || "";
                      const isFilled = i < code.length;
                      const isActive =
                        isFocused && i === code.length && !codeErrored;
                      const borderClass = codeErrored
                        ? "border-red-300 bg-red-50/40"
                        : isActive
                        ? "border-blue-600 bg-white"
                        : isFilled
                        ? "border-blue-200 bg-white"
                        : "border-gray-200 bg-white";
                      return (
                        <View
                          key={i}
                          className={`w-[48px] h-[58px] rounded-2xl border-[1.5px] items-center justify-center ${borderClass}`}
                          style={
                            isActive
                              ? {
                                  shadowColor: "#2563eb",
                                  shadowOffset: { width: 0, height: 4 },
                                  shadowOpacity: 0.18,
                                  shadowRadius: 8,
                                  elevation: 3,
                                }
                              : undefined
                          }
                        >
                          {digit ? (
                            <Text
                              style={{
                                fontFamily: "PlusJakartaSans_700Bold",
                                fontSize: 22,
                                letterSpacing: -0.3,
                                color: "#111827",
                              }}
                            >
                              {digit}
                            </Text>
                          ) : isActive ? (
                            <Caret />
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                  <TextInput
                    ref={hiddenInputRef}
                    value={code}
                    onChangeText={handleCodeChange}
                    onFocus={() => setIsFocused(true)}
                    onBlur={() => setIsFocused(false)}
                    keyboardType="number-pad"
                    maxLength={CODE_LENGTH}
                    textContentType="oneTimeCode"
                    autoComplete="sms-otp"
                    importantForAutofill="yes"
                    editable={!verifying}
                    caretHidden
                    selectionColor="transparent"
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      color: "transparent",
                      backgroundColor: "transparent",
                      fontSize: 1,
                      textAlign: "center",
                    }}
                  />
                </View>

                {codeErrored && (
                  <View className="flex-row items-center justify-center gap-1.5 mt-3">
                    <Ionicons name="alert-circle" size={14} color="#dc2626" />
                    <Text className="text-[12.5px] font-semibold text-red-600">
                      That code didn&apos;t work, try again
                    </Text>
                  </View>
                )}
              </View>

              <View className="items-center mt-6">
                <ResendTimer onResend={handleResend} />
              </View>

              <View className="px-6 mt-8">
                <PrimaryButton
                  label="Continue"
                  busyLabel="Checking…"
                  enabled={isCodeComplete}
                  busy={verifying}
                  onPress={handleVerify}
                />
                <View className="flex-row items-center justify-center gap-1.5 mt-4">
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={13}
                    color="#94a3b8"
                  />
                  <Text className="text-[11.5px] text-gray-500">
                    Codes expire after 10 minutes for your security
                  </Text>
                </View>
              </View>
            </>
          ) : (
            <>
              {/* Hero */}
              <View className="items-center px-6 mt-6">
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
                  <Ionicons
                    name="lock-closed-outline"
                    size={28}
                    color="#2563eb"
                  />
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
                  Choose a new password
                </Text>
                <Text className="text-gray-500 text-[14.5px] mt-2 text-center leading-[21px]">
                  Code confirmed. Pick something you haven&apos;t used before.
                </Text>
              </View>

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
                    New password
                  </Text>
                  <View
                    className={`flex-row items-center rounded-2xl border bg-gray-50 px-4 mb-2 ${
                      focusedField === "password"
                        ? "border-blue-600 bg-white"
                        : "border-gray-200"
                    }`}
                  >
                    <Ionicons
                      name="lock-closed-outline"
                      size={18}
                      color="#9ca3af"
                    />
                    <TextInput
                      className="flex-1 ml-3 py-3 pr-2 text-[15px] text-gray-900"
                      placeholder="At least 8 characters"
                      placeholderTextColor="#9CA3AF"
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      editable={!saving}
                      autoFocus
                      onFocus={() => setFocusedField("password")}
                      onBlur={() => setFocusedField(null)}
                    />
                    <TouchableOpacity
                      onPress={() => setShowPassword((v) => !v)}
                      activeOpacity={0.7}
                      className="w-10 h-10 items-center justify-center -mr-2"
                      hitSlop={4}
                    >
                      <Ionicons
                        name={showPassword ? "eye-off-outline" : "eye-outline"}
                        size={20}
                        color="#6B7280"
                      />
                    </TouchableOpacity>
                  </View>
                  <View className="flex-row items-center gap-1.5 mb-4">
                    <Ionicons
                      name={
                        passwordLongEnough
                          ? "checkmark-circle"
                          : "ellipse-outline"
                      }
                      size={14}
                      color={passwordLongEnough ? "#16a34a" : "#9ca3af"}
                    />
                    <Text
                      className={`text-[12px] ${
                        passwordLongEnough ? "text-green-700" : "text-gray-500"
                      }`}
                    >
                      At least {MIN_PASSWORD} characters
                    </Text>
                  </View>

                  <Text className="text-[13px] font-semibold text-gray-700 mb-2">
                    Confirm new password
                  </Text>
                  <View
                    className={`flex-row items-center rounded-2xl border bg-gray-50 px-4 ${
                      focusedField === "confirm"
                        ? "border-blue-600 bg-white"
                        : confirm.length > 0 && !passwordsMatch
                        ? "border-red-300"
                        : "border-gray-200"
                    }`}
                  >
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={18}
                      color="#9ca3af"
                    />
                    <TextInput
                      className="flex-1 ml-3 py-3 pr-2 text-[15px] text-gray-900"
                      placeholder="Type it again"
                      placeholderTextColor="#9CA3AF"
                      value={confirm}
                      onChangeText={setConfirm}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="new-password"
                      textContentType="newPassword"
                      returnKeyType="done"
                      onSubmitEditing={handleSave}
                      editable={!saving}
                      onFocus={() => setFocusedField("confirm")}
                      onBlur={() => setFocusedField(null)}
                    />
                  </View>
                  {confirm.length > 0 && !passwordsMatch && (
                    <View className="flex-row items-center gap-1.5 mt-2">
                      <Ionicons name="alert-circle" size={14} color="#dc2626" />
                      <Text className="text-[12px] font-semibold text-red-600">
                        Passwords don&apos;t match yet
                      </Text>
                    </View>
                  )}

                  <View className="mt-5">
                    <PrimaryButton
                      label="Save new password"
                      busyLabel="Saving…"
                      enabled={canSave}
                      busy={saving}
                      onPress={handleSave}
                    />
                  </View>

                  <View className="flex-row items-center justify-center gap-1.5 mt-4">
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={13}
                      color="#94a3b8"
                    />
                    <Text className="text-[11.5px] text-gray-500">
                      You&apos;ll log in with this password from now on
                    </Text>
                  </View>
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
