import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Redirect, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { useAuth } from "@/lib/auth";
import { APP_LINK, authClient, authMessage } from "@/lib/authClient";
import { EMAIL, Field, Notice, PasswordField, PrimaryButton, StrengthMeter, formStyles, usePasswordStrength } from "@/components/AuthForm";
import { fonts, page, serif } from "@/lib/theme";

// Account & security: email, password, signed-in devices, sign out
export default function Account() {
  const insets = useSafeAreaInsets();
  const { user, account, ready, signOut } = useAuth();

  if (!ready) return <View style={styles.screen} />;
  if (!user) return <Redirect href="/login" />;

  const out = async () => {
    await signOut();
    router.replace("/");
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 48 }]}>
        <View style={styles.top}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/me"))} hitSlop={10} accessibilityLabel="Back">
            <Feather name="chevron-left" size={26} color="#000" />
          </Pressable>
          <Text style={styles.handle}>@{user.username}</Text>
        </View>
        <Text style={styles.title}>Account & security</Text>

        <Section title="Email">
          <EmailSection email={account?.email ?? null} verified={Boolean(account?.emailVerified)} needsEmail={Boolean(account?.needsEmail)} />
        </Section>
        <Section title="Password">
          <PasswordSection username={user.username} name={user.displayName} />
        </Section>
        <Section title="Signed-in devices">
          <Devices />
        </Section>

        <Pressable onPress={out} style={styles.signOut} accessibilityRole="button">
          <Feather name="log-out" size={18} color="#000" />
          <Text style={styles.signOutText}>Sign out on this device</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function EmailSection({ email, verified, needsEmail }: { email: string | null; verified: boolean; needsEmail: boolean }) {
  const { refresh } = useAuth();
  const [editing, setEditing] = useState(needsEmail);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const valid = EMAIL.test(value.trim());

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const newEmail = value.trim().toLowerCase();
    const res = await authClient.changeEmail({ newEmail, callbackURL: `${APP_LINK}/account` });
    if (res.error) setError(authMessage(res.error));
    else if (!verified) {
      // not confirmed yet: the gateway changes it straight away (and emails a confirmation link, if those are on)
      await refresh();
      setEditing(false);
      setValue("");
    } else setSentTo(newEmail);
    setBusy(false);
  };

  if (sentTo) {
    return (
      <Notice icon="mail" title={`Confirm ${sentTo}`}>
        We sent a link there. Your email changes as soon as you open it.
      </Notice>
    );
  }
  return (
    <View>
      {needsEmail ? (
        <Text style={styles.text}>
          Your account was made before Bibliogram asked for an email. Add one so you can reset your password if you forget it.
        </Text>
      ) : (
        <View style={styles.row}>
          <Text style={styles.value}>{email}</Text>
          {verified ? (
            <View style={styles.badge}>
              <Feather name="check" size={12} color="#1B6E3A" />
              <Text style={styles.badgeText}>Confirmed</Text>
            </View>
          ) : (
            <View style={[styles.badge, { backgroundColor: "#F1F1EF" }]}>
              <Text style={[styles.badgeText, { color: "#6B6B6B" }]}>Not confirmed</Text>
            </View>
          )}
        </View>
      )}
      {editing ? (
        <>
          <Field label={needsEmail ? "Your email" : "New email"} value={value} onChange={setValue} placeholder="you@example.com" keyboardType="email-address" autoComplete="email" onSubmit={submit} />
          {error ? <Text style={formStyles.error}>{error}</Text> : null}
          <PrimaryButton title={needsEmail ? "Add email" : "Change email"} onPress={submit} busy={busy} disabled={!valid} />
        </>
      ) : (
        <Pressable onPress={() => setEditing(true)} style={{ marginTop: 12 }}>
          <Text style={formStyles.link}>Change email</Text>
        </Pressable>
      )}
    </View>
  );
}

function PasswordSection({ username, name }: { username: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [others, setOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const strength = usePasswordStrength(next, { username, name });
  const confirmError = confirm && confirm !== next ? "Passwords don't match" : null;
  const ready = current.length > 0 && strength.ok && confirm === next;

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const res = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: others });
    if (res.error) setError(res.error.code === "INVALID_PASSWORD" ? "Your current password is wrong." : authMessage(res.error));
    else {
      setDone(true);
      setOpen(false);
      setCurrent("");
      setNext("");
      setConfirm("");
    }
    setBusy(false);
  };

  if (!open) {
    return (
      <View>
        {done ? <Text style={[styles.text, { color: "#1B6E3A" }]}>Password changed{others ? ", and other devices were signed out" : ""}.</Text> : null}
        <Pressable onPress={() => (setOpen(true), setDone(false))} style={{ marginTop: done ? 10 : 0 }}>
          <Text style={formStyles.link}>Change password</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View>
      <PasswordField label="Current password" value={current} onChange={setCurrent} />
      <PasswordField label="New password" value={next} onChange={setNext} isNew>
        <StrengthMeter password={next} strength={strength} />
      </PasswordField>
      <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} isNew error={confirmError} onSubmit={submit} />
      <Pressable onPress={() => setOthers((o) => !o)} style={styles.check} accessibilityRole="checkbox" accessibilityState={{ checked: others }}>
        <Feather name={others ? "check-square" : "square"} size={18} color="#000" />
        <Text style={styles.text}>Sign out on my other devices</Text>
      </Pressable>
      {error ? <Text style={formStyles.error}>{error}</Text> : null}
      <PrimaryButton title="Save new password" onPress={submit} busy={busy} disabled={!ready} />
      <Pressable onPress={() => setOpen(false)} style={{ marginTop: 14, alignItems: "center" }}>
        <Text style={formStyles.link}>Cancel</Text>
      </Pressable>
    </View>
  );
}

type Session = { id: string; token: string; userAgent?: string | null; ipAddress?: string | null; createdAt: string | Date; updatedAt: string | Date };

// "Chrome on Windows" from a user-agent string; good enough to recognise your own devices
function deviceName(ua?: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox"
    : /Safari\//.test(ua) ? "Safari" : /Expo|okhttp|CFNetwork|Dalvik/.test(ua) ? "Bibliogram app" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iOS/.test(ua) ? "iPhone / iPad"
    : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

const when = (d: string | Date) => new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// The signed-in sessions, newest activity first, and this device's session token
async function fetchSessions() {
  const [list, current] = await Promise.all([authClient.listSessions(), authClient.getSession()]);
  return {
    error: list.error ? authMessage(list.error) : null,
    sessions: ((list.data ?? []) as Session[]).sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt)),
    current: current.data?.session.token ?? null,
  };
}

function Devices() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [currentToken, setCurrentToken] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback((r: Awaited<ReturnType<typeof fetchSessions>>) => {
    if (r.error) setError(r.error);
    else setSessions(r.sessions);
    setCurrentToken(r.current);
  }, []);
  const load = useCallback(async () => apply(await fetchSessions()), [apply]);

  useEffect(() => {
    let live = true;
    fetchSessions().then((r) => live && apply(r));
    return () => {
      live = false;
    };
  }, [apply]);

  const revoke = async (token: string) => {
    setBusy(token);
    await authClient.revokeSession({ token });
    await load();
    setBusy(null);
  };
  const revokeOthers = async () => {
    setBusy("others");
    await authClient.revokeOtherSessions();
    await load();
    setBusy(null);
  };

  if (error) return <Text style={formStyles.error}>{error}</Text>;
  if (!sessions) return <ActivityIndicator color="#000" style={{ alignSelf: "flex-start" }} />;
  const others = sessions.filter((s) => s.token !== currentToken);
  return (
    <View>
      {sessions.map((s) => {
        const mine = s.token === currentToken;
        return (
          <View key={s.id} style={styles.device}>
            <Feather name={/app|Android|iPhone/.test(deviceName(s.userAgent)) ? "smartphone" : "monitor"} size={18} color="#000" />
            <View style={{ flex: 1 }}>
              <Text style={styles.value}>{deviceName(s.userAgent)}</Text>
              <Text style={styles.small}>{mine ? "This device" : `Last active ${when(s.updatedAt)}`} · signed in {when(s.createdAt)}</Text>
            </View>
            {mine ? null : (
              <Pressable onPress={() => revoke(s.token)} disabled={busy !== null} hitSlop={6}>
                {busy === s.token ? <ActivityIndicator size="small" color="#000" /> : <Text style={formStyles.link}>Sign out</Text>}
              </Pressable>
            )}
          </View>
        );
      })}
      {others.length ? (
        <PrimaryButton title={`Sign out everywhere else (${others.length})`} onPress={revokeOthers} busy={busy === "others"} disabled={busy !== null} />
      ) : (
        <Text style={[styles.small, { marginTop: 8 }]}>{"You're only signed in here."}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: page },
  content: { paddingHorizontal: 24, maxWidth: 560, width: "100%", alignSelf: "center" },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  handle: { fontFamily: fonts.semibold, fontSize: 15, color: "#000" },
  title: { fontFamily: serif.bold, fontSize: 30, color: "#000", marginTop: 16 },
  section: { backgroundColor: "#FFF", borderRadius: 16, borderWidth: 1, borderColor: "#E2E2E0", padding: 18, marginTop: 18 },
  sectionTitle: { fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 1, color: "#6B6B6B", textTransform: "uppercase", marginBottom: 10 },
  text: { fontFamily: fonts.regular, fontSize: 13, color: "#4A4A4A", lineHeight: 19 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  value: { fontFamily: fonts.medium, fontSize: 14, color: "#000" },
  small: { fontFamily: fonts.regular, fontSize: 12, color: "#8A8A8A", marginTop: 2 },
  badge: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#E8F3EC", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontFamily: fonts.semibold, fontSize: 11, color: "#1B6E3A" },
  check: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 16 },
  device: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#F0F0EE" },
  signOut: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 28, height: 50, borderRadius: 14, borderWidth: 1, borderColor: "#000" },
  signOutText: { fontFamily: fonts.semibold, fontSize: 15, color: "#000" },
});
