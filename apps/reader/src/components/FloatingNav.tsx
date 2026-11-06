import { Fragment, useEffect, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { router, usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { fonts } from "@/lib/theme";
import { useChat } from "@/lib/chat";
import { UnreadBadge } from "@/components/People";

type Item = { label: string; icon: keyof typeof Feather.glyphMap; href: "/" | "/search" | "/for-you" | "/community" | "/me" };

const ITEMS: Item[] = [
  { label: "Home", icon: "home", href: "/" },
  { label: "Search", icon: "search", href: "/search" },
  { label: "For You", icon: "star", href: "/for-you" },
  { label: "Community", icon: "users", href: "/community" },
  { label: "My Space", icon: "user", href: "/me" },
];

const BUTTON = 56;
const ITEM = 48;
const RADIUS = 130;          // distance of the menu buttons from the main button
// Labels sit further out on the same line from the centre, where the arc is wide
// enough for them; under the buttons they ran into the next button.
const LABEL_RADIUS = 188;
const LABEL_W = 66;
const LABEL_H = 16;
const FAN = 232;             // size of the frosted quarter-circle behind them

// One round button in the corner instead of a tab bar. It opens into a fan of
// buttons along a quarter circle (left → up), like the floating menu reference.
export function FloatingNav() {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // unread messages: a red dot on the menu button and on My Space (where Messages lives)
  const { unread } = useChat();
  const [anim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(anim, { toValue: open ? 1 : 0, useNativeDriver: Platform.OS !== "web", friction: 7 }).start();
  }, [open, anim]);

  const go = (href: Item["href"]) => {
    setOpen(false);
    if (pathname !== href) router.navigate(href);
  };

  const bottom = insets.bottom + 20;
  return (
    <>
      {open ? <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close menu" /> : null}
      {/* clipped to the screen: the frosted fan is larger than the screen, and even shrunk and hidden it stuck out
          past the right edge, which made the page scroll sideways when a text box was focused */}
      <View pointerEvents="box-none" style={styles.clip}>
      <View pointerEvents="box-none" style={[styles.anchor, { bottom }]}>
        <Animated.View
          pointerEvents="none"
          style={[styles.fan, { opacity: anim, transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }] }]}
        />
        {ITEMS.map((item, i) => {
          // 180° (left) → 90° (up)
          const angle = Math.PI - (i * (Math.PI / 2)) / (ITEMS.length - 1);
          const active = pathname === item.href || (item.href === "/me" && pathname.startsWith("/profile"));
          // slides out from the main button to (cos, -sin) × radius
          const slide = (radius: number) => ({
            opacity: anim,
            transform: [
              { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(angle) * radius] }) },
              { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [0, -Math.sin(angle) * radius] }) },
            ],
          });
          return (
            <Fragment key={item.href}>
              <Animated.View pointerEvents={open ? "auto" : "none"} style={[styles.item, slide(RADIUS)]}>
                <Pressable
                  onPress={() => go(item.href)}
                  style={[styles.itemButton, active && styles.itemButtonActive]}
                  accessibilityLabel={item.label}
                >
                  <Feather name={item.icon} size={20} color={active ? "#000" : "#FFF"} />
                  {item.href === "/me" ? <UnreadBadge count={unread} dot style={styles.navDot} /> : null}
                </Pressable>
              </Animated.View>
              <Animated.View pointerEvents="none" style={[styles.label, slide(LABEL_RADIUS)]}>
                <Text style={[styles.labelText, active && styles.labelTextActive]} numberOfLines={1}>
                  {item.label}
                </Text>
              </Animated.View>
            </Fragment>
          );
        })}
        <Pressable
          onPress={() => setOpen((o) => !o)}
          style={({ pressed }) => [styles.main, pressed && { transform: [{ scale: 0.95 }] }]}
          accessibilityLabel={open ? "Close menu" : "Open menu"}
        >
          <Feather name={open ? "x" : "grid"} size={22} color="#FFF" />
          {open ? null : <UnreadBadge count={unread} dot style={styles.navDot} />}
        </Pressable>
      </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  clip: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, overflow: "hidden" },
  anchor: { position: "absolute", right: 20, width: BUTTON, height: BUTTON },
  fan: {
    position: "absolute",
    width: FAN * 2,
    height: FAN * 2,
    borderRadius: FAN,
    left: BUTTON / 2 - FAN,
    top: BUTTON / 2 - FAN,
    backgroundColor: "rgba(235,235,233,0.94)",
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.06)",
    ...(Platform.OS === "web" ? ({ backdropFilter: "blur(12px)" } as object) : null),
  },
  main: {
    width: BUTTON,
    height: BUTTON,
    borderRadius: BUTTON / 2,
    backgroundColor: "#000",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  // items and labels are centred on the main button, then slid out
  item: { position: "absolute", left: (BUTTON - ITEM) / 2, top: (BUTTON - ITEM) / 2 },
  itemButton: {
    width: ITEM,
    height: ITEM,
    borderRadius: ITEM / 2,
    backgroundColor: "#000",
    alignItems: "center",
    justifyContent: "center",
  },
  navDot: { position: "absolute", top: 2, right: 2 },
  itemButtonActive: { backgroundColor: "#FFF", borderWidth: 1.5, borderColor: "#000" },
  label: {
    position: "absolute",
    left: (BUTTON - LABEL_W) / 2,
    top: (BUTTON - LABEL_H) / 2,
    width: LABEL_W,
    height: LABEL_H,
    alignItems: "center",
    justifyContent: "center",
  },
  labelText: { fontFamily: fonts.medium, fontSize: 10, color: "#000" },
  labelTextActive: { fontFamily: fonts.bold },
});
