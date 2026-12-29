import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../context/ThemeContext";
import { attachmentUrl } from "./api";
import { T } from "./ui";

function Photo({ path, index, full = false, onOpen }) {
  const { colors: c } = useTheme();
  const [attempt, retry] = useState(0);
  const [uri, setUri] = useState(null);
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    let live = true;
    setUri(null);
    setStatus("loading");
    attachmentUrl(path)
      .then((url) => {
        if (live) setUri(url);
      })
      .catch(() => {
        if (live) setStatus("error");
      });
    return () => {
      live = false;
    };
  }, [path, attempt]);
  const failed = status === "error";
  const color = full ? "white" : c.primaryDark;
  return (
    <Pressable
      accessibilityRole={failed || !full ? "button" : "image"}
      accessibilityLabel={
        (failed ? "Retry loading" : full ? "Viewing" : "Enlarge") +
        " job photo " +
        (index + 1)
      }
      onPress={failed ? () => retry((n) => n + 1) : onOpen}
      style={[
        s.center,
        full ? s.full : [s.thumb, { backgroundColor: c.surfaceAlpha }],
      ]}
    >
      {uri && !failed && (
        <Image
          key={uri}
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit={full ? "contain" : "cover"}
          cachePolicy="none"
          onLoad={() => setStatus("ready")}
          onError={() => setStatus("error")}
        />
      )}
      {status === "loading" && <ActivityIndicator color={color} />}
      {failed && (
        <>
          <Ionicons name="refresh-outline" size={22} color={color} />
          <T style={{ color, fontSize: 12 }}>Retry</T>
        </>
      )}
    </Pressable>
  );
}

export function BookingPhotos({ paths }) {
  const [selected, select] = useState(null);
  const insets = useSafeAreaInsets();
  const close = () => select(null);
  if (!paths?.length) return null;
  return (
    <View style={{ gap: 7 }}>
      <T muted bold style={{ fontSize: 12 }}>
        Job photos
      </T>
      <View style={s.row}>
        {paths.map((path, i) => (
          <Photo
            key={path + i}
            path={path}
            index={i}
            onOpen={() => select(i)}
          />
        ))}
      </View>
      {selected !== null && (
        <Modal visible animationType="fade" onRequestClose={close}>
          <View
            style={[
              s.viewer,
              { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 },
            ]}
          >
            <View
              style={[
                s.row,
                { justifyContent: "space-between", alignItems: "center" },
              ]}
            >
              <T bold style={{ color: "white" }}>
                Job photos · {selected + 1} / {paths.length}
              </T>
              <Pressable
                accessibilityLabel="Close preview"
                accessibilityRole="button"
                style={[s.center, s.control]}
                onPress={close}
              >
                <Ionicons name="close" color="white" size={26} />
              </Pressable>
            </View>
            <Photo
              key={selected}
              path={paths[selected]}
              index={selected}
              full
            />
            {paths.length > 1 && (
              <View style={[s.row, { justifyContent: "center" }]}>
                {[-1, 1].map((step) => (
                  <Pressable
                    key={step}
                    style={[s.center, s.control]}
                    accessibilityRole="button"
                    accessibilityLabel={
                      step < 0 ? "Previous photo" : "Next photo"
                    }
                    onPress={() =>
                      select((i) => (i + step + paths.length) % paths.length)
                    }
                  >
                    <Ionicons
                      name={step < 0 ? "chevron-back" : "chevron-forward"}
                      color="white"
                      size={24}
                    />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        </Modal>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  center: { alignItems: "center", justifyContent: "center" },
  thumb: {
    width: "22%",
    maxWidth: 100,
    aspectRatio: 1,
    borderRadius: 13,
    overflow: "hidden",
  },
  viewer: {
    flex: 1,
    backgroundColor: "#080A10",
    paddingHorizontal: 14,
    gap: 10,
  },
  full: { flex: 1 },
  control: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#ffffff22",
  },
});
