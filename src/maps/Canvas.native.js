import { useTheme } from "../context/ThemeContext";
import { useEffect, useRef } from "react";
import { View } from "react-native";
import { WebView } from "@expo/dom-webview";
import { mapPage } from "./mapPage";
import { mapState, receive } from "./mapState";
const source = {
  uri: "data:text/html;charset=utf-8," + encodeURIComponent(mapPage),
};
export default function Canvas(props) {
  const ref = useRef(null);
  const { isDark: dark } = useTheme();
  const state = mapState({ ...props, dark });
  const draw = () =>
    ref.current?.injectJavaScript("window.updateMap?.(" + state + ");true;");
  useEffect(() => {
    draw();
  }, [state]);
  return (
    <View
      style={{
        height: "100%",
        width: "100%",

        overflow: "hidden",
      }}
    >
      <WebView
        ref={ref}
        source={source}
        useExpoModulesBridge={false}
        onMessage={(e) => {
          let data;
          try {
            data = JSON.parse(e.nativeEvent.data);
          } catch {
            return;
          }
          if (data?.type === "ready") draw();
          else receive(data, props);
        }}
      />
    </View>
  );
}
