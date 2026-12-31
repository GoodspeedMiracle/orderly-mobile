import { useEffect, useRef } from "react";
import { Animated, Pressable, Platform } from "react-native";
import * as Haptics from "expo-haptics";

type Props = {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  /** Track colour when on. Defaults to the brand blue. */
  activeColor?: string;
  accessibilityLabel?: string;
};

const TRACK_W = 44;
const TRACK_H = 26;
const THUMB = 22;
const PAD = 2;

/**
 * Our own switch, drawn to match the web dashboard's toggle (44x26
 * track, white thumb, brand blue when on) so the two surfaces look
 * the same. The native Switch renders differently on every OS version
 * and cannot be sized, which is why it is not used here.
 */
export default function ToggleSwitch({
  value,
  onValueChange,
  disabled = false,
  activeColor = "#0080ff",
  accessibilityLabel,
}: Props) {
  const anim = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: value ? 1 : 0,
      duration: 160,
      useNativeDriver: false,
    }).start();
  }, [value, anim]);

  const trackColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ["#d1d5db", activeColor],
  });
  const thumbX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [PAD, TRACK_W - THUMB - PAD],
  });

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      hitSlop={8}
      onPress={() => {
        if (Platform.OS === "ios") Haptics.selectionAsync().catch(() => {});
        onValueChange(!value);
      }}
      style={{ opacity: disabled ? 0.6 : 1 }}
    >
      <Animated.View
        style={{
          width: TRACK_W,
          height: TRACK_H,
          borderRadius: TRACK_H / 2,
          backgroundColor: trackColor,
          justifyContent: "center",
        }}
      >
        <Animated.View
          style={{
            width: THUMB,
            height: THUMB,
            borderRadius: THUMB / 2,
            backgroundColor: "#ffffff",
            transform: [{ translateX: thumbX }],
            shadowColor: "#0f172a",
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.18,
            shadowRadius: 2,
            elevation: 2,
          }}
        />
      </Animated.View>
    </Pressable>
  );
}
