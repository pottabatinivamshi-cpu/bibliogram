import { useEffect, useState, type ComponentProps } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";

import { fonts, type Palette } from "@/lib/theme";

type Props = {
  palette: Palette;
  translating: boolean;
  languageName: string;
  bottom: number; // distance from the screen bottom (above the footer)
  onOriginal: () => void;
  onTranslate: () => void;
  onChangeLanguage: () => void;
};

type Item = {
  key: string;
  label: string;
  icon: ComponentProps<typeof MaterialCommunityIcons>["name"];
  active: boolean;
  onPress: () => void;
};

// Floating action menu — round button bottom-right,
// tap it and the options rise above it as pills.
export function TranslateMenu({
  palette: c,
  translating,
  languageName,
  bottom,
  onOriginal,
  onTranslate,
  onChangeLanguage,
}: Props) {
  const [open, setOpen] = useState(false);
  const [anim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(anim, { toValue: open ? 1 : 0, useNativeDriver: true, friction: 8, tension: 90 }).start();
  }, [open, anim]);

  const choose = (fn: () => void) => () => {
    fn();
    setOpen(false);
  };

  // Top → bottom, like the reference design
  const items: Item[] = [
    { key: "language", label: "Language", icon: "earth", active: false, onPress: choose(onChangeLanguage) },
    { key: "translate", label: languageName, icon: "translate", active: translating, onPress: choose(onTranslate) },
    { key: "original", label: "Original", icon: "book-open-variant", active: !translating, onPress: choose(onOriginal) },
  ];

  return (
    <>
      {open && <Pressable style={[StyleSheet.absoluteFill, styles.backdrop, { backgroundColor: c.bg }]} onPress={() => setOpen(false)} />}

      <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
        <View style={styles.items} pointerEvents={open ? "box-none" : "none"}>
          {items.map((item, i) => {
            // Lower items appear first
            const fromBottom = items.length - i;
            const style = {
              opacity: anim,
              transform: [
                { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [24 * fromBottom, 0] }) },
                { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) },
              ],
            };
            const fg = item.active ? c.inverseText : c.text;
            return (
              <Animated.View key={item.key} style={style}>
                <Pressable
                  onPress={item.onPress}
                  style={({ pressed }) => [
                    styles.pill,
                    {
                      backgroundColor: item.active ? c.inverseBg : c.surface,
                      borderColor: item.active ? c.inverseBg : c.border,
                    },
                    pressed && { opacity: 0.7 },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: item.active }}
                  accessibilityLabel={item.key === "translate" ? `Translate to ${item.label}` : item.label}
                >
                  <View style={[styles.iconCircle, { backgroundColor: item.active ? c.bg : c.inverseBg }]}>
                    <MaterialCommunityIcons name={item.icon} size={20} color={item.active ? c.text : c.inverseText} />
                  </View>
                  <Text style={[styles.label, { color: fg }]}>{item.label}</Text>
                  {item.active && <Feather name="check" size={16} color={fg} style={styles.check} />}
                </Pressable>
              </Animated.View>
            );
          })}
        </View>

        <Pressable
          onPress={() => setOpen((o) => !o)}
          style={[styles.fab, { backgroundColor: c.inverseBg, borderColor: c.border }]}
          accessibilityRole="button"
          accessibilityLabel={open ? "Close translate menu" : "Open translate menu"}
        >
          {open ? (
            <Feather name="x" size={24} color={c.inverseText} />
          ) : (
            <MaterialCommunityIcons name="translate" size={24} color={c.inverseText} />
          )}
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { opacity: 0.75 },
  wrap: { position: "absolute", right: 16, alignItems: "flex-end", gap: 14 },
  items: { alignItems: "flex-end", gap: 12 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 6,
    paddingRight: 22,
  },
  iconCircle: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.semibold, fontSize: 16 },
  check: { marginLeft: -4 },
  fab: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
});
