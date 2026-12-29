import { Fragment, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  getProductPhotoCrop,
  initialPhotoCrop,
  movePhotoCrop,
  toPixelCrop,
} from "../utils/productPhotoCrop";

export function ProductPhotoCropper({
  assets,
  busy,
  colors: theme,
  insets,
  onCancel,
  onApply,
}) {
  const colors = {
    ...theme,
    background: "#090e16",
    dark: "#fff",
    muted: "#b3bdcc",
    border: "#343d49",
    primary: "#52e6cb",
    onPrimary: "#082721",
  };
  const [grid, setGrid] = useState(true);
  const [index, setIndex] = useState(0);
  const [crops, setCrops] = useState({});
  const { width, height } = useWindowDimensions();
  const frame = Math.max(
    80,
    Math.min(
      width - 32,
      height - insets.top - insets.bottom - (assets.length > 1 ? 330 : 264),
      480,
    ),
  );
  const asset = assets[index];
  const dimensions = { width: asset.width, height: asset.height };
  const crop = crops[index] || initialPhotoCrop;
  const rect = getProductPhotoCrop(dimensions, crop);
  const scale = frame / rect.width;
  const latest = useRef(crop);
  latest.current = crop;
  const trackWidth = useRef(1);
  const pan = useMemo(() => {
    let start;
    const update = ({ nativeEvent: event }) => {
      const [a, b] = event.touches;
      if (!a) return;
      const point = {
        x: b ? (a.locationX + b.locationX) / 2 : a.locationX,
        y: b ? (a.locationY + b.locationY) / 2 : a.locationY,
        distance: b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0,
      };
      if (!start || start.count !== event.touches.length) {
        start = { point, crop: latest.current, count: event.touches.length };
        return;
      }
      const next = movePhotoCrop(asset, start.crop, start.point, point, frame);
      latest.current = next;
      setCrops((previous) => ({ ...previous, [index]: next }));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !busy,
      onPanResponderGrant: (event) => {
        start = null;
        update(event);
      },
      onPanResponderMove: update,
    });
  }, [asset, busy, frame, index]);

  const slide = (event) => {
    const fraction = Math.max(
      0,
      Math.min(1, event.nativeEvent.locationX / trackWidth.current),
    );
    zoom(1 + fraction * 3, true);
  };

  const zoom = (delta, absolute = false) => {
    setCrops((previous) => {
      const current = previous[index] || initialPhotoCrop;
      const visible = getProductPhotoCrop(asset, current);
      return {
        ...previous,
        [index]: {
          x: (visible.originX + visible.width / 2) / asset.width,
          y: (visible.originY + visible.height / 2) / asset.height,
          zoom: Math.max(
            1,
            Math.min(4, absolute ? delta : current.zoom + delta),
          ),
        },
      };
    });
  };

  const apply = () => {
    onApply(
      assets.map((photo, i) =>
        toPixelCrop(getProductPhotoCrop(photo, crops[i] || initialPhotoCrop))
      ),
    );
  };

  return (
    <View
      style={[styles.container, {
        backgroundColor: colors.background,
        paddingTop: insets.top + 8,
        paddingBottom: insets.bottom + 12,
      }]}
    >
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          onPress={onCancel}
          disabled={busy}
          hitSlop={10}
        >
          <Text style={{ color: colors.primary }}>Cancel</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.dark }]}>Frame photo</Text>
        <Text style={{ color: colors.muted }}>
          {index + 1} / {assets.length}
        </Text>
      </View>
      <View style={styles.editor}>
        <View style={[styles.header, { width: frame }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle grid"
            accessibilityState={{ checked: grid }}
            onPress={() => setGrid(!grid)}
            hitSlop={8}
          >
            <Ionicons
              name="grid-outline"
              size={21}
              color={grid ? colors.primary : colors.muted}
            />
          </Pressable>
          <Text style={{ color: colors.muted, fontSize: 12 }}>
            1:1 · {crop.zoom.toFixed(2)}×
          </Text>
          <Pressable
            hitSlop={8}
            disabled={busy}
            onPress={() =>
              setCrops((prev) => ({ ...prev, [index]: initialPhotoCrop }))}
          >
            <Text style={{ color: colors.primary, fontWeight: "600" }}>
              Reset
            </Text>
          </Pressable>
        </View>
        <View
          {...pan.panHandlers}
          style={[
            styles.frame,
            { width: frame, height: frame, borderColor: colors.border },
            Platform.OS === "web" && { touchAction: "none" },
          ]}
        >
          <Image
            key={asset.uri}
            pointerEvents="none"
            source={{ uri: asset.uri }}
            resizeMode="stretch"
            style={{
              position: "absolute",
              width: asset.width * scale,
              height: asset.height * scale,
              left: -rect.originX * scale,
              top: -rect.originY * scale,
            }}
          />
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {grid &&
              [1, 2].map((n) => (
                <View key={n} style={StyleSheet.absoluteFill}>
                  <View
                    style={[styles.line, {
                      top: frame * n / 3,
                      width: "100%",
                      height: 1,
                    }]}
                  />
                  <View
                    style={[styles.line, {
                      left: frame * n / 3,
                      height: "100%",
                      width: 1,
                    }]}
                  />
                </View>
              ))}
            {[0, 1, 2, 3].map((n) => (
              <View
                key={n}
                style={[styles.corner, {
                  [n < 2 ? "top" : "bottom"]: 0,
                  [n % 2 ? "right" : "left"]: 0,
                  transform: [{ rotate: [0, 90, 270, 180][n] + "deg" }],
                }]}
              />
            ))}
          </View>
        </View>
        <Text style={{ color: colors.muted, fontSize: 12 }}>
          Drag to position · Pinch to zoom
        </Text>
        <View style={[styles.zoom, { width: frame }]}>
          {[-0.25, 0.25].map((delta) => {
            const disabled = busy ||
              (delta < 0 ? crop.zoom <= 1 : crop.zoom >= 4);
            return (
              <Fragment key={delta}>
                {delta > 0 && (
                  <View
                    style={{ flex: 1, height: 44, justifyContent: "center" }}
                    onLayout={(e) => {
                      trackWidth.current = e.nativeEvent.layout.width;
                    }}
                    onStartShouldSetResponder={() => !busy}
                    onResponderGrant={slide}
                    onResponderMove={slide}
                  >
                    <View
                      pointerEvents="none"
                      style={{
                        height: 4,
                        backgroundColor: "#354050",
                        borderRadius: 4,
                      }}
                    >
                      <View
                        style={{
                          height: 4,
                          backgroundColor: colors.primary,
                          width: ((crop.zoom - 1) / 3 * 100) + "%",
                        }}
                      />
                      <View
                        style={{
                          position: "absolute",
                          left: ((crop.zoom - 1) / 3 * 100) + "%",
                          top: -7,
                          marginLeft: -9,
                          width: 18,
                          height: 18,
                          borderRadius: 9,
                          backgroundColor: "white",
                        }}
                      />
                    </View>
                  </View>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={delta < 0 ? "Zoom out" : "Zoom in"}
                  onPress={() => zoom(delta)}
                  disabled={disabled}
                  style={[styles.zoomButton, {
                    borderColor: colors.border,
                    opacity: disabled ? 0.4 : 1,
                  }]}
                >
                  <Ionicons
                    name={delta < 0 ? "remove" : "add"}
                    size={22}
                    color={colors.dark}
                  />
                </Pressable>
              </Fragment>
            );
          })}
        </View>
      </View>
      {assets.length > 1 && (
        <View style={styles.thumbnailRow}>
          {assets.map((photo, i) => (
            <Pressable
              key={photo.uri}
              accessibilityRole="button"
              accessibilityLabel={`Edit photo ${i + 1}`}
              accessibilityState={{ selected: i === index }}
              disabled={busy}
              onPress={() => setIndex(i)}
              style={[styles.thumbnail, {
                borderColor: i === index ? colors.primary : colors.border,
              }]}
            >
              <Image
                source={{ uri: photo.uri }}
                style={styles.thumbnailImage}
              />
            </Pressable>
          ))}
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={apply}
        style={[styles.apply, { backgroundColor: colors.primary }]}
      >
        {busy
          ? <ActivityIndicator color={colors.onPrimary} />
          : (
            <Text style={[styles.applyText, { color: colors.onPrimary }]}>
              Use {assets.length} {assets.length === 1 ? "photo" : "photos"}
            </Text>
          )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
  },
  title: { fontSize: 18, fontWeight: "700" },
  editor: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  frame: { overflow: "hidden" },
  line: {
    position: "absolute",
    backgroundColor: "#8999a7aa",
    shadowColor: "#000",
    shadowRadius: 1,
    shadowOpacity: 0.6,
  },
  corner: {
    position: "absolute",
    width: 24,
    height: 24,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderColor: "#52e6cb",
  },
  zoom: { flexDirection: "row", gap: 12 },
  zoomButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
  },
  thumbnailRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
    marginVertical: 12,
  },
  thumbnail: {
    width: 45,
    height: 45,
    borderWidth: 2,
    borderRadius: 8,
    overflow: "hidden",
  },
  thumbnailImage: { width: "100%", height: "100%" },
  apply: {
    minHeight: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  applyText: { fontSize: 15, fontWeight: "700" },
});
