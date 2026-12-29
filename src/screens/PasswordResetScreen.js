import React from "react";
import { ActivityIndicator, Platform } from "react-native";
import {
  AuthLayout,
  AuthField,
  AuthButton,
  AuthLink,
  useAuthTransition,
} from "../components/AuthLayout";
import * as Linking from "expo-linking";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { supabaseAnonKey, supabaseUrl } from "../lib/supabase";
import { useToast } from "../context/ToastContext";
import { useAuth } from "../context/AuthContext";

export default function PasswordResetScreen({ navigation, route }) {
  const toast = useToast();
  const { resetPassword, finishRecovery } = useAuth();
  const finish = useAuthTransition();
  const back = () =>
    navigation.canGoBack() ? navigation.goBack() : navigation.replace("Auth");
  React.useEffect(() => finishRecovery, [finishRecovery]);
  const initialRouteUrl =
    route?.params?.initialUrl || route?.params?.url || null;

  // Use an isolated client for the recovery flow so the reset session never
  // spills into the shared app auth state on any platform.
  const resetSupabase = React.useMemo(() => {
    if (!supabaseUrl || !supabaseAnonKey) return supabase;

    return createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }, []);

  const [loading, setLoading] = React.useState(true);

  const [error, setError] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [requestingNewLink, setRequestingNewLink] = React.useState(false);
  const [newLinkRequested, setNewLinkRequested] = React.useState(false);

  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const extractTokensFromUrl = React.useCallback((url) => {
    if (!url)
      return {
        access_token: null,
        refresh_token: null,
        token_hash: null,
        type: null,
        code: null,
        email: null,
      };

    try {
      const queryIndex = url.indexOf("?");
      const hashIndex = url.indexOf("#");
      const hasQuery =
        queryIndex >= 0 && (hashIndex < 0 || queryIndex < hashIndex);
      const qs = hasQuery
        ? url.slice(queryIndex + 1, hashIndex >= 0 ? hashIndex : undefined)
        : "";
      const hash = hashIndex >= 0 ? url.slice(hashIndex + 1) : "";
      const queryParams = new URLSearchParams(qs);
      const hashParams = new URLSearchParams(hash);
      const getParam = (name) =>
        hashParams.get(name) || queryParams.get(name) || null;

      return {
        access_token: getParam("access_token"),
        refresh_token: getParam("refresh_token"),
        token_hash: getParam("token_hash"),
        type: getParam("type"),
        code: getParam("code"),
        email: getParam("email"),
      };
    } catch (e) {
      return {
        access_token: null,
        refresh_token: null,
        token_hash: null,
        type: null,
        code: null,
        email: null,
      };
    }
  }, []);

  const handleIncomingUrl = React.useCallback(
    async (url) => {
      try {
        if (!url) {
          throw new Error(
            "Password reset link is missing required parameters. Please request a new one.",
          );
        }

        const {
          access_token,
          refresh_token,
          token_hash,
          type,
          code,
          email: recoveryEmail,
        } = extractTokensFromUrl(url);
        const recoveryTokenHash = token_hash || null;
        const hasRecoveryPayload =
          !!access_token ||
          !!refresh_token ||
          !!recoveryTokenHash ||
          !!code ||
          type === "recovery";

        if (
          !hasRecoveryPayload &&
          (String(url).toLowerCase().includes("reset-password") ||
            String(url).toLowerCase().includes("password-reset"))
        ) {
          throw new Error("This link is incomplete. Request a new link below.");
        }

        if (recoveryEmail) {
          setEmail(String(recoveryEmail).trim().toLowerCase());
        }

        // Supabase may send recovery links in two shapes:
        // 1) Implicit: #access_token=...&refresh_token=...&type=recovery
        // 2) PKCE: ?code=... (optionally with type=recovery)
        // 3) Token hash: ?token_hash=...&type=recovery
        if (code) {
          const { error: exchErr } =
            await resetSupabase.auth.exchangeCodeForSession(code);
          if (exchErr) throw exchErr;
        } else if (recoveryTokenHash) {
          if (type && type !== "recovery") {
            throw new Error(
              "Password reset link type is invalid. Please request a new one.",
            );
          }

          const { error: verifyErr } = await resetSupabase.auth.verifyOtp({
            token_hash: recoveryTokenHash,
            type: "recovery",
          });
          if (verifyErr) throw verifyErr;
        } else if (access_token) {
          // Some environments omit `type` even though it's a valid token.
          if (type && type !== "recovery") {
            throw new Error(
              "Password reset link type is invalid. Please request a new one.",
            );
          }

          if (refresh_token) {
            const { error: setErr } = await resetSupabase.auth.setSession({
              access_token,
              refresh_token,
            });
            if (setErr) throw setErr;
          } else if (
            typeof resetSupabase.auth.getSessionFromUrl === "function"
          ) {
            const { error: urlErr } =
              await resetSupabase.auth.getSessionFromUrl({
                url,
                storeSession: false,
              });
            if (urlErr) throw urlErr;
          } else {
            throw new Error(
              "Password reset link is missing required parameters. Please request a new one.",
            );
          }
        } else if (typeof resetSupabase.auth.getSessionFromUrl === "function") {
          const { error: urlErr } = await resetSupabase.auth.getSessionFromUrl({
            url,
            storeSession: false,
          });
          if (urlErr) throw urlErr;
        } else {
          throw new Error(
            "Password reset link is missing required parameters. Please request a new one.",
          );
        }

        const {
          data: { session },
        } = await resetSupabase.auth.getSession();
        if (!session) {
          throw new Error("Unable to establish session from reset link");
        }
        setError("");
      } catch (e) {
        setError(
          e?.message ||
            "Password reset link is invalid or expired. Please request a new one.",
        );
      } finally {
        setLoading(false);
      }
    },
    [extractTokensFromUrl, resetSupabase],
  );

  React.useEffect(() => {
    let mounted = true;
    const init = async () => {
      try {
        let initialUrl = initialRouteUrl || (await Linking.getInitialURL());
        if (
          Platform.OS === "web" &&
          typeof window !== "undefined" &&
          window.location?.href
        ) {
          initialUrl = window.location.href;
        }
        if (!mounted) return;

        if (initialUrl) {
          await handleIncomingUrl(initialUrl);
        } else {
          setError(
            "Password reset link is invalid or expired. Please request a new one.",
          );
          setLoading(false);
        }
      } catch (e) {
        if (!mounted) return;
        setError(e?.message || "Failed to read reset link");
        setLoading(false);
      }
    };
    init();

    const sub = Linking.addEventListener("url", ({ url }) => {
      handleIncomingUrl(url);
    });

    return () => {
      mounted = false;
      try {
        sub?.remove?.();
      } catch (e) {
        // ignore
      }
    };
  }, [handleIncomingUrl, initialRouteUrl]);

  const handleUpdate = async () => {
    if (submitting) return;

    // If the user arrived via PKCE (`code`), we may not have an `access_token` in the URL,
    // but `exchangeCodeForSession` will still establish a session for `updateUser`.

    if (!newPassword || !confirmPassword) {
      toast.error("Error", "Please fill in all fields");
      return;
    }

    if (newPassword !== confirmPassword) {
      toast.error("Error", "Passwords do not match");
      return;
    }

    if (newPassword.length < 6) {
      toast.error("Error", "Password must be at least 6 characters");
      return;
    }

    setSubmitting(true);
    try {
      const { error: updateError } = await resetSupabase.auth.updateUser({
        password: newPassword,
      });
      if (updateError) throw updateError;

      await resetSupabase.auth.signOut({ scope: "local" });
      finish(
        () => navigation.reset({ index: 0, routes: [{ name: "Auth" }] }),
        "Password updated",
      );
      return;
    } catch (e) {
      toast.error("Error", e?.message || "Failed to reset password");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestNewLink = async () => {
    if (requestingNewLink) return;

    if (!email) {
      toast.error("Error", "Please enter your email address");
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      toast.error("Error", "Please enter a valid email address");
      return;
    }

    setRequestingNewLink(true);
    try {
      const { error: resetErr } = await resetPassword(email);
      if (resetErr) throw resetErr;
      setNewLinkRequested(true);
      toast.success("Success", "A new password reset link has been sent");
    } catch (e) {
      toast.error(
        "Error",
        e?.message || "Failed to request a new password reset link",
      );
    } finally {
      setRequestingNewLink(false);
    }
  };

  return (
    <AuthLayout
      title={
        loading
          ? "Checking your link"
          : error
            ? newLinkRequested
              ? "Check your inbox"
              : "Request a new link"
            : "Reset password"
      }
      subtitle={
        loading
          ? "Verifying your password reset link..."
          : error
            ? newLinkRequested
              ? "Look for a new reset email in your inbox or spam folder."
              : error
            : "Choose a new password with at least 6 characters."
      }
      back={back}
      busy={submitting || requestingNewLink}
    >
      {loading ? (
        <ActivityIndicator size="large" />
      ) : error ? (
        <>
          {!newLinkRequested && (
            <>
              <AuthField
                label="Email"
                icon="mail-outline"
                placeholder="you@example.com"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoComplete="email"
              />
              <AuthButton
                label="Send new link"
                loading={requestingNewLink}
                onPress={handleRequestNewLink}
              />
            </>
          )}
          <AuthLink
            label="Back to sign in"
            onPress={() => navigation.replace("Auth")}
          />
        </>
      ) : (
        <>
          <AuthField
            label="New password"
            secret
            placeholder="At least 6 characters"
            autoComplete="new-password"
            value={newPassword}
            onChangeText={setNewPassword}
          />
          <AuthField
            label="Confirm password"
            secret
            placeholder="Repeat your new password"
            autoComplete="new-password"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            onSubmitEditing={handleUpdate}
          />
          <AuthButton
            label="Update password"
            loading={submitting}
            onPress={handleUpdate}
          />
        </>
      )}
    </AuthLayout>
  );
}
