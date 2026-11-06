import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { fonts } from "@/lib/theme";

type Props = {
  options: string[];
  selected: string[];
  onToggle: (option: string) => void;
  scroll?: boolean; // one scrolling row instead of wrapping lines
};

// Black-and-white pill chips: outlined, filled black when selected
export function Chips({ options, selected, onToggle, scroll }: Props) {
  const chips = options.map((o) => {
    const on = selected.includes(o);
    return (
      <Pressable
        key={o}
        onPress={() => onToggle(o)}
        style={[styles.chip, on && styles.chipOn]}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
      >
        <Text style={[styles.text, on && styles.textOn]}>{o}</Text>
      </Pressable>
    );
  });
  return scroll ? (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {chips}
    </ScrollView>
  ) : (
    <View style={styles.wrap}>{chips}</View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  row: { flexDirection: "row", gap: 8, paddingRight: 8 },
  chip: { borderWidth: 1, borderColor: "#000", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, backgroundColor: "#FFF" },
  chipOn: { backgroundColor: "#000" },
  text: { fontFamily: fonts.medium, fontSize: 13, color: "#000" },
  textOn: { color: "#FFF" },
});
