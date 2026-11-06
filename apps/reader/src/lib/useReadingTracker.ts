import { useEffect, useRef } from "react";

import { api, type Chapter, type Toc } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type ReaderPage = { from: number; chapter: Chapter };

// Sends reading progress to the user's profile while they read:
//   - the current chapter whenever it changes
//   - a chapter as "read" once its last page is reached
// Nothing is sent when signed out or when the book has no catalog id.
export function useReadingTracker(bookId: string | undefined, toc: Toc | null, pages: ReaderPage[], pageIdx: number) {
  const { user } = useAuth();
  const sent = useRef(new Set<string>());

  useEffect(() => {
    const page = pages[pageIdx];
    if (!user || !bookId || !toc || !page) return;
    const index = toc.chapters.indexOf(page.chapter);
    if (index < 0) return;
    const chapter = index + 1;
    const completed = pages[pageIdx + 1]?.chapter !== page.chapter;
    const key = `${chapter}:${completed}`;
    if (sent.current.has(key)) return;
    sent.current.add(key);

    api
      .progress({
        bookId,
        chapter,
        chapterTitle: page.chapter.chapterTitle || `Chapter ${chapter}`,
        totalChapters: toc.chapters.length,
        completed,
      })
      .catch(() => sent.current.delete(key)); // try again next time this page shows
  }, [user, bookId, toc, pages, pageIdx]);
}
