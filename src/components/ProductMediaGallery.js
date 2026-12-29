import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

export function ProductMediaGallery(
  {
    photos,
    colors,
    accent,
    add,
    remove,
    promote,
    busy,
    picking,
    create,
    createDisabled,
    notice,
  },
) {
  const count = photos.length;
  const tile = (index) => {
    const photo = photos[index];
    if (!photo) {
      return (
        <Pressable
          key={index}
          accessibilityRole="button"
          accessibilityLabel="Add photos"
          disabled={busy}
          onPress={add}
          style={[s.tile, s.slot, {
            borderColor: colors.border,
            backgroundColor: colors.light,
          }]}
        >
          {picking && index === count
            ? <ActivityIndicator color={accent} />
            : (
              <Ionicons
                name="add"
                size={24}
                color={index === count ? accent : colors.muted}
              />
            )}
        </Pressable>
      );
    }
    const selectable = index > 0 && !!promote;
    return (
      <View key={photo.key} style={[s.tile, { backgroundColor: colors.light }]}>
        <Pressable
          disabled={busy || !selectable}
          onPress={() =>
            promote(index)}
          accessibilityRole={selectable ? "button" : "image"}
          accessibilityLabel={selectable
            ? `Make photo ${index + 1} the cover`
            : index
            ? `Photo ${index + 1}`
            : "Cover photo"}
          style={StyleSheet.absoluteFill}
        >
          <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} />
        </Pressable>
        {!index && (
          <View pointerEvents="none" style={s.badge}>
            <Ionicons name="star" size={11} color="#fff" />
            <Text style={{ fontSize: 11, fontWeight: "700", color: "#fff" }}>
              Cover
            </Text>
          </View>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove photo ${index + 1}`}
          disabled={busy}
          hitSlop={4}
          onPress={() =>
            remove(photo)}
          style={s.remove}
        >
          <Ionicons name="close" size={17} color="#fff" />
        </Pressable>
      </View>
    );
  };
  return (
    <View style={{ gap: 12, marginBottom: 12 }}>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Text style={{ fontSize: 18, fontWeight: "800", color: colors.dark }}>
          Product photos
        </Text>
        <Text style={{ color: colors.muted, fontWeight: "600", fontSize: 13 }}>
          {count} / 5
        </Text>
      </View>
      {count
        ? (
          <>
            <View style={[s.row, { gap: 8, alignItems: "stretch" }]}>
              <View style={{ flex: 1, aspectRatio: 1 }}>{tile(0)}</View>
              <View style={{ flex: 1, gap: 8 }}>
                <View
                  style={[s.row, { flex: 1, gap: 8, alignItems: "stretch" }]}
                >
                  {tile(1)}
                  {tile(2)}
                </View>
                <View
                  style={[s.row, { flex: 1, gap: 8, alignItems: "stretch" }]}
                >
                  {tile(3)}
                  {tile(4)}
                </View>
              </View>
            </View>
            <Text style={s.note(colors)}>
              {count > 1 && promote
                ? "Tap a smaller photo to make it the cover."
                : count < 5
                ? "Add more angles to show shape and detail."
                : "Your first photo is the cover."}
            </Text>
          </>
        )
        : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add photos"
            onPress={add}
            disabled={busy}
            style={[s.empty, {
              borderColor: accent,
              backgroundColor: colors.light,
            }]}
          >
            <View
              style={{
                height: 62,
                width: 82,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <View
                style={[s.print, {
                  backgroundColor: accent,
                  opacity: .35,
                  transform: [{ rotate: "-16deg" }, { translateX: -8 }],
                }]}
              />
              <View
                style={[s.print, {
                  backgroundColor: accent,
                  transform: [{ rotate: "8deg" }, { translateX: 6 }],
                }]}
              >
                <Ionicons name="image-outline" color={colors.light} size={32} />
              </View>
            </View>
            <Text
              style={{ fontSize: 17, fontWeight: "700", color: colors.dark }}
            >
              Add product photos
            </Text>
            <Text style={s.note(colors)}>
              Choose up to 5. The first is your cover.
            </Text>
            <View
              style={[s.row, {
                paddingHorizontal: 18,
                paddingVertical: 10,
                borderRadius: 24,
                backgroundColor: accent,
              }]}
            >
              {picking
                ? <ActivityIndicator color={colors.light} />
                : <Ionicons name="add" color={colors.light} size={19} />}
              <Text style={{ fontWeight: "800", color: colors.light }}>
                {picking ? "Preparing…" : "Choose photos"}
              </Text>
            </View>
          </Pressable>
        )}
      <Pressable
        disabled={createDisabled}
        onPress={create}
        accessibilityRole="button"
        accessibilityLabel="Auto-create with Tag AI"
        accessibilityState={{ disabled: createDisabled }}
      >
        <LinearGradient
          colors={["#103a3c", "#132237"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[s.row, { padding: 16, borderRadius: 18, gap: 12 }]}
        >
          <Ionicons name="sparkles" size={25} color="#64f2d5" />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: "white", fontWeight: "800", fontSize: 15 }}>
              Auto-create with Tag AI
            </Text>
            <Text style={{ color: "#c1dcdf", fontSize: 12, lineHeight: 17 }}>
              {count
                ? "Draft a title, description and specs from your photo."
                : "Add a photo to generate product details."}
            </Text>
          </View>
          <Ionicons
            name={createDisabled ? "lock-closed-outline" : "arrow-forward"}
            color="#64f2d5"
            size={20}
          />
        </LinearGradient>
      </Pressable>
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={s.note(colors)}>
          {notice}
        </Text>
      )}
    </View>
  );
}

const s = {
  note: (colors) => ({ color: colors.muted, fontSize: 13, lineHeight: 18 }),
  ...StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: 6 },
    tile: { flex: 1, borderRadius: 14, overflow: "hidden" },
    slot: {
      alignItems: "center",
      justifyContent: "center",
      borderStyle: "dashed",
      borderWidth: 1.5,
    },
    remove: {
      position: "absolute",
      right: 4,
      top: 4,
      backgroundColor: "#07111ec9",
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
    },
    badge: {
      position: "absolute",
      bottom: 9,
      left: 9,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 16,
      backgroundColor: "#07111ed9",
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },
    empty: {
      borderRadius: 20,
      paddingVertical: 24,
      paddingHorizontal: 10,
      borderWidth: 1.5,
      borderStyle: "dashed",
      alignItems: "center",
      gap: 10,
    },
    print: {
      width: 56,
      height: 48,
      borderRadius: 10,
      position: "absolute",
      alignItems: "center",
      justifyContent: "center",
    },
  }),
};
