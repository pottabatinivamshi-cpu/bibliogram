// ─────────────────────────────────────────────
// TEXT FILE (.txt) PROCESSING
//
// Same output as processPDF — one Book document with
// TOC-based chunks — but for plain-text books.
//
//   1. Read file (UTF-8, BOM stripped, CRLF → LF)
//   2. Read Title / Author / Language header (Project Gutenberg)
//   3. Strip Gutenberg licence header + footer
//   4. Find the printed "Contents" list
//   5. Locate each TOC entry as a heading in the body
//   6. Slice + clean each chapter, unwrap hard-wrapped lines
//   7. Chunk with the shared chunker (page-free structure path)
//   8. Save to MongoDB
//
// Like the PDF path, structure comes ONLY from the book's
// own TOC — no "CHAPTER 1" regex guessing. Books without
// a TOC fall back to chunkText's text-based / unstructured path.
// ─────────────────────────────────────────────

const fs = require("fs");
const path = require("path");

const chunkText = require("../utils/chunkText");
const Book = require("../models/Book");
const { detectContext } = require("../utils/contextDetector");
const { cleanExtractedText, removeRepeatingHeaders, detectVolumeInfo } = require("./pdfservice");
const {
  StageTimer,
  formatDuration,
  utf8Bytes,
  measureBookDocument,
  printProcessingSummary,
  processingMetricsJSON,
} = require("../utils/metrics");

const LANGUAGE_CODES = {
  english: "en", hindi: "hi", french: "fr", german: "de", spanish: "es",
  italian: "it", portuguese: "pt", urdu: "ur", arabic: "ar", persian: "fa",
  bengali: "bn", tamil: "ta", telugu: "te", marathi: "mr", gujarati: "gu",
};

// A chapter heading is a short line — anything longer is prose
const MAX_HEADING_CHARS = 120;

// ─────────────────────────────────────────────
// Read + normalize the raw file
// ─────────────────────────────────────────────

function readTextFile(filePath) {
  return fs
    .readFileSync(filePath, "utf8")
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n");
}

// ─────────────────────────────────────────────
// Project Gutenberg header / footer
// "*** START OF THE PROJECT GUTENBERG EBOOK ... ***"
// Returns { header, body, footer } — body is the whole
// text when the markers are missing.
// ─────────────────────────────────────────────

function splitGutenberg(text) {
  const start = text.match(/^\*{3}\s*START OF (THE|THIS) PROJECT GUTENBERG.*$/im);
  const end = text.match(/^\*{3}\s*END OF (THE|THIS) PROJECT GUTENBERG.*$/im);

  if (!start) return { header: "", body: text, isGutenberg: false };

  const bodyStart = start.index + start[0].length;
  const bodyEnd = end && end.index > bodyStart ? end.index : text.length;

  return {
    header: text.slice(0, start.index),
    body: text.slice(bodyStart, bodyEnd),
    isGutenberg: true,
  };
}

function readHeaderField(header, field) {
  const m = header.match(new RegExp(`^${field}:\\s*(.+)$`, "im"));
  return m ? m[1].trim() : null;
}

function readMetadata(header, filePath) {
  const fallbackTitle = path
    .basename(filePath, path.extname(filePath))
    .replace(/[_-]+/g, " ")
    .trim();

  const language = (readHeaderField(header, "Language") || "").toLowerCase();

  return {
    title: readHeaderField(header, "Title") || fallbackTitle,
    author: readHeaderField(header, "Author") || "Unknown",
    originalLanguage: LANGUAGE_CODES[language] || "en",
  };
}

// ─────────────────────────────────────────────
// Line helpers
// ─────────────────────────────────────────────

// "CHAPTER I.     Down the Rabbit-Hole" → "chapter i down the rabbithole"
function headingKey(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[‘’'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const isBlank = (line) => line.trim() === "";

// ─────────────────────────────────────────────
// Find the printed table of contents
//
// Starts at a "Contents" line in the first 15% of the
// book and ends at 3+ blank lines. Entries are one per
// line, or — when the list is spaced with blank lines —
// one per block, so wrapped titles stay together:
//   "CHAPTER 56. Of the Less Erroneous Pictures of Whales, and the True
//    Pictures of Whaling Scenes."
// Returns { entries: [title], endLine } or null.
// ─────────────────────────────────────────────

// A contents line may end in the printed page number:
//   "  CHAPTER I         7"        wide gap before the number
//   "Loomings .......... 3"        dot leaders
// Those numbers are dropped. A number that is part of the title stays ("Chapter 11", "Letter  4", "Book XII"):
// a number straight after a bare label word is the chapter's own number, whatever the spacing.
const LABEL_BEFORE_NUMBER =
  /\b(chapter|chap\.?|letter|book|part|stave|canto|section|volume|vol\.?|act|scene|lecture|number|no\.?|day|night|fit|tale|story|paragraph|§)\s*$/i;

function stripPageNumber(line) {
  const m = line.match(/^(.*?\S)(?:\s{2,}|\s*\.{2,}\s*|\s*(?:\.\s){2,}\s*)(\d{1,4})\s*$/);
  if (!m) return line;
  const rest = m[1].replace(/[\s.]+$/, "");
  if (!rest || LABEL_BEFORE_NUMBER.test(rest)) return line;
  return rest;
}

function findTOC(lines) {
  const searchLimit = Math.max(200, Math.floor(lines.length * 0.15));
  const startLine = lines
    .slice(0, searchLimit)
    .findIndex((l) => /^\s*(table of )?contents\.?\s*$/i.test(l));

  if (startLine === -1) return null;

  // Collect the raw TOC block
  const block = [];
  let blankRun = 0;
  let i = startLine + 1;

  for (; i < lines.length; i++) {
    if (isBlank(lines[i])) {
      blankRun++;
      if (blankRun >= 3 && block.some((l) => l !== null)) break;
      block.push(null);
      continue;
    }
    blankRun = 0;
    block.push(stripPageNumber(lines[i].trim()));
  }

  // Trim leading / trailing blanks
  while (block.length && block[0] === null) block.shift();
  while (block.length && block[block.length - 1] === null) block.pop();

  const textLines = block.filter((l) => l !== null);
  const blankSeparated = block.length - textLines.length >= textLines.length * 0.5;

  let entries;
  if (blankSeparated) {
    entries = [];
    let current = [];
    for (const l of block) {
      if (l === null) {
        if (current.length) entries.push(current.join(" "));
        current = [];
      } else {
        current.push(l);
      }
    }
    if (current.length) entries.push(current.join(" "));
  } else {
    entries = textLines;
  }

  entries = entries
    .map((e) => e.replace(/\s+/g, " ").trim())
    .filter((e) => e.length > 0 && e.length <= MAX_HEADING_CHARS * 2);

  if (entries.length < 2) return null;

  return { entries, startLine, endLine: i };
}

// ─────────────────────────────────────────────
// Locate one TOC entry as a heading in the body
//
// A heading may be on one line ("CHAPTER 1. Loomings.")
// or split over two ("CHAPTER I." / "Down the Rabbit-Hole").
// It must start after a blank line, so a sentence that
// happens to begin with the same words never matches.
// Returns { line, headingLines } or null.
// ─────────────────────────────────────────────

function nextTextLine(lines, from, maxGap = 3) {
  for (let j = from; j < lines.length && j <= from + maxGap; j++) {
    if (!isBlank(lines[j])) return j;
  }
  return -1;
}

function findHeading(lines, entry, fromLine) {
  const key = headingKey(entry);
  if (!key) return null;

  for (let i = fromLine; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.length > MAX_HEADING_CHARS) continue;
    if (i > 0 && !isBlank(lines[i - 1])) continue;

    const lineKey = headingKey(line);
    if (!lineKey) continue;

    if (lineKey === key) return { line: i, headingLines: [i] };

    // Heading continues on the next line(s)
    if (key.startsWith(lineKey + " ")) {
      const j = nextTextLine(lines, i + 1);
      if (j === -1) continue;

      const joined = headingKey(line + " " + lines[j]);
      if (joined === key) return { line: i, headingLines: [i, j] };

      // Label-only heading — "CHAPTER I." where the TOC says
      // "CHAPTER I. Down the Rabbit-Hole" — still counts
      if (lineKey.split(" ").length <= 3 && /\d|\b[ivxlc]+\b/.test(lineKey)) {
        return { line: i, headingLines: [i] };
      }
    }
  }

  return null;
}

// ─────────────────────────────────────────────
// Unwrap hard-wrapped lines into paragraphs
// Lines inside a paragraph are joined with a space,
// paragraphs stay separated by one blank line.
// ─────────────────────────────────────────────

function unwrapParagraphs(text) {
  return text
    .split(/\n\s*\n+/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

// Gutenberg markup that should never reach a reader
function stripMarkup(text) {
  return text
    .replace(/^\s*\[(Illustration|Picture)[^\]]*\]\s*$/gim, "")
    .replace(/_([^_\n]+(?:\n[^_\n]+)*)_/g, "$1");
}

// ─────────────────────────────────────────────
// Build the chapter structure for chunkText
// [{ chapterNumber, chapterTitle, partTitle,
//    sections: [{ sectionTitle, text }] }]
// ─────────────────────────────────────────────

function buildTextStructure(lines, clean) {
  const toc = findTOC(lines);

  if (!toc) {
    console.log("   ℹ️  No printed Contents list found");
    return null;
  }

  console.log(`   📑 Contents list: ${toc.entries.length} entries (lines ${toc.startLine + 1}–${toc.endLine})`);

  // Locate every entry in order, after the TOC itself
  const found = [];
  let cursor = toc.endLine;
  const missing = [];

  for (const entry of toc.entries) {
    const hit = findHeading(lines, entry, cursor);
    if (!hit) {
      missing.push(entry);
      continue;
    }
    found.push({ title: entry, ...hit });
    cursor = hit.headingLines[hit.headingLines.length - 1] + 1;
  }

  console.log(`   🔎 Headings found in body: ${found.length}/${toc.entries.length}`);
  if (missing.length) {
    console.log(`   ⚠️  Not found: ${missing.slice(0, 5).join(" | ")}${missing.length > 5 ? " …" : ""}`);
  }

  if (found.length < 2 || found.length < toc.entries.length * 0.6) {
    console.log("   ⚠️  Too few headings matched — TOC structure not used");
    return null;
  }

  const chapters = found.map((h, idx) => {
    const bodyStart = h.headingLines[h.headingLines.length - 1] + 1;
    const bodyEnd = idx + 1 < found.length ? found[idx + 1].line : lines.length;

    return {
      chapterNumber: idx + 1,
      chapterTitle: cleanExtractedText(h.title),
      partTitle: null,
      sections: [{ sectionTitle: null, text: clean(lines.slice(bodyStart, bodyEnd).join("\n")) }],
    };
  });

  const totalChars = chapters.reduce((n, c) => n + c.sections[0].text.length, 0) || 1;
  const largest = Math.max(...chapters.map((c) => c.sections[0].text.length));

  return {
    source: "text-file-toc",
    chapters,
    frontMatterEndLine: found[0].line,
    stats: {
      source: "text-file-toc",
      entries: toc.entries.length,
      resolved: found.length,
      parts: 0,
      chapters: chapters.length,
      sections: 0,
      largestChapterShare: +(largest / totalChars).toFixed(3),
    },
  };
}

// ─────────────────────────────────────────────
// FULL TEXT FILE PROCESSING
// ─────────────────────────────────────────────

async function processTextFile(filePath) {
  console.log("\n══════════════════════════════════════");
  console.log(`📄 Processing: ${path.basename(filePath)}`);
  console.log("══════════════════════════════════════");

  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const timer = new StageTimer();
  const metrics = {
    file: path.basename(filePath),
    sourceType: "txt",
    status: "running",
    pdfBytes: fs.statSync(filePath).size,   // original file size (field shared with PDFs)
  };

  try {

    // ── 1. Read file + metadata ─────────────
    const raw = timer.timeSync("Text file read", () => readTextFile(filePath));
    const { header, body, isGutenberg } = splitGutenberg(raw);
    const { title, author, originalLanguage } = readMetadata(header, filePath);

    Object.assign(metrics, { extractedChars: raw.length, extractedBytes: utf8Bytes(raw) });

    console.log(`📕 Title      : ${title}`);
    console.log(`✍️  Author     : ${author}`);
    console.log(`🌐 Language   : ${originalLanguage}`);
    console.log(`📜 Gutenberg  : ${isGutenberg ? "yes — licence header/footer removed" : "no"}`);

    // ── 2. Check duplicate ──────────────────
    const existing = await Book.findOne({ title, author });

    if (existing) {
      console.log(`⚠️  Book already exists in MongoDB`);
      console.log(`🆔 Existing ID: ${existing._id}`);
      metrics.status = "duplicate";
      metrics.stages = timer.stages;
      metrics.totalMs = timer.elapsed();
      printProcessingSummary(metrics);
      existing.$locals.metrics = processingMetricsJSON(metrics);
      return existing;
    }

    // ── 3. Cleaning pipeline (per chapter) ──
    const clean = (segment) =>
      removeRepeatingHeaders(
        cleanExtractedText(unwrapParagraphs(stripMarkup(segment))),
        title,
        author
      )
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    const lines = body.split("\n");

    // ── 4. TOC structure ────────────────────
    console.log("\n🧭 Resolving TOC structure...");
    const structure = timer.timeSync("TOC resolution", () => {
      try {
        return buildTextStructure(lines, clean);
      } catch (err) {
        console.log(`⚠️  TOC structure resolution failed: ${err.message}`);
        return null;
      }
    });

    // Front matter = everything before the first heading
    const frontMatterText = structure
      ? lines.slice(0, structure.frontMatterEndLine).join("\n")
      : "";

    const contentText = timer.timeSync("Text cleaning", () =>
      structure
        ? structure.chapters.map((c) => c.sections[0].text).join("\n\n")
        : clean(body)
    );
    metrics.cleanedChars = contentText.length;
    console.log(`🧹 Cleaned content length: ${contentText.length} chars`);

    // ── 5. Context detection ────────────────
    const detectedContexts = timer.timeSync("Context detection", () => detectContext(contentText) || []);

    // ── 6. Chunking ─────────────────────────
    console.log("\n📚 Starting TOC-based content chunking...");
    const chunks = timer.timeSync("Content chunking", () =>
      chunkText(contentText, 1000, structure
        ? { structure: structure.chapters, source: structure.source }
        : {})
    );

    const tocSource = structure
      ? structure.source
      : chunks.some((c) => c.chapterNumber !== null)
        ? "text"
        : "none";

    metrics.totalChunks = chunks.length;
    metrics.chunkChars = chunks.reduce((n, c) => n + (c.originalText ? c.originalText.length : 0), 0);
    console.log(`📦 Chunks created: ${chunks.length}`);

    // ── 7. Create + save MongoDB document ───
    const volumeInfo = detectVolumeInfo(title);

    const book = new Book({
      title,
      author,
      originalLanguage,
      sourceType: "txt",
      sourceFile: path.basename(filePath),

      volume: volumeInfo.volume,
      volumeTitle: volumeInfo.volumeTitle,
      totalVolumes: volumeInfo.totalVolumes,

      coverText: cleanExtractedText(unwrapParagraphs(stripMarkup(frontMatterText))).slice(0, 2000),
      bookContext: detectedContexts,

      tocSource,
      tocStats: structure ? structure.stats : null,

      chunks,
      translations: [],
    });

    await timer.time("MongoDB save", () => book.save());

    metrics.totalMs = timer.elapsed();
    metrics.stages = [...timer.stages];
    metrics.status = "success";

    console.log(`\n🧠 Context: ${detectedContexts.length ? detectedContexts.join(", ") : "none"}`);
    console.log(`🧭 TOC source: ${tocSource}`);
    console.log(`✅ Saved to MongoDB`);
    console.log(`🆔 Book ID: ${book._id}`);

    metrics.mongo = await measureBookDocument(Book, book._id);

    printProcessingSummary(metrics);
    book.$locals.metrics = processingMetricsJSON(metrics);

    try {
      const stored = { ...book.$locals.metrics, processedAt: new Date() };
      delete stored.status;
      await Book.updateOne({ _id: book._id }, { $set: { processingMetrics: stored } });
      book.processingMetrics = stored;
      console.log("📊 Processing metrics saved to MongoDB");
    } catch (err) {
      console.log(`⚠️  Could not save processing metrics: ${err.message}`);
    }

    return book;

  } catch (err) {
    metrics.status = "failed";
    metrics.error = err.message;
    metrics.stages = [...timer.stages];
    metrics.totalMs = timer.elapsed();
    printProcessingSummary(metrics);
    err.metrics = processingMetricsJSON(metrics);
    throw err;
  }
}

// ─────────────────────────────────────────────
// Upload all .txt files in a folder
// ─────────────────────────────────────────────

async function uploadAllTextFiles(folderPath) {
  if (!fs.existsSync(folderPath)) {
    throw new Error(`Folder not found: ${folderPath}`);
  }

  const files = fs
    .readdirSync(folderPath)
    .filter((file) => path.extname(file).toLowerCase() === ".txt");

  if (files.length === 0) {
    console.log("⚠️  No .txt files found.");
    return [];
  }

  console.log(`\n📚 Found ${files.length} text file(s)`);

  const batchTimer = new StageTimer();
  const results = [];

  for (const file of files) {
    try {
      const book = await processTextFile(path.join(folderPath, file));
      results.push({
        file,
        status: "success",
        bookId: book._id,
        title: book.title,
        author: book.author,
        tocSource: book.tocSource,
        chunks: book.chunks ? book.chunks.length : 0,
        metrics: book.$locals.metrics || null,
      });
    } catch (err) {
      console.error(`❌ Failed: ${file}`);
      console.error(`   ${err.message}`);
      results.push({ file, status: "failed", error: err.message, metrics: err.metrics || null });
    }
  }

  console.log("\n✅ Batch processing completed.");
  console.log(`⏱️  Batch time: ${formatDuration(batchTimer.elapsed())} for ${files.length} file(s)`);

  return results;
}

module.exports = {
  processTextFile,
  uploadAllTextFiles,
  buildTextStructure,
  splitGutenberg,
  readMetadata,
  readTextFile,
};
