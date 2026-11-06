// const mongoose = require('mongoose');

// require("dotenv").config();
// const http = require("http");
// const url = require("url");
// const path = require("path");
// const fs = require("fs");

// const connectDB = require("./db");
// const Book = require("./models/Book");
// const translateText = require("./services/translateService");
// const { processPDF, uploadAllPDFs } = require("./services/pdfservice");

// connectDB();

// // ─────────────────────────────────────────────
// // Helper: Parse JSON request body
// // ─────────────────────────────────────────────
// function parseBody(req) {
//   return new Promise((resolve) => {
//     let body = "";
//     req.on("data", chunk => { body += chunk.toString(); });
//     req.on("end", () => {
//       try { resolve(JSON.parse(body)); }
//       catch { resolve({}); }
//     });
//   });
// }

// // ─────────────────────────────────────────────
// // Helper: Send JSON response
// // ─────────────────────────────────────────────
// function sendJSON(res, statusCode, data) {
//   res.writeHead(statusCode, { "Content-Type": "application/json" });
//   res.end(JSON.stringify(data, null, 2));
// }

// // ─────────────────────────────────────────────
// // PDF export helpers   (npm install pdfkit)
// // ─────────────────────────────────────────────
// const PDFDocument = require("pdfkit");

// const LANG_NAMES = {
//   en: "English", hi: "Hindi", mr: "Marathi", bn: "Bengali", ta: "Tamil",
//   te: "Telugu", gu: "Gujarati", kn: "Kannada", ml: "Malayalam", pa: "Punjabi",
//   ur: "Urdu", ar: "Arabic", fa: "Persian", fr: "French", es: "Spanish",
//   de: "German", it: "Italian", pt: "Portuguese",
// };

// // Font family per language — files go in ./fonts as
// //   <Family>-Regular.ttf  and (optional)  <Family>-Bold.ttf
// const LANG_FONT_FAMILY = {
//   hi: "NotoSansDevanagari", mr: "NotoSansDevanagari", ne: "NotoSansDevanagari",
//   bn: "NotoSansBengali", ta: "NotoSansTamil", te: "NotoSansTelugu",
//   gu: "NotoSansGujarati", kn: "NotoSansKannada", ml: "NotoSansMalayalam",
//   pa: "NotoSansGurmukhi", ur: "NotoNaskhArabic", ar: "NotoNaskhArabic",
//   fa: "NotoNaskhArabic",
// };

// const RTL_LANGS = new Set(["ur", "ar", "fa", "he"]);

// // Unicode blocks per script (used if glyph lookup isn't available)
// const SCRIPT_RANGES = {
//   NotoSansDevanagari: /[\u0900-\u097F\u1CD0-\u1CFF\uA8E0-\uA8FF]/,
//   NotoSansBengali: /[\u0980-\u09FF]/,
//   NotoSansTamil: /[\u0B80-\u0BFF]/,
//   NotoSansTelugu: /[\u0C00-\u0C7F]/,
//   NotoSansGujarati: /[\u0A80-\u0AFF]/,
//   NotoSansKannada: /[\u0C80-\u0CFF]/,
//   NotoSansMalayalam: /[\u0D00-\u0D7F]/,
//   NotoSansGurmukhi: /[\u0A00-\u0A7F]/,
//   NotoNaskhArabic: /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/,
// };

// function getExportFonts(lang) {
//   const dir = path.join(__dirname, "fonts");
//   const find = (family, weight) =>
//     [".ttf", ".otf"]
//       .map((ext) => path.join(dir, `${family}-${weight}${ext}`))
//       .find((p) => fs.existsSync(p));

//   const family = LANG_FONT_FAMILY[lang];

//   // Latin font: built-in Times, or Noto Serif if provided
//   // (built-in fonts can't draw letters like ā / ī / ș)
//   const serif = find("NotoSerif", "Regular");
//   const latin = serif
//     ? { body: serif, bold: find("NotoSerif", "Bold") || serif }
//     : { body: "Times-Roman", bold: "Times-Bold" };

//   if (!family) return { ...latin, latinBody: latin.body, latinBold: latin.bold, scriptRe: null };

//   const regular = find(family, "Regular");
//   if (!regular) return { missing: `${family}-Regular.ttf` };
//   return {
//     body: regular,
//     bold: find(family, "Bold") || regular,
//     latinBody: latin.body,
//     latinBold: latin.bold,
//     scriptRe: SCRIPT_RANGES[family],
//   };
// }

// // Split text into runs: characters the language font can draw
// // vs characters it can't (those go to the Latin font).
// // Full Google Noto fonts include Latin letters, digits and
// // punctuation, so a line normally stays in ONE font.
// function scriptRuns(text, canDraw) {
//   if (!canDraw) return [{ text, script: false }];
//   const runs = [];
//   for (const ch of text) {
//     const neutral = /\s/.test(ch);
//     const isScript = canDraw(ch);
//     const last = runs[runs.length - 1];
//     if (last && (neutral || last.script === isScript)) last.text += ch;
//     else runs.push({ text: ch, script: neutral ? true : isScript });
//   }
//   return runs;
// }

// // Which characters can the registered language font draw?
// function fontCoverage(doc, weight) {
//   const fonts = doc._bgFonts;
//   if (!fonts.scriptRe) return null; // Latin language: one font
//   doc.font(weight);
//   const f = doc._font && doc._font.font;
//   if (f && typeof f.hasGlyphForCodePoint === "function") {
//     return (ch) => f.hasGlyphForCodePoint(ch.codePointAt(0));
//   }
//   return (ch) => fonts.scriptRe.test(ch);
// }

// // Write text that may mix scripts, switching fonts per run
// function mixedText(doc, text, weight, x, y, options = {}) {
//   doc._bgCover = doc._bgCover || {};
//   if (!(weight in doc._bgCover)) doc._bgCover[weight] = fontCoverage(doc, weight);

//   const runs = scriptRuns(String(text || ""), doc._bgCover[weight]);
//   runs.forEach((run, i) => {
//     doc.font(run.script ? weight : `latin-${weight}`);
//     const last = i === runs.length - 1;
//     const opts = { ...options, continued: !last };
//     if (i === 0 && x !== undefined) doc.text(run.text, x, y, opts);
//     else doc.text(run.text, opts);
//   });
//   return doc;
// }

// function mixedWidth(doc, text, weight) {
//   doc._bgCover = doc._bgCover || {};
//   if (!(weight in doc._bgCover)) doc._bgCover[weight] = fontCoverage(doc, weight);
//   let w = 0;
//   for (const run of scriptRuns(String(text || ""), doc._bgCover[weight])) {
//     doc.font(run.script ? weight : `latin-${weight}`);
//     w += doc.widthOfString(run.text);
//   }
//   return w;
// }

// function headingKey(str) {
//   return String(str || "")
//     .toLowerCase()
//     .normalize("NFD")
//     .replace(/[\u0300-\u036f]/g, "")
//     .replace(/[^\p{L}\p{N}]+/gu, " ")
//     .trim();
// }

// function safeFileName(str) {
//   return String(str || "book").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "_").slice(0, 80);
// }

// // ─────────────────────────────────────────────
// // Group chunks → chapters → sections, using the
// // translated text when it exists.
// // Each section's heading line ("One", "Production Log
// // – Entry 1") is pulled out of the body and its
// // TRANSLATED version becomes the printed heading —
// // only when the translation kept the same line breaks,
// // so a wrong line is never removed.
// // ─────────────────────────────────────────────
// function buildExportStructure(book, lang) {
//   const chunks = [...book.chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
//   let translatedCount = 0;

//   const chapters = [];
//   let chapter = null;
//   let section = null;

//   for (const c of chunks) {
//     const tr = lang ? c.translations.find((t) => t.language === lang)?.text : null;
//     if (tr) translatedCount++;

//     const chKey = c.chapterNumber ?? "none";
//     if (!chapter || chapter.key !== chKey) {
//       chapter = {
//         key: chKey,
//         number: c.chapterNumber ?? null,
//         title: c.chapterTitle || null,
//         displayTitle: c.chapterTitle || null,
//         part: c.partTitle || null,
//         sections: [],
//       };
//       chapters.push(chapter);
//       section = null;
//     }

//     const sKey = c.sectionTitle || null;
//     if (!section || section.key !== sKey) {
//       section = { key: sKey, title: sKey, displayTitle: sKey, pieces: [], first: { original: c.originalText || "", translated: tr } };
//       chapter.sections.push(section);
//     }
//     section.pieces.push(tr || c.originalText || "");
//   }

//   // Pull heading lines out of each section's first chunk
//   for (const ch of chapters) {
//     ch.sections.forEach((sec, sIdx) => {
//       const origLines = sec.first.original.split("\n");
//       const shownLines = (sec.pieces[0] || "").split("\n");
//       const aligned = !sec.first.translated || shownLines.length === origLines.length;

//       const candidates = [];
//       if (sIdx === 0 && ch.title) candidates.push("chapter");
//       if (sec.title) candidates.push("section");

//       let strip = 0;
//       for (const kind of candidates) {
//         const line = origLines[strip];
//         const target = kind === "chapter" ? ch.title : sec.title;
//         if (line === undefined || headingKey(line) !== headingKey(target)) continue;
//         if (aligned && shownLines[strip] && shownLines[strip].trim()) {
//           if (kind === "chapter") ch.displayTitle = shownLines[strip].trim();
//           else sec.displayTitle = shownLines[strip].trim();
//         }
//         strip++;
//       }

//       if (strip > 0 && aligned) {
//         sec.pieces[0] = shownLines.slice(strip).join("\n");
//       }
//     });

//     // Unstructured books: no chapter heading
//     if (ch.number === null && /^unstructured content$/i.test(ch.title || "")) {
//       ch.title = null;
//       ch.displayTitle = null;
//     }
//   }

//   // Join chunk pieces → paragraphs
//   for (const ch of chapters) {
//     for (const sec of ch.sections) {
//       sec.paragraphs = sec.pieces
//         .join(" ")
//         .split(/\n+/)
//         .map((p) => p.replace(/\s+/g, " ").trim())
//         .filter(Boolean);
//     }
//   }

//   return { chapters, translatedCount, totalChunks: chunks.length };
// }

// // ─────────────────────────────────────────────
// // Render the book as a formatted PDF
// //   • Title page
// //   • Contents with clickable entries + page numbers
// //   • Part divider pages
// //   • Chapter opening pages, section subheadings
// //   • PDF bookmarks, running header, page numbers
// // ─────────────────────────────────────────────
// function renderBookPDF(book, structure, lang, fonts) {
//   const ACCENT = "#2B4C7E";
//   const MUTED = "#6B7280";
//   const TEXT = "#1F2937";
//   const rtl = RTL_LANGS.has(lang);

//   const doc = new PDFDocument({
//     size: "A5",
//     margins: { top: 62, bottom: 62, left: 54, right: 54 },
//     bufferPages: true,
//     autoFirstPage: false,
//     info: {
//       Title: book.title,
//       Author: book.author,
//       Subject: lang ? `${LANG_NAMES[lang] || lang} translation` : "Original text",
//       Creator: "Bibliogram",
//     },
//   });

//   doc.registerFont("body", fonts.body);
//   doc.registerFont("bold", fonts.bold);
//   doc.registerFont("latin-body", fonts.latinBody);
//   doc.registerFont("latin-bold", fonts.latinBold);
//   doc._bgFonts = fonts;

//   const W = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
//   const L = () => doc.page.margins.left;
//   const align = rtl ? "right" : "justify";

//   const { chapters } = structure;
//   const hasChapters = chapters.some((c) => c.title);
//   const noHeaderPages = new Set();
//   const noNumberPages = new Set();
//   const pageNow = () => doc.bufferedPageRange().count - 1;

//   // ── Title page ───────────────────────────
//   doc.addPage();
//   noHeaderPages.add(pageNow());
//   noNumberPages.add(pageNow());
//   doc.rect(0, 0, doc.page.width, 8).fill(ACCENT);
//   doc.moveDown(9);
//   doc.fontSize(24).fillColor(TEXT);
//   mixedText(doc, book.title, "bold", undefined, undefined, { align: "center" });
//   doc.moveDown(0.8);
//   doc.fontSize(13).fillColor(MUTED);
//   mixedText(doc, book.author && book.author !== "Unknown" ? book.author : " ", "body", undefined, undefined, { align: "center" });
//   doc.moveDown(2.5);
//   const midX = doc.page.width / 2;
//   doc.moveTo(midX - 40, doc.y).lineTo(midX + 40, doc.y).lineWidth(1).strokeColor(ACCENT).stroke();
//   doc.moveDown(1.5);
//   doc.font("latin-body").fontSize(11).fillColor(ACCENT)
//     .text(lang ? `${LANG_NAMES[lang] || lang} translation` : "Original text", { align: "center" });

//   // ── Contents: reserve pages now, fill in at the end ──
//   const ROW = 19;
//   const usable = doc.page.height - 62 - 62;
//   const firstCap = Math.floor((usable - 60) / ROW);
//   const restCap = Math.floor(usable / ROW);

//   const tocRows = [];
//   if (hasChapters) {
//     let lastPart = null;
//     for (const ch of chapters) {
//       if (ch.part && ch.part !== lastPart) tocRows.push({ kind: "part", ch });
//       lastPart = ch.part;
//       if (ch.title) tocRows.push({ kind: "chapter", ch });
//     }
//   }
//   let tocPageCount = 0;
//   if (tocRows.length) {
//     tocPageCount = tocRows.length <= firstCap ? 1 : 1 + Math.ceil((tocRows.length - firstCap) / restCap);
//   }
//   const tocFirstPage = pageNow() + 1;
//   for (let i = 0; i < tocPageCount; i++) {
//     doc.addPage();
//     noHeaderPages.add(pageNow());
//   }

//   // ── Body ─────────────────────────────────
//   let partCount = 0;
//   let lastPart = null;
//   let partOutline = null;

//   for (const ch of chapters) {
//     // Part divider page
//     if (ch.part && ch.part !== lastPart) {
//       doc.addPage();
//       noHeaderPages.add(pageNow());
//       noNumberPages.add(pageNow());
//       partCount++;
//       doc.addNamedDestination(`part-${partCount}`);
//       partOutline = doc.outline.addItem(ch.part);
//       doc.y = doc.page.height / 2 - 40;
//       doc.fontSize(22).fillColor(ACCENT);
//       mixedText(doc, ch.part.toUpperCase(), "bold", undefined, undefined, { align: "center", characterSpacing: 2 });
//       doc.moveDown(0.6);
//       doc.moveTo(midX - 30, doc.y).lineTo(midX + 30, doc.y).lineWidth(1).strokeColor(ACCENT).stroke();
//     }
//     if (!ch.part) partOutline = null;
//     lastPart = ch.part;

//     // Chapter opening
//     doc.addPage();
//     noHeaderPages.add(pageNow());
//     ch.page = pageNow();
//     ch.dest = `chapter-${ch.number ?? "x"}-${ch.page}`;
//     doc.addNamedDestination(ch.dest);

//     let chapterOutline = null;
//     if (ch.title) {
//       chapterOutline = (partOutline || doc.outline).addItem(ch.displayTitle);
//       doc.rect(L(), doc.page.margins.top, 28, 3).fill(ACCENT);
//       doc.y = doc.page.margins.top + 30;
//       if (ch.number != null) {
//         doc.font("latin-bold").fontSize(10).fillColor(ACCENT).text(String(ch.number), { characterSpacing: 1.5, align: rtl ? "right" : "left" });
//         doc.moveDown(0.4);
//       }
//       doc.fontSize(19).fillColor(TEXT);
//       mixedText(doc, ch.displayTitle, "bold", undefined, undefined, { align: rtl ? "right" : "left" });
//       if (headingKey(ch.displayTitle) !== headingKey(ch.title)) {
//         doc.moveDown(0.2);
//         doc.fontSize(9.5).fillColor(MUTED);
//         mixedText(doc, ch.title, "body", undefined, undefined, { align: rtl ? "right" : "left" });
//       }
//       doc.moveDown(0.8);
//       doc.moveTo(L(), doc.y).lineTo(L() + W(), doc.y).lineWidth(0.5).strokeColor("#D1D5DB").stroke();
//       doc.moveDown(1.4);
//     }

//     // Sections
//     for (const sec of ch.sections) {
//       if (sec.title) {
//         if (doc.y > doc.page.height - doc.page.margins.bottom - 90) doc.addPage();
//         else doc.moveDown(1);
//         (chapterOutline || partOutline || doc.outline).addItem(sec.displayTitle);
//         doc.fontSize(12).fillColor(ACCENT);
//         mixedText(doc, sec.displayTitle, "bold", undefined, undefined, { align: rtl ? "right" : "left" });
//         doc.moveDown(0.6);
//       }

//       doc.fontSize(10.5).fillColor(TEXT);
//       for (const para of sec.paragraphs) {
//         mixedText(doc, para, "body", undefined, undefined, {
//           align,
//           indent: rtl ? 0 : 14,
//           lineGap: 3,
//           paragraphGap: 5,
//         });
//       }
//     }
//   }

//   // ── Fill in Contents ─────────────────────
//   if (tocPageCount) {
//     let row = 0;
//     for (let p = 0; p < tocPageCount; p++) {
//       doc.switchToPage(tocFirstPage + p);
//       let y = doc.page.margins.top;
//       if (p === 0) {
//         doc.font("latin-bold").fontSize(18).fillColor(TEXT).text("Contents", L(), y, { width: W() });
//         y += 60;
//       }
//       const cap = p === 0 ? firstCap : restCap;
//       for (let i = 0; i < cap && row < tocRows.length; i++, row++) {
//         const r = tocRows[row];
//         if (r.kind === "part") {
//           doc.fontSize(10).fillColor(ACCENT);
//           mixedText(doc, r.ch.part.toUpperCase(), "bold", L(), y + 4, { width: W(), characterSpacing: 1, lineBreak: false });
//         } else {
//           const pageLabel = String(r.ch.page + 1);
//           doc.font("latin-body").fontSize(10.5);
//           const numW = doc.widthOfString(pageLabel);
//           const maxTitleW = W() - numW - 24;
//           let title = r.ch.displayTitle;
//           while (mixedWidth(doc, title + "...", "body") > maxTitleW && title.length > 4) title = title.slice(0, -2);
//           if (title !== r.ch.displayTitle) title = title.trimEnd() + "...";
//           doc.fillColor(TEXT);
//           mixedText(doc, title, "body", L() + 8, y, { width: maxTitleW, lineBreak: false, goTo: r.ch.dest });
//           doc.font("latin-body").fillColor(MUTED).text(pageLabel, L(), y, { width: W(), align: "right", lineBreak: false, goTo: r.ch.dest });
//         }
//         y += ROW;
//       }
//     }
//   }

//   // ── Running header + page numbers ────────
//   const range = doc.bufferedPageRange();
//   for (let i = range.start; i < range.start + range.count; i++) {
//     doc.switchToPage(i);
//     const bottom = doc.page.margins.bottom;
//     doc.page.margins.bottom = 0; // writing in the margin must not add pages

//     if (!noHeaderPages.has(i)) {
//       doc.fontSize(8).fillColor(MUTED);
//       mixedText(doc, book.title, "body", L(), 30, { width: W(), align: "center", lineBreak: false });
//     }
//     if (!noNumberPages.has(i)) {
//       doc.font("latin-body").fontSize(9).fillColor(MUTED)
//         .text(String(i + 1), L(), doc.page.height - 38, { width: W(), align: "center", lineBreak: false });
//     }

//     doc.page.margins.bottom = bottom;
//   }

//   doc.end();
//   return doc;
// }

// // ─────────────────────────────────────────────
// // SERVER
// // ─────────────────────────────────────────────
// const server = http.createServer(async (req, res) => {
//   const parsedUrl = url.parse(req.url, true);
//   const routePath = parsedUrl.pathname;
//   const method = req.method;
//   const query = parsedUrl.query;

//   console.log(`\n──────────────────────────────────`);
//   console.log(`📡 ${method} ${routePath}`);
//   console.log(`──────────────────────────────────`);

//   // ➤ POST /books — Create a book manually
//   if (method === "POST" && routePath === "/books") {
//     console.log("📘 Creating book manually...");

//     try {
//       const body = await parseBody(req);

//       // FIX: import chunkText from its own module, not pdfservice
//       const { removeRepeatingHeaders, cleanExtractedText } = require("./services/pdfservice");
//       const chunkText = require("./utils/chunkText");

//       const title = body.title || "Untitled";
//       const author = body.author || "Unknown";
//       const rawContent = body.content || "";

//       // Run through the same cleaning pipeline as PDFs
//       console.log("🧹 Cleaning content...");
//       let cleaned = removeRepeatingHeaders(rawContent, title, author);
//       cleaned = cleanExtractedText(cleaned);

//       // Split into chunks
//       console.log("✂️  Splitting into chunks...");
//       const chunks = chunkText(cleaned);
//       console.log(`   ${chunks.length} chunks created`);

//       const book = await Book.create({
//         title,
//         author,
//         originalLanguage: body.language || "en",
//         chunks,
//         translations: [],
//       });

//       console.log(`✅ Book created — ID: ${book._id}`);
//       sendJSON(res, 201, {
//         message: "Book created",
//         bookId: book._id,
//         title: book.title,
//         author: book.author,
//         totalChunks: book.chunks.length,
//       });

//     } catch (err) {
//       console.error("❌ Error creating book:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ─────────────────────────────────────────────
//   // ➤ GET /all-books — Fetch all books
//   // ─────────────────────────────────────────────
//   else if (method === "GET" && routePath === "/all-books") {
//     console.log("📚 Fetching all books...");

//     try {
//       const books = await Book.find({}, {
//         title: 1,
//         author: 1,
//         originalLanguage: 1,
//         totalPages: 1,
//         uploadedAt: 1,
//         bookContext: 1,
//       });

//       console.log(`✅ Found ${books.length} book(s)`);
//       sendJSON(res, 200, { count: books.length, books });

//     } catch (err) {
//       console.error("❌ Error fetching books:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ─────────────────────────────────────────────
//   // GET /books/series?title=Tuzuk — get all volumes of a series
//   // ─────────────────────────────────────────────
//   else if (method === "GET" && routePath === "/books/series") {
//     const seriesTitle = query.title;

//     if (!seriesTitle) {
//       return sendJSON(res, 400, { error: "Missing ?title= query parameter" });
//     }

//     const books = await Book.find(
//       { title: { $regex: seriesTitle, $options: 'i' } },
//       {
//         title: 1, author: 1, volume: 1, volumeTitle: 1,
//         totalVolumes: 1, totalPages: 1, uploadedAt: 1
//       }
//     ).sort({ volume: 1 });

//     sendJSON(res, 200, {
//       series: seriesTitle,
//       totalVolumes: books.length,
//       books,
//     });
//   }

//   // ─────────────────────────────────────────────
//   // ➤ GET /books/:id/translate?lang=hi — Translate a book
//   // ─────────────────────────────────────────────
//   else if (method === "GET" && routePath.includes("/translate") && !routePath.includes("/translated") && !routePath.includes("/translate-all")) {
//     const id = routePath.split("/")[2];
//     const lang = query.lang;

//     console.log(`\n🌐 Translation requested — Book ID: ${id} | Lang: ${lang}`);

//     if (!lang) {
//       return sendJSON(res, 400, { error: "Missing ?lang= query parameter" });
//     }

//     if (!mongoose.Types.ObjectId.isValid(id)) {
//       return sendJSON(res, 400, { error: "Invalid book ID format" });
//     }

//     try {
//       const book = await Book.findById(id);

//       if (!book) {
//         console.warn("⚠️  Book not found");
//         return sendJSON(res, 404, { error: "Book not found" });
//       }

//       console.log(`📖 Book: "${book.title}" by ${book.author}`);
//       console.log(`   Total chunks: ${book.chunks.length}`);

//       // ── Cache check (book-level) ──────────────
//       const cachedTranslation = book.translations?.find(t => t.language === lang);
//       if (cachedTranslation) {
//         console.log(`⚡ Cache hit — serving "${lang}" translation from DB`);
//         return sendJSON(res, 200, {
//           source: "cache",
//           language: lang,
//           title: book.title,
//           author: book.author,
//           text: cachedTranslation.translatedText,
//         });
//       }

//       // ── Chunk-based translation ───────────────
//       if (book.chunks && book.chunks.length > 0) {
//         console.log(`🔄 Translation started — ${book.chunks.length} chunks to process`);

//         let translatedChunks = 0;
//         let skippedChunks = 0;
//         const failedChunks = [];

//         for (let chunk of book.chunks) {
//           const chunkCached = chunk.translations?.find(t => t.language === lang);

//           if (chunkCached) {
//             skippedChunks++;
//             continue;
//           }

//           try {
//             const translatedText = await translateText(
//               chunk.originalText,
//               lang,
//               book.bookContext || null
//             );

//             chunk.translations.push({ language: lang, text: translatedText });
//             translatedChunks++;

//             console.log(`   ✔ Chunk ${chunk.chunkIndex + 1}/${book.chunks.length} translated`);

//           } catch (chunkErr) {
//             failedChunks.push({
//               chunkIndex: chunk.chunkIndex,
//               reason: chunkErr.message,
//             });
//             console.error(`   ❌ Chunk ${chunk.chunkIndex + 1} failed — ${chunkErr.message}`);
//           }
//         }

//         await book.save();

//         console.log(`\n💾 Translation saved to DB`);
//         console.log(`   ✔ Translated : ${translatedChunks}`);
//         console.log(`   ⚡ From cache : ${skippedChunks}`);
//         console.log(`   ❌ Failed     : ${failedChunks.length}`);

//         const fullText = book.chunks
//           .map(c => c.translations.find(t => t.language === lang)?.text || c.originalText)
//           .join(" ");

//         console.log(`✅ Translation complete — "${lang}"`);

//         return sendJSON(res, 200, {
//           source: "chunks",
//           language: lang,
//           title: book.title,
//           author: book.author,
//           chunksTranslated: translatedChunks,
//           chunksFromCache: skippedChunks,
//           chunksFailed: failedChunks.length,
//           ...(failedChunks.length > 0 && {
//             failedChunks,
//             retryTip: `Call GET /books/${id}/translate?lang=${lang} again to retry failed chunks`,
//           }),
//           text: fullText,
//         });
//       }

//       // ── Fallback: full content translation ────
//       if (book.content) {
//         console.log(`🔄 Translation started — full content (no chunks)`);

//         try {
//           const translatedText = await translateText(
//             book.content,
//             lang,
//             book.bookContext || null
//           );

//           book.translations.push({ language: lang, translatedText });
//           await book.save();

//           console.log(`💾 Translation saved to DB`);
//           console.log(`✅ Translation complete — "${lang}"`);

//           return sendJSON(res, 200, {
//             source: "api",
//             language: lang,
//             title: book.title,
//             author: book.author,
//             text: translatedText,
//           });

//         } catch (contentErr) {
//           console.error(`❌ Full content translation failed — ${contentErr.message}`);
//           return sendJSON(res, 500, {
//             error: "Translation failed",
//             reason: contentErr.message,
//           });
//         }
//       }

//       console.warn("⚠️  Book has no content or chunks to translate");
//       sendJSON(res, 400, { error: "Book has no content to translate" });

//     } catch (err) {
//       console.error("❌ Translation error:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ─────────────────────────────────────────────
//   // ➤ GET /books/:id/translated?lang=hi — Fetch cached translation only
//   // ─────────────────────────────────────────────
//   else if (method === "GET" && routePath.includes("/translated")) {
//     const id = routePath.split("/")[2];
//     const lang = query.lang;

//     console.log(`\n📖 Fetching stored translation — Book ID: ${id} | Lang: ${lang}`);

//     if (!lang) {
//       return sendJSON(res, 400, { error: "Missing ?lang= query parameter" });
//     }

//     if (!mongoose.Types.ObjectId.isValid(id)) {
//       return sendJSON(res, 400, { error: "Invalid book ID format" });
//     }

//     try {
//       const book = await Book.findById(id);

//       if (!book) {
//         console.warn("⚠️  Book not found");
//         return sendJSON(res, 404, { error: "Book not found" });
//       }

//       console.log(`📖 Book: "${book.title}" by ${book.author}`);

//       const stitched = book.translations?.find(t => t.language === lang);
//       if (stitched) {
//         console.log(`⚡ Serving stitched "${lang}" translation from DB`);
//         return sendJSON(res, 200, {
//           source: "database",
//           language: lang,
//           title: book.title,
//           author: book.author,
//           text: stitched.translatedText,
//         });
//       }

//       if (book.chunks && book.chunks.length > 0) {
//         const firstChunk = book.chunks[0];
//         const hasLang = firstChunk.translations?.find(t => t.language === lang);

//         if (hasLang) {
//           console.log(`⚡ Assembling "${lang}" translation from chunks`);

//           const fullText = book.chunks
//             .sort((a, b) => a.chunkIndex - b.chunkIndex)
//             .map(c => c.translations.find(t => t.language === lang)?.text || c.originalText)
//             .join(" ");

//           console.log(`✅ Served from DB — zero API calls`);
//           return sendJSON(res, 200, {
//             source: "database",
//             language: lang,
//             title: book.title,
//             author: book.author,
//             totalChunks: book.chunks.length,
//             text: fullText,
//           });
//         }
//       }

//       console.warn(`⚠️  No "${lang}" translation found in DB`);
//       return sendJSON(res, 404, {
//         error: `No "${lang}" translation found in DB`,
//         fix: `Call GET /books/${id}/translate?lang=${lang} first to generate it`,
//       });

//     } catch (err) {
//       console.error("❌ Error fetching translation:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ─────────────────────────────────────────────
//   // ➤ POST /books/:id/translate-all — Translate to multiple languages at once
//   // ─────────────────────────────────────────────
//   else if (method === "POST" && routePath.includes("/translate-all")) {
//     const id = routePath.split("/")[2];
//     const body = await parseBody(req);
//     const languages = body.languages;

//     console.log(`\n🌍 Multi-language translation — Book ID: ${id}`);

//     if (!languages || languages.length === 0) {
//       return sendJSON(res, 400, { error: "Provide languages array in body e.g. { languages: ['hi', 'fr', 'ar'] }" });
//     }

//     if (!mongoose.Types.ObjectId.isValid(id)) {
//       return sendJSON(res, 400, { error: "Invalid book ID format" });
//     }

//     try {
//       const book = await Book.findById(id);

//       if (!book) {
//         console.warn("⚠️  Book not found");
//         return sendJSON(res, 404, { error: "Book not found" });
//       }

//       if (!book.chunks || book.chunks.length === 0) {
//         return sendJSON(res, 400, { error: "Book has no chunks to translate" });
//       }

//       console.log(`📖 Book: "${book.title}" by ${book.author}`);
//       console.log(`   Total chunks  : ${book.chunks.length}`);
//       console.log(`   Languages     : ${languages.join(", ")}`);

//       const results = [];

//       for (const lang of languages) {
//         console.log(`\n──── Starting: "${lang}" ────`);

//         let newChunks = 0;
//         let cachedChunks = 0;
//         const failedChunks = [];

//         for (let chunk of book.chunks) {
//           const alreadyCached = chunk.translations?.find(t => t.language === lang);

//           if (alreadyCached) {
//             cachedChunks++;
//             continue;
//           }

//           try {
//             const translated = await translateText(
//               chunk.originalText,
//               lang,
//               book.bookContext || null
//             );

//             chunk.translations.push({ language: lang, text: translated });
//             newChunks++;

//             console.log(`   ✔ [${lang}] Chunk ${chunk.chunkIndex + 1}/${book.chunks.length}`);

//           } catch (chunkErr) {
//             failedChunks.push({
//               chunkIndex: chunk.chunkIndex,
//               reason: chunkErr.message,
//             });
//             console.error(`   ❌ [${lang}] Chunk ${chunk.chunkIndex + 1} failed — ${chunkErr.message}`);
//           }
//         }

//         await book.save();

//         console.log(`💾 "${lang}" saved — ${newChunks} new, ${cachedChunks} cached, ${failedChunks.length} failed`);

//         results.push({
//           language: lang,
//           chunksTranslated: newChunks,
//           chunksFromCache: cachedChunks,
//           chunksFailed: failedChunks.length,
//           status: failedChunks.length === 0 ? "complete" : "partial",
//           ...(failedChunks.length > 0 && { failedChunks }),
//         });
//       }

//       const allComplete = results.every(r => r.status === "complete");

//       console.log(`\n✅ All languages processed — ${allComplete ? "fully complete" : "some partial"}`);

//       sendJSON(res, 200, {
//         message: allComplete ? "All translations complete" : "Some translations partial — retry to complete",
//         title: book.title,
//         author: book.author,
//         totalLanguages: languages.length,
//         results,
//       });

//     } catch (err) {
//       console.error("❌ Multi-translate error:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ─────────────────────────────────────────────
//   // ➤ GET /upload-pdf?file=FileName.pdf — Upload single PDF by name
//   // ─────────────────────────────────────────────
//   else if (method === "GET" && routePath === "/upload-pdf") {
//     try {
//       const fileName = query.file;

//       if (!fileName) {
//         return sendJSON(res, 400, {
//           error: "Missing ?file= query parameter",
//           example: "/upload-pdf?file=_OceanofPDF.com_The_Silent_Patient_-_Alex_MichaElides.pdf"
//         });
//       }

//       const filePath = path.join(__dirname, "bookPDFS", fileName);

//       if (!fs.existsSync(filePath)) {
//         return sendJSON(res, 404, {
//           error: `File not found: ${fileName}`,
//           tip: "Check exact filename in your bookPDFS folder",
//           files: fs.readdirSync(path.join(__dirname, "bookPDFS"))
//             .filter(f => f.endsWith(".pdf"))
//         });
//       }

//       console.log(`📄 PDF extraction started — ${fileName}`);
//       const book = await processPDF(filePath, { ocr: query.ocr === "true" });

//       console.log(`✅ PDF processed and saved — ID: ${book._id}`);
//       sendJSON(res, 200, {
//         message: "PDF uploaded and processed",
//         bookId: book._id,
//         title: book.title,
//         author: book.author,
//         totalPages: book.totalPages,
//         totalChunks: book.chunks.length,
//       });

//     } catch (err) {
//       console.error("❌ PDF upload error:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ─────────────────────────────────────────────
//   // ➤ GET /upload-all-pdfs — Upload all PDFs in folder
//   // ─────────────────────────────────────────────
//   else if (method === "GET" && routePath === "/upload-all-pdfs") {
//     const folderPath = path.join(__dirname, "bookPDFS");

//     console.log(`📁 PDF extraction started — folder: ${folderPath}`);

//     try {
//       // const results = await uploadAllPDFs(PDF_FOLDER, { ocr: query.ocr === "true" });
//       const results = await uploadAllPDFs(folderPath, { ocr: query.ocr === "true" });
//       const succeeded = results.filter(r => !r.error);
//       const failed = results.filter(r => r.error);

//       console.log(`\n📊 Batch complete — ${succeeded.length} succeeded, ${failed.length} failed`);

//       sendJSON(res, 200, {
//         message: "Batch upload complete",
//         total: results.length,
//         succeeded: succeeded.length,
//         failed: failed.length,
//         results,
//       });

//     } catch (err) {
//       console.error("❌ Batch upload error:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ─────────────────────────────────────────────
//   // ➤ DELETE /books/:id — Delete a book
//   // ─────────────────────────────────────────────
//   else if (method === "DELETE" && routePath.startsWith("/books/")) {
//     const id = routePath.split("/")[2];
//     console.log(`🗑️  Deleting book ID: ${id}`);

//     try {
//       const book = await Book.findByIdAndDelete(id);

//       if (!book) {
//         console.warn("⚠️  Book not found");
//         return sendJSON(res, 404, { error: "Book not found" });
//       }

//       console.log(`✅ Deleted: "${book.title}"`);
//       sendJSON(res, 200, { message: `Deleted "${book.title}" successfully` });

//     } catch (err) {
//       console.error("❌ Delete error:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ➤ GET /books/:id/stitch?lang=hi — Assemble chunks into book-level translation
//   else if (method === "GET" && routePath.includes("/stitch")) {
//     const id = routePath.split("/")[2];
//     const lang = query.lang;

//     console.log(`🧵 Stitching chunks — Book ID: ${id} | Lang: ${lang}`);

//     try {
//       const book = await Book.findById(id);
//       if (!book) return sendJSON(res, 404, { error: "Book not found" });

//       const alreadyStitched = book.translations?.find(t => t.language === lang);
//       if (alreadyStitched) {
//         console.log(`⚡ Already stitched — nothing to do`);
//         return sendJSON(res, 200, { message: "Already stitched", language: lang });
//       }

//       console.log(`   Assembling ${book.chunks.length} chunks...`);
//       const fullText = book.chunks
//         .sort((a, b) => a.chunkIndex - b.chunkIndex)
//         .map(c => c.translations.find(t => t.language === lang)?.text || c.originalText)
//         .join(' ');

//       book.translations.push({ language: lang, translatedText: fullText });
//       await book.save();

//       console.log(`✅ Stitched and saved — ${fullText.length} characters`);
//       sendJSON(res, 200, {
//         message: "Stitched and saved to DB",
//         language: lang,
//         characters: fullText.length,
//       });

//     } catch (err) {
//       console.error("❌ Stitch error:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ➤ GET /books/:id/export-pdf?lang=hi — Export as formatted PDF
//   //   (leave out ?lang to export the original text)
//   else if (method === "GET" && routePath.includes("/export-pdf")) {
//     const id = routePath.split("/")[2];
//     const lang = query.lang || null;

//     console.log(`📕 PDF export requested — Book ID: ${id} | Lang: ${lang || "original"}`);

//     try {
//       const book = await Book.findById(id);
//       if (!book) return sendJSON(res, 404, { error: "Book not found" });
//       if (!book.chunks || book.chunks.length === 0) {
//         return sendJSON(res, 400, { error: "Book has no chunks" });
//       }

//       const structure = buildExportStructure(book, lang);

//       if (lang && structure.translatedCount === 0) {
//         return sendJSON(res, 404, {
//           error: `No "${lang}" translation in DB yet`,
//           tip: `Run GET /books/${id}/translate?lang=${lang} first`,
//         });
//       }

//       const missing = structure.totalChunks - structure.translatedCount;
//       if (lang && missing > 0) {
//         console.log(`⚠️  ${missing}/${structure.totalChunks} chunks not translated — original text used for those`);
//       }

//       const fonts = getExportFonts(lang);
//       if (fonts.missing) {
//         return sendJSON(res, 400, {
//           error: `Font missing for "${lang}"`,
//           tip: `Download ${fonts.missing} from Google Fonts (Noto) and put it in the /fonts folder`,
//         });
//       }
//       if (RTL_LANGS.has(lang)) {
//         console.log(`⚠️  "${lang}" is right-to-left — pdfkit can't reorder RTL text, word order may be wrong`);
//       }

//       const fileName = `${safeFileName(book.title)}_${lang || "original"}.pdf`;
//       const exportDir = path.join(__dirname, "exports");
//       if (!fs.existsSync(exportDir)) fs.mkdirSync(exportDir);
//       const exportPath = path.join(exportDir, fileName);

//       const doc = renderBookPDF(book, structure, lang, fonts);

//       res.writeHead(200, {
//         "Content-Type": "application/pdf",
//         "Content-Disposition": `attachment; filename="${fileName.replace(/[^\x20-\x7E]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
//         "X-Untranslated-Chunks": String(lang ? missing : 0),
//       });

//       doc.pipe(fs.createWriteStream(exportPath));   // saved copy in /exports
//       doc.pipe(res);                                 // download

//       doc.on("end", () => {
//         console.log(`✅ PDF exported — ${structure.chapters.length} chapters → ${exportPath}`);
//       });

//     } catch (err) {
//       console.error("❌ PDF export error:", err.message);
//       if (!res.headersSent) sendJSON(res, 500, { error: err.message });
//       else res.end();
//     }
//   }

//   // ➤ GET /books/:id/export?lang=hi — Export full translation as .txt file
//   else if (method === "GET" && routePath.includes("/export")) {
//     const id = routePath.split("/")[2];
//     const lang = query.lang;

//     console.log(`📤 Export requested — Book ID: ${id} | Lang: ${lang}`);

//     try {
//       const book = await Book.findById(id);
//       if (!book) return sendJSON(res, 404, { error: "Book not found" });

//       const fullText = book.chunks
//         .sort((a, b) => a.chunkIndex - b.chunkIndex)
//         .map(c => c.translations.find(t => t.language === lang)?.text || c.originalText)
//         .join(' ');

//       if (!fullText.trim()) {
//         return sendJSON(res, 404, { error: `No "${lang}" translation in DB yet` });
//       }

//       const fileName = `${book.title}_${lang}.txt`;
//       const exportPath = path.join(__dirname, 'exports', fileName);

//       if (!fs.existsSync(path.join(__dirname, 'exports'))) {
//         fs.mkdirSync(path.join(__dirname, 'exports'));
//       }

//       fs.writeFileSync(exportPath, fullText, 'utf8');

//       console.log(`✅ Exported to: ${exportPath}`);
//       sendJSON(res, 200, {
//         message: "Export complete",
//         fileName,
//         characters: fullText.length,
//         exportPath,
//       });

//     } catch (err) {
//       console.error("❌ Export error:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ➤ GET /books/:id/inspect-chunks?from=0&to=20
//   else if (method === "GET" && routePath.includes("/inspect-chunks")) {
//     const id = routePath.split("/")[2];
//     const from = parseInt(query.from) || 0;
//     const to = parseInt(query.to) || 10;

//     const book = await Book.findById(id);
//     if (!book) return sendJSON(res, 404, { error: "Book not found" });

//     // FIX: include chapterNumber and chapterTitle in each chunk preview
//     const preview = book.chunks
//       .slice(from, to)
//       .map(c => ({
//         chunkIndex: c.chunkIndex,
//         chapterNumber: c.chapterNumber ?? null,
//         chapterTitle: c.chapterTitle ?? null,
//         partTitle: c.partTitle ?? null,
//         sectionTitle: c.sectionTitle ?? null,
//         preview: c.originalText.slice(0, 150),
//       }));

//     sendJSON(res, 200, preview);
//   }

//   // ➤ POST /books/:id/trim-chunks — Remove front matter chunks
//   else if (method === "POST" && routePath.includes("/trim-chunks")) {
//     const id = routePath.split("/")[2];
//     const body = await parseBody(req);
//     const startFromIndex = body.startFromChunkIndex;

//     console.log(`✂️  Trimming chunks — keeping from chunkIndex ${startFromIndex} onwards`);

//     try {
//       const book = await Book.findById(id);
//       if (!book) return sendJSON(res, 404, { error: "Book not found" });

//       const before = book.chunks.length;

//       book.chunks = book.chunks.filter(c => c.chunkIndex >= startFromIndex);

//       book.chunks = book.chunks.map((c, i) => ({
//         ...c.toObject(),
//         chunkIndex: i,
//       }));

//       book.translations = [];

//       await book.save();

//       const after = book.chunks.length;
//       console.log(`✅ Trimmed — removed ${before - after} front matter chunks`);
//       console.log(`   Remaining chunks: ${after}`);

//       sendJSON(res, 200, {
//         message: "Front matter removed",
//         chunksRemoved: before - after,
//         chunksRemaining: after,
//         newFirstChunk: book.chunks[0]?.originalText.slice(0, 150),
//       });

//     } catch (err) {
//       console.error("❌ Trim error:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // GET /books/:id/chapters — get list of all chapters
//   else if (method === "GET" && routePath.includes("/chapters")) {
//     const id = routePath.split("/")[2];
//     const lang = query.lang || null;

//     const book = await Book.findById(id);
//     if (!book) return sendJSON(res, 404, { error: "Book not found" });

//     // Group chunks by chapter number
//     const chapterMap = {};
//     const chapterTitleMap = {};

//     for (const chunk of book.chunks) {
//       const ch = chunk.chapterNumber || 1;

//       if (!chapterMap[ch]) {
//         chapterMap[ch] = [];
//         // FIX: capture the chapterTitle from the first chunk of each chapter
//         chapterTitleMap[ch] = chunk.chapterTitle || null;
//       }

//       const translatedText = lang
//         ? chunk.translations.find(t => t.language === lang)?.text || chunk.originalText
//         : chunk.originalText;

//       chapterMap[ch].push(translatedText);
//     }

//     // FIX: include chapterTitle in each chapter object
//     const chapters = Object.entries(chapterMap).map(([num, texts]) => ({
//       chapterNumber: parseInt(num),
//       chapterTitle: chapterTitleMap[parseInt(num)] || null,
//       text: texts.join(' '),
//     }));

//     sendJSON(res, 200, {
//       title: book.title,
//       author: book.author,
//       totalChapters: chapters.length,
//       chapters,
//     });
//   }

//   // ─────────────────────────────────────────────
//   // ➤ GET /books/:id — Get single book by ID
//   // ─────────────────────────────────────────────
//   else if (
//     method === "GET" &&
//     /^\/books\/[^/]+$/.test(routePath)
//   ) {
//     const id = routePath.split("/")[2];
//     console.log(`🔍 Fetching book ID: ${id}`);

//     try {
//       const book = await Book.findById(id);

//       if (!book) {
//         console.warn("⚠️  Book not found");
//         return sendJSON(res, 404, { error: "Book not found" });
//       }

//       console.log(`✅ Found: "${book.title}" by ${book.author}`);
//       sendJSON(res, 200, book);

//     } catch (err) {
//       console.error("❌ Error fetching book:", err.message);
//       sendJSON(res, 500, { error: err.message });
//     }
//   }

//   // ─────────────────────────────────────────────
//   // ➤ 404 — Route not found
//   // ─────────────────────────────────────────────
//   else {
//     console.warn(`⚠️  Route not found: ${method} ${routePath}`);
//     sendJSON(res, 404, {
//       error: "Route not found",
//       availableRoutes: [
//         "POST   /books",
//         "GET    /all-books",
//         "GET    /books/:id",
//         "GET    /books/:id/translate?lang=hi",
//         "GET    /books/:id/translated?lang=hi",
//         "POST   /books/:id/translate-all",
//         "GET    /books/:id/stitch?lang=hi",
//         "GET    /books/:id/export?lang=hi",
//         "GET    /books/:id/inspect-chunks?from=0&to=20",
//         "POST   /books/:id/trim-chunks",
//         "GET    /upload-pdf?file=FileName.pdf",
//         "GET    /upload-all-pdfs",
//         "DELETE /books/:id",
//         "GET    /books/:id/chapters",
//         "GET    /books/series?title=Series Name"
//       ],
//     });
//   }
// });

// server.listen(process.env.PORT, () => {
//   console.log(`\n🚀 Server running on port ${process.env.PORT}`);
//   console.log(`📡 http://localhost:${process.env.PORT}`);
//   console.log(`\n📋 Available routes:`);
//   console.log(`\n  — Book Management —`);
//   console.log(`  POST   /books                              Create a book manually`);
//   console.log(`  GET    /all-books                          Get all books (metadata only)`);
//   console.log(`  GET    /books/:id                          Get a single book by ID`);
//   console.log(`  DELETE /books/:id                          Delete a book`);
//   console.log(`\n  — PDF Upload —`);
//   console.log(`  GET    /upload-pdf?file=FileName.pdf       Upload one specific PDF by name`);
//   console.log(`  GET    /upload-all-pdfs                    Upload all PDFs in bookPDFS folder`);
//   console.log(`\n  — Translation —`);
//   console.log(`  GET    /books/:id/translate?lang=hi        Translate book (calls API + caches)`);
//   console.log(`  GET    /books/:id/translated?lang=hi       Fetch cached translation from DB only`);
//   console.log(`  POST   /books/:id/translate-all            Translate to multiple languages at once`);
//   console.log(`\n  — Utilities —`);
//   console.log(`  GET    /books/:id/stitch?lang=hi           Assemble chunks into one book-level text`);
//   console.log(`  GET    /books/:id/export?lang=hi           Export translation as .txt file`);
//   console.log(`  GET    /books/:id/inspect-chunks?from=0&to=20   Preview chunk content`);
//   console.log(`  POST   /books/:id/trim-chunks              Remove front matter chunks`);
//   console.log(`  GET    /books/:id/chapters                 Get list of all chapters`);
//   console.log(`  GET    /books/series?title=Series Name     Get all volumes of a series`);
//   console.log(`\n──────────────────────────────────────────────\n`);
// });

const mongoose = require('mongoose');

require("dotenv").config();
const http = require("http");
const url = require("url");
const path = require("path");
const fs = require("fs");

const connectDB = require("./db");
const Book = require("./models/Book");
const translateText = require("./services/translateService");
const { processPDF, uploadAllPDFs } = require("./services/pdfservice");
const { processTextFile, uploadAllTextFiles } = require("./services/textService");
const { now, formatDuration, printTranslationSummary, translationMetricsJSON } = require("./utils/metrics");

connectDB();

// Max chunks the reader can request per page
const MAX_PAGE_CHUNKS = 10;

// ─────────────────────────────────────────────
// Catalog books (POST /catalog-books): catalogId → pending import
// ─────────────────────────────────────────────
const catalogImports = new Map();

async function importCatalogBook(catalogId, textUrl) {
  const existing = await Book.findOne({ catalogId }, { chunks: 0, translations: 0 });
  if (existing) return existing;

  const filePath = path.join(__dirname, "bookPDFS", `${catalogId}.txt`);
  if (!fs.existsSync(filePath)) {
    console.log(`⬇️  Downloading ${textUrl}`);
    const response = await fetch(textUrl, { headers: { "User-Agent": "Bibliogram/0.1 (book reader student project)" } });
    if (!response.ok) throw new Error(`Download failed (${response.status}) for ${textUrl}`);
    fs.writeFileSync(filePath, await response.text(), "utf8");
  }

  // Returns the stored book if one with the same title + author was uploaded before
  const book = await processTextFile(filePath);
  await Book.updateOne({ _id: book._id }, { $set: { catalogId } });
  return book;
}

// ─────────────────────────────────────────────
// Helper: Parse JSON request body
// ─────────────────────────────────────────────
function parseBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", chunk => { body += chunk.toString(); });
    req.on("end", () => {
      try { resolve(JSON.parse(body)); }
      catch { resolve({}); }
    });
  });
}

// ─────────────────────────────────────────────
// Helper: Send JSON response
// ─────────────────────────────────────────────
function sendJSON(res, statusCode, data) {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data, null, 2));
}

// ─────────────────────────────────────────────
// PDF export helpers   (npm install pdfkit)
// ─────────────────────────────────────────────
const PDFDocument = require("pdfkit");

const LANG_NAMES = {
  en: "English", hi: "Hindi", mr: "Marathi", bn: "Bengali", ta: "Tamil",
  te: "Telugu", gu: "Gujarati", kn: "Kannada", ml: "Malayalam", pa: "Punjabi",
  ur: "Urdu", ar: "Arabic", fa: "Persian", fr: "French", es: "Spanish",
  de: "German", it: "Italian", pt: "Portuguese",
};

// Font family per language — files go in ./fonts as
//   <Family>-Regular.ttf  and (optional)  <Family>-Bold.ttf
const LANG_FONT_FAMILY = {
  hi: "NotoSansDevanagari", mr: "NotoSansDevanagari", ne: "NotoSansDevanagari",
  bn: "NotoSansBengali", ta: "NotoSansTamil", te: "NotoSansTelugu",
  gu: "NotoSansGujarati", kn: "NotoSansKannada", ml: "NotoSansMalayalam",
  pa: "NotoSansGurmukhi", ur: "NotoNaskhArabic", ar: "NotoNaskhArabic",
  fa: "NotoNaskhArabic",
};

const RTL_LANGS = new Set(["ur", "ar", "fa", "he"]);

// Unicode blocks per script (used if glyph lookup isn't available)
const SCRIPT_RANGES = {
  NotoSansDevanagari: /[\u0900-\u097F\u1CD0-\u1CFF\uA8E0-\uA8FF]/,
  NotoSansBengali: /[\u0980-\u09FF]/,
  NotoSansTamil: /[\u0B80-\u0BFF]/,
  NotoSansTelugu: /[\u0C00-\u0C7F]/,
  NotoSansGujarati: /[\u0A80-\u0AFF]/,
  NotoSansKannada: /[\u0C80-\u0CFF]/,
  NotoSansMalayalam: /[\u0D00-\u0D7F]/,
  NotoSansGurmukhi: /[\u0A00-\u0A7F]/,
  NotoNaskhArabic: /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/,
};

function getExportFonts(lang) {
  const dir = path.join(__dirname, "fonts");
  const find = (family, weight) =>
    [".ttf", ".otf"]
      .map((ext) => path.join(dir, `${family}-${weight}${ext}`))
      .find((p) => fs.existsSync(p));

  const family = LANG_FONT_FAMILY[lang];

  // Latin font: built-in Times, or Noto Serif if provided
  // (built-in fonts can't draw letters like ā / ī / ș)
  const serif = find("NotoSerif", "Regular");
  const latin = serif
    ? { body: serif, bold: find("NotoSerif", "Bold") || serif }
    : { body: "Times-Roman", bold: "Times-Bold" };

  if (!family) return { ...latin, latinBody: latin.body, latinBold: latin.bold, scriptRe: null };

  const regular = find(family, "Regular");
  if (!regular) return { missing: `${family}-Regular.ttf` };
  return {
    body: regular,
    bold: find(family, "Bold") || regular,
    latinBody: latin.body,
    latinBold: latin.bold,
    scriptRe: SCRIPT_RANGES[family],
  };
}

// Split text into runs: characters the language font can draw
// vs characters it can't (those go to the Latin font).
// Full Google Noto fonts include Latin letters, digits and
// punctuation, so a line normally stays in ONE font.
function scriptRuns(text, canDraw) {
  if (!canDraw) return [{ text, script: false }];
  const runs = [];
  for (const ch of text) {
    const neutral = /\s/.test(ch);
    const isScript = canDraw(ch);
    const last = runs[runs.length - 1];
    if (last && (neutral || last.script === isScript)) last.text += ch;
    else runs.push({ text: ch, script: neutral ? true : isScript });
  }
  return runs;
}

// Which characters can the registered language font draw?
function fontCoverage(doc, weight) {
  const fonts = doc._bgFonts;
  if (!fonts.scriptRe) return null; // Latin language: one font
  doc.font(weight);
  const f = doc._font && doc._font.font;
  if (f && typeof f.hasGlyphForCodePoint === "function") {
    return (ch) => f.hasGlyphForCodePoint(ch.codePointAt(0));
  }
  return (ch) => fonts.scriptRe.test(ch);
}

// Write text that may mix scripts, switching fonts per run
function mixedText(doc, text, weight, x, y, options = {}) {
  doc._bgCover = doc._bgCover || {};
  if (!(weight in doc._bgCover)) doc._bgCover[weight] = fontCoverage(doc, weight);

  const runs = scriptRuns(String(text || ""), doc._bgCover[weight]);
  runs.forEach((run, i) => {
    doc.font(run.script ? weight : `latin-${weight}`);
    const last = i === runs.length - 1;
    const opts = { ...options, continued: !last };
    if (i === 0 && x !== undefined) doc.text(run.text, x, y, opts);
    else doc.text(run.text, opts);
  });
  return doc;
}

function mixedWidth(doc, text, weight) {
  doc._bgCover = doc._bgCover || {};
  if (!(weight in doc._bgCover)) doc._bgCover[weight] = fontCoverage(doc, weight);
  let w = 0;
  for (const run of scriptRuns(String(text || ""), doc._bgCover[weight])) {
    doc.font(run.script ? weight : `latin-${weight}`);
    w += doc.widthOfString(run.text);
  }
  return w;
}

function headingKey(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function safeFileName(str) {
  return String(str || "book").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "_").slice(0, 80);
}

// ─────────────────────────────────────────────
// Group chunks → chapters → sections, using the
// translated text when it exists.
// Each section's heading line ("One", "Production Log
// – Entry 1") is pulled out of the body and its
// TRANSLATED version becomes the printed heading —
// only when the translation kept the same line breaks,
// so a wrong line is never removed.
// ─────────────────────────────────────────────
function buildExportStructure(book, lang) {
  const chunks = [...book.chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  let translatedCount = 0;

  const chapters = [];
  let chapter = null;
  let section = null;

  for (const c of chunks) {
    const tr = lang ? c.translations.find((t) => t.language === lang)?.text : null;
    if (tr) translatedCount++;

    const chKey = c.chapterNumber ?? "none";
    if (!chapter || chapter.key !== chKey) {
      chapter = {
        key: chKey,
        number: c.chapterNumber ?? null,
        title: c.chapterTitle || null,
        displayTitle: c.chapterTitle || null,
        part: c.partTitle || null,
        sections: [],
      };
      chapters.push(chapter);
      section = null;
    }

    const sKey = c.sectionTitle || null;
    if (!section || section.key !== sKey) {
      section = { key: sKey, title: sKey, displayTitle: sKey, pieces: [], first: { original: c.originalText || "", translated: tr } };
      chapter.sections.push(section);
    }
    section.pieces.push(tr || c.originalText || "");
  }

  // Pull heading lines out of each section's first chunk
  for (const ch of chapters) {
    ch.sections.forEach((sec, sIdx) => {
      const origLines = sec.first.original.split("\n");
      const shownLines = (sec.pieces[0] || "").split("\n");
      const aligned = !sec.first.translated || shownLines.length === origLines.length;

      const candidates = [];
      if (sIdx === 0 && ch.title) candidates.push("chapter");
      if (sec.title) candidates.push("section");

      let strip = 0;
      for (const kind of candidates) {
        const line = origLines[strip];
        const target = kind === "chapter" ? ch.title : sec.title;
        if (line === undefined || headingKey(line) !== headingKey(target)) continue;
        if (aligned && shownLines[strip] && shownLines[strip].trim()) {
          if (kind === "chapter") ch.displayTitle = shownLines[strip].trim();
          else sec.displayTitle = shownLines[strip].trim();
        }
        strip++;
      }

      if (strip > 0 && aligned) {
        sec.pieces[0] = shownLines.slice(strip).join("\n");
      }
    });

    // Unstructured books: no chapter heading
    if (ch.number === null && /^unstructured content$/i.test(ch.title || "")) {
      ch.title = null;
      ch.displayTitle = null;
    }
  }

  // Join chunk pieces → paragraphs
  for (const ch of chapters) {
    for (const sec of ch.sections) {
      sec.paragraphs = sec.pieces
        .join(" ")
        .split(/\n+/)
        .map((p) => p.replace(/\s+/g, " ").trim())
        .filter(Boolean);
    }
  }

  return { chapters, translatedCount, totalChunks: chunks.length };
}

// ─────────────────────────────────────────────
// Render the book as a formatted PDF
//   • Title page
//   • Contents with clickable entries + page numbers
//   • Part divider pages
//   • Chapter opening pages, section subheadings
//   • PDF bookmarks, running header, page numbers
// ─────────────────────────────────────────────
function renderBookPDF(book, structure, lang, fonts) {
  const ACCENT = "#2B4C7E";
  const MUTED = "#6B7280";
  const TEXT = "#1F2937";
  const rtl = RTL_LANGS.has(lang);

  const doc = new PDFDocument({
    size: "A5",
    margins: { top: 62, bottom: 62, left: 54, right: 54 },
    bufferPages: true,
    autoFirstPage: false,
    info: {
      Title: book.title,
      Author: book.author,
      Subject: lang ? `${LANG_NAMES[lang] || lang} translation` : "Original text",
      Creator: "Bibliogram",
    },
  });

  doc.registerFont("body", fonts.body);
  doc.registerFont("bold", fonts.bold);
  doc.registerFont("latin-body", fonts.latinBody);
  doc.registerFont("latin-bold", fonts.latinBold);
  doc._bgFonts = fonts;

  const W = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const L = () => doc.page.margins.left;
  const align = rtl ? "right" : "justify";

  const { chapters } = structure;
  const hasChapters = chapters.some((c) => c.title);
  const noHeaderPages = new Set();
  const noNumberPages = new Set();
  const pageNow = () => doc.bufferedPageRange().count - 1;

  // ── Title page ───────────────────────────
  doc.addPage();
  noHeaderPages.add(pageNow());
  noNumberPages.add(pageNow());
  doc.rect(0, 0, doc.page.width, 8).fill(ACCENT);
  doc.moveDown(9);
  doc.fontSize(24).fillColor(TEXT);
  mixedText(doc, book.title, "bold", undefined, undefined, { align: "center" });
  doc.moveDown(0.8);
  doc.fontSize(13).fillColor(MUTED);
  mixedText(doc, book.author && book.author !== "Unknown" ? book.author : " ", "body", undefined, undefined, { align: "center" });
  doc.moveDown(2.5);
  const midX = doc.page.width / 2;
  doc.moveTo(midX - 40, doc.y).lineTo(midX + 40, doc.y).lineWidth(1).strokeColor(ACCENT).stroke();
  doc.moveDown(1.5);
  doc.font("latin-body").fontSize(11).fillColor(ACCENT)
    .text(lang ? `${LANG_NAMES[lang] || lang} translation` : "Original text", { align: "center" });

  // ── Contents: reserve pages now, fill in at the end ──
  const ROW = 19;
  const usable = doc.page.height - 62 - 62;
  const firstCap = Math.floor((usable - 60) / ROW);
  const restCap = Math.floor(usable / ROW);

  const tocRows = [];
  if (hasChapters) {
    let lastPart = null;
    for (const ch of chapters) {
      if (ch.part && ch.part !== lastPart) tocRows.push({ kind: "part", ch });
      lastPart = ch.part;
      if (ch.title) tocRows.push({ kind: "chapter", ch });
    }
  }
  let tocPageCount = 0;
  if (tocRows.length) {
    tocPageCount = tocRows.length <= firstCap ? 1 : 1 + Math.ceil((tocRows.length - firstCap) / restCap);
  }
  const tocFirstPage = pageNow() + 1;
  for (let i = 0; i < tocPageCount; i++) {
    doc.addPage();
    noHeaderPages.add(pageNow());
  }

  // ── Body ─────────────────────────────────
  let partCount = 0;
  let lastPart = null;
  let partOutline = null;

  for (const ch of chapters) {
    // Part divider page
    if (ch.part && ch.part !== lastPart) {
      doc.addPage();
      noHeaderPages.add(pageNow());
      noNumberPages.add(pageNow());
      partCount++;
      doc.addNamedDestination(`part-${partCount}`);
      partOutline = doc.outline.addItem(ch.part);
      doc.y = doc.page.height / 2 - 40;
      doc.fontSize(22).fillColor(ACCENT);
      mixedText(doc, ch.part.toUpperCase(), "bold", undefined, undefined, { align: "center", characterSpacing: 2 });
      doc.moveDown(0.6);
      doc.moveTo(midX - 30, doc.y).lineTo(midX + 30, doc.y).lineWidth(1).strokeColor(ACCENT).stroke();
    }
    if (!ch.part) partOutline = null;
    lastPart = ch.part;

    // Chapter opening
    doc.addPage();
    noHeaderPages.add(pageNow());
    ch.page = pageNow();
    ch.dest = `chapter-${ch.number ?? "x"}-${ch.page}`;
    doc.addNamedDestination(ch.dest);

    let chapterOutline = null;
    if (ch.title) {
      chapterOutline = (partOutline || doc.outline).addItem(ch.displayTitle);
      doc.rect(L(), doc.page.margins.top, 28, 3).fill(ACCENT);
      doc.y = doc.page.margins.top + 30;
      if (ch.number != null) {
        doc.font("latin-bold").fontSize(10).fillColor(ACCENT).text(String(ch.number), { characterSpacing: 1.5, align: rtl ? "right" : "left" });
        doc.moveDown(0.4);
      }
      doc.fontSize(19).fillColor(TEXT);
      mixedText(doc, ch.displayTitle, "bold", undefined, undefined, { align: rtl ? "right" : "left" });
      if (headingKey(ch.displayTitle) !== headingKey(ch.title)) {
        doc.moveDown(0.2);
        doc.fontSize(9.5).fillColor(MUTED);
        mixedText(doc, ch.title, "body", undefined, undefined, { align: rtl ? "right" : "left" });
      }
      doc.moveDown(0.8);
      doc.moveTo(L(), doc.y).lineTo(L() + W(), doc.y).lineWidth(0.5).strokeColor("#D1D5DB").stroke();
      doc.moveDown(1.4);
    }

    // Sections
    for (const sec of ch.sections) {
      if (sec.title) {
        if (doc.y > doc.page.height - doc.page.margins.bottom - 90) doc.addPage();
        else doc.moveDown(1);
        (chapterOutline || partOutline || doc.outline).addItem(sec.displayTitle);
        doc.fontSize(12).fillColor(ACCENT);
        mixedText(doc, sec.displayTitle, "bold", undefined, undefined, { align: rtl ? "right" : "left" });
        doc.moveDown(0.6);
      }

      doc.fontSize(10.5).fillColor(TEXT);
      for (const para of sec.paragraphs) {
        mixedText(doc, para, "body", undefined, undefined, {
          align,
          indent: rtl ? 0 : 14,
          lineGap: 3,
          paragraphGap: 5,
        });
      }
    }
  }

  // ── Fill in Contents ─────────────────────
  if (tocPageCount) {
    let row = 0;
    for (let p = 0; p < tocPageCount; p++) {
      doc.switchToPage(tocFirstPage + p);
      let y = doc.page.margins.top;
      if (p === 0) {
        doc.font("latin-bold").fontSize(18).fillColor(TEXT).text("Contents", L(), y, { width: W() });
        y += 60;
      }
      const cap = p === 0 ? firstCap : restCap;
      for (let i = 0; i < cap && row < tocRows.length; i++, row++) {
        const r = tocRows[row];
        if (r.kind === "part") {
          doc.fontSize(10).fillColor(ACCENT);
          mixedText(doc, r.ch.part.toUpperCase(), "bold", L(), y + 4, { width: W(), characterSpacing: 1, lineBreak: false });
        } else {
          const pageLabel = String(r.ch.page + 1);
          doc.font("latin-body").fontSize(10.5);
          const numW = doc.widthOfString(pageLabel);
          const maxTitleW = W() - numW - 24;
          let title = r.ch.displayTitle;
          while (mixedWidth(doc, title + "...", "body") > maxTitleW && title.length > 4) title = title.slice(0, -2);
          if (title !== r.ch.displayTitle) title = title.trimEnd() + "...";
          doc.fillColor(TEXT);
          mixedText(doc, title, "body", L() + 8, y, { width: maxTitleW, lineBreak: false, goTo: r.ch.dest });
          doc.font("latin-body").fillColor(MUTED).text(pageLabel, L(), y, { width: W(), align: "right", lineBreak: false, goTo: r.ch.dest });
        }
        y += ROW;
      }
    }
  }

  // ── Running header + page numbers ────────
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing in the margin must not add pages

    if (!noHeaderPages.has(i)) {
      doc.fontSize(8).fillColor(MUTED);
      mixedText(doc, book.title, "body", L(), 30, { width: W(), align: "center", lineBreak: false });
    }
    if (!noNumberPages.has(i)) {
      doc.font("latin-body").fontSize(9).fillColor(MUTED)
        .text(String(i + 1), L(), doc.page.height - 38, { width: W(), align: "center", lineBreak: false });
    }

    doc.page.margins.bottom = bottom;
  }

  doc.end();
  return doc;
}

// ─────────────────────────────────────────────
// SERVER
// ─────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const routePath = parsedUrl.pathname;
  const method = req.method;
  const query = parsedUrl.query;

  // CORS — lets the reader app (another port / domain) call this API
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  console.log(`\n──────────────────────────────────`);
  console.log(`📡 ${method} ${routePath}`);
  console.log(`──────────────────────────────────`);

  // ➤ GET /languages — Languages the reader can translate into
  if (method === "GET" && routePath === "/languages") {
    return sendJSON(res, 200, {
      languages: Object.entries(LANG_NAMES).map(([code, name]) => ({ code, name })),
    });
  }

  // ➤ POST /books — Create a book manually
  if (method === "POST" && routePath === "/books") {
    console.log("📘 Creating book manually...");

    try {
      const body = await parseBody(req);

      // FIX: import chunkText from its own module, not pdfservice
      const { removeRepeatingHeaders, cleanExtractedText } = require("./services/pdfservice");
      const chunkText = require("./utils/chunkText");

      const title = body.title || "Untitled";
      const author = body.author || "Unknown";
      const rawContent = body.content || "";

      // Run through the same cleaning pipeline as PDFs
      console.log("🧹 Cleaning content...");
      let cleaned = removeRepeatingHeaders(rawContent, title, author);
      cleaned = cleanExtractedText(cleaned);

      // Split into chunks
      console.log("✂️  Splitting into chunks...");
      const chunks = chunkText(cleaned);
      console.log(`   ${chunks.length} chunks created`);

      const book = await Book.create({
        title,
        author,
        originalLanguage: body.language || "en",
        chunks,
        translations: [],
      });

      console.log(`✅ Book created — ID: ${book._id}`);
      sendJSON(res, 201, {
        message: "Book created",
        bookId: book._id,
        title: book.title,
        author: book.author,
        totalChunks: book.chunks.length,
      });

    } catch (err) {
      console.error("❌ Error creating book:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ GET /all-books — Fetch all books
  // ─────────────────────────────────────────────
  else if (method === "GET" && routePath === "/all-books") {
    console.log("📚 Fetching all books...");

    try {
      const books = await Book.find({}, {
        title: 1,
        author: 1,
        originalLanguage: 1,
        totalPages: 1,
        uploadedAt: 1,
        bookContext: 1,
        sourceType: 1,
        tocSource: 1,
      });

      console.log(`✅ Found ${books.length} book(s)`);
      sendJSON(res, 200, { count: books.length, books });

    } catch (err) {
      console.error("❌ Error fetching books:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // GET /books/series?title=Tuzuk — get all volumes of a series
  // ─────────────────────────────────────────────
  else if (method === "GET" && routePath === "/books/series") {
    const seriesTitle = query.title;

    if (!seriesTitle) {
      return sendJSON(res, 400, { error: "Missing ?title= query parameter" });
    }

    const books = await Book.find(
      { title: { $regex: seriesTitle, $options: 'i' } },
      {
        title: 1, author: 1, volume: 1, volumeTitle: 1,
        totalVolumes: 1, totalPages: 1, uploadedAt: 1
      }
    ).sort({ volume: 1 });

    sendJSON(res, 200, {
      series: seriesTitle,
      totalVolumes: books.length,
      books,
    });
  }

  // ─────────────────────────────────────────────
  // ➤ GET /books/:id/toc — Chapter list for the reader
  //   Each chapter knows its first chunk, so the reader
  //   can jump straight to it.
  // ─────────────────────────────────────────────
  else if (method === "GET" && /^\/books\/[^/]+\/toc$/.test(routePath)) {
    const id = routePath.split("/")[2];

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendJSON(res, 400, { error: "Invalid book ID format" });
    }

    try {
      const book = await Book.findById(id, {
        title: 1,
        author: 1,
        originalLanguage: 1,
        tocSource: 1,
        "chunks.chunkIndex": 1,
        "chunks.chapterNumber": 1,
        "chunks.chapterTitle": 1,
      }).lean();

      if (!book) return sendJSON(res, 404, { error: "Book not found" });

      const chapters = [];
      for (const chunk of book.chunks || []) {
        const last = chapters[chapters.length - 1];
        if (last && last.chapterNumber === chunk.chapterNumber) {
          last.chunkCount++;
        } else {
          chapters.push({
            chapterNumber: chunk.chapterNumber,
            chapterTitle: chunk.chapterTitle,
            firstChunk: chunk.chunkIndex,
            chunkCount: 1,
          });
        }
      }

      sendJSON(res, 200, {
        bookId: book._id,
        title: book.title,
        author: book.author,
        originalLanguage: book.originalLanguage,
        tocSource: book.tocSource,
        totalChunks: (book.chunks || []).length,
        chapters,
      });

    } catch (err) {
      console.error("❌ TOC error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ GET /books/:id/page?from=0&count=4&lang=hi
  //   One reader page. Without ?lang → original text.
  //   With ?lang → only the chunks on this page are
  //   translated (if not cached yet) and saved, so a
  //   reader never waits for the whole book.
  // ─────────────────────────────────────────────
  else if (method === "GET" && /^\/books\/[^/]+\/page$/.test(routePath)) {
    const id = routePath.split("/")[2];
    const from = Math.max(0, parseInt(query.from) || 0);
    const count = Math.min(MAX_PAGE_CHUNKS, Math.max(1, parseInt(query.count) || 4));
    const lang = query.lang || null;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendJSON(res, 400, { error: "Invalid book ID format" });
    }

    try {
      // Only this page's chunks leave MongoDB — not the whole book
      const [book] = await Book.aggregate([
        { $match: { _id: new mongoose.Types.ObjectId(id) } },
        {
          $project: {
            title: 1,
            author: 1,
            originalLanguage: 1,
            bookContext: 1,
            totalChunks: { $size: "$chunks" },
            chunks: { $slice: ["$chunks", from, count] },
          },
        },
      ]);

      if (!book) return sendJSON(res, 404, { error: "Book not found" });

      const translateTo = lang && lang !== book.originalLanguage ? lang : null;
      let translatedNow = 0;
      let failed = 0;
      const startedAt = now();

      const chunks = [];
      for (const chunk of book.chunks) {
        let text = chunk.originalText;
        let translated = false;

        if (translateTo) {
          const cached = chunk.translations?.find(t => t.language === translateTo);

          if (cached) {
            text = cached.text;
            translated = true;
          } else {
            try {
              text = await translateText(chunk.originalText, translateTo, book.bookContext || null);
              translated = true;
              translatedNow++;

              // Atomic per-chunk save — two readers on the same
              // page can never overwrite each other
              await Book.updateOne(
                {
                  _id: book._id,
                  chunks: { $elemMatch: { chunkIndex: chunk.chunkIndex, "translations.language": { $ne: translateTo } } },
                },
                { $push: { "chunks.$.translations": { language: translateTo, text } } }
              );
            } catch (chunkErr) {
              failed++;
              console.error(`   ❌ Chunk ${chunk.chunkIndex + 1} failed — ${chunkErr.message}`);
            }
          }
        }

        chunks.push({
          chunkIndex: chunk.chunkIndex,
          chapterNumber: chunk.chapterNumber,
          chapterTitle: chunk.chapterTitle,
          sectionTitle: chunk.sectionTitle,
          text,
          translated,
        });
      }

      if (translatedNow > 0) {
        console.log(`🌐 Page ${from}–${from + chunks.length - 1} → "${translateTo}": ${translatedNow} translated in ${formatDuration(now() - startedAt)}`);
      }

      sendJSON(res, 200, {
        bookId: book._id,
        title: book.title,
        author: book.author,
        language: translateTo || book.originalLanguage,
        from,
        count: chunks.length,
        totalChunks: book.totalChunks,
        chunksTranslatedNow: translatedNow,
        chunksFailed: failed,
        chunks,
      });

    } catch (err) {
      console.error("❌ Page error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ GET /books/:id/translate?lang=hi — Translate a book
  // ─────────────────────────────────────────────
  else if (method === "GET" && routePath.includes("/translate") && !routePath.includes("/translated") && !routePath.includes("/translate-all")) {
    const id = routePath.split("/")[2];
    const lang = query.lang;

    console.log(`\n🌐 Translation requested — Book ID: ${id} | Lang: ${lang}`);

    if (!lang) {
      return sendJSON(res, 400, { error: "Missing ?lang= query parameter" });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendJSON(res, 400, { error: "Invalid book ID format" });
    }

    // Translation metrics — only reported once translation actually ran
    let tm = null;

    try {
      const book = await Book.findById(id);

      if (!book) {
        console.warn("⚠️  Book not found");
        return sendJSON(res, 404, { error: "Book not found" });
      }

      console.log(`📖 Book: "${book.title}" by ${book.author}`);
      console.log(`   Total chunks: ${book.chunks.length}`);

      // ── Cache check (book-level) ──────────────
      const cachedTranslation = book.translations?.find(t => t.language === lang);
      if (cachedTranslation) {
        console.log(`⚡ Cache hit — serving "${lang}" translation from DB (no translation performed)`);
        return sendJSON(res, 200, {
          source: "cache",
          language: lang,
          title: book.title,
          author: book.author,
          text: cachedTranslation.translatedText,
        });
      }

      // ── Chunk-based translation ───────────────
      if (book.chunks && book.chunks.length > 0) {
        console.log(`🔄 Translation started — ${book.chunks.length} chunks to process`);

        let translatedChunks = 0;
        let skippedChunks = 0;
        const failedChunks = [];

        // ⏱️ Start: right before the first API call
        tm = {
          language: lang,
          status: "running",
          chunksTotal: book.chunks.length,
          chunksFromCache: 0,
          chunksRequested: book.chunks.filter(c => !c.translations?.find(t => t.language === lang)).length,
          chunksTranslated: 0,
          chunksFailed: 0,
          startedAt: now(),
        };

        for (let chunk of book.chunks) {
          const chunkCached = chunk.translations?.find(t => t.language === lang);

          if (chunkCached) {
            skippedChunks++;
            tm.chunksFromCache++;
            continue;
          }

          try {
            const translatedText = await translateText(
              chunk.originalText,
              lang,
              book.bookContext || null
            );

            chunk.translations.push({ language: lang, text: translatedText });
            translatedChunks++;
            tm.chunksTranslated++;

            console.log(`   ✔ Chunk ${chunk.chunkIndex + 1}/${book.chunks.length} translated`);

          } catch (chunkErr) {
            failedChunks.push({
              chunkIndex: chunk.chunkIndex,
              reason: chunkErr.message,
            });
            tm.chunksFailed++;
            console.error(`   ❌ Chunk ${chunk.chunkIndex + 1} failed — ${chunkErr.message}`);
          }
        }

        tm.translationMs = now() - tm.startedAt;

        const saveStart = now();
        await book.save();
        tm.saveMs = now() - saveStart;

        // ⏱️ Stop: after the results are saved to MongoDB
        tm.totalMs = now() - tm.startedAt;
        tm.chunksFromCache = skippedChunks;
        tm.chunksTranslated = translatedChunks;
        tm.chunksFailed = failedChunks.length;
        tm.status = failedChunks.length === 0 ? "complete" : "partial";

        console.log(`\n💾 Translation saved to DB`);
        console.log(`   ✔ Translated : ${translatedChunks}`);
        console.log(`   ⚡ From cache : ${skippedChunks}`);
        console.log(`   ❌ Failed     : ${failedChunks.length}`);

        printTranslationSummary(tm);

        const fullText = book.chunks
          .map(c => c.translations.find(t => t.language === lang)?.text || c.originalText)
          .join(" ");

        console.log(`✅ Translation complete — "${lang}"`);

        return sendJSON(res, 200, {
          source: "chunks",
          language: lang,
          title: book.title,
          author: book.author,
          chunksTranslated: translatedChunks,
          chunksFromCache: skippedChunks,
          chunksFailed: failedChunks.length,
          ...(failedChunks.length > 0 && {
            failedChunks,
            retryTip: `Call GET /books/${id}/translate?lang=${lang} again to retry failed chunks`,
          }),
          metrics: translationMetricsJSON(tm),
          text: fullText,
        });
      }

      // ── Fallback: full content translation ────
      if (book.content) {
        console.log(`🔄 Translation started — full content (no chunks)`);

        const startedAt = now();
        try {
          const translatedText = await translateText(
            book.content,
            lang,
            book.bookContext || null
          );

          book.translations.push({ language: lang, translatedText });
          await book.save();

          console.log(`💾 Translation saved to DB`);
          console.log(`✅ Translation complete — "${lang}" in ${formatDuration(now() - startedAt)}`);

          return sendJSON(res, 200, {
            source: "api",
            language: lang,
            title: book.title,
            author: book.author,
            text: translatedText,
          });

        } catch (contentErr) {
          console.error(`❌ Full content translation failed after ${formatDuration(now() - startedAt)} — ${contentErr.message}`);
          return sendJSON(res, 500, {
            error: "Translation failed",
            reason: contentErr.message,
          });
        }
      }

      console.warn("⚠️  Book has no content or chunks to translate");
      sendJSON(res, 400, { error: "Book has no content to translate" });

    } catch (err) {
      console.error("❌ Translation error:", err.message);

      // Timer stops on failure too (e.g. the MongoDB save failed)
      if (tm && tm.status === "running") {
        tm.totalMs = now() - tm.startedAt;
        tm.translationMs = tm.translationMs ?? tm.totalMs;
        tm.status = "failed";
        tm.error = err.message;
        // Translated in memory but never saved → not successful
        tm.chunksUnsaved = tm.chunksTranslated;
        tm.chunksTranslated = 0;
        printTranslationSummary(tm);
      }

      sendJSON(res, 500, {
        error: err.message,
        ...(tm && { metrics: translationMetricsJSON(tm) }),
      });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ GET /books/:id/translated?lang=hi — Fetch cached translation only
  // ─────────────────────────────────────────────
  else if (method === "GET" && routePath.includes("/translated")) {
    const id = routePath.split("/")[2];
    const lang = query.lang;

    console.log(`\n📖 Fetching stored translation — Book ID: ${id} | Lang: ${lang}`);

    if (!lang) {
      return sendJSON(res, 400, { error: "Missing ?lang= query parameter" });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendJSON(res, 400, { error: "Invalid book ID format" });
    }

    try {
      const book = await Book.findById(id);

      if (!book) {
        console.warn("⚠️  Book not found");
        return sendJSON(res, 404, { error: "Book not found" });
      }

      console.log(`📖 Book: "${book.title}" by ${book.author}`);

      const stitched = book.translations?.find(t => t.language === lang);
      if (stitched) {
        console.log(`⚡ Serving stitched "${lang}" translation from DB`);
        return sendJSON(res, 200, {
          source: "database",
          language: lang,
          title: book.title,
          author: book.author,
          text: stitched.translatedText,
        });
      }

      if (book.chunks && book.chunks.length > 0) {
        const firstChunk = book.chunks[0];
        const hasLang = firstChunk.translations?.find(t => t.language === lang);

        if (hasLang) {
          console.log(`⚡ Assembling "${lang}" translation from chunks`);

          const fullText = book.chunks
            .sort((a, b) => a.chunkIndex - b.chunkIndex)
            .map(c => c.translations.find(t => t.language === lang)?.text || c.originalText)
            .join(" ");

          console.log(`✅ Served from DB — zero API calls`);
          return sendJSON(res, 200, {
            source: "database",
            language: lang,
            title: book.title,
            author: book.author,
            totalChunks: book.chunks.length,
            text: fullText,
          });
        }
      }

      console.warn(`⚠️  No "${lang}" translation found in DB`);
      return sendJSON(res, 404, {
        error: `No "${lang}" translation found in DB`,
        fix: `Call GET /books/${id}/translate?lang=${lang} first to generate it`,
      });

    } catch (err) {
      console.error("❌ Error fetching translation:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ POST /books/:id/translate-all — Translate to multiple languages at once
  // ─────────────────────────────────────────────
  else if (method === "POST" && routePath.includes("/translate-all")) {
    const id = routePath.split("/")[2];
    const body = await parseBody(req);
    const languages = body.languages;

    console.log(`\n🌍 Multi-language translation — Book ID: ${id}`);

    if (!languages || languages.length === 0) {
      return sendJSON(res, 400, { error: "Provide languages array in body e.g. { languages: ['hi', 'fr', 'ar'] }" });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendJSON(res, 400, { error: "Invalid book ID format" });
    }

    const overallStart = now();
    let tm = null;

    try {
      const book = await Book.findById(id);

      if (!book) {
        console.warn("⚠️  Book not found");
        return sendJSON(res, 404, { error: "Book not found" });
      }

      if (!book.chunks || book.chunks.length === 0) {
        return sendJSON(res, 400, { error: "Book has no chunks to translate" });
      }

      console.log(`📖 Book: "${book.title}" by ${book.author}`);
      console.log(`   Total chunks  : ${book.chunks.length}`);
      console.log(`   Languages     : ${languages.join(", ")}`);

      const results = [];

      for (const lang of languages) {
        console.log(`\n──── Starting: "${lang}" ────`);

        let newChunks = 0;
        let cachedChunks = 0;
        const failedChunks = [];

        // ⏱️ Per-language timer
        tm = {
          language: lang,
          status: "running",
          chunksTotal: book.chunks.length,
          chunksFromCache: 0,
          chunksRequested: book.chunks.filter(c => !c.translations?.find(t => t.language === lang)).length,
          chunksTranslated: 0,
          chunksFailed: 0,
          startedAt: now(),
        };

        for (let chunk of book.chunks) {
          const alreadyCached = chunk.translations?.find(t => t.language === lang);

          if (alreadyCached) {
            cachedChunks++;
            tm.chunksFromCache++;
            continue;
          }

          try {
            const translated = await translateText(
              chunk.originalText,
              lang,
              book.bookContext || null
            );

            chunk.translations.push({ language: lang, text: translated });
            newChunks++;
            tm.chunksTranslated++;

            console.log(`   ✔ [${lang}] Chunk ${chunk.chunkIndex + 1}/${book.chunks.length}`);

          } catch (chunkErr) {
            failedChunks.push({
              chunkIndex: chunk.chunkIndex,
              reason: chunkErr.message,
            });
            tm.chunksFailed++;
            console.error(`   ❌ [${lang}] Chunk ${chunk.chunkIndex + 1} failed — ${chunkErr.message}`);
          }
        }

        tm.translationMs = now() - tm.startedAt;

        const saveStart = now();
        await book.save();
        tm.saveMs = now() - saveStart;

        tm.totalMs = now() - tm.startedAt;
        tm.chunksFromCache = cachedChunks;
        tm.chunksTranslated = newChunks;
        tm.chunksFailed = failedChunks.length;
        tm.status = failedChunks.length === 0 ? "complete" : "partial";

        console.log(`💾 "${lang}" saved — ${newChunks} new, ${cachedChunks} cached, ${failedChunks.length} failed`);
        printTranslationSummary(tm);

        results.push({
          language: lang,
          chunksTranslated: newChunks,
          chunksFromCache: cachedChunks,
          chunksFailed: failedChunks.length,
          status: failedChunks.length === 0 ? "complete" : "partial",
          ...(failedChunks.length > 0 && { failedChunks }),
          metrics: translationMetricsJSON(tm),
        });
      }

      const allComplete = results.every(r => r.status === "complete");
      const overallMs = now() - overallStart;

      console.log(`\n✅ All languages processed — ${allComplete ? "fully complete" : "some partial"}`);
      console.log(`⏱️  Total time for ${languages.length} language(s): ${formatDuration(overallMs)}`);

      sendJSON(res, 200, {
        message: allComplete ? "All translations complete" : "Some translations partial — retry to complete",
        title: book.title,
        author: book.author,
        totalLanguages: languages.length,
        totalSeconds: +(overallMs / 1000).toFixed(3),
        results,
      });

    } catch (err) {
      console.error("❌ Multi-translate error:", err.message);

      if (tm && tm.status === "running") {
        tm.totalMs = now() - tm.startedAt;
        tm.translationMs = tm.translationMs ?? tm.totalMs;
        tm.status = "failed";
        tm.error = err.message;
        // Translated in memory but never saved → not successful
        tm.chunksUnsaved = tm.chunksTranslated;
        tm.chunksTranslated = 0;
        printTranslationSummary(tm);
      }

      sendJSON(res, 500, {
        error: err.message,
        ...(tm && { failedLanguage: tm.language, metrics: translationMetricsJSON(tm) }),
      });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ GET /upload-pdf?file=FileName.pdf — Upload single PDF by name
  // ─────────────────────────────────────────────
  else if (method === "GET" && routePath === "/upload-pdf") {
    try {
      const fileName = query.file;

      if (!fileName) {
        return sendJSON(res, 400, {
          error: "Missing ?file= query parameter",
          example: "/upload-pdf?file=_OceanofPDF.com_The_Silent_Patient_-_Alex_MichaElides.pdf"
        });
      }

      const filePath = path.join(__dirname, "bookPDFS", fileName);

      if (!fs.existsSync(filePath)) {
        return sendJSON(res, 404, {
          error: `File not found: ${fileName}`,
          tip: "Check exact filename in your bookPDFS folder",
          files: fs.readdirSync(path.join(__dirname, "bookPDFS"))
            .filter(f => f.endsWith(".pdf"))
        });
      }

      console.log(`📄 PDF extraction started — ${fileName}`);
      const book = await processPDF(filePath, { ocr: query.ocr === "true" });

      console.log(`✅ PDF processed and saved — ID: ${book._id}`);
      sendJSON(res, 200, {
        message: "PDF uploaded and processed",
        bookId: book._id,
        title: book.title,
        author: book.author,
        totalPages: book.totalPages,
        totalChunks: book.chunks.length,
      });

    } catch (err) {
      console.error("❌ PDF upload error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ GET /upload-all-pdfs — Upload all PDFs in folder
  // ─────────────────────────────────────────────
  else if (method === "GET" && routePath === "/upload-all-pdfs") {
    const folderPath = path.join(__dirname, "bookPDFS");

    console.log(`📁 PDF extraction started — folder: ${folderPath}`);

    try {
      // const results = await uploadAllPDFs(PDF_FOLDER, { ocr: query.ocr === "true" });
      const results = await uploadAllPDFs(folderPath, { ocr: query.ocr === "true" });
      const succeeded = results.filter(r => !r.error);
      const failed = results.filter(r => r.error);

      console.log(`\n📊 Batch complete — ${succeeded.length} succeeded, ${failed.length} failed`);

      sendJSON(res, 200, {
        message: "Batch upload complete",
        total: results.length,
        succeeded: succeeded.length,
        failed: failed.length,
        results,
      });

    } catch (err) {
      console.error("❌ Batch upload error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ GET /upload-txt?file=FileName.txt — Upload single text file by name
  // ─────────────────────────────────────────────
  else if (method === "GET" && routePath === "/upload-txt") {
    try {
      const fileName = query.file;
      const folderPath = path.join(__dirname, "bookPDFS");
      const txtFiles = () => fs.readdirSync(folderPath).filter(f => f.toLowerCase().endsWith(".txt"));

      if (!fileName) {
        return sendJSON(res, 400, {
          error: "Missing ?file= query parameter",
          example: "/upload-txt?file=mobydick.txt",
          files: txtFiles(),
        });
      }

      // path.basename blocks "../" tricks — only files inside bookPDFS
      const filePath = path.join(folderPath, path.basename(fileName));

      if (!fs.existsSync(filePath)) {
        return sendJSON(res, 404, {
          error: `File not found: ${fileName}`,
          tip: "Check exact filename in your bookPDFS folder",
          files: txtFiles(),
        });
      }

      console.log(`📄 Text file processing started — ${fileName}`);
      const book = await processTextFile(filePath);

      sendJSON(res, 200, {
        message: "Text file uploaded and processed",
        bookId: book._id,
        title: book.title,
        author: book.author,
        tocSource: book.tocSource,
        totalChunks: book.chunks.length,
        metrics: book.$locals.metrics || null,
      });

    } catch (err) {
      console.error("❌ Text upload error:", err.message);
      sendJSON(res, 500, { error: err.message, ...(err.metrics && { metrics: err.metrics }) });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ POST /catalog-books — Open a catalog book in the reader
  // Body: { catalogId: "gutenberg-1342", textUrl } — sent by the gateway from the Books DB.
  // The first time, the Gutenberg .txt is downloaded into bookPDFS and goes through the
  // normal text pipeline (processTextFile); after that the stored book is returned at once.
  // ─────────────────────────────────────────────
  else if (method === "POST" && routePath === "/catalog-books") {
    try {
      const { catalogId, textUrl } = await parseBody(req);
      if (!/^gutenberg-\d+$/.test(catalogId || "")) {
        return sendJSON(res, 400, { error: "catalogId must look like gutenberg-1342" });
      }
      let host = "";
      try { host = new URL(textUrl).hostname; } catch { /* checked below */ }
      if (!/(^|\.)gutenberg\.org$/.test(host)) {
        return sendJSON(res, 400, { error: "textUrl must be a gutenberg.org address" });
      }

      // Two taps on "Read" must not process the same book twice
      if (!catalogImports.has(catalogId)) {
        catalogImports.set(catalogId, importCatalogBook(catalogId, textUrl)
          .finally(() => catalogImports.delete(catalogId)));
      }
      const book = await catalogImports.get(catalogId);

      sendJSON(res, 200, {
        bookId: book._id,
        catalogId,
        title: book.title,
        totalChunks: book.chunks ? book.chunks.length : undefined,
      });
    } catch (err) {
      console.error("❌ Catalog book error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ GET /upload-all-txts — Upload all .txt files in folder
  // ─────────────────────────────────────────────
  else if (method === "GET" && routePath === "/upload-all-txts") {
    const folderPath = path.join(__dirname, "bookPDFS");

    console.log(`📁 Text file processing started — folder: ${folderPath}`);

    try {
      const results = await uploadAllTextFiles(folderPath);
      const succeeded = results.filter(r => !r.error);
      const failed = results.filter(r => r.error);

      console.log(`\n📊 Batch complete — ${succeeded.length} succeeded, ${failed.length} failed`);

      sendJSON(res, 200, {
        message: "Batch upload complete",
        total: results.length,
        succeeded: succeeded.length,
        failed: failed.length,
        results,
      });

    } catch (err) {
      console.error("❌ Batch upload error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ DELETE /books/:id — Delete a book
  // ─────────────────────────────────────────────
  else if (method === "DELETE" && routePath.startsWith("/books/")) {
    const id = routePath.split("/")[2];
    console.log(`🗑️  Deleting book ID: ${id}`);

    try {
      const book = await Book.findByIdAndDelete(id);

      if (!book) {
        console.warn("⚠️  Book not found");
        return sendJSON(res, 404, { error: "Book not found" });
      }

      console.log(`✅ Deleted: "${book.title}"`);
      sendJSON(res, 200, { message: `Deleted "${book.title}" successfully` });

    } catch (err) {
      console.error("❌ Delete error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ➤ GET /books/:id/stitch?lang=hi — Assemble chunks into book-level translation
  else if (method === "GET" && routePath.includes("/stitch")) {
    const id = routePath.split("/")[2];
    const lang = query.lang;

    console.log(`🧵 Stitching chunks — Book ID: ${id} | Lang: ${lang}`);

    try {
      const book = await Book.findById(id);
      if (!book) return sendJSON(res, 404, { error: "Book not found" });

      const alreadyStitched = book.translations?.find(t => t.language === lang);
      if (alreadyStitched) {
        console.log(`⚡ Already stitched — nothing to do`);
        return sendJSON(res, 200, { message: "Already stitched", language: lang });
      }

      console.log(`   Assembling ${book.chunks.length} chunks...`);
      const fullText = book.chunks
        .sort((a, b) => a.chunkIndex - b.chunkIndex)
        .map(c => c.translations.find(t => t.language === lang)?.text || c.originalText)
        .join(' ');

      book.translations.push({ language: lang, translatedText: fullText });
      await book.save();

      console.log(`✅ Stitched and saved — ${fullText.length} characters`);
      sendJSON(res, 200, {
        message: "Stitched and saved to DB",
        language: lang,
        characters: fullText.length,
      });

    } catch (err) {
      console.error("❌ Stitch error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ➤ GET /books/:id/export-pdf?lang=hi — Export as formatted PDF
  //   (leave out ?lang to export the original text)
  else if (method === "GET" && routePath.includes("/export-pdf")) {
    const id = routePath.split("/")[2];
    const lang = query.lang || null;

    console.log(`📕 PDF export requested — Book ID: ${id} | Lang: ${lang || "original"}`);

    try {
      const book = await Book.findById(id);
      if (!book) return sendJSON(res, 404, { error: "Book not found" });
      if (!book.chunks || book.chunks.length === 0) {
        return sendJSON(res, 400, { error: "Book has no chunks" });
      }

      const structure = buildExportStructure(book, lang);

      if (lang && structure.translatedCount === 0) {
        return sendJSON(res, 404, {
          error: `No "${lang}" translation in DB yet`,
          tip: `Run GET /books/${id}/translate?lang=${lang} first`,
        });
      }

      const missing = structure.totalChunks - structure.translatedCount;
      if (lang && missing > 0) {
        console.log(`⚠️  ${missing}/${structure.totalChunks} chunks not translated — original text used for those`);
      }

      const fonts = getExportFonts(lang);
      if (fonts.missing) {
        return sendJSON(res, 400, {
          error: `Font missing for "${lang}"`,
          tip: `Download ${fonts.missing} from Google Fonts (Noto) and put it in the /fonts folder`,
        });
      }
      if (RTL_LANGS.has(lang)) {
        console.log(`⚠️  "${lang}" is right-to-left — pdfkit can't reorder RTL text, word order may be wrong`);
      }

      const fileName = `${safeFileName(book.title)}_${lang || "original"}.pdf`;
      const exportDir = path.join(__dirname, "exports");
      if (!fs.existsSync(exportDir)) fs.mkdirSync(exportDir);
      const exportPath = path.join(exportDir, fileName);

      const doc = renderBookPDF(book, structure, lang, fonts);

      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName.replace(/[^\x20-\x7E]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "X-Untranslated-Chunks": String(lang ? missing : 0),
      });

      doc.pipe(fs.createWriteStream(exportPath));   // saved copy in /exports
      doc.pipe(res);                                 // download

      doc.on("end", () => {
        console.log(`✅ PDF exported — ${structure.chapters.length} chapters → ${exportPath}`);
      });

    } catch (err) {
      console.error("❌ PDF export error:", err.message);
      if (!res.headersSent) sendJSON(res, 500, { error: err.message });
      else res.end();
    }
  }

  // ➤ GET /books/:id/export?lang=hi — Export full translation as .txt file
  else if (method === "GET" && routePath.includes("/export")) {
    const id = routePath.split("/")[2];
    const lang = query.lang;

    console.log(`📤 Export requested — Book ID: ${id} | Lang: ${lang}`);

    try {
      const book = await Book.findById(id);
      if (!book) return sendJSON(res, 404, { error: "Book not found" });

      const fullText = book.chunks
        .sort((a, b) => a.chunkIndex - b.chunkIndex)
        .map(c => c.translations.find(t => t.language === lang)?.text || c.originalText)
        .join(' ');

      if (!fullText.trim()) {
        return sendJSON(res, 404, { error: `No "${lang}" translation in DB yet` });
      }

      const fileName = `${book.title}_${lang}.txt`;
      const exportPath = path.join(__dirname, 'exports', fileName);

      if (!fs.existsSync(path.join(__dirname, 'exports'))) {
        fs.mkdirSync(path.join(__dirname, 'exports'));
      }

      fs.writeFileSync(exportPath, fullText, 'utf8');

      console.log(`✅ Exported to: ${exportPath}`);
      sendJSON(res, 200, {
        message: "Export complete",
        fileName,
        characters: fullText.length,
        exportPath,
      });

    } catch (err) {
      console.error("❌ Export error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ➤ GET /books/:id/inspect-chunks?from=0&to=20
  else if (method === "GET" && routePath.includes("/inspect-chunks")) {
    const id = routePath.split("/")[2];
    const from = parseInt(query.from) || 0;
    const to = parseInt(query.to) || 10;

    const book = await Book.findById(id);
    if (!book) return sendJSON(res, 404, { error: "Book not found" });

    // FIX: include chapterNumber and chapterTitle in each chunk preview
    const preview = book.chunks
      .slice(from, to)
      .map(c => ({
        chunkIndex: c.chunkIndex,
        chapterNumber: c.chapterNumber ?? null,
        chapterTitle: c.chapterTitle ?? null,
        partTitle: c.partTitle ?? null,
        sectionTitle: c.sectionTitle ?? null,
        preview: c.originalText.slice(0, 150),
      }));

    sendJSON(res, 200, preview);
  }

  // ➤ POST /books/:id/trim-chunks — Remove front matter chunks
  else if (method === "POST" && routePath.includes("/trim-chunks")) {
    const id = routePath.split("/")[2];
    const body = await parseBody(req);
    const startFromIndex = body.startFromChunkIndex;

    console.log(`✂️  Trimming chunks — keeping from chunkIndex ${startFromIndex} onwards`);

    try {
      const book = await Book.findById(id);
      if (!book) return sendJSON(res, 404, { error: "Book not found" });

      const before = book.chunks.length;

      book.chunks = book.chunks.filter(c => c.chunkIndex >= startFromIndex);

      book.chunks = book.chunks.map((c, i) => ({
        ...c.toObject(),
        chunkIndex: i,
      }));

      book.translations = [];

      await book.save();

      const after = book.chunks.length;
      console.log(`✅ Trimmed — removed ${before - after} front matter chunks`);
      console.log(`   Remaining chunks: ${after}`);

      sendJSON(res, 200, {
        message: "Front matter removed",
        chunksRemoved: before - after,
        chunksRemaining: after,
        newFirstChunk: book.chunks[0]?.originalText.slice(0, 150),
      });

    } catch (err) {
      console.error("❌ Trim error:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // GET /books/:id/chapters — get list of all chapters
  else if (method === "GET" && routePath.includes("/chapters")) {
    const id = routePath.split("/")[2];
    const lang = query.lang || null;

    const book = await Book.findById(id);
    if (!book) return sendJSON(res, 404, { error: "Book not found" });

    // Group chunks by chapter number
    const chapterMap = {};
    const chapterTitleMap = {};

    for (const chunk of book.chunks) {
      const ch = chunk.chapterNumber || 1;

      if (!chapterMap[ch]) {
        chapterMap[ch] = [];
        // FIX: capture the chapterTitle from the first chunk of each chapter
        chapterTitleMap[ch] = chunk.chapterTitle || null;
      }

      const translatedText = lang
        ? chunk.translations.find(t => t.language === lang)?.text || chunk.originalText
        : chunk.originalText;

      chapterMap[ch].push(translatedText);
    }

    // FIX: include chapterTitle in each chapter object
    const chapters = Object.entries(chapterMap).map(([num, texts]) => ({
      chapterNumber: parseInt(num),
      chapterTitle: chapterTitleMap[parseInt(num)] || null,
      text: texts.join(' '),
    }));

    sendJSON(res, 200, {
      title: book.title,
      author: book.author,
      totalChapters: chapters.length,
      chapters,
    });
  }

  // ─────────────────────────────────────────────
  // ➤ GET /books/:id — Get single book by ID
  // ─────────────────────────────────────────────
  else if (
    method === "GET" &&
    /^\/books\/[^/]+$/.test(routePath)
  ) {
    const id = routePath.split("/")[2];
    console.log(`🔍 Fetching book ID: ${id}`);

    try {
      const book = await Book.findById(id);

      if (!book) {
        console.warn("⚠️  Book not found");
        return sendJSON(res, 404, { error: "Book not found" });
      }

      console.log(`✅ Found: "${book.title}" by ${book.author}`);
      sendJSON(res, 200, book);

    } catch (err) {
      console.error("❌ Error fetching book:", err.message);
      sendJSON(res, 500, { error: err.message });
    }
  }

  // ─────────────────────────────────────────────
  // ➤ 404 — Route not found
  // ─────────────────────────────────────────────
  else {
    console.warn(`⚠️  Route not found: ${method} ${routePath}`);
    sendJSON(res, 404, {
      error: "Route not found",
      availableRoutes: [
        "POST   /books",
        "GET    /all-books",
        "GET    /books/:id",
        "GET    /books/:id/translate?lang=hi",
        "GET    /books/:id/translated?lang=hi",
        "POST   /books/:id/translate-all",
        "GET    /books/:id/stitch?lang=hi",
        "GET    /books/:id/export?lang=hi",
        "GET    /books/:id/inspect-chunks?from=0&to=20",
        "POST   /books/:id/trim-chunks",
        "GET    /upload-pdf?file=FileName.pdf",
        "GET    /upload-all-pdfs",
        "GET    /upload-txt?file=FileName.txt",
        "GET    /upload-all-txts",
        "GET    /books/:id/toc",
        "GET    /books/:id/page?from=0&count=4&lang=hi",
        "GET    /languages",
        "DELETE /books/:id",
        "GET    /books/:id/chapters",
        "GET    /books/series?title=Series Name"
      ],
    });
  }
});

server.listen(process.env.PORT, () => {
  console.log(`\n🚀 Server running on port ${process.env.PORT}`);
  console.log(`📡 http://localhost:${process.env.PORT}`);
  console.log(`\n📋 Available routes:`);
  console.log(`\n  — Book Management —`);
  console.log(`  POST   /books                              Create a book manually`);
  console.log(`  GET    /all-books                          Get all books (metadata only)`);
  console.log(`  GET    /books/:id                          Get a single book by ID`);
  console.log(`  DELETE /books/:id                          Delete a book`);
  console.log(`\n  — PDF Upload —`);
  console.log(`  GET    /upload-pdf?file=FileName.pdf       Upload one specific PDF by name`);
  console.log(`  GET    /upload-all-pdfs                    Upload all PDFs in bookPDFS folder`);
  console.log(`\n  — Text File Upload —`);
  console.log(`  GET    /upload-txt?file=FileName.txt       Upload one specific .txt by name`);
  console.log(`  GET    /upload-all-txts                    Upload all .txt files in bookPDFS folder`);
  console.log(`  POST   /catalog-books                      Open a Books DB catalog book (gateway)`);
  console.log(`\n  — Reader —`);
  console.log(`  GET    /books/:id/toc                      Chapter list with first chunk of each`);
  console.log(`  GET    /books/:id/page?from=0&count=4&lang=hi   One page (translates only that page)`);
  console.log(`  GET    /languages                          Supported translation languages`);
  console.log(`\n  — Translation —`);
  console.log(`  GET    /books/:id/translate?lang=hi        Translate book (calls API + caches)`);
  console.log(`  GET    /books/:id/translated?lang=hi       Fetch cached translation from DB only`);
  console.log(`  POST   /books/:id/translate-all            Translate to multiple languages at once`);
  console.log(`\n  — Utilities —`);
  console.log(`  GET    /books/:id/stitch?lang=hi           Assemble chunks into one book-level text`);
  console.log(`  GET    /books/:id/export?lang=hi           Export translation as .txt file`);
  console.log(`  GET    /books/:id/inspect-chunks?from=0&to=20   Preview chunk content`);
  console.log(`  POST   /books/:id/trim-chunks              Remove front matter chunks`);
  console.log(`  GET    /books/:id/chapters                 Get list of all chapters`);
  console.log(`  GET    /books/series?title=Series Name     Get all volumes of a series`);
  console.log(`\n──────────────────────────────────────────────\n`);
});

