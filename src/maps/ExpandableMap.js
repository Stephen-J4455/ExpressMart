import { useTheme } from "../context/ThemeContext";
import { useState } from "react";
import { Modal, Pressable, Text, View, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Canvas from "./Canvas";

export default function ExpandableMap({ title, detail, ...props }) {
  const [open, setOpen] = useState(false);
  const { colors: c } = useTheme();
  const pill = [styles.pill, { backgroundColor: c.surface }];
  const heading = [styles.title, { color: c.dark }];
  const insets = useSafeAreaInsets();
  const close = () => setOpen(false);
  return (
    <View
      style={{
        height: 250,
        borderRadius: 18,
        overflow: "hidden",
        backgroundColor: "#e5eee9",
      }}
    >
      {!open && <Canvas {...props} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Expand " + title}
        onPress={() => setOpen(true)}
        style={[pill, { right: 12, top: 12 }]}
      >
        <Ionicons name="expand" size={19} color={c.dark} />
        <Text style={heading}>Full screen</Text>
      </Pressable>
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={close}
      >
        {open && (
          <View style={{ flex: 1 }}>
            <Canvas {...props} bottom={insets.bottom + 8} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close full screen map"
              onPress={close}
              style={[
                pill,
                {
                  top: insets.top + 12,
                  left: insets.left + 14,
                  maxWidth: "90%",
                },
              ]}
            >
              <Ionicons name="arrow-back" size={23} color={c.dark} />
              <View style={{ flexShrink: 1 }}>
                <Text style={heading}>{title}</Text>
                {!!detail && (
                  <Text style={{ color: c.muted, fontSize: 12 }}>{detail}</Text>
                )}
              </View>
            </Pressable>
          </View>
        )}
      </Modal>
    </View>
  );
}
const styles = StyleSheet.create({
  pill: {
    position: "absolute",
    backgroundColor: "#fff",
    elevation: 5,
    boxShadow: "0 3px 14px #142c3926",
    paddingHorizontal: 16,
    minHeight: 46,
    paddingVertical: 10,
    borderRadius: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  title: { fontWeight: "700", color: "#132034", fontSize: 15 },
});
