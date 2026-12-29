import { useAssistantScroll } from "../hooks/useAssistantActions";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ActivityIndicator,
  RefreshControl,
  Image,
  Modal,
  Platform,
} from "react-native";
import { useEffect, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { useAds } from "../context/AdsContext";
import { useTheme } from "../context/ThemeContext";
import { useToast } from "../context/ToastContext";
import { AdRenderer } from "../components/AdBanner";
import { CustomerLoadingAnimation } from "../components/CustomerLoadingAnimation";
import { useResponsive } from "../hooks/useResponsive";
import { useAppStyles } from "../hooks/useAppStyles";
import {
  R2_FOLDERS,
  uploadToR2Presigned,
  deleteMediaByUrl,
} from "../services/r2Storage";
import { supabase } from "../lib/supabase";
import { SellerAdminScreen } from "./SellerAdminScreen";
import { radius } from "../theme/colors";

import Constants from "expo-constants";
import { quickActions } from "../data/quickActions";

const sections = [
  {
    title: "Account",
    items: [
      ["shield-checkmark-outline", "Privacy & security", "Security"],
      ["settings-outline", "Settings", "Settings"],
    ],
  },
  {
    title: "Support",
    items: [
      ["help-circle-outline", "Help center", "HelpSupport"],
      ["document-text-outline", "Terms & policies", "Terms"],
    ],
  },
];
const appearance = [
  ["light", "Light", "sunny-outline"],
  ["dark", "Dark", "moon-outline"],
  ["system", "System", "phone-portrait-outline"],
];
const actions = quickActions.filter((item) => !item.sellerOnly);
const primary = actions.filter((item) =>
  ["Bookings", "Orders"].includes(item.screen),
);
const secondary = actions.filter((item) => !primary.includes(item));

function Button({ style, children, ...props }) {
  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      style={({ pressed }) => [style, pressed && { opacity: 0.68 }]}
    >
      {children}
    </Pressable>
  );
}

export const AccountScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const {
    user,
    profile,
    isAuthenticated,
    loading,
    signOut,
    refreshProfile,
    updateProfile,
  } = useAuth();
  const { fetchAdsByPlacement } = useAds();
  const toast = useToast();
  const {
    theme: themeMode,
    setTheme: setThemeMode,
    colors: themeColors,
  } = useTheme();
  const styles = useAppStyles(buildAccountStyles);
  const [showLoadingPreview, setShowLoadingPreview] = useState(false);
  const [profileAds, setProfileAds] = useState([]);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // ── Profile picture upload (customer avatars) ────────────────────────────
  // Mirrors SellerProfileScreen's flow: pick from gallery → read as Blob →
  // upload to R2 via presigned URL → persist public URL on express_profiles.
  const handleChangeAvatar = async () => {
    if (uploadingAvatar) return;
    try {
      if (Platform.OS !== "web") {
        const { status } =
          await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== "granted") {
          toast.error("Gallery permission is required");
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];

      setUploadingAvatar(true);

      // Only hand over a Blob on web (where asset.file exists). On native we
      // MUST pass null so r2Storage's readAssetBody reads the file itself
      // (base64 → bytes) — pre-converting to a React Native Blob breaks the
      // presigned PUT and makes the upload fail.
      const pickedFile = asset.file instanceof Blob ? asset.file : null;

      // Best-effort cleanup of the previous avatar (R2 or legacy Supabase).
      if (profile?.avatar_url) {
        await deleteMediaByUrl(profile.avatar_url).catch(() => {});
      }

      const { publicUrl } = await uploadToR2Presigned({
        uri: asset.uri,
        pickedFile,
        folder: `${R2_FOLDERS.PROFILE}/${user.id}`,
      });

      const { error } = await updateProfile({ avatar_url: publicUrl });
      if (error) throw error;
      toast.success("Profile photo updated");
    } catch (e) {
      console.error("Avatar upload failed:", e);
      toast.error(e.message || "Could not update profile photo");
    } finally {
      setUploadingAvatar(false);
    }
  };
  const { isWide } = useResponsive();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    if (refreshing || uploadingAvatar) return;
    setRefreshing(true);
    try {
      const [, ads] = await Promise.all([
        refreshProfile(),
        fetchAdsByPlacement("profile"),
      ]);
      setProfileAds(ads || []);
    } catch {
      toast.error("Couldn’t refresh your account. Please try again.");
    } finally {
      setRefreshing(false);
    }
  };

  const [sellerRecord, setSellerRecord] = useState(
    // If auth profile already indicates seller role, show seller UI immediately
    profile?.role === "seller" ? {} : undefined,
  ); // undefined=checking, null=not seller, object=seller

  useEffect(() => {
    fetchAdsByPlacement("profile").then((ads) => setProfileAds(ads || []));
  }, [fetchAdsByPlacement]);

  // Detect whether the signed-in user is also a seller
  useEffect(() => {
    // If profile indicates seller role we already opened seller UI synchronously.
    if (!isAuthenticated || !user) {
      setSellerRecord(null);
      return;
    }
    if (profile?.role === "seller") {
      if (sellerRecord === undefined || sellerRecord === null) {
        setSellerRecord({});
      }
      return;
    }

    // If profile explicitly says customer, always show customer UI.
    // The role in express_profiles is the source of truth — do NOT query express_sellers.
    if (profile?.role === "customer") {
      setSellerRecord(null);
      return;
    }

    // Only query DB when profile role is not yet loaded/known.
    if (sellerRecord !== undefined) return;

    let active = true;
    (async () => {
      try {
        const { data } = await supabase
          .from("express_sellers")
          .select("id")
          .eq("user_id", user.id)
          .single();
        if (active) setSellerRecord(data || null);
      } catch {
        if (active) setSellerRecord(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [isAuthenticated, user, profile?.role, sellerRecord]);

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={themeColors.primary} />
      </View>
    );
  }

  if (!isAuthenticated) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.guestContainer}>
          <View style={styles.guestIconWrap}>
            <LinearGradient
              colors={[themeColors.primary + "20", themeColors.accent + "20"]}
              style={styles.guestIconBg}
            >
              <Ionicons name="person" size={48} color={themeColors.primary} />
            </LinearGradient>
          </View>
          <Text style={styles.guestTitle}>Welcome to tagit</Text>
          <Text style={styles.guestSubtitle}>
            Sign in to track orders, save favorites,{"\n"}and enjoy personalized
            shopping.
          </Text>
          <Pressable
            style={styles.signInButton}
            onPress={() =>
              navigation.navigate("Auth", {
                redirectTo: "Account",
              })
            }
          >
            <View style={styles.signInContent}>
              <Ionicons name="log-in-outline" size={20} color="#fff" />
              <Text style={styles.signInText}>Sign In</Text>
            </View>
          </Pressable>
          <Pressable
            style={styles.createAccountButton}
            onPress={() =>
              navigation.navigate("Auth", {
                mode: "register",
                redirectTo: "Account",
              })
            }
          >
            <Text style={styles.createAccountText}>Create Account</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // While we determine whether the user is a seller, show a loader
  // (prevents a flash of the normal customer account screen).
  const aiScroll = useAssistantScroll();

  if (sellerRecord === undefined) {
    return (
      <View style={[styles.container, styles.centerContainer]}>
        <ActivityIndicator size="large" color={themeColors.primary} />
      </View>
    );
  }

  // Sellers get a dedicated seller admin page (Facebook-style)
  if (sellerRecord !== null) {
    return (
      <SellerAdminScreen
        navigation={navigation}
        seller={sellerRecord && sellerRecord.id ? sellerRecord : undefined}
      />
    );
  }

  const name =
    profile?.full_name?.trim() || user?.email?.split("@")[0] || "Tagit user";
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase();
  const shortcut = (item) => {
    const large = primary.includes(item) && !isWide;
    return (
      <Button
        key={item.screen}
        style={[styles.shortcut, large && styles.featured]}
        onPress={() => navigation.navigate(item.screen)}
      >
        <View
          style={[styles.actionIcon, { backgroundColor: item.color + "18" }]}
        >
          <Ionicons
            name={item.icon}
            color={item.color}
            size={large ? 24 : 21}
          />
        </View>
        <Text style={[styles.actionLabel, large && styles.largeLabel]}>
          {item.label}
        </Text>
        {large && (
          <Ionicons
            name="arrow-forward"
            size={17}
            color={themeColors.muted}
            style={styles.arrow}
          />
        )}
      </Button>
    );
  };
  return (
    <View style={styles.container}>
      <ScrollView {...aiScroll}
        overScrollMode="never"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 48 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={themeColors.primary}
            colors={[themeColors.primary]}
            progressViewOffset={insets.top}
          />
        }
      >
        <View style={styles.top}>
          <Text accessibilityRole="header" style={styles.title}>
            My account
          </Text>
          <Button
            style={styles.bell}
            accessibilityLabel="Notifications"
            onPress={() => navigation.navigate("Notifications")}
          >
            <Ionicons
              name="notifications-outline"
              size={23}
              color={themeColors.dark}
            />
          </Button>
        </View>
        <LinearGradient
          colors={[themeColors.gradientStart, themeColors.gradientEnd]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.8 }}
          style={styles.hero}
        >
          <View pointerEvents="none" style={styles.ring} />
          <View pointerEvents="none" style={[styles.ring, styles.innerRing]} />
          <Button
            style={styles.avatar}
            onPress={handleChangeAvatar}
            disabled={uploadingAvatar || refreshing}
            accessibilityState={{ busy: uploadingAvatar }}
            accessibilityLabel="Change profile photo"
          >
            {profile?.avatar_url ? (
              <Image
                source={{ uri: profile.avatar_url }}
                style={styles.photo}
              />
            ) : (
              <Text style={styles.initials}>{initials}</Text>
            )}
            <View style={styles.camera}>
              {uploadingAvatar ? (
                <ActivityIndicator
                  size="small"
                  color={themeColors.primaryDark}
                />
              ) : (
                <Ionicons
                  name="camera"
                  size={16}
                  color={themeColors.primaryDark}
                />
              )}
            </View>
          </Button>
          <View style={styles.identity}>
            <Text numberOfLines={2} style={styles.name}>
              {name}
            </Text>
            {!!user?.email && (
              <Text style={styles.email} numberOfLines={1}>
                {user.email}
              </Text>
            )}
            <Button
              style={styles.edit}
              onPress={() => navigation.navigate("ProfileEdit")}
            >
              <Ionicons
                name="pencil"
                size={14}
                color={themeColors.primaryDark}
              />
              <Text style={styles.editText}>Edit profile</Text>
            </Button>
          </View>
        </LinearGradient>

        <Button
          accessibilityLabel="Register a store"
          onPress={() => navigation.navigate("StoreRegistration")}
        >
          <LinearGradient
            colors={[
              themeColors.primary + "1C",
              themeColors.primaryDark + "0B",
            ]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.store}
          >
            <View style={styles.storeIcon}>
              <Ionicons
                name="storefront"
                color={themeColors.onPrimary}
                size={23}
              />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.storeTitle}>Sell on tagit</Text>
              <Text style={styles.storeCopy}>
                Register a store to start selling.
              </Text>
            </View>
            <Ionicons
              name="arrow-forward"
              size={21}
              color={themeColors.primaryDark}
            />
          </LinearGradient>
        </Button>
        <View style={styles.stack}>
          <Text style={styles.heading}>My activity</Text>
          {isWide ? (
            <View style={styles.row}>{actions.map(shortcut)}</View>
          ) : (
            <>
              <View style={styles.row}>{primary.map(shortcut)}</View>
              <View style={styles.row}>{secondary.map(shortcut)}</View>
            </>
          )}
        </View>
        <View style={isWide ? styles.columns : styles.groups}>
          {sections.map(({ title, items }) => (
            <View key={title} style={[styles.stack, isWide && styles.column]}>
              <Text style={styles.heading}>{title}</Text>
              <View style={styles.panel}>
                {items.map(([icon, label, screen], i) => (
                  <Button
                    key={screen}
                    style={[styles.menuRow, i > 0 && styles.separator]}
                    onPress={() => navigation.navigate(screen)}
                  >
                    <Ionicons
                      name={icon}
                      size={21}
                      color={themeColors.primaryDark}
                    />
                    <Text style={styles.menuLabel}>{label}</Text>
                    <Ionicons
                      name="chevron-forward"
                      size={17}
                      color={themeColors.muted}
                    />
                  </Button>
                ))}
              </View>
            </View>
          ))}
        </View>
        <View style={styles.stack}>
          <Text style={styles.heading}>Appearance</Text>
          <View style={styles.modes}>
            {appearance.map(([key, label, icon]) => {
              const selected = themeMode === key;
              return (
                <Button
                  key={key}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  style={[styles.mode, selected && styles.activeMode]}
                  onPress={() => setThemeMode(key)}
                >
                  <Ionicons
                    name={icon}
                    size={18}
                    color={
                      selected ? themeColors.primaryDark : themeColors.muted
                    }
                  />
                  <Text
                    style={[styles.modeText, selected && styles.activeText]}
                  >
                    {label}
                  </Text>
                </Button>
              );
            })}
          </View>
        </View>
        {profileAds.length > 0 && <AdRenderer ads={profileAds} />}
        <View style={styles.footer}>
          <Button style={styles.signOut} onPress={signOut}>
            <Ionicons
              name="log-out-outline"
              size={20}
              color={themeColors.badgeDanger}
            />
            <Text style={styles.signOutText}>Sign out</Text>
          </Button>
          <Button
            accessibilityLabel="Preview loading animation"
            onPress={() => setShowLoadingPreview(true)}
          >
            <Text style={styles.version}>
              tagit v{Constants.expoConfig?.version || "1.0.1"}
            </Text>
          </Button>
        </View>
      </ScrollView>

      {/* Loading Animation Preview Modal */}
      <Modal
        visible={showLoadingPreview}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setShowLoadingPreview(false)}
      >
        <View style={styles.modalContainer}>
          <Pressable
            style={styles.closeButton}
            onPress={() => setShowLoadingPreview(false)}
          >
            <View style={styles.closeButtonInner}>
              <Ionicons name="close" size={24} color={themeColors.dark} />
            </View>
          </Pressable>
          <CustomerLoadingAnimation />
        </View>
      </Modal>
    </View>
  );
};

const buildAccountStyles = (c) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
      paddingBottom: 60,
    },
    scrollContent: {
      width: "100%",
      maxWidth: 960,
      alignSelf: "center",
      paddingHorizontal: 16,
      gap: 20,
    },
    centerContainer: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.light,
    },

    // Guest State
    guestContainer: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 32,
    },
    guestIconWrap: {
      marginBottom: 24,
    },
    guestIconBg: {
      width: 100,
      height: 100,
      borderRadius: 50,
      alignItems: "center",
      justifyContent: "center",
    },
    guestTitle: {
      fontSize: 24,
      fontWeight: "800",
      color: c.dark,
      letterSpacing: -0.5,
    },
    guestSubtitle: {
      fontSize: 15,
      color: c.muted,
      textAlign: "center",
      marginTop: 10,
      lineHeight: 22,
    },
    signInButton: {
      marginTop: 32,
      borderRadius: radius.lg,
      overflow: "hidden",
      backgroundColor: c.primary,
      width: "100%",
      shadowColor: c.primary,
      shadowOpacity: 0.3,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: 6,
    },
    signInContent: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 16,
    },
    signInText: {
      color: c.light,
      fontSize: 16,
      fontWeight: "700",
    },
    createAccountButton: {
      marginTop: 16,
      paddingVertical: 14,
      paddingHorizontal: 24,
    },
    createAccountText: {
      color: c.primary,
      fontSize: 15,
      fontWeight: "600",
    },

    // Hero Profile Header
    top: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: -8,
    },
    title: {
      fontSize: 27,
      fontWeight: "800",
      color: c.dark,
      letterSpacing: -0.8,
    },
    bell: {
      height: 44,
      width: 44,
      borderRadius: 22,
      backgroundColor: c.borderAlpha,
      alignItems: "center",
      justifyContent: "center",
    },
    hero: {
      borderRadius: 24,
      overflow: "hidden",
      flexDirection: "row",
      alignItems: "center",
      gap: 16,
      padding: 20,
    },
    ring: {
      position: "absolute",
      height: 270,
      width: 270,
      borderRadius: 135,
      borderWidth: 32,
      borderColor: "#FFFFFF12",
      right: -103,
      top: -78,
    },
    innerRing: {
      height: 172,
      width: 172,
      borderWidth: 18,
      right: -54,
      top: -29,
    },
    avatar: {
      height: 80,
      width: 80,
      borderRadius: 40,
      borderWidth: 2,
      borderColor: "#FFFFFFAA",
      backgroundColor: "#FFFFFF28",
      alignItems: "center",
      justifyContent: "center",
    },
    photo: { width: 76, height: 76, borderRadius: 38 },
    initials: { fontWeight: "800", fontSize: 28, color: c.onPrimary },
    camera: {
      position: "absolute",
      right: -2,
      bottom: -2,
      width: 29,
      height: 29,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.onPrimary,
      borderWidth: 2,
      borderColor: c.primary,
    },
    identity: { flex: 1, gap: 3 },
    name: {
      fontSize: 22,
      fontWeight: "800",
      color: c.onPrimary,
      letterSpacing: -0.5,
    },
    email: { color: c.onPrimary, fontSize: 13 },
    edit: {
      alignSelf: "flex-start",
      borderRadius: 22,
      backgroundColor: c.onPrimary,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 13,
      minHeight: 36,
      marginTop: 8,
    },
    editText: { color: "#A91748", fontWeight: "700", fontSize: 13 },
    stack: { gap: 10 },
    groups: { gap: 20 },
    columns: { flexDirection: "row", gap: 16 },
    column: { flex: 1 },
    heading: {
      fontSize: 17,
      fontWeight: "700",
      letterSpacing: -0.35,
      color: c.dark,
    },
    row: { flexDirection: "row", gap: 10 },
    shortcut: {
      flex: 1,
      backgroundColor: c.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 12,
      gap: 7,
    },
    featured: {
      alignItems: "flex-start",
      paddingHorizontal: 15,
      backgroundColor: c.borderAlpha,
      borderWidth: 0,
    },
    arrow: { position: "absolute", right: 14, top: 21 },
    actionIcon: {
      width: 39,
      height: 39,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
    },
    actionLabel: {
      fontSize: 12,
      fontWeight: "600",
      color: c.dark,
      textAlign: "center",
    },
    largeLabel: { fontSize: 16, fontWeight: "700" },
    panel: {
      backgroundColor: c.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      paddingHorizontal: 15,
    },
    menuRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 13,
      minHeight: 56,
      paddingVertical: 10,
    },
    separator: { borderTopColor: c.border, borderTopWidth: 1 },
    menuLabel: { color: c.dark, fontSize: 15, fontWeight: "500", flex: 1 },
    modes: {
      flexDirection: "row",
      padding: 4,
      borderRadius: 17,
      backgroundColor: c.borderAlpha,
    },
    mode: {
      flex: 1,
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingVertical: 8,
      minHeight: 44,
      borderRadius: 14,
    },
    modeText: { fontSize: 13, fontWeight: "600", color: c.muted },
    activeMode: { backgroundColor: c.surface },
    activeText: { color: c.dark, fontWeight: "700" },
    store: {
      borderRadius: 18,
      flexDirection: "row",
      alignItems: "center",
      gap: 13,
      padding: 16,
    },
    storeIcon: {
      height: 44,
      width: 44,
      borderRadius: 15,
      backgroundColor: c.primaryDark,
      alignItems: "center",
      justifyContent: "center",
    },
    storeTitle: { fontSize: 16, fontWeight: "700", color: c.dark },
    storeCopy: { fontSize: 13, color: c.muted },
    footer: { alignItems: "center" },
    signOut: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      minHeight: 44,
      gap: 7,
    },
    signOutText: { fontSize: 15, fontWeight: "600", color: c.badgeDanger },
    version: { fontSize: 12, color: c.muted, padding: 14 },
    // Modal styles
    modalContainer: {
      flex: 1,
      backgroundColor: c.light,
    },
    closeButton: {
      position: "absolute",
      top: 60,
      right: 20,
      zIndex: 10,
    },
    closeButtonInner: {
      width: 44,
      height: 44,
      borderRadius: radius.full,
      backgroundColor: c.light,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: c.dark,
      shadowOpacity: 0.1,
      shadowOffset: { width: 0, height: 2 },
      shadowRadius: 8,
      elevation: 4,
    },
  });
