import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { AuthLayout, AuthField, AuthButton } from "../components/AuthLayout";
export const ChangePasswordScreen = ({ navigation }) => {
  const { updatePassword } = useAuth();
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const validatePasswords = () => {
    if (!currentPassword) {
      toast.error("Please enter your current password");
      return false;
    }
    if (!newPassword) {
      toast.error("Please enter a new password");
      return false;
    }
    if (newPassword.length < 6) {
      toast.error("New password must be at least 6 characters long");
      return false;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New passwords do not match");
      return false;
    }
    if (currentPassword === newPassword) {
      toast.error("New password must be different from current password");
      return false;
    }
    return true;
  };

  const handleChangePassword = async () => {
    if (loading || !validatePasswords()) return;

    setLoading(true);
    try {
      const success = await updatePassword(newPassword);
      if (success) {
        toast.success("Password changed successfully");
        // Clear form
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        navigation.goBack();
      } else {
        toast.error(
          "Failed to change password. Please check your current password.",
        );
      }
    } catch (error) {
      toast.error("Failed to change password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Change password"
      subtitle="Choose a different password with at least 6 characters. You’ll need to sign in again."
      back={() => navigation.goBack()}
      busy={loading}
    >
      <AuthField
        label="Current password"
        secret
        placeholder="Enter your current password"
        autoComplete="current-password"
        value={currentPassword}
        onChangeText={setCurrentPassword}
      />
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
        onSubmitEditing={handleChangePassword}
      />
      <AuthButton
        label="Change password"
        loading={loading}
        onPress={handleChangePassword}
      />
    </AuthLayout>
  );
};
