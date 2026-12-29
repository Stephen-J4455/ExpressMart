import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

const mint = "#52e6cb";
export function ProductDraftProgress(
  { uri, preview, cancel, insets, waiting },
) {
  const { width, height } = useWindowDimensions();
  const size = Math.min(width * .66, height * .32, 280);
  const sweep = useRef(new Animated.Value(0)).current;
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (active) setReduce(v);
    });
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduce,
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  useEffect(() => {
    if (reduce) return;
    const travel = (toValue) =>
      Animated.timing(sweep, {
        toValue,
        duration: 1700,
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
        isInteraction: false,
      });
    const loop = Animated.loop(Animated.sequence([travel(1), travel(0)]));
    loop.start();
    return () => loop.stop();
  }, [reduce, sweep]);
  const stage = preview?.description ? 2 : preview?.title ? 1 : 0;
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: "#090e16",
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 14,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        }}
      >
        <Ionicons name="sparkles" size={18} color={mint} />
        <Text style={{ fontWeight: "800", fontSize: 17, color: "white" }}>
          Tag AI
        </Text>
      </View>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: 22,
          gap: 18,
        }}
      >
        <View
          style={{
            width: size,
            height: size,
            borderRadius: 24,
            overflow: "hidden",
            borderColor: "#405451",
            borderWidth: 1,
          }}
        >
          <Image source={{ uri }} style={StyleSheet.absoluteFill} />
          {!reduce && (
            <Animated.View
              style={{
                position: "absolute",
                width: "100%",
                height: 70,
                top: -35,
                transform: [{
                  translateY: sweep.interpolate({
                    inputRange: [0, 1],
                    outputRange: [4, size - 4],
                  }),
                }],
              }}
            >
              <LinearGradient
                colors={["#52e6cb00", "#52e6cb88", "#52e6cb00"]}
                style={StyleSheet.absoluteFill}
              />
              <View
                style={{ marginTop: 34, height: 2, backgroundColor: mint }}
              />
            </Animated.View>
          )}
        </View>
        <Text
          accessibilityLiveRegion="polite"
          style={{
            color: "white",
            fontSize: 23,
            fontWeight: "700",
            textAlign: "center",
          }}
        >
          {waiting ? "Trying again…" : [
            "Reading your photo",
            "Writing the listing",
            "Adding specs and tags",
          ][stage]}
        </Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {[0, 1, 2].map((i) => (
            <Animated.View
              key={i}
              style={{
                width: 50,
                height: 4,
                borderRadius: 4,
                backgroundColor: i <= stage ? mint : "#303946",
                opacity: i === stage && !reduce
                  ? sweep.interpolate({
                    inputRange: [0, 1],
                    outputRange: [.4, 1],
                  })
                  : 1,
              }}
            />
          ))}
        </View>
        <View
          style={{
            width: "100%",
            maxWidth: 460,
            backgroundColor: "#141e2b",
            borderRadius: 18,
            padding: 18,
            gap: 10,
          }}
        >
          <Text
            style={{
              color: mint,
              fontSize: 11,
              fontWeight: "700",
              letterSpacing: 1.4,
            }}
          >
            {preview?.category || "PRODUCT DRAFT"}
          </Text>
          <Text style={{ color: "white", fontWeight: "700", fontSize: 17 }}>
            {preview?.title || "Looking for product details…"}
          </Text>
          <Text style={{ color: "#b5c1ce", fontSize: 14, lineHeight: 21 }}>
            {preview?.description ||
              "You can review and edit everything before publishing."}
          </Text>
        </View>
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Cancel product creation"
        onPress={cancel}
        style={{ alignSelf: "center", padding: 14 }}
      >
        <Text style={{ color: "#e4eaf2", fontWeight: "600", fontSize: 15 }}>
          Cancel creation
        </Text>
      </Pressable>
    </View>
  );
}
