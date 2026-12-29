import { useState, useEffect, useRef, useCallback } from "react";
import { Keyboard, Platform, Text, View } from "react-native";
import Animated, {
  FadeInDown,
  useReducedMotion,
} from "react-native-reanimated";
import { useIsFocused } from "@react-navigation/native";
import {
  AuthLayout,
  AuthField,
  AuthButton,
  AuthLink,
  useAuthTransition,
} from "../components/AuthLayout";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import * as Linking from "expo-linking";

import * as WebBrowser from "expo-web-browser";
import * as AppleAuthentication from "expo-apple-authentication";
import { supabase } from "../lib/supabase";
import { WEB_AUTH_CALLBACK_URL } from "../lib/authRedirects";
import { useToast } from "../context/ToastContext";

WebBrowser.maybeCompleteAuthSession();

export const AuthScreen = ({ navigation, route }) => {
  const getInitialIsLogin = useCallback(() => {
    const mode = route?.params?.mode;
    if (mode === "register" || mode === "signup" || mode === "create-account") {
      return false;
    }
    return true;
  }, [route?.params?.mode]);
  const [isLogin, setIsLogin] = useState(getInitialIsLogin);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const reduce = useReducedMotion();
  const focused = useIsFocused();
  const finish = useAuthTransition();
  const isIOS = Platform.OS === "ios";

  const { colors: themeColors } = useTheme();
  const { signIn, signUp, isAuthenticated } = useAuth();
  const toast = useToast();
  const redirectHandledRef = useRef(false);
  const oauthCallbackInFlightRef = useRef(false);
  const handledOAuthCallbackUrlRef = useRef(null);
  const busy = loading || googleLoading || appleLoading;
  function switchAuthMode(next) {
    if (next === isLogin) return;
    Keyboard.dismiss();
    setPassword("");
    setIsLogin(next);
  }

  const navigateAfterLogin = useCallback(() => {
    if (
      Platform.OS === "web" &&
      typeof window !== "undefined" &&
      [
        "/login",
        "/auth/callback",
        "/forgot-password",
        "/auth/reset-password",
      ].includes(window.location.pathname)
    ) {
      window.history.replaceState(window.history.state, document.title, "/");
    }
    const redirectTo = route?.params?.redirectTo;
    const redirectParams = route?.params?.redirectParams;
    const tabScreens = new Set(["Home", "Chats", "Feed", "Cart", "Account"]);

    if (redirectTo && tabScreens.has(redirectTo)) {
      navigation.reset({
        index: 0,
        routes: [
          {
            name: "Main",
            params: { screen: redirectTo, params: redirectParams },
          },
        ],
      });
      return;
    }

    if (redirectTo && redirectTo !== "Auth") {
      navigation.reset({
        index: 1,
        routes: [
          { name: "Main" },
          { name: redirectTo, params: redirectParams },
        ],
      });
      return;
    }

    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }

    navigation.reset({
      index: 0,
      routes: [{ name: "Main" }],
    });
  }, [navigation, route?.params?.redirectParams, route?.params?.redirectTo]);

  useEffect(() => {
    if (!isAuthenticated) {
      redirectHandledRef.current = false;
      return;
    }

    if (!focused || redirectHandledRef.current) return;
    redirectHandledRef.current = true;
    finish(() => {
      if (navigation.isFocused()) navigateAfterLogin();
    });
  }, [isAuthenticated, focused, finish, navigation, navigateAfterLogin]);

  useEffect(() => {
    setIsLogin(getInitialIsLogin());
  }, [getInitialIsLogin]);

  const cleanupWebAuthUrl = () => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    window.history.replaceState({}, document.title, window.location.pathname);
  };

  const isOAuthCallbackUrl = useCallback((callbackUrl) => {
    if (!callbackUrl) return false;

    try {
      const parsed = Linking.parse(callbackUrl);
      const path = (parsed.path || "").toLowerCase();
      const host = (parsed.hostname || "").toLowerCase();
      const query = parsed.queryParams || {};
      const hash = String(parsed.fragment || "").toLowerCase();

      if (path.includes("reset-password") || path.includes("password-reset")) {
        return false;
      }
      if (query.type === "recovery") return false;
      if (query.token_hash) return false;
      if (query.token) return false;
      if (hash.includes("type=recovery")) return false;
      if (hash.includes("token_hash=")) return false;
      if (hash.includes("token=")) return false;

      return (
        path.includes("auth/callback") ||
        host === "auth" ||
        path === "login" ||
        path === "/login"
      );
    } catch {
      return false;
    }
  }, []);

  const completeOAuthFromUrl = useCallback(
    async (callbackUrl) => {
      if (!callbackUrl) return false;
      if (!isOAuthCallbackUrl(callbackUrl)) return false;
      if (handledOAuthCallbackUrlRef.current === callbackUrl) return true;
      if (oauthCallbackInFlightRef.current) return false;
      oauthCallbackInFlightRef.current = true;
      try {
        const urlObj = new URL(callbackUrl);
        const hashParams = new URLSearchParams(urlObj.hash.replace(/^#/, ""));
        const errorDescription =
          urlObj.searchParams.get("error_description") ||
          hashParams.get("error_description") ||
          urlObj.searchParams.get("error") ||
          hashParams.get("error");

        if (errorDescription) {
          throw new Error(decodeURIComponent(errorDescription));
        }

        const code = urlObj.searchParams.get("code");
        if (code) {
          const { error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
          handledOAuthCallbackUrlRef.current = callbackUrl;
          return true;
        }

        const access_token =
          hashParams.get("access_token") ||
          urlObj.searchParams.get("access_token");
        const refresh_token =
          hashParams.get("refresh_token") ||
          urlObj.searchParams.get("refresh_token");

        if (!access_token || !refresh_token) {
          throw new Error(
            "No authentication code or tokens found in callback URL",
          );
        }

        const { error: setError } = await supabase.auth.setSession({
          access_token,
          refresh_token,
        });
        if (setError) throw setError;

        handledOAuthCallbackUrlRef.current = callbackUrl;
        return true;
      } finally {
        oauthCallbackInFlightRef.current = false;
      }
    },
    [isOAuthCallbackUrl],
  );

  // Handle OAuth callback on web
  useEffect(() => {
    if (Platform.OS !== "web") return;

    const handleWebOAuthCallback = async () => {
      const url = new URL(window.location.href);
      if (
        url.pathname.toLowerCase().includes("reset-password") ||
        url.pathname.toLowerCase().includes("password-reset") ||
        url.searchParams.get("type") === "recovery" ||
        url.searchParams.has("token_hash") ||
        url.searchParams.has("token") ||
        new URLSearchParams(url.hash.replace(/^#/, "")).has("token_hash") ||
        new URLSearchParams(url.hash.replace(/^#/, "")).has("token") ||
        url.hash.toLowerCase().includes("type=recovery")
      ) {
        return;
      }

      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));
      const hasOAuthParams =
        url.searchParams.has("code") ||
        url.searchParams.has("access_token") ||
        url.searchParams.has("refresh_token") ||
        hashParams.has("access_token") ||
        hashParams.has("refresh_token") ||
        url.searchParams.has("error") ||
        hashParams.has("error");

      if (!hasOAuthParams) return;

      const oauthError =
        url.searchParams.get("error_description") ||
        hashParams.get("error_description") ||
        url.searchParams.get("error") ||
        hashParams.get("error");

      if (oauthError) {
        cleanupWebAuthUrl();
        toast.error(decodeURIComponent(oauthError));
        return;
      }

      try {
        if (typeof supabase.auth.getSessionFromUrl === "function") {
          const { data, error } = await supabase.auth.getSessionFromUrl({
            storeSession: true,
          });
          if (error) throw error;

          // Some mobile browsers can drop the PKCE exchange callback resolution.
          if (!data?.session && url.searchParams.has("code")) {
            const code = url.searchParams.get("code");
            const { error: exchangeError } =
              await supabase.auth.exchangeCodeForSession(code);
            if (exchangeError) throw exchangeError;
          }
        } else if (url.searchParams.has("code")) {
          const code = url.searchParams.get("code");
          const { error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
        } else {
          const access_token =
            hashParams.get("access_token") ||
            url.searchParams.get("access_token");
          const refresh_token =
            hashParams.get("refresh_token") ||
            url.searchParams.get("refresh_token");

          if (!access_token || !refresh_token) {
            throw new Error("No authentication tokens found in callback URL");
          }

          const { error: setSessionError } = await supabase.auth.setSession({
            access_token,
            refresh_token,
          });
          if (setSessionError) throw setSessionError;
        }
      } catch (error) {
        try {
          const handled = await completeOAuthFromUrl(window.location.href);
          if (!handled) throw error;
        } catch (fallbackError) {
          toast.error(fallbackError.message || "Failed to complete sign-in");
        }
      } finally {
        cleanupWebAuthUrl();
      }
    };

    handleWebOAuthCallback();
  }, [completeOAuthFromUrl, toast]);

  // Handle OAuth callback on native when the browser redirects back via deep-link.
  useEffect(() => {
    if (Platform.OS === "web") return;

    const handleNativeOAuthCallback = async (url) => {
      if (!isOAuthCallbackUrl(url)) return;
      try {
        await completeOAuthFromUrl(url);
      } catch (error) {
        toast.error(error.message || "Failed to complete sign-in");
      }
    };

    const subscription = Linking.addEventListener("url", ({ url }) => {
      void handleNativeOAuthCallback(url);
    });

    Linking.getInitialURL()
      .then(handleNativeOAuthCallback)
      .catch((error) => {
        console.error("Unable to read the initial OAuth callback URL:", error);
      });

    return () => subscription.remove();
  }, [completeOAuthFromUrl, isOAuthCallbackUrl, toast]);

  const getOAuthRedirectUrl = () => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      return WEB_AUTH_CALLBACK_URL;
    }

    return Linking.createURL("auth/callback", { scheme: "expressmart" });
  };

  const startOAuthLogin = async (provider, setProviderLoading) => {
    setProviderLoading(true);
    const providerLabel = provider === "apple" ? "Apple" : "Google";

    try {
      const redirectTo = getOAuthRedirectUrl();

      const queryParams =
        provider === "google"
          ? {
              prompt: "select_account",
            }
          : undefined;

      if (Platform.OS === "web") {
        const { error } = await supabase.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo,
            ...(queryParams ? { queryParams } : {}),
          },
        });

        if (error) throw error;
        return;
      }

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          ...(queryParams ? { queryParams } : {}),
        },
      });

      if (error) throw error;
      if (!data?.url)
        throw new Error(`Unable to start ${providerLabel} Sign-In flow`);

      // Mobile: Open browser for OAuth
      const result = await WebBrowser.openAuthSessionAsync(
        data.url,
        redirectTo,
      );

      if (result.type === "success" && result.url) {
        await completeOAuthFromUrl(result.url);
      } else if (result.type === "cancel" || result.type === "dismiss") {
      } else {
        throw new Error(`OAuth flow failed: ${result.type}`);
      }
    } catch (error) {
      toast.error(error.message || `${providerLabel} Sign-In failed`);
    } finally {
      setProviderLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    await startOAuthLogin("google", setGoogleLoading);
  };

  const handleAppleLogin = async () => {
    setAppleLoading(true);
    try {
      if (Platform.OS === "ios") {
        const isAvailable = await AppleAuthentication.isAvailableAsync();
        if (!isAvailable) {
          throw new Error(
            "Apple Authentication is not available on this device",
          );
        }

        const credential = await AppleAuthentication.signInAsync({
          requestedScopes: [
            AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
            AppleAuthentication.AppleAuthenticationScope.EMAIL,
          ],
        });

        if (credential.identityToken) {
          const { data, error } = await supabase.auth.signInWithIdToken({
            provider: "apple",
            token: credential.identityToken,
          });

          if (error) throw error;

          // If Apple provided full name on first sign-in, sync profile name
          if (credential.fullName?.givenName && data?.user?.id) {
            const fullNameStr = [
              credential.fullName.givenName,
              credential.fullName.familyName,
            ]
              .filter(Boolean)
              .join(" ");

            if (fullNameStr) {
              await supabase
                .from("express_profiles")
                .update({ full_name: fullNameStr })
                .eq("id", data.user.id);
            }
          }
        } else {
          throw new Error("No identity token returned from Apple");
        }
      } else {
        await startOAuthLogin("apple", setAppleLoading);
      }
    } catch (error) {
      if (error.code === "ERR_REQUEST_CANCELED" || error.code === "1001") {
        // User canceled Apple sign-in
        return;
      }
      toast.error(error.message || "Apple Sign-In failed");
    } finally {
      setAppleLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (busy) return;
    if (!email.trim() || !password) {
      toast.error("Please fill in all fields");
      return;
    }

    setLoading(true);
    try {
      if (isLogin) {
        const { error } = await signIn(email.trim(), password);
        if (error) throw error;
      } else {
        if (!fullName.trim()) {
          toast.error("Please enter your full name");
          setLoading(false);
          return;
        }
        const { data, error } = await signUp(
          email.trim(),
          password,
          fullName.trim(),
        );
        if (error) throw error;
        if (data?.session) return;
        switchAuthMode(true);
        toast.success(
          "Check your email to confirm your account, then sign in.",
        );
      }
    } catch (error) {
      toast.error(error.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title={isLogin ? "Welcome back" : "Join Tagit"}
      subtitle={
        isLogin
          ? "Sign in to pick up where you left off."
          : "One account to shop, book and sell."
      }
      mode={isLogin}
      switchMode={switchAuthMode}
      busy={busy}
      back={() =>
        navigation.canGoBack()
          ? navigation.goBack()
          : navigation.replace("Main")
      }
    >
      <Animated.View
        key={isLogin ? "login" : "signup"}
        entering={reduce ? undefined : FadeInDown.duration(200)}
        style={{ gap: 16 }}
      >
        {!isLogin && (
          <AuthField
            label="Full name"
            icon="person-outline"
            placeholder="Your full name"
            value={fullName}
            onChangeText={setFullName}
            autoCapitalize="words"
            autoComplete="name"
          />
        )}
        <AuthField
          label="Email"
          icon="mail-outline"
          placeholder="you@example.com"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoComplete="email"
        />
        <AuthField
          label="Password"
          secret
          placeholder={isLogin ? "Enter your password" : "Create a password"}
          value={password}
          onChangeText={setPassword}
          autoComplete={isLogin ? "current-password" : "new-password"}
          returnKeyType="done"
          onSubmitEditing={handleSubmit}
          action={
            isLogin && (
              <AuthLink
                label="Forgot password?"
                disabled={busy}
                onPress={() => navigation.navigate("ForgotPassword")}
              />
            )
          }
        />
        <AuthButton
          label={isLogin ? "Sign in" : "Create account"}
          onPress={handleSubmit}
          disabled={busy}
          loading={loading}
        />
      </Animated.View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View
          style={{ height: 1, flex: 1, backgroundColor: themeColors.border }}
        />
        <Text style={{ color: themeColors.muted, fontSize: 13 }}>
          or continue with
        </Text>
        <View
          style={{ height: 1, flex: 1, backgroundColor: themeColors.border }}
        />
      </View>
      <View style={{ gap: 12 }}>
        <AuthButton
          provider="google"
          label="Google"
          onPress={handleGoogleLogin}
          loading={googleLoading}
          disabled={busy}
        />
        {isIOS && (
          <AuthButton
            provider="apple"
            label="Apple"
            onPress={handleAppleLogin}
            loading={appleLoading}
            disabled={busy}
          />
        )}
      </View>
    </AuthLayout>
  );
};
