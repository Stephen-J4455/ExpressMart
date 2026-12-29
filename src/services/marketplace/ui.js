import { useState, useRef, memo } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  ActivityIndicator,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../context/ThemeContext";
import { shareService } from "../../utils/shareUtils";
import { useToast } from "../../context/ToastContext";
import { LazyImage } from "../../components/LazyImage";
import { priceLabel, current, rating } from "./model";

export function useTask(onError) {
  const toast = useToast(),
    lock = useRef(false),
    [working, set] = useState(false);
  const run = async (fn, message) => {
    if (lock.current) return;
    lock.current = true;
    set(true);
    try {
      const data = await fn();
      if (message) toast.success(message);
      return data;
    } catch (e) {
      if (onError) onError(e.message || "Please try again");
      else toast.error(e.message || "Please try again");
    } finally {
      lock.current = false;
      set(false);
    }
  };
  return { working, run };
}
export function T({ children, big, muted, bold, style, ...props }) {
  const { colors: c } = useTheme();
  return (
    <Text
      {...props}
      style={[
        {
          fontSize: big ? 20 : 14,
          lineHeight: big ? 26 : 20,
          fontWeight: big || bold ? "700" : "400",
          color: muted ? c.muted : c.dark,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Row({ children }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        flexWrap: "wrap",
      }}
    >
      {children}
    </View>
  );
}
export function Panel({ children }) {
  const { colors: c } = useTheme();
  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: c.surface, borderColor: c.border },
      ]}
    >
      {children}
    </View>
  );
}
export function Btn({ children, onPress, secondary, disabled, icon }) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: secondary ? c.surfaceAlpha : c.primary,
          opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
        },
      ]}
    >
      {icon && (
        <Ionicons
          name={icon}
          size={17}
          color={secondary ? c.dark : c.onPrimary}
        />
      )}
      <T bold style={{ color: secondary ? c.dark : c.onPrimary, fontSize: 13 }}>
        {children}
      </T>
    </Pressable>
  );
}
export function Choices({ values, value, set, multiple }) {
  return (
    <Row>
      {values.map((x) => (
        <Btn
          key={x}
          secondary={multiple ? !value.includes(x) : x !== value}
          onPress={() =>
            set(
              multiple
                ? value.includes(x)
                  ? value.filter((v) => v !== x)
                  : [...value, x]
                : x,
            )
          }
        >
          {x}
        </Btn>
      ))}
    </Row>
  );
}
export function Field({ label, value, set, number, multi, ...rest }) {
  const { colors: c } = useTheme();
  return (
    <View style={{ gap: 5 }}>
      {label && <T bold>{label}</T>}
      <TextInput
        accessibilityLabel={label || rest.placeholder}
        value={String(value ?? "")}
        onChangeText={set}
        keyboardType={number ? "decimal-pad" : "default"}
        multiline={multi}
        placeholderTextColor={c.muted}
        style={{
          borderWidth: 1,
          borderColor: c.border,
          color: c.dark,
          borderRadius: 12,
          padding: 12,
          minHeight: multi ? 90 : 44,
          textAlignVertical: multi ? "top" : "center",
        }}
        {...rest}
      />
    </View>
  );
}
export function ShareService({ service, color }) {
  const toast = useToast();
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Share service"
      hitSlop={4}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        minHeight: 44,
        paddingHorizontal: 6,
        marginLeft: "auto",
      }}
      onPress={async (event) => {
        event.stopPropagation();
        const result = await shareService(service.id, service.title);
        if (result.cancelled) return;
        if (!result.success)
          toast.error("Could not share service", result.error);
        else if (result.method === "clipboard")
          toast.success("Service link copied");
      }}
    >
      <Ionicons name="pricetags-outline" size={20} color={color ?? c.muted} />
      <T muted bold style={{ fontSize: 12, color: color ?? c.muted }}>
        tag
      </T>
    </Pressable>
  );
}

export function Page({
  title,
  children,
  state,
  working,
  list = false,
  footer,
  maxWidth = 740,
  onBack,
}) {
  const { colors: c } = useTheme(),
    nav = useNavigation(),
    ins = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{
        flex: 1,
        backgroundColor: c.background,
        paddingTop: ins.top,
        paddingBottom: ins.bottom,
      }}
    >
      <View style={{ flex: 1, width: "100%", maxWidth, alignSelf: "center" }}>
        <View
          style={{
            flexDirection: "row",
            padding: 14,
            gap: 12,
            alignItems: "center",
          }}
        >
          <Pressable
            accessibilityLabel="Go back"
            hitSlop={12}
            onPress={onBack ?? (() => nav.goBack())}
          >
            <Ionicons name="arrow-back" size={24} color={c.dark} />
          </Pressable>
          <T big style={{ flex: 1 }}>
            {title}
          </T>
          {working || state?.busy ? (
            <ActivityIndicator color={c.primary} />
          ) : (
            state && (
              <Pressable
                accessibilityLabel="Refresh"
                hitSlop={12}
                onPress={state.reload}
              >
                <Ionicons name="refresh" size={22} color={c.primary} />
              </Pressable>
            )
          )}
        </View>
        {state?.error ? (
          <Panel>
            <T>{state.error}</T>
            <Btn onPress={state.reload}>Try again</Btn>
          </Panel>
        ) : list ? (
          children
        ) : (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.body}
          >
            {children}
          </ScrollView>
        )}
        {!state?.error && footer}
      </View>
    </KeyboardAvoidingView>
  );
}
export const ServiceCard = memo(function ServiceCard({
  service: x,
  load = true,
}) {
  const nav = useNavigation(),
    { colors: c } = useTheme();
  const badge = current(x.sponsored_until)
    ? "SPONSORED"
    : current(x.featured_until)
      ? "FEATURED"
      : "SERVICE";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => nav.push("ServiceDetail", { id: x.id })}
      style={{
        padding: 12,
        gap: 10,
        backgroundColor: c.surface,
        borderBottomWidth: 1,
        borderColor: c.border,
      }}
    >
      <Row>
        <Ionicons name="briefcase-outline" size={17} color={c.primary} />
        <T bold style={{ color: c.primary, fontSize: 11 }}>
          {badge}
        </T>
        <T muted>{x.category}</T>
      </Row>
      {!!x.media?.[0] && (
        <LazyImage
          source={{ uri: x.media[0] }}
          loadSource={load}
          style={{ width: "100%", aspectRatio: 1.8, borderRadius: 16 }}
        />
      )}
      <T big numberOfLines={2}>
        {x.title}
      </T>
      <T>
        {x.seller?.name}
        {current(x.seller?.plan?.premium_until) ? " · Premium" : ""}
        {x.seller?.is_verified || x.seller?.plan?.verification === "approved"
          ? " ✓"
          : ""}
        {rating(x) ? "   ★ " + rating(x) : ""}
      </T>
      <T muted>
        {[
          x.area?.location,
          x.area?.modes?.join(" / "),
          x.km != null ? x.km + " km away" : null,
          x.hours?.length + " days/week",
        ]
          .filter(Boolean)
          .join(" · ")}
      </T>
      <Row>
        <T bold style={{ flex: 1 }}>
          {priceLabel(x)}
        </T>
        <Btn onPress={() => nav.push("ServiceDetail", { id: x.id })}>
          {x.pricing === "quote"
            ? "Book"
            : x.pricing === "starting"
              ? "Get quote"
              : "Book now"}
        </Btn>
        <ShareService service={x} />
      </Row>
    </Pressable>
  );
});
export const styles = StyleSheet.create({
  body: { padding: 16, gap: 14, paddingBottom: 60 },
  panel: { padding: 16, gap: 12, borderRadius: 18, borderWidth: 1 },
  btn: {
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
    borderRadius: 22,
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
});
