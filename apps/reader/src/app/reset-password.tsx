import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { authClient, authMessage } from "@/lib/authClient";
import { Notice, PasswordField, PrimaryButton, StrengthMeter, formStyles, usePasswordStrength } from "@/components/AuthForm";
import { fonts, page, serif } from "@/lib/theme";

// Opened from the reset email: /reset-password?token=… (or ?error=INVALID_TOKEN for an old link)
export default function ResetPassword() {
  const insets = useSafeAreaInsets();
  const { token, error: linkError } = useLocalSearchParams<{ token?: string; error?: string }>();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const strength = usePasswordStrength(password, {});
  const confirmError = confirm && confirm !== password ? "Passwords don't match" : null;
  const ready = strength.ok && confirm === password;

  const submit = async () => {
    if (!token || !ready || busy) return;
    setBusy(true);
    setError(null);
    const res = await authClient.resetPassword({ newPassword: password, token });
    if (res.error) setError(authMessage(res.error));
    else setDone(true);
    setBusy(false);
  };

  const badLink = !token || linkError;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 40 }]}>
        <Text style={styles.brand}>BIBLIOGRAM</Text>
        <Text style={styles.title}>Choose a new password</Text>
        {done ? (
          <>
            <Notice icon="check-circle" title="Password changed">
              {"You've been signed out on every device. Sign in with your new password."}
            </Notice>
            <PrimaryButton title="Sign in" onPress={() => router.replace("/login")} />
          </>
        ) : badLink ? (
          <>
            <Notice icon="alert-circle" title="This link doesn't work any more">
              Reset links work once, for 30 minutes. Ask for a new one.
            </Notice>
            <PrimaryButton title="Get a new link" onPress={() => router.replace("/forgot-password")} />
          </>
        ) : (
          <>
            <PasswordField label="New password" value={password} onChange={setPassword} isNew>
              <StrengthMeter password={password} strength={strength} />
            </PasswordField>
            <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} isNew error={confirmError} onSubmit={submit} />
            {error ? <Text style={formStyles.error}>{error}</Text> : null}
            <PrimaryButton title="Save new password" onPress={submit} busy={busy} disabled={!ready} />
            <Text style={[formStyles.muted, { marginTop: 16, textAlign: "center" }]}>
              For your safety, this signs you out on every device.
            </Text>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: page },
  content: { paddingHorizontal: 24, maxWidth: 480, width: "100%", alignSelf: "center" },
  brand: { fontFamily: serif.regular, fontSize: 22, letterSpacing: 2, color: "#000" },
  title: { fontFamily: serif.bold, fontSize: 30, color: "#000", marginTop: 12 },
  sub: { fontFamily: fonts.regular, fontSize: 14, color: "#6B6B6B" },
});
