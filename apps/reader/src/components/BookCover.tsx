import { useState } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";

import { fonts, serif } from "@/lib/theme";

type Props = {
  title: string;
  author?: string;
  coverUrl: string | null;
  width: number;
  style?: StyleProp<ViewStyle>;
};

// Book covers are 2:3. Books without a cover (or whose image fails to load)
// get a black typeset cover, so a shelf never shows an empty box.
export function BookCover({ title, author, coverUrl, width, style }: Props) {
  const [failed, setFailed] = useState(false);
  const height = Math.round(width * 1.5);
  const showImage = coverUrl && !failed;

  return (
    <View style={[styles.frame, { width, height }, style]}>
      {showImage ? (
        <Image
          source={coverUrl}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={200}
          onError={() => setFailed(true)}
          accessibilityLabel={`Cover of ${title}`}
        />
      ) : (
        <View style={[styles.placeholder, { padding: width * 0.08 }]}>
          <View style={styles.rule} />
          <Text
            style={[styles.phTitle, { fontSize: Math.max(11, width * 0.12), lineHeight: Math.max(14, width * 0.15) }]}
            numberOfLines={5}
          >
            {title}
          </Text>
          {author ? (
            <Text style={[styles.phAuthor, { fontSize: Math.max(8, width * 0.075) }]} numberOfLines={2}>
              {author}
            </Text>
          ) : null}
          <View style={styles.rule} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: 4,
    overflow: "hidden",
    backgroundColor: "#E6E6E4",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  placeholder: {
    flex: 1,
    backgroundColor: "#0D0D0D",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  rule: { width: "40%", height: StyleSheet.hairlineWidth * 2, backgroundColor: "#FFFFFF", opacity: 0.6 },
  phTitle: { fontFamily: serif.bold, color: "#FFFFFF", textAlign: "center" },
  phAuthor: {
    fontFamily: fonts.medium,
    color: "#BDBDBD",
    textAlign: "center",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
});
