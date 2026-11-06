import { load, save } from "@/lib/storage";

// Books this device has opened ({ bookId: 0 }): what "For You" recommends from.
// 0 = read but not rated, as the recommendation API expects.
const KEY = "history:opened";

export const loadHistory = () => load<Record<string, number>>(KEY, {});

export async function markOpened(bookId: string) {
  const history = await loadHistory();
  if (!(bookId in history)) await save(KEY, { ...history, [bookId]: 0 });
}
