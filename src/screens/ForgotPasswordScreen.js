import { useState } from "react";
import {
  AuthLayout,
  AuthField,
  AuthButton,
  AuthLink,
} from "../components/AuthLayout";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";

export const ForgotPasswordScreen = ({ navigation }) => {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const { resetPassword } = useAuth();
  const toast = useToast();
  const back = () =>
    navigation.canGoBack() ? navigation.goBack() : navigation.replace("Auth");

  const handleResetPassword = async () => {
    if (loading) return;
    if (!email.trim()) {
      toast.error("Error", "Please enter your email address");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error("Error", "Please enter a valid email address");
      return;
    }

    setLoading(true);
    try {
      const { error } = await resetPassword(email.trim());
      if (error) throw error;
      setEmailSent(true);
    } catch (error) {
      toast.error("Could not send link", error.message || "Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      back={back}
      busy={loading}
      title={emailSent ? "Check your inbox" : "Forgot password?"}
      subtitle={
        emailSent
          ? "If an account exists for " +
            email.trim() +
            ", look for the reset link in your inbox or spam folder."
          : "Enter your account email and we’ll send you a link to reset your password."
      }
    >
      {emailSent ? (
        <>
          <AuthButton label="Back to sign in" onPress={back} />
          <AuthLink
            label="Try another email"
            onPress={() => setEmailSent(false)}
          />
        </>
      ) : (
        <>
          <AuthField
            label="Email"
            icon="mail-outline"
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoComplete="email"
            onSubmitEditing={handleResetPassword}
            returnKeyType="send"
            editable={!loading}
          />
          <AuthButton
            label="Send reset link"
            loading={loading}
            onPress={handleResetPassword}
          />
          <AuthLink label="Back to sign in" onPress={back} disabled={loading} />
        </>
      )}
    </AuthLayout>
  );
};
