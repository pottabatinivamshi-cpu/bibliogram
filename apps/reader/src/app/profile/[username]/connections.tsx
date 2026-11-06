import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, type Person } from "@/lib/api";
import { PersonRow } from "@/components/People";
import { fonts, page, serif } from "@/lib/theme";

type Tab = "followers" | "following";

// Followers / Following lists, like Instagram's
export default function Connections() {
  const params = useLocalSearchParams<{ username: string; tab?: Tab }>();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>(params.tab === "following" ? "following" : "followers");
  const [lists, setLists] = useState<Partial<Record<Tab, Person[]>>>({});
  const people = lists[tab];

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (tab === "followers" ? api.followers(params.username) : api.following(params.username))
        .then((list) => alive && setLists((l) => ({ ...l, [tab]: list })))
        .catch(() => alive && setLists((l) => ({ ...l, [tab]: [] })));
      return () => {
        alive = false;
      };
    }, [tab, params.username])
  );

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} hitSlop={10} accessibilityLabel="Back">
          <Feather name="chevron-left" size={26} color="#000" />
        </Pressable>
        <Text style={styles.title}>@{params.username}</Text>
        <View style={{ width: 26 }} />
      </View>
      <View style={styles.tabs}>
        {(["followers", "following"] as const).map((t) => (
          <Pressable key={t} onPress={() => setTab(t)} style={[styles.tab, tab === t && styles.tabOn]}>
            <Text style={[styles.tabText, tab === t && { color: "#000" }]}>{t === "followers" ? "Followers" : "Following"}</Text>
          </Pressable>
        ))}
      </View>
      <FlatList
        data={people ?? []}
        keyExtractor={(p) => p.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          people === undefined ? (
            <ActivityIndicator color="#000" style={{ marginTop: 30 }} />
          ) : (
            <Text style={styles.empty}>{tab === "followers" ? "No followers yet." : "Not following anyone yet."}</Text>
          )
        }
        renderItem={({ item }) => <PersonRow person={item} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: page },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 6 },
  title: { fontFamily: fonts.bold, fontSize: 16, color: "#000" },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#CFCFCF", maxWidth: 680, width: "100%", alignSelf: "center" },
  tab: { flex: 1, alignItems: "center", paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabOn: { borderBottomColor: "#000" },
  tabText: { fontFamily: fonts.semibold, fontSize: 13, color: "#9A9A9A" },
  list: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, maxWidth: 680, width: "100%", alignSelf: "center" },
  empty: { fontFamily: serif.italic, fontSize: 15, color: "#6B6B6B", textAlign: "center", marginTop: 30 },
});
