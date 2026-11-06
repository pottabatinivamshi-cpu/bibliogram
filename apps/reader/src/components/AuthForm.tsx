import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { Feather } from "@expo/vector-icons";

import { api } from "@/lib/api";
import { fonts, noOutline } from "@/lib/theme";

// Pieces shared by the sign-in, sign-up, password and account screens

export function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: ReactNode;
  error?: string | null;
  autoComplete?: TextInputProps["autoComplete"];
  keyboardType?: TextInputProps["keyboardType"];
  autoCapitalize?: TextInputProps["autoCapitalize"];
  textContentType?: TextInputProps["textContentType"];
  onSubmit?: () => void;
  maxLength?: number;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>
      <TextInput
        value={props.value}
        onChangeText={props.onChange}
        placeholder={props.placeholder}
        placeholderTextColor="#9A9A9A"
        autoCapitalize={props.autoCapitalize ?? "none"}
        autoCorrect={false}
        autoComplete={props.autoComplete}
        keyboardType={props.keyboardType}
        textContentType={props.textContentType}
        onSubmitEditing={props.onSubmit}
        maxLength={props.maxLength}
        style={[styles.input, props.error ? styles.inputError : null]}
      />
      {props.error ? <Text style={styles.fieldError}>{props.error}</Text> : props.hint ? <View style={styles.hint}>{props.hint}</View> : null}
    </View>
  );
}

export function PasswordField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  isNew?: boolean; // a new password: browsers and password managers offer to generate/save one
  error?: string | null;
  onSubmit?: () => void;
  children?: ReactNode; // e.g. the strength meter
}) {
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>
      <View>
        <TextInput
          value={props.value}
          onChangeText={props.onChange}
          placeholder={props.placeholder}
          placeholderTextColor="#9A9A9A"
          secureTextEntry={!shown}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={props.isNew ? "new-password" : "current-password"}
          textContentType={props.isNew ? "newPassword" : "password"}
          onSubmitEditing={props.onSubmit}
          maxLength={128}
          style={[styles.input, { paddingRight: 48 }, props.error ? styles.inputError : null]}
        />
        <Pressable
          onPress={() => setShown((s) => !s)}
          style={styles.eye}
          hitSlop={8}
          accessibilityLabel={shown ? "Hide password" : "Show password"}
        >
          <Feather name={shown ? "eye-off" : "eye"} size={18} color="#6B6B6B" />
        </Pressable>
      </View>
      {props.error ? <Text style={styles.fieldError}>{props.error}</Text> : null}
      {props.children}
    </View>
  );
}

const LEVELS = ["Too weak", "Weak", "Fair", "Strong", "Very strong"];

// Live strength from the gateway (the same rules it applies when the form is sent). `ok` is true once the
// password would be accepted (apart from the breach check, which runs on submit).
export function usePasswordStrength(password: string, hints: { username?: string; email?: string; name?: string }) {
  const [state, setState] = useState<{ score: number; problem: string | null; checked: string } | null>(null);
  const { username, email, name } = hints;
  useEffect(() => {
    if (!password) return; // nothing to check; an old result no longer matches `password` and is ignored
    let live = true;
    const t = setTimeout(() => {
      api
        .passwordCheck({ password, username, email, name })
        .then((r) => live && setState({ ...r, checked: password }))
        .catch(() => {});
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [password, username, email, name]);
  const current = state && state.checked === password ? state : null;
  return { score: current?.score ?? 0, problem: current?.problem ?? null, ok: Boolean(current && !current.problem), checking: !current && !!password };
}

export function StrengthMeter({ password, strength }: { password: string; strength: ReturnType<typeof usePasswordStrength> }) {
  if (!password) {
    return <Text style={styles.meterHint}>At least 10 characters. A few unrelated words make a strong, memorable password.</Text>;
  }
  const level = strength.checking ? null : strength.score;
  return (
    <View style={styles.meter} accessibilityLabel={level == null ? "Checking password" : `Password strength: ${LEVELS[level]}`}>
      <View style={styles.bars}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.bar, level != null && level > i && { backgroundColor: level >= 3 ? "#000" : "#9A9A9A" }]} />
        ))}
      </View>
      <Text style={styles.meterText}>
        {level == null ? "Checking…" : strength.problem ? strength.problem : `${LEVELS[level]} password`}
      </Text>
    </View>
  );
}

export function PrimaryButton({ title, onPress, busy, disabled }: { title: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  const off = busy || disabled;
  return (
    <Pressable onPress={onPress} disabled={off} style={({ pressed }) => [styles.primary, (pressed || off) && { opacity: 0.55 }]}>
      {busy ? <ActivityIndicator color="#FFF" /> : null}
      <Text style={styles.primaryText}>{title}</Text>
    </Pressable>
  );
}

export function Notice({ icon, title, children }: { icon: keyof typeof Feather.glyphMap; title: string; children: ReactNode }) {
  return (
    <View style={styles.notice}>
      <Feather name={icon} size={20} color="#000" />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.noticeTitle}>{title}</Text>
        {typeof children === "string" ? <Text style={styles.noticeText}>{children}</Text> : children}
      </View>
    </View>
  );
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const formStyles = StyleSheet.create({
  error: { fontFamily: fonts.medium, fontSize: 13, color: "#B3261E", marginTop: 16, textAlign: "center" },
  link: { fontFamily: fonts.semibold, fontSize: 13, color: "#000", textDecorationLine: "underline" },
  muted: { fontFamily: fonts.regular, fontSize: 13, color: "#6B6B6B" },
});

const styles = StyleSheet.create({
  field: { marginTop: 14 },
  label: { fontFamily: fonts.semibold, fontSize: 12, color: "#000", marginBottom: 6, letterSpacing: 0.3 },
  input: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: "#000",
    backgroundColor: "#FFF",
    borderWidth: 1,
    borderColor: "#DADADA",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...noOutline,
  },
  inputError: { borderColor: "#B3261E" },
  fieldError: { fontFamily: fonts.regular, fontSize: 12, color: "#B3261E", marginTop: 6 },
  hint: { marginTop: 6 },
  eye: { position: "absolute", right: 0, top: 0, bottom: 0, width: 46, alignItems: "center", justifyContent: "center" },
  meter: { marginTop: 8, gap: 6 },
  bars: { flexDirection: "row", gap: 6 },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: "#E2E2E0" },
  meterText: { fontFamily: fonts.regular, fontSize: 12, color: "#4A4A4A" },
  meterHint: { fontFamily: fonts.regular, fontSize: 12, color: "#8A8A8A", marginTop: 6 },
  primary: {
    marginTop: 24,
    height: 52,
    borderRadius: 14,
    backgroundColor: "#000",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  primaryText: { fontFamily: fonts.semibold, fontSize: 15, color: "#FFF" },
  notice: { flexDirection: "row", gap: 12, backgroundColor: "#FFF", borderRadius: 14, borderWidth: 1, borderColor: "#E2E2E0", padding: 16, marginTop: 20 },
  noticeTitle: { fontFamily: fonts.semibold, fontSize: 15, color: "#000" },
  noticeText: { fontFamily: fonts.regular, fontSize: 13, color: "#4A4A4A", lineHeight: 19 },
});
