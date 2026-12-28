import { useTheme } from "../context/ThemeContext";
import { useEffect, useRef } from "react";
import { mapPage } from "./mapPage";
import { mapState, receive } from "./mapState";
export default function Canvas(props) {
  const ref = useRef(null);
  const { isDark: dark } = useTheme();
  const state = mapState({ ...props, dark });
  const draw = () =>
    ref.current?.contentWindow?.postMessage(JSON.parse(state), "*");
  useEffect(() => {
    draw();
  }, [state]);
  useEffect(() => {
    const handler = (e) => {
      if (e.source !== ref.current?.contentWindow) return;
      if (e.data?.type === "ready") draw();
      else receive(e.data, props);
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  });
  return (
    <iframe
      ref={ref}
      title="Location map"
      srcDoc={mapPage}
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
      onLoad={draw}
      style={{ display: "block", height: "100%", width: "100%", border: 0 }}
    />
  );
}
