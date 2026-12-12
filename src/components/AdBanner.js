import React, { useEffect } from "react";
import {
  View,
  Text,
  Image,
  Pressable,
  Modal,
  StyleSheet,
  Dimensions,
  ScrollView,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import * as Linking from "expo-linking";
import { useIsFocused } from "@react-navigation/native";
import { useAds } from "../context/AdsContext";
import { useResponsive } from "../hooks/useResponsive";
import { useAppStyles } from "../hooks/useAppStyles";
import { radius } from "../theme/colors";

function AdBackdrop({ source, style, imageStyle, children }) {
  return (
    <View style={style}>
      {source && (
        <Image
          source={source}
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, imageStyle]}
        />
      )}
      {children}
    </View>
  );
}

const { width } = Dimensions.get("window");

const useAdImageAspectRatio = (imageUrl, fallback = 16 / 9) => {
  const [aspectRatio, setAspectRatio] = React.useState(fallback);

  useEffect(() => {
    if (!imageUrl) {
      setAspectRatio(fallback);
      return undefined;
    }

    let active = true;
    Image.getSize(
      imageUrl,
      (imageWidth, imageHeight) => {
        if (active && imageWidth > 0 && imageHeight > 0) {
          setAspectRatio(imageWidth / imageHeight);
        }
      },
      () => {
        if (active) setAspectRatio(fallback);
      },
    );

    return () => {
      active = false;
    };
  }, [fallback, imageUrl]);

  return aspectRatio;
};

const ensureHttpProtocol = (value) => {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};

const sanitizeHandle = (value) =>
  String(value || "")
    .trim()
    .replace(/^@+/, "")
    .replace(/^\/+/, "")
    .split(/[/?#]/)[0];

const inferCtaPlatform = (value, savedPlatform) => {
  const rawPlatform = String(savedPlatform || "")
    .trim()
    .toLowerCase();
  if (rawPlatform) return rawPlatform;

  const raw = String(value || "").toLowerCase();
  if (!raw) return "website";
  if (raw.includes("whatsapp") || raw.includes("wa.me")) return "whatsapp";
  if (raw.includes("instagram")) return "instagram";
  if (raw.includes("facebook") || raw.includes("fb.me")) return "facebook";
  if (raw.includes("discord.gg") || raw.includes("discord.com")) {
    return "discord";
  }
  if (raw.includes("tiktok")) return "tiktok";
  if (raw.includes("twitch")) return "twitch";
  if (raw.includes("x.com") || raw.includes("twitter.com")) return "x";
  if (raw.includes("telegram") || raw.includes("t.me")) return "telegram";
  return "website";
};

const buildDestinationUrl = (platform, rawValue) => {
  const input = String(rawValue || "").trim();
  if (!input) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input)) return input;

  switch (platform) {
    case "website":
      return ensureHttpProtocol(input);
    case "whatsapp": {
      if (/^(wa\.me|api\.whatsapp\.com)\//i.test(input)) {
        return `https://${input}`;
      }
      const phone = input.replace(/[^0-9]/g, "");
      return phone ? `https://wa.me/${phone}` : ensureHttpProtocol(input);
    }
    case "instagram": {
      const handle = sanitizeHandle(input);
      return handle
        ? `https://instagram.com/${handle}`
        : ensureHttpProtocol(input);
    }
    case "facebook": {
      const handle = sanitizeHandle(input);
      return handle
        ? `https://facebook.com/${handle}`
        : ensureHttpProtocol(input);
    }
    case "discord": {
      const invite = sanitizeHandle(input).replace(/^invite\//i, "");
      return invite
        ? `https://discord.gg/${invite}`
        : ensureHttpProtocol(input);
    }
    case "tiktok": {
      const handle = sanitizeHandle(input);
      return handle
        ? `https://www.tiktok.com/@${handle}`
        : ensureHttpProtocol(input);
    }
    case "twitch": {
      const handle = sanitizeHandle(input);
      return handle
        ? `https://www.twitch.tv/${handle}`
        : ensureHttpProtocol(input);
    }
    case "x": {
      const handle = sanitizeHandle(input);
      return handle ? `https://x.com/${handle}` : ensureHttpProtocol(input);
    }
    case "telegram": {
      const handle = sanitizeHandle(input);
      return handle ? `https://t.me/${handle}` : ensureHttpProtocol(input);
    }
    default:
      return ensureHttpProtocol(input);
  }
};

export const openAdDestination = async (ad, trackClick) => {
  if (!ad) return;

  if (typeof trackClick === "function") {
    await Promise.resolve(trackClick(ad.id));
  }

  const ctaValue = String(ad.cta_url || "").trim();
  if (!ctaValue) return;

  try {
    const platform = inferCtaPlatform(ctaValue, ad.cta_platform);
    const destination = buildDestinationUrl(platform, ctaValue);
    if (!destination) return;
    await Linking.openURL(destination);
  } catch (error) {
    console.error("Error opening ad destination:", error);
  }
};

export const AdBanner = ({ ad, onClose, flush = false }) => {
  const { trackImpression, trackClick } = useAds();
  const isFocused = useIsFocused();
  const styles = useAppStyles((c) => buildAdStyles(c));
  const imageAspectRatio = useAdImageAspectRatio(ad?.image_url);

  useEffect(() => {
    if (ad && isFocused) {
      trackImpression(ad.id);
    }
  }, [ad, isFocused, trackImpression]);

  if (!ad) return null;

  const handlePress = async () => {
    await openAdDestination(ad, trackClick);
  };

  const bannerStyle = {
    backgroundColor: ad.background_color || "#FFFFFF",
    borderRadius: flush ? 0 : ad.border_radius || 12,
  };

  const textStyle = {
    color: ad.text_color || "#000000",
  };

  const accentStyle = {
    color: ad.accent_color || "#0B6EFE",
  };

  if (ad.use_image_as_bg) {
    return (
      <AdBackdrop
        source={ad.image_url ? { uri: ad.image_url } : undefined}
        style={[
          styles.bannerContainer,
          flush && styles.flushContainer,
          bannerStyle,
          { aspectRatio: imageAspectRatio },
        ]}
        imageStyle={{
          borderRadius: flush ? 0 : ad.border_radius || 12,
          resizeMode: "contain",
        }}
      >
        <View pointerEvents="none" style={styles.imageBgOverlay} />
        <Pressable style={styles.closeButton} onPress={onClose}>
          <Ionicons name="close" size={20} color="#fff" />
        </Pressable>
        <View
          style={[styles.bannerContent, styles.imageBgContent, { flex: 1 }]}
        >
          {!!ad.discount_badge && (
            <View
              style={[
                styles.discountBadge,
                { backgroundColor: ad.discount_color || "#FF6B6B" },
              ]}
            >
              <Text style={styles.discountText}>{ad.discount_badge}</Text>
            </View>
          )}
          <Text style={[styles.bannerTitle, { color: "#FFFFFF" }]}>
            {ad.title}
          </Text>
          {!!ad.description && (
            <Text
              style={[
                styles.bannerDescription,
                { color: "rgba(255,255,255,0.85)" },
              ]}
            >
              {ad.description}
            </Text>
          )}
          <Pressable
            style={[styles.ctaButton, { backgroundColor: ad.accent_color }]}
            onPress={handlePress}
          >
            <Text style={styles.ctaText}>{ad.cta_text || "Shop Now"}</Text>
            <Ionicons name="arrow-forward" size={16} color="#fff" />
          </Pressable>
        </View>
      </AdBackdrop>
    );
  }

  return (
    <View
      style={[
        styles.bannerContainer,
        flush && styles.flushContainer,
        bannerStyle,
      ]}
    >
      <Pressable style={styles.closeButton} onPress={onClose}>
        <Ionicons name="close" size={20} color={ad.text_color || "#000000"} />
      </Pressable>

      <Image
        source={ad.image_url ? { uri: ad.image_url } : undefined}
        style={[
          styles.bannerImage,
          { aspectRatio: imageAspectRatio, height: undefined },
        ]}
      />

      <View style={styles.bannerContent}>
        {!!ad.discount_badge && (
          <View
            style={[
              styles.discountBadge,
              { backgroundColor: ad.discount_color || "#FF6B6B" },
            ]}
          >
            <Text style={styles.discountText}>{ad.discount_badge}</Text>
          </View>
        )}

        <Text style={[styles.bannerTitle, textStyle]}>{ad.title}</Text>

        {!!ad.description && (
          <Text style={[styles.bannerDescription, textStyle]}>
            {ad.description}
          </Text>
        )}

        <Pressable
          style={[styles.ctaButton, { backgroundColor: ad.accent_color }]}
          onPress={handlePress}
        >
          <Text style={styles.ctaText}>{ad.cta_text || "Shop Now"}</Text>
          <Ionicons name="arrow-forward" size={16} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
};

export const AdCard = ({ ad, flush = false }) => {
  const { trackImpression, trackClick } = useAds();
  const isFocused = useIsFocused();
  const styles = useAppStyles((c) => buildAdStyles(c));
  const imageAspectRatio = useAdImageAspectRatio(ad?.image_url);

  useEffect(() => {
    if (ad && isFocused) {
      trackImpression(ad.id);
    }
  }, [ad, isFocused, trackImpression]);

  if (!ad) return null;

  const handlePress = async () => {
    await openAdDestination(ad, trackClick);
  };

  if (ad.use_image_as_bg) {
    return (
      <Pressable onPress={handlePress}>
        <AdBackdrop
          source={ad.image_url ? { uri: ad.image_url } : undefined}
          style={[
            styles.card,
            flush && styles.flushCard,
            {
              borderRadius: flush ? 0 : ad.border_radius || 12,
              overflow: "hidden",
              aspectRatio: imageAspectRatio,
            },
          ]}
          imageStyle={{
            borderRadius: flush ? 0 : ad.border_radius || 12,
            resizeMode: "contain",
          }}
        >
          <View pointerEvents="none" style={styles.imageBgOverlay} />
          <View
            style={[
              styles.cardContent,
              styles.imageBgContent,
              { justifyContent: "flex-end" },
            ]}
          >
            {!!ad.discount_badge && (
              <View
                style={[
                  styles.cardBadge,
                  { backgroundColor: ad.discount_color || "#FF6B6B" },
                ]}
              >
                <Text style={styles.cardBadgeText}>{ad.discount_badge}</Text>
              </View>
            )}
            <Text
              style={[styles.cardTitle, { color: "#FFFFFF" }]}
              numberOfLines={2}
            >
              {ad.title}
            </Text>
            {!!ad.description && (
              <Text
                style={[
                  styles.cardDescription,
                  { color: "rgba(255,255,255,0.85)" },
                ]}
                numberOfLines={2}
              >
                {ad.description}
              </Text>
            )}
            <View
              style={[
                styles.cardCta,
                { backgroundColor: ad.accent_color || "#0B6EFE" },
              ]}
            >
              <Text style={styles.cardCtaText}>
                {ad.cta_text || "Shop Now"}
              </Text>
            </View>
          </View>
        </AdBackdrop>
      </Pressable>
    );
  }

  return (
    <Pressable
      style={[
        styles.card,
        flush && styles.flushCard,
        {
          backgroundColor: ad.background_color || "#FFFFFF",
          borderRadius: flush ? 0 : ad.border_radius || 12,
        },
      ]}
      onPress={handlePress}
    >
      <Image
        source={ad.image_url ? { uri: ad.image_url } : undefined}
        style={[
          styles.cardImage,
          { aspectRatio: imageAspectRatio, height: undefined },
        ]}
      />

      <View style={styles.cardContent}>
        {!!ad.discount_badge && (
          <View
            style={[
              styles.cardBadge,
              { backgroundColor: ad.discount_color || "#FF6B6B" },
            ]}
          >
            <Text style={styles.cardBadgeText}>{ad.discount_badge}</Text>
          </View>
        )}

        <Text
          style={[styles.cardTitle, { color: ad.text_color || "#000000" }]}
          numberOfLines={2}
        >
          {ad.title}
        </Text>

        {!!ad.description && (
          <Text
            style={[
              styles.cardDescription,
              { color: ad.text_color || "#000000" },
            ]}
            numberOfLines={2}
          >
            {ad.description}
          </Text>
        )}

        <View
          style={[
            styles.cardCta,
            { backgroundColor: ad.accent_color || "#0B6EFE" },
          ]}
        >
          <Text style={styles.cardCtaText}>{ad.cta_text || "Shop Now"}</Text>
        </View>
      </View>
    </Pressable>
  );
};

export const AdCarousel = ({ ads, flush = false }) => {
  const { trackImpression, trackClick } = useAds();
  const isFocused = useIsFocused();
  const [currentIndex, setCurrentIndex] = React.useState(0);
  const [userInteracted, setUserInteracted] = React.useState(false);
  const interactionTimeoutRef = React.useRef(null);
  const scrollRef = React.useRef(null);
  const { isWide } = useResponsive();
  const styles = useAppStyles((c) => buildAdStyles(c));
  const imageAspectRatio = useAdImageAspectRatio(ads?.[0]?.image_url);

  // Auto-scroll on mobile (pauses briefly after user interaction)
  useEffect(() => {
    if (isWide || !ads || ads.length <= 1) return;
    if (userInteracted) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % ads.length);
    }, 3500);
    return () => clearInterval(timer);
  }, [ads, isWide, userInteracted]);

  // Track impressions
  useEffect(() => {
    if (!isFocused) return;

    if (isWide) {
      ads?.forEach((ad) => trackImpression(ad.id));
    } else if (ads && ads[currentIndex]) {
      trackImpression(ads[currentIndex].id);
    }
  }, [currentIndex, ads, isWide, isFocused, trackImpression]);

  if (!ads || ads.length === 0) return null;

  // On tablet/desktop: show all ads side-by-side in one row
  if (isWide && ads.length > 1) {
    return (
      <View
        style={[styles.carouselGridRow, flush && styles.flushCarouselGridRow]}
      >
        {ads.map((ad) => {
          const handleAdPress = async () => {
            await openAdDestination(ad, trackClick);
          };

          if (ad.use_image_as_bg) {
            return (
              <AdBackdrop
                key={ad.id}
                source={ad.image_url ? { uri: ad.image_url } : undefined}
                style={[
                  styles.carouselGridItem,
                  {
                    borderRadius: flush ? 0 : ad.border_radius || 12,
                    overflow: "hidden",
                    aspectRatio: imageAspectRatio,
                  },
                ]}
                imageStyle={{
                  borderRadius: flush ? 0 : ad.border_radius || 12,
                  resizeMode: "contain",
                }}
              >
                <View pointerEvents="none" style={styles.imageBgOverlay} />
                <Pressable
                  style={[styles.carouselContent, styles.imageBgContent]}
                  onPress={handleAdPress}
                >
                  {!!ad.discount_badge && (
                    <View
                      style={[
                        styles.carouselBadge,
                        { backgroundColor: ad.discount_color || "#FF6B6B" },
                      ]}
                    >
                      <Text style={styles.carouselBadgeText}>
                        {ad.discount_badge}
                      </Text>
                    </View>
                  )}
                  <Text
                    style={[styles.carouselTitle, { color: "#FFFFFF" }]}
                    numberOfLines={2}
                  >
                    {ad.title}
                  </Text>
                  {!!ad.description && (
                    <Text
                      style={[
                        styles.carouselDescription,
                        { color: "rgba(255,255,255,0.85)" },
                      ]}
                      numberOfLines={2}
                    >
                      {ad.description}
                    </Text>
                  )}
                  <Pressable
                    style={[
                      styles.carouselCta,
                      { backgroundColor: ad.accent_color || "#0B6EFE" },
                    ]}
                    onPress={(event) => {
                      event.stopPropagation();
                      handleAdPress();
                    }}
                  >
                    <Text style={styles.carouselCtaText}>
                      {ad.cta_text || "Shop Now"}
                    </Text>
                  </Pressable>
                </Pressable>
              </AdBackdrop>
            );
          }

          return (
            <Pressable
              key={ad.id}
              style={[
                styles.carouselGridItem,
                {
                  backgroundColor: ad.background_color || "#FFFFFF",
                  borderRadius: flush ? 0 : ad.border_radius || 12,
                },
              ]}
              onPress={handleAdPress}
            >
              <Image
                source={ad.image_url ? { uri: ad.image_url } : undefined}
                style={[
                  styles.carouselImage,
                  { aspectRatio: imageAspectRatio, height: undefined },
                ]}
              />
              <View style={styles.carouselContent}>
                {!!ad.discount_badge && (
                  <View
                    style={[
                      styles.carouselBadge,
                      { backgroundColor: ad.discount_color || "#FF6B6B" },
                    ]}
                  >
                    <Text style={styles.carouselBadgeText}>
                      {ad.discount_badge}
                    </Text>
                  </View>
                )}
                <Text
                  style={[
                    styles.carouselTitle,
                    { color: ad.text_color || "#000000" },
                  ]}
                  numberOfLines={2}
                >
                  {ad.title}
                </Text>
                {!!ad.description && (
                  <Text
                    style={[
                      styles.carouselDescription,
                      { color: ad.text_color || "#000000" },
                    ]}
                    numberOfLines={2}
                  >
                    {ad.description}
                  </Text>
                )}
                <Pressable
                  style={[
                    styles.carouselCta,
                    { backgroundColor: ad.accent_color || "#0B6EFE" },
                  ]}
                  onPress={(event) => {
                    event.stopPropagation();
                    handleAdPress();
                  }}
                >
                  <Text style={styles.carouselCtaText}>
                    {ad.cta_text || "Shop Now"}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          );
        })}
      </View>
    );
  }

  const currentAd = ads[currentIndex];

  const handlePress = async () => {
    await openAdDestination(currentAd, trackClick);
  };

  // For paging math
  const containerPadding = flush ? 0 : 16;
  const slideGap = flush ? 0 : 12; // gap between slides
  const slideWidth = width - containerPadding * 2;
  const itemWidth = slideWidth + slideGap; // full step when paging

  // When currentIndex changes (programmatically), scroll the ScrollView
  useEffect(() => {
    if (scrollRef.current && !isWide) {
      scrollRef.current.scrollTo({
        x: currentIndex * itemWidth,
        animated: true,
      });
    }
  }, [currentIndex, slideWidth, isWide]);

  // clear interaction timeout on unmount
  useEffect(() => {
    return () => {
      if (interactionTimeoutRef.current)
        clearTimeout(interactionTimeoutRef.current);
    };
  }, []);

  const handleScrollEnd = (e) => {
    const offsetX = e.nativeEvent.contentOffset.x || 0;
    const newIndex = Math.round(offsetX / itemWidth);
    setCurrentIndex(newIndex);
  };

  const handleBeginDrag = () => {
    setUserInteracted(true);
    if (interactionTimeoutRef.current)
      clearTimeout(interactionTimeoutRef.current);
    interactionTimeoutRef.current = setTimeout(
      () => setUserInteracted(false),
      5000,
    );
  };

  return (
    <View
      style={[styles.carouselContainer, flush && styles.flushCarouselContainer]}
    >
      <ScrollView
        horizontal
        pagingEnabled
        ref={scrollRef}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScrollEnd}
        onScrollBeginDrag={handleBeginDrag}
        contentContainerStyle={{ alignItems: "center" }}
      >
        {ads.map((ad, index) => {
          const key = ad.id || index;
          const slideStyle = [
            styles.carouselSlide,
            {
              width: slideWidth,
              marginRight: index === ads.length - 1 ? 0 : slideGap,
            },
          ];

          const handleAdPress = async () => {
            await openAdDestination(ad, trackClick);
          };

          if (ad.use_image_as_bg) {
            return (
              <AdBackdrop
                key={key}
                source={ad.image_url ? { uri: ad.image_url } : undefined}
                style={[
                  ...slideStyle,
                  {
                    borderRadius: flush ? 0 : ad.border_radius || 12,
                    overflow: "hidden",
                    aspectRatio: imageAspectRatio,
                  },
                ]}
                imageStyle={{
                  borderRadius: flush ? 0 : ad.border_radius || 12,
                  resizeMode: "contain",
                }}
              >
                <View pointerEvents="none" style={styles.imageBgOverlay} />
                <Pressable
                  style={[styles.carouselContent, styles.imageBgContent]}
                  onPress={handleAdPress}
                >
                  {!!ad.discount_badge && (
                    <View
                      style={[
                        styles.carouselBadge,
                        { backgroundColor: ad.discount_color || "#FF6B6B" },
                      ]}
                    >
                      <Text style={styles.carouselBadgeText}>
                        {ad.discount_badge}
                      </Text>
                    </View>
                  )}
                  <Text
                    style={[styles.carouselTitle, { color: "#FFFFFF" }]}
                    numberOfLines={2}
                  >
                    {ad.title}
                  </Text>
                  {!!ad.description && (
                    <Text
                      style={[
                        styles.carouselDescription,
                        { color: "rgba(255,255,255,0.85)" },
                      ]}
                      numberOfLines={2}
                    >
                      {ad.description}
                    </Text>
                  )}
                  <Pressable
                    style={[
                      styles.carouselCta,
                      { backgroundColor: ad.accent_color || "#0B6EFE" },
                    ]}
                    onPress={(event) => {
                      event.stopPropagation();
                      handleAdPress();
                    }}
                  >
                    <Text style={styles.carouselCtaText}>
                      {ad.cta_text || "Shop Now"}
                    </Text>
                  </Pressable>
                </Pressable>
              </AdBackdrop>
            );
          }

          return (
            <Pressable
              key={key}
              style={[
                ...slideStyle,
                {
                  backgroundColor: ad.background_color || "#FFFFFF",
                  borderRadius: flush ? 0 : ad.border_radius || 12,
                },
              ]}
              onPress={handleAdPress}
            >
              <Image
                source={ad.image_url ? { uri: ad.image_url } : undefined}
                style={[
                  styles.carouselImage,
                  {
                    width: "100%",
                    aspectRatio: imageAspectRatio,
                    height: undefined,
                  },
                ]}
              />
              <View style={styles.carouselContent}>
                {!!ad.discount_badge && (
                  <View
                    style={[
                      styles.carouselBadge,
                      { backgroundColor: ad.discount_color || "#FF6B6B" },
                    ]}
                  >
                    <Text style={styles.carouselBadgeText}>
                      {ad.discount_badge}
                    </Text>
                  </View>
                )}
                <Text
                  style={[
                    styles.carouselTitle,
                    { color: ad.text_color || "#000000" },
                  ]}
                  numberOfLines={2}
                >
                  {ad.title}
                </Text>
                {!!ad.description && (
                  <Text
                    style={[
                      styles.carouselDescription,
                      { color: ad.text_color || "#000000" },
                    ]}
                    numberOfLines={2}
                  >
                    {ad.description}
                  </Text>
                )}
                <Pressable
                  style={[
                    styles.carouselCta,
                    { backgroundColor: ad.accent_color || "#0B6EFE" },
                  ]}
                  onPress={handleAdPress}
                >
                  <Text style={styles.carouselCtaText}>
                    {ad.cta_text || "Shop Now"}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {ads.length > 1 && (
        <View style={styles.carouselDots}>
          {ads.map((_, index) => (
            <Pressable
              key={index}
              style={[
                styles.dot,
                {
                  backgroundColor:
                    index === currentIndex
                      ? ads[currentIndex]?.accent_color || "#0B6EFE"
                      : "#ccc",
                },
              ]}
              onPress={() => {
                setCurrentIndex(index);
                if (scrollRef.current)
                  scrollRef.current.scrollTo({
                    x: index * itemWidth,
                    animated: true,
                  });
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
};

// Popup Ad - Modal overlay style
export const AdPopup = ({ ad, onClose, visible = true }) => {
  const { trackImpression, trackClick } = useAds();
  const isFocused = useIsFocused();
  const [dismissed, setDismissed] = React.useState(false);
  const styles = useAppStyles((c) => buildAdStyles(c));

  useEffect(() => {
    if (ad && visible && isFocused) {
      trackImpression(ad.id);
    }
  }, [ad, visible, isFocused, trackImpression]);

  useEffect(() => {
    setDismissed(false);
  }, [ad?.id, visible]);

  const isVisible = visible && !dismissed;

  if (!ad || !isVisible) return null;

  const handleClose = () => {
    if (typeof onClose === "function") {
      onClose();
      return;
    }
    setDismissed(true);
  };

  const handlePress = async () => {
    await openAdDestination(ad, trackClick);
  };

  return (
    <Modal
      visible={isVisible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View style={styles.popupOverlay}>
        <View
          style={[
            styles.popupContainer,
            {
              backgroundColor: ad.background_color || "#FFFFFF",
              borderRadius: ad.border_radius || 16,
            },
          ]}
        >
          <Pressable style={styles.popupClose} onPress={handleClose}>
            <Ionicons
              name="close-circle"
              size={28}
              color={ad.text_color || "#000"}
            />
          </Pressable>

          <Image
            source={ad.image_url ? { uri: ad.image_url } : undefined}
            style={styles.popupImage}
            resizeMode="contain"
          />

          <View style={styles.popupContent}>
            {!!ad.discount_badge && (
              <View
                style={[
                  styles.popupBadge,
                  { backgroundColor: ad.discount_color || "#FF6B6B" },
                ]}
              >
                <Text style={styles.popupBadgeText}>{ad.discount_badge}</Text>
              </View>
            )}

            <Text
              style={[styles.popupTitle, { color: ad.text_color || "#000" }]}
            >
              {ad.title}
            </Text>

            {!!ad.description && (
              <Text
                style={[
                  styles.popupDescription,
                  { color: ad.text_color || "#000" },
                ]}
              >
                {ad.description}
              </Text>
            )}

            <Pressable
              style={[
                styles.popupCta,
                { backgroundColor: ad.accent_color || "#0B6EFE" },
              ]}
              onPress={handlePress}
            >
              <Text style={styles.popupCtaText}>
                {ad.cta_text || "Shop Now"}
              </Text>
              <Ionicons name="arrow-forward" size={18} color="#fff" />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

// Story Ad - Full width vertical card
export const AdStory = ({ ad, onClose }) => {
  const { trackImpression, trackClick } = useAds();
  const isFocused = useIsFocused();
  const styles = useAppStyles((c) => buildAdStyles(c));

  useEffect(() => {
    if (ad && isFocused) {
      trackImpression(ad.id);
    }
  }, [ad, isFocused, trackImpression]);

  if (!ad) return null;

  const handlePress = async () => {
    await openAdDestination(ad, trackClick);
  };

  return (
    <Pressable
      style={[
        styles.storyContainer,
        {
          backgroundColor: ad.background_color || "#FFFFFF",
          borderRadius: ad.border_radius || 12,
        },
      ]}
      onPress={handlePress}
    >
      <Image
        source={ad.image_url ? { uri: ad.image_url } : undefined}
        style={styles.storyImage}
      />
      <LinearGradient
        colors={["transparent", "rgba(0,0,0,0.7)"]}
        style={styles.storyGradient}
      />
      <View style={styles.storyContent}>
        {!!ad.discount_badge && (
          <View
            style={[
              styles.storyBadge,
              { backgroundColor: ad.discount_color || "#FF6B6B" },
            ]}
          >
            <Text style={styles.storyBadgeText}>{ad.discount_badge}</Text>
          </View>
        )}
        <Text style={styles.storyTitle}>{ad.title}</Text>
        {!!ad.description && (
          <Text style={styles.storyDescription}>{ad.description}</Text>
        )}
        <View
          style={[
            styles.storyCta,
            { backgroundColor: ad.accent_color || "#0B6EFE" },
          ]}
        >
          <Text style={styles.storyCtaText}>{ad.cta_text || "Shop Now"}</Text>
        </View>
      </View>
      {onClose && (
        <Pressable style={styles.storyClose} onPress={onClose}>
          <Ionicons name="close" size={20} color="#fff" />
        </Pressable>
      )}
    </Pressable>
  );
};

// Fullscreen Ad - Takes entire screen
export const AdFullscreen = ({ ad, onClose, visible = true }) => {
  const { trackImpression, trackClick } = useAds();
  const isFocused = useIsFocused();
  const [dismissed, setDismissed] = React.useState(false);
  const styles = useAppStyles((c) => buildAdStyles(c));

  useEffect(() => {
    if (ad && visible && isFocused) {
      trackImpression(ad.id);
    }
  }, [ad, visible, isFocused, trackImpression]);

  useEffect(() => {
    setDismissed(false);
  }, [ad?.id, visible]);

  const isVisible = visible && !dismissed;

  if (!ad || !isVisible) return null;

  const handleClose = () => {
    if (typeof onClose === "function") {
      onClose();
      return;
    }
    setDismissed(true);
  };

  const handlePress = async () => {
    await openAdDestination(ad, trackClick);
  };

  return (
    <Modal
      visible={isVisible}
      transparent={false}
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View style={styles.fullscreenContainer}>
        <Image
          source={ad.image_url ? { uri: ad.image_url } : undefined}
          style={styles.fullscreenImage}
        />
        <LinearGradient
          colors={["transparent", "rgba(0,0,0,0.8)"]}
          style={styles.fullscreenGradient}
        />

        <Pressable style={styles.fullscreenClose} onPress={handleClose}>
          <Ionicons name="close-circle" size={32} color="#fff" />
        </Pressable>

        <View style={styles.fullscreenContent}>
          {!!ad.discount_badge && (
            <View
              style={[
                styles.fullscreenBadge,
                { backgroundColor: ad.discount_color || "#FF6B6B" },
              ]}
            >
              <Text style={styles.fullscreenBadgeText}>
                {ad.discount_badge}
              </Text>
            </View>
          )}

          <Text style={styles.fullscreenTitle}>{ad.title}</Text>

          {!!ad.description && (
            <Text style={styles.fullscreenDescription}>{ad.description}</Text>
          )}

          <Pressable
            style={[
              styles.fullscreenCta,
              { backgroundColor: ad.accent_color || "#0B6EFE" },
            ]}
            onPress={handlePress}
          >
            <Text style={styles.fullscreenCtaText}>
              {ad.cta_text || "Shop Now"}
            </Text>
            <Ionicons name="arrow-forward" size={20} color="#fff" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

// Sticky Footer Ad - Fixed at bottom
export const AdStickyFooter = ({ ad, onClose, visible = true }) => {
  const { trackImpression, trackClick } = useAds();
  const isFocused = useIsFocused();
  const [dismissed, setDismissed] = React.useState(false);
  const styles = useAppStyles((c) => buildAdStyles(c));

  useEffect(() => {
    if (ad && visible && isFocused) {
      trackImpression(ad.id);
    }
  }, [ad, visible, isFocused, trackImpression]);

  useEffect(() => {
    setDismissed(false);
  }, [ad?.id, visible]);

  const isVisible = visible && !dismissed;

  if (!ad || !isVisible) return null;

  const handleClose = () => {
    if (typeof onClose === "function") {
      onClose();
      return;
    }
    setDismissed(true);
  };

  const handlePress = async () => {
    await openAdDestination(ad, trackClick);
  };

  return (
    <View
      style={[
        styles.stickyFooterContainer,
        { backgroundColor: ad.background_color || "#FFFFFF" },
      ]}
    >
      <Pressable style={styles.stickyFooterClose} onPress={handleClose}>
        <Ionicons name="close" size={18} color={ad.text_color || "#000"} />
      </Pressable>

      <Image
        source={ad.image_url ? { uri: ad.image_url } : undefined}
        style={styles.stickyFooterImage}
      />

      <View style={styles.stickyFooterContent}>
        <View>
          {!!ad.discount_badge && (
            <View
              style={[
                styles.stickyFooterBadge,
                { backgroundColor: ad.discount_color || "#FF6B6B" },
              ]}
            >
              <Text style={styles.stickyFooterBadgeText}>
                {ad.discount_badge}
              </Text>
            </View>
          )}
          <Text
            style={[
              styles.stickyFooterTitle,
              { color: ad.text_color || "#000" },
            ]}
            numberOfLines={1}
          >
            {ad.title}
          </Text>
        </View>

        <Pressable
          style={[
            styles.stickyFooterCta,
            { backgroundColor: ad.accent_color || "#0B6EFE" },
          ]}
          onPress={handlePress}
        >
          <Text style={styles.stickyFooterCtaText}>
            {ad.cta_text || "Shop"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

// Smart AdRenderer - Picks the right component based on ad.style
export const AdRenderer = ({
  ad,
  ads,
  onClose,
  visible = true,
  flush = false,
}) => {
  const { isWide } = useResponsive();
  const styles = useAppStyles((c) => buildAdStyles(c));

  if (!ad && (!ads || ads.length === 0)) return null;

  // If multiple ads provided, render inline styles and overlay/fixed styles adaptively.
  if (ads && ads.length > 0) {
    const overlayStyles = ["popup", "fullscreen", "sticky_footer"];
    const inlineAds = ads.filter(
      (item) => !overlayStyles.includes(item?.style || "banner"),
    );

    const popupAd = ads.find((item) => (item?.style || "") === "popup");
    const fullscreenAd = ads.find(
      (item) => (item?.style || "") === "fullscreen",
    );
    const stickyFooterAd = ads.find(
      (item) => (item?.style || "") === "sticky_footer",
    );

    let inlineNode = null;
    if (inlineAds.length > 0) {
      const firstInlineAd = inlineAds[0];
      const inlineStyle = firstInlineAd?.style || "carousel";
      if (inlineAds.length > 1 || inlineStyle === "carousel") {
        inlineNode = <AdCarousel ads={inlineAds} />;
      } else {
        inlineNode = (
          <AdRenderer
            ad={firstInlineAd}
            onClose={onClose}
            visible={visible}
            flush={flush}
          />
        );
      }
    }

    return (
      <>
        {inlineNode}
        {popupAd && (
          <AdRenderer ad={popupAd} onClose={onClose} visible={visible} />
        )}
        {fullscreenAd && (
          <AdRenderer ad={fullscreenAd} onClose={onClose} visible={visible} />
        )}
        {stickyFooterAd && (
          <AdRenderer ad={stickyFooterAd} onClose={onClose} visible={visible} />
        )}
      </>
    );
  }

  // Single ad rendering based on style
  const style = ad?.style || "banner";

  switch (style) {
    case "banner":
      return <AdBanner ad={ad} onClose={onClose} flush={flush} />;
    case "card":
      return <AdCard ad={ad} flush={flush} />;
    case "popup":
      return <AdPopup ad={ad} onClose={onClose} visible={visible} />;
    case "carousel":
      return <AdCarousel ads={[ad]} flush={flush} />;
    case "story":
      return <AdStory ad={ad} onClose={onClose} />;
    case "fullscreen":
      return <AdFullscreen ad={ad} onClose={onClose} visible={visible} />;
    case "sticky_footer":
      return <AdStickyFooter ad={ad} onClose={onClose} visible={visible} />;
    case "sidebar":
      if (!isWide) return null;
      return (
        <View style={styles.sidebarAdSlot}>
          <AdCard ad={ad} />
        </View>
      );
    default:
      return <AdBanner ad={ad} onClose={onClose} />;
  }
};

const buildAdStyles = (c) =>
  StyleSheet.create({
    // Shared overlay for use_image_as_bg mode
    imageBgOverlay: {
      ...StyleSheet.absoluteFillObject,
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: "rgba(0, 0, 0, 0.5)",
      zIndex: 1,
      elevation: 1,
    },
    imageBgContent: {
      position: "relative",
      zIndex: 2,
      elevation: 2,
      flex: 1,
      justifyContent: "flex-end",
    },
    // Banner styles
    sidebarAdSlot: {
      width: 320,
      maxWidth: "100%",
      alignSelf: "flex-end",
      marginRight: 12,
    },
    bannerContainer: {
      marginHorizontal: 16,
      marginVertical: 12,
      padding: 16,
      borderRadius: 12,
      overflow: "hidden",
      shadowColor: "#000",
      shadowOpacity: 0.1,
      shadowRadius: 8,
      elevation: 3,
    },
    flushContainer: {
      marginHorizontal: 0,
      marginVertical: 0,
    },
    closeButton: {
      position: "absolute",
      top: 8,
      right: 8,
      zIndex: 10,
      padding: 4,
    },
    bannerImage: {
      width: "100%",
      borderRadius: 8,
      marginBottom: 12,
      resizeMode: "contain",
    },
    bannerContent: {
      gap: 8,
    },
    bannerTitle: {
      fontSize: 16,
      fontWeight: "700",
    },
    bannerDescription: {
      fontSize: 12,
      opacity: 0.8,
    },
    discountBadge: {
      alignSelf: "flex-start",
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
    },
    discountText: {
      color: "#FFFFFF",
      fontSize: 11,
      fontWeight: "700",
    },
    ctaButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 10,
      borderRadius: radius.md,
      gap: 6,
    },
    ctaText: {
      color: "#FFFFFF",
      fontWeight: "600",
      fontSize: 13,
    },

    // Card styles
    card: {
      marginHorizontal: 16,
      marginVertical: 12,
      borderRadius: 12,
      overflow: "hidden",
      shadowColor: "#000",
      shadowOpacity: 0.08,
      shadowRadius: 6,
      elevation: 2,
    },
    flushCard: {
      marginHorizontal: 0,
      marginVertical: 0,
    },
    cardImage: {
      width: "100%",
      height: 160,
      resizeMode: "contain",
    },
    cardContent: {
      padding: 12,
      gap: 8,
    },
    cardBadge: {
      alignSelf: "flex-start",
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 4,
    },
    cardBadgeText: {
      color: "#FFFFFF",
      fontSize: 10,
      fontWeight: "700",
    },
    cardTitle: {
      fontSize: 14,
      fontWeight: "700",
    },
    cardDescription: {
      fontSize: 11,
      opacity: 0.7,
    },
    cardCta: {
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: radius.md,
      alignItems: "center",
      marginTop: 4,
    },
    cardCtaText: {
      color: "#FFFFFF",
      fontWeight: "600",
      fontSize: 12,
    },

    // Carousel styles
    carouselContainer: {
      marginHorizontal: 0,
      paddingHorizontal: 16,
      marginVertical: 12,
      gap: 12,
    },
    flushCarouselContainer: {
      paddingHorizontal: 0,
      marginVertical: 0,
      gap: 0,
    },
    carouselGridRow: {
      flexDirection: "row",
      marginHorizontal: 16,
      marginVertical: 12,
      gap: 12,
    },
    flushCarouselGridRow: {
      marginHorizontal: 0,
      marginVertical: 0,
    },
    carouselGridItem: {
      flex: 1,
      borderRadius: 12,
      overflow: "hidden",
      shadowColor: "#000",
      shadowOpacity: 0.1,
      shadowRadius: 8,
      elevation: 3,
    },
    carouselSlide: {
      borderRadius: 12,
      overflow: "hidden",
      shadowColor: "#000",
      shadowOpacity: 0.1,
      shadowRadius: 8,
      elevation: 3,
    },
    carouselImage: {
      width: "100%",
      height: 180,
      resizeMode: "contain",
    },
    carouselContent: {
      padding: 16,
      gap: 10,
    },
    carouselBadge: {
      alignSelf: "flex-start",
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 6,
    },
    carouselBadgeText: {
      color: "#FFFFFF",
      fontSize: 11,
      fontWeight: "700",
    },
    carouselTitle: {
      fontSize: 16,
      fontWeight: "700",
    },
    carouselDescription: {
      fontSize: 12,
      opacity: 0.8,
    },
    carouselCta: {
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: radius.xl,
      alignItems: "center",
      marginTop: 6,
      alignSelf: "flex-start",
    },
    carouselCtaText: {
      color: "#FFFFFF",
      fontWeight: "600",
      fontSize: 12,
    },
    carouselDots: {
      flexDirection: "row",
      justifyContent: "center",
      gap: 6,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },

    // Popup styles
    popupOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: "rgba(0,0,0,0.6)",
      justifyContent: "center",
      alignItems: "center",
      zIndex: 1000,
    },
    popupContainer: {
      width: width - 48,
      maxWidth: 360,
      maxHeight: "86%",
      overflow: "hidden",
      shadowColor: "#000",
      shadowOpacity: 0.25,
      shadowRadius: 20,
      elevation: 10,
    },
    popupClose: {
      position: "absolute",
      top: 8,
      right: 8,
      zIndex: 10,
    },
    popupImage: {
      width: "100%",
      height: 180,
      resizeMode: "contain",
    },
    popupContent: {
      padding: 20,
      gap: 12,
    },
    popupBadge: {
      alignSelf: "flex-start",
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 6,
    },
    popupBadgeText: {
      color: "#FFFFFF",
      fontSize: 12,
      fontWeight: "700",
    },
    popupTitle: {
      fontSize: 20,
      fontWeight: "700",
    },
    popupDescription: {
      fontSize: 14,
      opacity: 0.8,
    },
    popupCta: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 14,
      borderRadius: radius.lg,
      gap: 8,
      marginTop: 8,
    },
    popupCtaText: {
      color: "#FFFFFF",
      fontWeight: "700",
      fontSize: 15,
    },

    // Story styles
    storyContainer: {
      marginHorizontal: 16,
      marginVertical: 12,
      height: 280,
      overflow: "hidden",
      shadowColor: "#000",
      shadowOpacity: 0.15,
      shadowRadius: 10,
      elevation: 5,
    },
    storyImage: {
      width: "100%",
      height: "100%",
      position: "absolute",
      resizeMode: "contain",
    },
    storyGradient: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      height: "60%",
    },
    storyContent: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      padding: 16,
      gap: 8,
    },
    storyBadge: {
      alignSelf: "flex-start",
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 6,
    },
    storyBadgeText: {
      color: "#FFFFFF",
      fontSize: 11,
      fontWeight: "700",
    },
    storyTitle: {
      fontSize: 18,
      fontWeight: "700",
      color: "#FFFFFF",
    },
    storyDescription: {
      fontSize: 13,
      color: "#FFFFFF",
      opacity: 0.9,
    },
    storyCta: {
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: radius.md,
      alignSelf: "flex-start",
    },
    storyCtaText: {
      color: "#FFFFFF",
      fontWeight: "600",
      fontSize: 13,
    },
    storyClose: {
      position: "absolute",
      top: 12,
      right: 12,
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: c.overlay,
      justifyContent: "center",
      alignItems: "center",
    },

    // Fullscreen styles
    fullscreenContainer: {
      flex: 1,
      backgroundColor: "#000",
    },
    fullscreenImage: {
      width: "100%",
      height: "100%",
      position: "absolute",
      resizeMode: "contain",
    },
    fullscreenGradient: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      height: "50%",
    },
    fullscreenClose: {
      position: "absolute",
      top: 50,
      right: 20,
      zIndex: 10,
    },
    fullscreenContent: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      padding: 24,
      paddingBottom: 40,
      gap: 12,
    },
    fullscreenBadge: {
      alignSelf: "flex-start",
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
    },
    fullscreenBadgeText: {
      color: "#FFFFFF",
      fontSize: 14,
      fontWeight: "700",
    },
    fullscreenTitle: {
      fontSize: 28,
      fontWeight: "700",
      color: "#FFFFFF",
    },
    fullscreenDescription: {
      fontSize: 16,
      color: "#FFFFFF",
      opacity: 0.9,
    },
    fullscreenCta: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 16,
      borderRadius: radius.xl,
      gap: 10,
      marginTop: 12,
    },
    fullscreenCtaText: {
      color: "#FFFFFF",
      fontWeight: "700",
      fontSize: 17,
    },

    // Sticky Footer styles
    stickyFooterContainer: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: "row",
      alignItems: "center",
      padding: 12,
      paddingLeft: 8,
      gap: 10,
      shadowColor: "#000",
      shadowOpacity: 0.15,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: -2 },
      elevation: 8,
    },
    stickyFooterClose: {
      position: "absolute",
      top: -10,
      right: 8,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: "#f0f0f0",
      justifyContent: "center",
      alignItems: "center",
      zIndex: 10,
    },
    stickyFooterImage: {
      width: 50,
      height: 50,
      borderRadius: 8,
      resizeMode: "contain",
    },
    stickyFooterContent: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
    },
    stickyFooterBadge: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
      alignSelf: "flex-start",
      marginBottom: 2,
    },
    stickyFooterBadgeText: {
      color: "#FFFFFF",
      fontSize: 9,
      fontWeight: "700",
    },
    stickyFooterTitle: {
      fontSize: 13,
      fontWeight: "600",
    },
    stickyFooterCta: {
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: radius.md,
    },
    stickyFooterCtaText: {
      color: "#FFFFFF",
      fontWeight: "700",
      fontSize: 12,
    },
  });
