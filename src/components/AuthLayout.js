import React, {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useReducedMotion } from "react-native-reanimated";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../context/ThemeContext";

const brand = require("../../assets/tagit_dark.png");
const pink = "#d62056";
const Transition = createContext((next) => next());
export const useAuthTransition = () => useContext(Transition);

// Keep the reveal mounted across a stack reset, including a return to a protected screen.
export function AuthTransitionProvider({ children }) {
  const reduce = useReducedMotion();
  const { colors: c } = useTheme();
  const progress = useRef(new Animated.Value(0)).current;
  const busy = useRef(false);
  const [message, setMessage] = useState("");
  const finish = useCallback(
    (next, label = "Signed in") => {
      if (busy.current) return;
      Keyboard.dismiss();
      if (reduce) return next();
      busy.current = true;
      setMessage(label);
      const animate = (toValue, duration) =>
        Animated.timing(progress, {
          toValue,
          duration,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: Platform.OS !== "web",
        });
      animate(1, 175).start(() => {
        try {
          next();
        } finally {
          Animated.sequence([Animated.delay(210), animate(0, 245)]).start(
            () => {
              busy.current = false;
              setMessage("");
            },
          );
        }
      });
    },
    [progress, reduce],
  );
  return (
    <Transition.Provider value={finish}>
      {children}
      {!!message && (
        <Animated.View
          accessibilityViewIsModal
          accessibilityLiveRegion="polite"
          style={[
            StyleSheet.absoluteFill,
            s.success,
            { backgroundColor: c.background, opacity: progress },
          ]}
        >
          <Animated.View
            style={[
              s.check,
              {
                transform: [
                  {
                    scale: progress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.65, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            <Ionicons name="checkmark" color="white" size={40} />
          </Animated.View>
          <Text style={[s.title, { color: c.dark }]}>{message}</Text>
        </Animated.View>
      )}
    </Transition.Provider>
  );
}

export function AuthLayout({
  title,
  subtitle,
  back,
  children,
  mode,
  switchMode,
  busy,
}) {
  const { colors: c, isDark } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <LinearGradient
        pointerEvents="none"
        colors={isDark ? ["#39142900", "#39142999"] : ["#fff2f500", "#ffe4ec"]}
        style={s.glow}
      />
      <KeyboardAwareScrollView
        keyboardShouldPersistTaps="handled"
        bottomOffset={30}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.wrap}>
          <View style={s.brand}>
            {!!back && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Go back"
                onPress={back}
                disabled={busy}
                style={[
                  s.back,
                  { backgroundColor: c.surface, borderColor: c.border },
                ]}
              >
                <Ionicons name="chevron-back" size={22} color={c.dark} />
              </Pressable>
            )}
            <Image
              source={brand}
              accessibilityLabel="Tagit"
              style={{ width: 124, height: 48 }}
              resizeMode="contain"
            />
          </View>
          <View style={{ gap: 7 }}>
            <Text
              accessibilityRole="header"
              style={[s.title, { color: c.dark }]}
            >
              {title}
            </Text>
            <Text style={[s.subtitle, { color: c.muted }]}>{subtitle}</Text>
          </View>
          {switchMode && (
            <View
              accessibilityRole="tablist"
              style={[
                s.tabs,
                { backgroundColor: isDark ? "#151f2e" : "#f0f2f7" },
              ]}
            >
              {["Sign in", "Create account"].map((label, i) => {
                const selected = mode === (i === 0);
                return (
                  <Pressable
                    key={label}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    style={[
                      s.tab,
                      selected && {
                        backgroundColor: isDark ? "#354259" : "#fff",
                      },
                    ]}
                    disabled={busy}
                    onPress={() => switchMode(i === 0)}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: "700",
                        color: selected ? (isDark ? "#fff" : pink) : c.muted,
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          {children}
        </View>
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

export function AuthField({ label, icon, secret = false, action, ...props }) {
  const { colors: c, isDark } = useTheme();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  return (
    <View style={{ gap: 7 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 4,
        }}
      >
        <Text style={{ color: c.dark, fontWeight: "600", fontSize: 14 }}>
          {label}
        </Text>
        {action}
      </View>
      <View
        style={[
          s.input,
          {
            backgroundColor: c.surface,
            borderColor: focused ? (isDark ? "#ff829e" : pink) : c.border,
          },
        ]}
      >
        <Ionicons
          name={icon || "lock-closed-outline"}
          size={19}
          color={focused ? c.primary : c.muted}
        />
        <TextInput
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholderTextColor={c.muted}
          secureTextEntry={secret && !visible}
          style={{
            flex: 1,
            fontSize: 16,
            color: c.dark,
            minHeight: 50,
            paddingVertical: 10,
          }}
          {...props}
        />
        {secret && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? "Hide password" : "Show password"}
            onPress={() => setVisible((v) => !v)}
            hitSlop={10}
          >
            <Ionicons
              name={visible ? "eye-off-outline" : "eye-outline"}
              size={21}
              color={c.muted}
            />
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function AuthButton({ label, onPress, disabled, loading, provider }) {
  const { colors: c } = useTheme();
  const color = provider ? c.dark : "#fff";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        {
          opacity: pressed ? 0.78 : disabled && !loading ? 0.65 : 1,
          backgroundColor: provider ? c.surface : pink,
          borderColor: provider ? c.border : pink,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {provider && (
            <Ionicons
              name={"logo-" + provider}
              size={21}
              color={provider === "google" ? "#4285f4" : color}
            />
          )}
          <Text style={{ fontSize: 16, fontWeight: "700", color }}>
            {label}
          </Text>
          {!provider && (
            <Ionicons name="arrow-forward" size={19} color={color} />
          )}
        </>
      )}
    </Pressable>
  );
}

export function AuthLink({ label, onPress, disabled }) {
  const { isDark } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
    >
      <Text
        style={{
          fontSize: 14,
          fontWeight: "700",
          color: isDark ? "#ff8daa" : pink,
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  success: {
    zIndex: 100,
    alignItems: "center",
    justifyContent: "center",
    gap: 18,
  },
  check: {
    backgroundColor: pink,
    width: 78,
    height: 78,
    borderRadius: 39,
    alignItems: "center",
    justifyContent: "center",
  },
  glow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 240,
    transform: [{ rotate: "180deg" }],
  },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  wrap: { width: "100%", maxWidth: 420, gap: 22 },
  brand: { alignItems: "center", justifyContent: "center", minHeight: 48 },
  back: {
    position: "absolute",
    left: 0,
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  title: {
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.85,
    fontWeight: "800",
    textAlign: "center",
  },
  subtitle: { fontSize: 15, lineHeight: 21, textAlign: "center" },
  tabs: { flexDirection: "row", borderRadius: 16, padding: 4, gap: 4 },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: 13,
    paddingHorizontal: 4,
  },
  input: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 15,
    gap: 12,
  },
  button: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 10,
  },
});
