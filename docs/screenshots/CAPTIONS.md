# Screenshot captions

Captured on 29–30 Oct 2026 from the running system (translation API on port 5000, reader app on port 8081, MongoDB Atlas).

## Reader application (phone size, 390 × 844)

| File | Suggested caption |
|---|---|
| 01-library.png | Library screen listing all books stored in MongoDB |
| 02-reader-original.png | Reader showing Chapter I of *Alice's Adventures in Wonderland* in the original English |
| 03-translate-menu.png | Floating translate menu: language picker, selected language (Hindi) and Original |
| 04-reader-hindi.png | The same page translated to Hindi with one tap |
| 05-language-picker.png | Language selection sheet (17 target languages) |
| 06-reader-telugu.png | The same page translated to Telugu |
| 07-reader-dark-mode.png | Dark reading mode |
| 08-translate-menu-dark.png | Translate menu in dark mode, Telugu selected |
| 09-contents.png | Table of contents detected from the book's own Contents list |
| 10-reading-settings.png | Reading settings: font size and margins |
| 11-moby-dick-chapter-1.png | *Moby-Dick*, Chapter 1, opened from the contents list |
| 12-desktop-reader.png | Reader in a desktop browser |

## API responses

| File | Suggested caption |
|---|---|
| 13-api-all-books.png | `GET /all-books` — book list |
| 14-api-upload-txt.png | `GET /upload-txt` — duplicate check returns the already-uploaded book |
| 15-api-chapters-toc.png | `GET /books/:id/toc` — chapters with their first chunk |
| 16-api-page-translation-hindi.png | `GET /books/:id/page?lang=hi` — page translated on request (3.1 s) |
| 16b-api-page-translation-cached.png | The same request again, served from the MongoDB cache (3 ms) |
| 17-mongodb-processing-metrics.png | Stored TOC statistics and processing metrics for *Moby-Dick* |
| 18-api-translate-full-book.png | `GET /books/:id/translate?lang=hi` — full-book translation of *Alice* (287 s) |
| 19-api-translate-full-book-cached.png | The same request again, all 160 chunks from cache (78 ms) |

## Server and export

| File | Suggested caption |
|---|---|
| 20-server-startup.png | Translation service start-up with the list of API routes |
| 21-server-log-full-translation.png | Server log and translation summary for the full-book Hindi translation |
| 22-export-pdf-hindi.png | First pages of the exported Hindi PDF: cover, contents and Chapter I |

Long JSON values in 13–19 are shortened for display, as noted on each image.
