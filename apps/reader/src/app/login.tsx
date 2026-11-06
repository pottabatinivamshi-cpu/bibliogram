import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Link, router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import type { Role } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { APP_LINK, authClient, authMessage } from "@/lib/authClient";
import { Chips } from "@/components/Chips";
import { EMAIL, Field, Notice, PasswordField, PrimaryButton, StrengthMeter, formStyles, usePasswordStrength } from "@/components/AuthForm";
import { GENRES } from "@/lib/genres";
import { fonts, page, serif } from "@/lib/theme";

const USERNAME = /^[a-z0-9_]{3,20}$/;

export default function Login() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<"in" | "up">(params.mode === "up" ? "up" : "in");
  const [sentTo, setSentTo] = useState<string | null>(null); // sign-up done: waiting for the email link

  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 40 }]}
      >
        <Pressable onPress={back} hitSlop={10} accessibilityLabel="Back">
          <Feather name="chevron-left" size={26} color="#000" />
        </Pressable>

        <Text style={styles.brand}>BIBLIOGRAM</Text>
        {sentTo ? (
          <CheckEmail email={sentTo} onBack={() => (setSentTo(null), setMode("in"))} />
        ) : (
          <>
            <Text style={styles.title}>{mode === "in" ? "Welcome back" : "Join Bibliogram"}</Text>
            <Text style={styles.sub}>
              {mode === "in" ? "Sign in to track your reading and likes." : "Your space for books you read, love and write."}
            </Text>

            <View style={styles.switch}>
              {(["in", "up"] as const).map((m) => (
                <Pressable key={m} onPress={() => setMode(m)} style={[styles.switchItem, mode === m && styles.switchOn]}>
                  <Text style={[styles.switchText, mode === m && styles.switchTextOn]}>{m === "in" ? "Sign in" : "Create account"}</Text>
                </Pressable>
              ))}
            </View>

            {mode === "in" ? (
              <SignInForm onDone={() => router.replace("/me")} signIn={signIn} />
            ) : (
              <SignUpForm onDone={(email, signedIn) => (signedIn ? router.replace("/me") : setSentTo(email))} signUp={signUp} />
            )}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SignInForm({ onDone, signIn }: { onDone: () => void; signIn: (id: string, password: string) => Promise<void> }) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = identifier.trim().length > 0 && password.length > 0;

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(identifier, password);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Field
        label="Username or email"
        value={identifier}
        onChange={setIdentifier}
        placeholder="e.g. vamshi_reads or you@example.com"
        autoComplete="username"
        textContentType="username"
        keyboardType="email-address"
        onSubmit={submit}
      />
      <PasswordField label="Password" value={password} onChange={setPassword} onSubmit={submit} />
      <View style={styles.forgotRow}>
        <Link href="/forgot-password" style={formStyles.link}>
          Forgot password?
        </Link>
      </View>
      {error ? <Text style={formStyles.error}>{error}</Text> : null}
      <PrimaryButton title="Sign in" onPress={submit} busy={busy} disabled={!ready} />
    </View>
  );
}

function SignUpForm({ onDone, signUp }: { onDone: (email: string, signedIn: boolean) => void; signUp: ReturnType<typeof useAuth>["signUp"] }) {
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [role, setRole] = useState<Role>("reader");
  const [genres, setGenres] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const name = username.trim().toLowerCase();
  const available = useUsernameAvailable(name);
  const strength = usePasswordStrength(password, { username: name, email, name: displayName });

  const usernameError = name && !USERNAME.test(name) ? "3–20 lowercase letters, numbers or _" : available === false ? "That username is taken" : null;
  const emailError = touched && email && !EMAIL.test(email.trim()) ? "Enter a valid email address" : null;
  const confirmError = confirm && confirm !== password ? "Passwords don't match" : null;
  const ready =
    displayName.trim().length > 0 && USERNAME.test(name) && available !== false && EMAIL.test(email.trim()) && strength.ok && confirm === password;

  const submit = async () => {
    setTouched(true);
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { signedIn } = await signUp({ email, username: name, password, displayName, role, favouriteGenres: genres });
      onDone(email.trim().toLowerCase(), signedIn);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleGenre = (g: string) => setGenres((gs) => (gs.includes(g) ? gs.filter((x) => x !== g) : [...gs, g]));

  return (
    <View>
      <Field label="Display name" value={displayName} onChange={setDisplayName} placeholder="How others see you" autoCapitalize="words" autoComplete="name" maxLength={40} />
      <Field
        label="Username"
        value={username}
        onChange={(v) => setUsername(v.toLowerCase())}
        placeholder="e.g. vamshi_reads"
        autoComplete="username-new"
        maxLength={20}
        error={usernameError}
        hint={name && available ? <Text style={styles.okHint}>@{name} is available</Text> : null}
      />
      <Field
        label="Email"
        value={email}
        onChange={setEmail}
        placeholder="you@example.com"
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        error={emailError}
        hint={<Text style={formStyles.muted}>For signing in and resetting your password. Never shown on your profile.</Text>}
      />
      <PasswordField label="Password" value={password} onChange={setPassword} isNew>
        <StrengthMeter password={password} strength={strength} />
      </PasswordField>
      <PasswordField label="Confirm password" value={confirm} onChange={setConfirm} isNew error={confirmError} onSubmit={submit} />

      <Text style={styles.label}>I am a</Text>
      <View style={styles.roles}>
        {(
          [
            { r: "reader", icon: "book-open", text: "Reader", hint: "I read and track books" },
            { r: "author", icon: "feather", text: "Author", hint: "I write books too" },
          ] as const
        ).map((o) => {
          const on = role === o.r;
          return (
            <Pressable key={o.r} onPress={() => setRole(o.r)} style={[styles.role, on && styles.roleOn]}>
              <Feather name={o.icon} size={18} color={on ? "#FFF" : "#000"} />
              <Text style={[styles.roleText, on && { color: "#FFF" }]}>{o.text}</Text>
              <Text style={[styles.roleHint, on && { color: "#CFCFCF" }]}>{o.hint}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.label}>Favourite genres</Text>
      <Chips options={GENRES} selected={genres} onToggle={toggleGenre} />

      {error ? <Text style={formStyles.error}>{error}</Text> : null}
      <PrimaryButton title="Create account" onPress={submit} busy={busy} disabled={!ready} />
    </View>
  );
}

// true / false once the gateway has answered for this name, null while typing or for an invalid name
function useUsernameAvailable(name: string) {
  const [result, setResult] = useState<{ name: string; available: boolean } | null>(null);
  useEffect(() => {
    if (!USERNAME.test(name)) return;
    let live = true;
    const t = setTimeout(async () => {
      const res = await authClient.isUsernameAvailable({ username: name });
      if (live && res.data) setResult({ name, available: res.data.available });
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [name]);
  return result && result.name === name ? result.available : null;
}

function CheckEmail({ email, onBack }: { email: string; onBack: () => void }) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true);
    const res = await authClient.sendVerificationEmail({ email, callbackURL: `${APP_LINK}/` });
    setStatus(res.error ? authMessage(res.error) : "Sent again. It can take a minute to arrive.");
    setBusy(false);
  };
  return (
    <View>
      <Text style={styles.title}>Check your email</Text>
      <Notice icon="mail" title={`We sent a link to ${email}`}>
        {"Open it to confirm your email. You'll be signed in and taken back to Bibliogram. The link works for 24 hours."}
      </Notice>
      {status ? <Text style={[formStyles.muted, { marginTop: 14, textAlign: "center" }]}>{status}</Text> : null}
      <PrimaryButton title="Send the link again" onPress={resend} busy={busy} />
      <Pressable onPress={onBack} style={{ marginTop: 18, alignItems: "center" }}>
        <Text style={formStyles.link}>Back to sign in</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: page },
  content: { paddingHorizontal: 24, maxWidth: 480, width: "100%", alignSelf: "center" },
  brand: { fontFamily: serif.regular, fontSize: 22, letterSpacing: 2, color: "#000", marginTop: 20 },
  title: { fontFamily: serif.bold, fontSize: 32, color: "#000", marginTop: 12 },
  sub: { fontFamily: fonts.regular, fontSize: 14, color: "#6B6B6B", marginTop: 4 },
  switch: { flexDirection: "row", backgroundColor: "#E7E7E5", borderRadius: 999, padding: 4, marginTop: 24, marginBottom: 8 },
  switchItem: { flex: 1, alignItems: "center", paddingVertical: 9, borderRadius: 999 },
  switchOn: { backgroundColor: "#000" },
  switchText: { fontFamily: fonts.semibold, fontSize: 13, color: "#000" },
  switchTextOn: { color: "#FFF" },
  forgotRow: { alignItems: "flex-end", marginTop: 10 },
  label: { fontFamily: fonts.semibold, fontSize: 12, color: "#000", marginBottom: 6, marginTop: 18, letterSpacing: 0.3 },
  okHint: { fontFamily: fonts.medium, fontSize: 12, color: "#1B6E3A" },
  roles: { flexDirection: "row", gap: 10 },
  role: { flex: 1, borderWidth: 1, borderColor: "#DADADA", borderRadius: 14, padding: 12, gap: 4, backgroundColor: "#FFF" },
  roleOn: { backgroundColor: "#000", borderColor: "#000" },
  roleText: { fontFamily: fonts.semibold, fontSize: 14, color: "#000", marginTop: 2 },
  roleHint: { fontFamily: fonts.regular, fontSize: 11, color: "#8A8A8A" },
});
