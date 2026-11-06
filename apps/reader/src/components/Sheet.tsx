import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { fonts, type Palette } from "@/lib/theme";

type Props = {
  visible: boolean;
  title: string;
  palette: Palette;
  onClose: () => void;
  children: ReactNode;
};

// Bottom sheet — "Reading settings" / "Contents"
export function Sheet({ visible, title, palette: c, onClose, children }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View
        style={[
          styles.sheet,
          { backgroundColor: c.bg, borderColor: c.border, paddingBottom: insets.bottom + 16 },
        ]}
      >
        <View style={styles.header}>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
            <Feather name="x" size={24} color={c.text} />
          </Pressable>
          <Text style={[styles.title, { color: c.text }]}>{title}</Text>
        </View>
        {children}
      </View>
    </Modal>
  );
}

export function SheetLabel({ children, palette }: { children: string; palette: Palette }) {
  return <Text style={[styles.label, { color: palette.text }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.25)" },
  sheet: {
    maxHeight: "75%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingTop: 18,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  header: { flexDirection: "row", alignItems: "center", gap: 16, marginBottom: 8 },
  title: { fontFamily: fonts.bold, fontSize: 18 },
  label: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    marginTop: 18,
    marginBottom: 10,
  },
});
