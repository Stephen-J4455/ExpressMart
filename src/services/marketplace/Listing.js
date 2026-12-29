import { memo, useState } from "react";
import { View, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import { useTheme } from "../../context/ThemeContext";
import { T, ShareService } from "./ui";
import { priceLabel, rating, current } from "./model";

const categoriesUI = {
  All: ["All", "grid", "#ffe2eb", "#aa2149"],
  "Beauty & Personal Care": ["Beauty", "cut", "#ffe2eb", "#b51c53"],
  "Home Services": ["Home", "home", "#dcf7f2", "#087665"],
  Technology: ["Tech", "hardware-chip", "#e3ecff", "#3554ab"],
  "Creative Services": ["Creative", "camera", "#eee6ff", "#6844b8"],
  Automotive: ["Auto", "car-sport", "#ffeed6", "#974d14"],
  Fashion: ["Fashion", "shirt", "#fde3f4", "#9d2371"],
  Education: ["Education", "school", "#dff2ff", "#155788"],
  Events: ["Events", "balloon", "#ffe5dc", "#a2391b"],
  "Digital Services": ["Digital", "desktop", "#e7e5ff", "#5843a0"],
  "Health & Fitness": ["Fitness", "fitness", "#def5dc", "#296632"],
};
export function categoryStyle(name) {
  return categoriesUI[name] || [name, "briefcase", "#e2ecff", "#244582"];
}

export function ProviderIcon({ seller, size, load, bg, ink }) {
  const [failed, setFailed] = useState(null);
  const uri = seller?.avatar?.trim();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: bg,
      }}
    >
      {load && uri && failed !== uri ? (
        <Image
          source={{ uri }}
          style={[StyleSheet.absoluteFill, { backgroundColor: "white" }]}
          contentFit="contain"
          recyclingKey={uri}
          onError={() => setFailed(uri)}
        />
      ) : (
        <Ionicons
          name={seller?.id ? "storefront-outline" : "person-outline"}
          size={size / 2}
          color={ink}
        />
      )}
    </View>
  );
}

export const Listing = memo(function Listing({
  item: x,
  nav,
  width = "100%",
  feed = false,
  load = true,
}) {
  const { colors: c } = useTheme();
  const [failed, setFailed] = useState(null);
  const cover = x.media?.[0];
  const [photo, setPhoto] = useState(null);
  const [cardWidth, setCardWidth] = useState(0);
  const illustrated = !!cover && failed !== cover;
  const ratio = photo?.uri === cover ? photo.ratio : 1;
  // Keep the title below the badges even on short panoramic images.
  const overlap = Math.min(112, Math.max(0, cardWidth / ratio - 58));
  const text = illustrated ? "#fff" : c.dark;
  const muted = illustrated ? "#dce2ed" : c.muted;
  const button = illustrated ? "#101828" : c.background;
  const [, icon, bg, ink] = categoryStyle(x.category);
  const stars = rating(x);
  const badge = current(x.sponsored_until)
    ? "Sponsored"
    : current(x.featured_until)
      ? "Featured"
      : null;
  const premium = current(x.seller?.plan?.premium_until);
  const verified =
    x.seller?.is_verified || x.seller?.plan?.verification === "approved";
  const place = [
    x.area?.location,
    x.km != null ? x.km + " km away" : null,
    ...(x.area?.modes || []),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Pressable
      onLayout={event => setCardWidth(event.nativeEvent.layout.width - 2)}
      accessibilityRole="button"
      onPress={() => nav.push("ServiceDetail", { id: x.id })}
      style={({ pressed }) => [
        s.card,
        feed && { borderRadius: 0 },
        {
          width,
          backgroundColor: illustrated ? "#090f19" : c.surface,
          borderColor: c.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      {feed && (
        <View style={[s.line, { backgroundColor: c.surface, paddingHorizontal: 14, paddingVertical: 12 }]}>
          <ProviderIcon
            seller={x.seller}
            size={40}
            load={load}
            bg={bg}
            ink={ink}
          />
          <View style={{ flex: 1 }}>
            <View style={s.line}>
              <T bold numberOfLines={1} style={{ flexShrink: 1 }}>
                {x.seller?.name}
              </T>
              {verified && (
                <Ionicons
                  name="checkmark-circle"
                  accessibilityLabel="Verified provider"
                  size={17}
                  color="#2784db"
                />
              )}
            </View>
            <T muted numberOfLines={1} style={{ fontSize: 12 }}>
              {premium ? "Premium · " : ""}
              {x.category}
            </T>
          </View>
          <View
            style={[
              s.line,
              {
                backgroundColor: bg,
                borderRadius: 16,
                paddingHorizontal: 10,
                paddingVertical: 4,
              },
            ]}
          >
            <Ionicons name="briefcase-outline" color={ink} size={14} />
            <T bold style={{ color: ink, fontSize: 12 }}>
              Service
            </T>
          </View>
        </View>
      )}
      <View
        style={[
          s.cover,
          { backgroundColor: bg },
          illustrated && { aspectRatio: ratio, backgroundColor: "#090f19" },
        ]}
      >
        {load && cover && failed !== cover ? (
          <Image
            source={{ uri: cover }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            onLoad={({ source }) => {
              if (source.width && source.height)
                setPhoto({ uri: cover, ratio: source.width / source.height });
            }}
            recyclingKey={x.id}
            onError={() => setFailed(cover)}
          />
        ) : (
          <>
            <Ionicons name={icon} size={48} color={ink} />
            <T bold style={{ color: ink }}>
              {x.category}
            </T>
          </>
        )}
        {illustrated && (
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(9,15,25,0)", "rgba(9,15,25,0.90)", "#090f19"]}
            locations={[0, 0.51, 1]}
            style={s.shade}
          />
        )}
        {!!badge && (
          <View style={[s.badge, { left: 12 }]}>
            <T bold style={s.light}>
              {badge}
            </T>
          </View>
        )}
        {!!stars && (
          <View style={[s.badge, { right: 12 }]}>
            <Ionicons name="star" color="#ffcb52" size={14} />
            <T bold style={s.light}>
              {stars} ({x.reviews.length})
            </T>
          </View>
        )}
      </View>
      <View style={[s.details, illustrated && { marginTop: -overlap }]}>
        {!feed && (
          <View style={s.line}>
            <ProviderIcon
              seller={x.seller}
              size={28}
              load={load}
              bg={bg}
              ink={ink}
            />
            <T muted numberOfLines={1} style={{ flexShrink: 1, color: muted }}>
              {x.seller?.name}
            </T>
            {premium && (
              <T
                bold
                style={{
                  color: ink,
                  backgroundColor: bg,
                  padding: 4,
                  borderRadius: 6,
                  fontSize: 11,
                }}
              >
                Premium
              </T>
            )}
            {verified && (
              <Ionicons
                name="checkmark-circle"
                accessibilityLabel="Verified provider"
                size={17}
                color="#2784db"
              />
            )}
          </View>
        )}
        <T big numberOfLines={2} style={{ fontSize: 20, lineHeight: 25, color: text }}>
          {x.title}
        </T>
        {feed && !!x.description && <T style={{color: muted}} numberOfLines={2}>{x.description}</T>}
        {!!place && (
          <View style={s.line}>
            <Ionicons name="location-outline" color={muted} size={16} />
            <T muted style={{ flex: 1, fontSize: 13, color: muted }} numberOfLines={2}>
              {place}
            </T>
          </View>
        )}
        <View style={{ flex: 1 }} />
        <View style={[s.line, s.price, { borderColor: illustrated ? "#ffffff36" : c.border }]}>
          <View style={{ flexGrow: 1, flexBasis: 110 }}>
            <T bold style={{ fontSize: 16, color: text }}>
              {priceLabel(x)}
            </T>
            <T muted style={{ fontSize: 12, color: muted }}>
              {x.duration} min
              {x.hours?.length ? " · " + x.hours.length + " days/week" : ""}
            </T>
          </View>
          <View style={s.line}>
            <View style={[s.cta, { backgroundColor: text }]}>
              <T bold style={{ color: button, fontSize: 13 }}>
                {x.pricing === "quote"
                  ? "Book"
                  : x.pricing === "starting"
                    ? "Get quote"
                    : "Book now"}
              </T>
              <Ionicons name="arrow-forward" size={15} color={button} />
            </View>
            <ShareService service={x} color={muted} />
          </View>
        </View>
      </View>
    </Pressable>
  );
});

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 7 },
  card: { borderRadius: 22, borderWidth: 1, overflow: "hidden" },
  cover: {
    aspectRatio: 1.95,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    width: "100%",
  },
  shade: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    height: 220,
    maxHeight: "100%",
  },
  badge: {
    position: "absolute",
    top: 12,
    backgroundColor: "#101828da",
    borderRadius: 22,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  light: { fontSize: 12, color: "white" },
  details: { flex: 1, padding: 15, gap: 6 },
  price: { flexWrap: "wrap", borderTopWidth: 1, paddingTop: 12, marginTop: 4 },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
});
