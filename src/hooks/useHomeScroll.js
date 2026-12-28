import { useCallback, useEffect } from "react";
import {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { setTabBarHidden, showTabBar } from "../utils/tabBarAutoHide";

function usePaneScroll(hidden, enabled) {
  return useAnimatedScrollHandler((event, context) => {
    if (!enabled) return;
    const y = Math.max(0, event.contentOffset.y);
    const delta = y - (context.anchor ?? 0);
    if (y > 60 && Math.abs(delta) < 8) return;
    context.anchor = y;
    const next = y > 60 && delta > 0;
    if (hidden.value !== next) {
      hidden.value = next;
      scheduleOnRN(setTabBarHidden, next);
    }
  });
}

export function useHomeScroll(height, enabled, feedActive, classicActive) {
  const hidden = useSharedValue(false);
  const feedScroll = usePaneScroll(hidden, enabled && feedActive);
  const classicScroll = usePaneScroll(hidden, enabled && classicActive);
  const headerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: withTiming(hidden.value ? -height : 0, { duration: 150 }) },
    ],
  }));
  const showHeader = useCallback(() => {
    hidden.value = false;
    showTabBar();
  }, [hidden]);
  useEffect(() => {
    if (enabled) showHeader();
    return () => {
      if (enabled) showHeader();
    };
  }, [enabled, feedActive, classicActive, showHeader]);
  return { feedScroll, classicScroll, headerStyle, showHeader };
}
