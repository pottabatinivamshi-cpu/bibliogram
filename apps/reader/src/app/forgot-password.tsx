import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { APP_LINK, authClient, authMessage } from "@/lib/authClient";
import { EMAIL, Field, Notice, PrimaryButton, formStyles } from "@/components/AuthForm";
import { fonts, page, serif } from "@/lib/theme";

// Asks for a reset link. The answer is the same whether or not the email has an account, so the screen
// never reveals who is registered.
export default function ForgotPassword() {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = EMAIL.test(email.trim());

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const res = await authClient.requestPasswordReset({ email: email.trim().toLowerCase(), redirectTo: `${APP_LINK}/reset-password` });
    if (res.error) setError(authMessage(res.error));
    else setSent(true);
    setBusy(false);
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 40 }]}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/login"))} hitSlop={10} accessibilityLabel="Back">
          <Feather name="chevron-left" size={26} color="#000" />
        </Pressable>
        <Text style={styles.brand}>BIBLIOGRAM</Text>
        <Text style={styles.title}>Forgot your password?</Text>
        {sent ? (
          <>
            <Notice icon="mail" title="Check your email">
              {`If ${email.trim()} has a Bibliogram account, a reset link is on its way. It works for 30 minutes.`}
            </Notice>
            <PrimaryButton title="Back to sign in" onPress={() => router.replace("/login")} />
          </>
        ) : (
          <>
            <Text style={styles.sub}>{"Enter the email on your account and we'll send you a link to choose a new password."}</Text>
            <Field label="Email" value={email} onChange={setEmail} placeholder="you@example.com" keyboardType="email-address" autoComplete="email" onSubmit={submit} />
            {error ? <Text style={formStyles.error}>{error}</Text> : null}
            <PrimaryButton title="Send reset link" onPress={submit} busy={busy} disabled={!valid} />
            <Text style={[formStyles.muted, { marginTop: 18, textAlign: "center" }]}>
              Made your account before emails were added? Sign in with your username, then add an email in Account.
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
  brand: { fontFamily: serif.regular, fontSize: 22, letterSpacing: 2, color: "#000", marginTop: 20 },
  title: { fontFamily: serif.bold, fontSize: 30, color: "#000", marginTop: 12 },
  sub: { fontFamily: fonts.regular, fontSize: 14, color: "#6B6B6B", marginTop: 6, lineHeight: 20 },
});
