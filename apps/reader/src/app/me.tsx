import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";

import { useAuth } from "@/lib/auth";
import { ProfileView } from "@/components/ProfileView";
import { FloatingNav } from "@/components/FloatingNav";
import { fonts, page, serif } from "@/lib/theme";

// "My Space": the signed-in user's own profile, or an invitation to sign in
export default function MySpace() {
  const { user, ready } = useAuth();

  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#000" />
      </View>
    );
  }
  if (user) return <ProfileView username={user.username} />;

  return (
    <View style={styles.center}>
      <View style={styles.icon}>
        <Feather name="user" size={28} color="#FFF" />
      </View>
      <Text style={styles.title}>My Space</Text>
      <Text style={styles.text}>Sign in to track every chapter you read, like books and share your reading.</Text>
      <Pressable onPress={() => router.push("/login")} style={styles.button}>
        <Text style={styles.buttonText}>Sign in or create account</Text>
      </Pressable>
      <FloatingNav />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 10, backgroundColor: page, overflow: "hidden" },
  icon: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
  title: { fontFamily: serif.bold, fontSize: 30, color: "#000", marginTop: 6 },
  text: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, color: "#6B6B6B", textAlign: "center", maxWidth: 300 },
  button: { marginTop: 12, backgroundColor: "#000", borderRadius: 999, paddingHorizontal: 22, paddingVertical: 12 },
  buttonText: { fontFamily: fonts.semibold, fontSize: 14, color: "#FFF" },
});
