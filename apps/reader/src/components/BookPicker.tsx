import { useEffect, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { api, type BookCard } from "@/lib/api";
import { BookCover } from "@/components/BookCover";
import { fonts, noOutline, serif } from "@/lib/theme";

// Bottom sheet to attach a catalog book to a post
export function BookPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (b: BookCard) => void }) {
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState<{ q: string; books: BookCard[] } | null>(null);
  const books = answer?.q === q.trim() ? answer.books : [];

  useEffect(() => {
    const term = q.trim();
    if (!term) return;
    let alive = true;
    const t = setTimeout(() => {
      api
        .search(term)
        .then((r) => alive && setAnswer({ q: term, books: r.results }))
        .catch(() => {});
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.head}>
          <Text style={styles.title}>Add a book</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
            <Feather name="x" size={22} color="#000" />
          </Pressable>
        </View>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search a title or author"
          placeholderTextColor="#9A9A9A"
          style={styles.input}
          autoFocus
          autoCorrect={false}
        />
        <FlatList
          data={books}
          keyExtractor={(b) => b.id}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <Pressable
              onPress={() => {
                onPick(item);
                setQ("");
                onClose();
              }}
              style={styles.row}
            >
              <BookCover title={item.title} author={item.authors[0]} coverUrl={item.coverUrl} width={40} />
              <View style={{ flex: 1 }}>
                <Text style={styles.bookTitle} numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={styles.author}>{item.authors[0]}</Text>
              </View>
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    backgroundColor: "#FFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    height: "70%",
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
  },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  title: { fontFamily: serif.bold, fontSize: 22, color: "#000" },
  input: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: "#000",
    borderWidth: 1,
    borderColor: "#DADADA",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
    ...noOutline,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  bookTitle: { fontFamily: serif.bold, fontSize: 14, color: "#000" },
  author: { fontFamily: fonts.regular, fontSize: 12, color: "#6B6B6B" },
});
