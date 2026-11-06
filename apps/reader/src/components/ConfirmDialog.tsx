import { useCallback, useRef, useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { fonts, serif } from "@/lib/theme";

type Options = { title: string; message?: string; confirmLabel?: string; destructive?: boolean };

// One black-and-white confirmation dialog for the whole app. React Native's Alert has no buttons
// on the web, so this is a Modal that looks the same on phones and in the browser.
//
//   const [confirmDialog, confirm] = useConfirm();
//   if (await confirm({ title: "Delete this post?", confirmLabel: "Delete", destructive: true })) { … }
//   …and render {confirmDialog} somewhere in the screen.
export function useConfirm(): [ReactNode, (o: Options) => Promise<boolean>] {
  const [options, setOptions] = useState<Options | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const confirm = useCallback(
    (o: Options) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false); // a dialog still open counts as cancelled
        resolver.current = resolve;
        setOptions(o);
      }),
    []
  );

  const close = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOptions(null);
  };

  const dialog = (
    <Modal visible={!!options} transparent animationType="fade" onRequestClose={() => close(false)}>
      <Pressable style={styles.backdrop} onPress={() => close(false)} accessibilityLabel="Cancel">
        {/* stops taps on the card from closing it */}
        <Pressable style={styles.card} onPress={() => {}} accessibilityRole="alert">
          <Text style={styles.title}>{options?.title}</Text>
          {options?.message ? <Text style={styles.message}>{options.message}</Text> : null}
          <View style={styles.buttons}>
            <Pressable onPress={() => close(true)} style={[styles.button, options?.destructive ? styles.danger : styles.primary]}>
              <Text style={styles.confirmText}>{options?.confirmLabel ?? "OK"}</Text>
            </Pressable>
            <Pressable onPress={() => close(false)} style={[styles.button, styles.cancel]}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );

  return [dialog, confirm];
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", padding: 32 },
  card: { width: "100%", maxWidth: 340, backgroundColor: "#FFF", borderRadius: 20, padding: 22, gap: 8 },
  title: { fontFamily: serif.bold, fontSize: 20, color: "#000", textAlign: "center" },
  message: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: "#4A4A4A", textAlign: "center" },
  buttons: { gap: 8, marginTop: 10 },
  button: { height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  primary: { backgroundColor: "#000" },
  danger: { backgroundColor: "#E0245E" },
  cancel: { backgroundColor: "#F1F1EF" },
  confirmText: { fontFamily: fonts.semibold, fontSize: 15, color: "#FFF" },
  cancelText: { fontFamily: fonts.semibold, fontSize: 15, color: "#000" },
});
