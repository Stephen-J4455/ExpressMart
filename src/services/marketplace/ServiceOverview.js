import { useState } from "react";
import { View, Pressable, ScrollView, Linking, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../context/ThemeContext";
import { ProviderIcon } from "./Listing";
import { T, Row, Panel, Btn, ShareService } from "./ui";
import { rating, current, priceLabel, money } from "./model";

export function ServiceOverview({ service: x, onProfile, onChat }) {
  const { colors: c } = useTheme();
  const [index, select] = useState(0);
  const active = x.media[index] ? index : 0;
  const seller = x.seller;
  const verified =
    seller?.is_verified || seller?.plan?.verification === "approved";
  const promo = current(x.sponsored_until)
    ? "Sponsored"
    : current(x.featured_until)
      ? "Featured"
      : null;
  const score = rating(x);
  return (
    <>
      {!!x.media.length && (
        <View style={{ gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open full size photo"
            onPress={() => Linking.openURL(x.media[active])}
            style={[s.hero, { backgroundColor: c.surfaceAlpha }]}
          >
            <Image
              source={x.media[active]}
              contentFit="cover"
              transition={150}
              style={StyleSheet.absoluteFill}
            />
            <View style={s.count}>
              <Ionicons name="expand-outline" color="white" size={16} />
              <T bold style={{ color: "white", fontSize: 12 }}>
                {active + 1} / {x.media.length}
              </T>
            </View>
          </Pressable>
          {x.media.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {x.media.map((uri, i) => (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  accessibilityLabel={"Show photo " + (i + 1)}
                  accessibilityState={{ selected: i === active }}
                  onPress={() => select(i)}
                  style={[
                    s.thumb,
                    { borderColor: i === active ? c.primary : "transparent" },
                  ]}
                >
                  <Image source={uri} style={{ flex: 1, borderRadius: 9 }} />
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      )}
      <View style={{ gap: 6 }}>
        <View style={s.line}>
          <T bold style={{ flex: 1, color: c.primary, fontSize: 13 }}>
            {[x.category, x.specialty].filter(Boolean).join(" · ")}
          </T>
          <ShareService service={x} />
        </View>
        <T style={s.title}>{x.title}</T>
        <Row>
          {promo && (
            <T bold style={{ color: c.primary }}>
              {promo} ·
            </T>
          )}
          <Ionicons name="star" color="#EAA219" size={16} />
          <T bold>{score ? score + " (" + x.reviews.length + ")" : "New"}</T>
          <T muted>·</T>
          <Ionicons name="time-outline" size={16} color={c.muted} />
          <T muted>{x.duration} min</T>
        </Row>
      </View>
      <Panel>
        <T
          style={{
            fontSize: 22,
            lineHeight: 28,
            fontWeight: "800",
            color: c.primary,
          }}
        >
          {priceLabel(x)}
        </T>
        {x.pricing === "after_service" ? (
          <T muted>
            {x.bookingFee > 0
              ? "Tagit booking fee · " + money(x.bookingFee)
              : "Separate Tagit booking fee"}{" "}
            · Pay the provider directly for the work.
          </T>
        ) : (
          x.deposit > 0 && <T muted>{x.deposit}% deposit after confirmation</T>
        )}
        <View
          style={[
            s.line,
            { borderTopWidth: 1, borderColor: c.border, paddingTop: 14 },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View provider profile"
            onPress={onProfile}
            style={[s.line, { flex: 1 }]}
          >
            <ProviderIcon
              seller={seller}
              size={46}
              load
              bg={c.surfaceAlpha}
              ink={c.primary}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <T bold>
                {seller?.name}{" "}
                {verified && (
                  <Ionicons
                    name="checkmark-circle"
                    size={16}
                    color={c.primary}
                  />
                )}
              </T>
              <T muted style={{ fontSize: 12 }}>
                {current(seller?.plan?.premium_until) ? "Premium · " : ""}
                {verified ? "Verified provider" : "View profile"} ›
              </T>
            </View>
          </Pressable>
          <Btn secondary icon="chatbubble-outline" onPress={onChat}>
            Chat
          </Btn>
        </View>
        <View style={s.line}>
          <Ionicons name="location-outline" color={c.muted} size={17} />
          <T muted style={{ flex: 1 }}>
            {x.area.location || "Online"}
            {x.area.radius ? " · " + x.area.radius + " km coverage" : ""}
          </T>
        </View>
      </Panel>
      <View style={{ gap: 8 }}>
        <T big>About this service</T>
        <T style={{ fontSize: 15, lineHeight: 23 }}>{x.description}</T>
        {!!x.video && (
          <Btn secondary icon="play" onPress={() => Linking.openURL(x.video)}>
            Watch portfolio video
          </Btn>
        )}
        {!!x.requirements && (
          <View
            style={[
              s.note,
              { borderLeftColor: c.primary, backgroundColor: c.surface },
            ]}
          >
            <T bold>Before booking</T>
            <T>{x.requirements}</T>
          </View>
        )}
      </View>
    </>
  );
}
const s = StyleSheet.create({
  hero: {
    width: "100%",
    aspectRatio: 1.55,
    borderRadius: 22,
    overflow: "hidden",
  },
  count: {
    position: "absolute",
    right: 12,
    bottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#0009",
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 20,
  },
  thumb: {
    width: 60,
    height: 54,
    borderRadius: 13,
    borderWidth: 2,
    padding: 2,
  },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: {
    fontSize: 27,
    lineHeight: 33,
    fontWeight: "800",
    letterSpacing: -0.6,
  },
  note: { borderLeftWidth: 3, padding: 14, gap: 5, borderRadius: 10 },
});
