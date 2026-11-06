// const mongoose = require("mongoose");
 
// // Per-chunk translation (one entry per language)
// const chunkTranslationSchema = new mongoose.Schema({
//   language: String,
//   text: String,
// });
 
// // One chunk of the book (~1000 chars)
// const chunkSchema = new mongoose.Schema({
//   chunkIndex: Number,
//   chapterNumber: { type: Number, default: null },  // null = no TOC detected
//   chapterTitle: { type: String, default: null },
//   partTitle: { type: String, default: null },      // e.g. "Part I"
//   sectionTitle: { type: String, default: null },   // e.g. "Production Log – Entry 1"
//   originalText: String,
//   translations: [chunkTranslationSchema],
// });
 
// // Full-book translation (optional, for caching the whole book at once)
// const bookTranslationSchema = new mongoose.Schema({
//   language: String,
//   translatedText: String,
//   createdAt: { type: Date, default: Date.now },
// });
 
// // The main Book document
// const bookSchema = new mongoose.Schema({
//   title: { type: String, required: true },
//   author: { type: String, default: "Unknown" },
//   originalLanguage: { type: String, default: "en" },
 
//   // e.g. ["islamic_mughal", "military_warfare"]
//   bookContext: { type: Array, default: [] },
 
//   coverImagePath: { type: String, default: null },
 
//   volume: { type: Number, default: null },        // e.g. 1, 2, 3
//   part: { type: String, default: null },          // e.g. "Part One", "Part A"
//   volumeTitle: { type: String, default: null },   // e.g. "The Early Years"
//   totalVolumes: { type: Number, default: null },  // e.g. 3 (if book has 3 volumes)
//   totalPages: { type: Number, default: 0 },
 
//   // Where the chapter structure came from:
//   // "outline" | "links" | "printed-page-numbers" | "text" | "none"
//   tocSource: { type: String, default: null },
 
//   // Segmentation stats (entries, resolved, chapters, sections…)
//   tocStats: { type: mongoose.Schema.Types.Mixed, default: null },
 
//   uploadedAt: { type: Date, default: Date.now },
//   translations: [bookTranslationSchema],    // book-level cache
//   chunks: [chunkSchema],
//   coverText: { type: String, default: "" },
// });
 
// module.exports = mongoose.model("Book", bookSchema);

const mongoose = require("mongoose");

// Per-chunk translation (one entry per language)
const chunkTranslationSchema = new mongoose.Schema({
  language: String,
  text: String,
});

// One chunk of the book (~1000 chars)
const chunkSchema = new mongoose.Schema({
  chunkIndex: Number,
  chapterNumber: { type: Number, default: null },  // null = no TOC detected
  chapterTitle: { type: String, default: null },
  partTitle: { type: String, default: null },      // e.g. "Part I"
  sectionTitle: { type: String, default: null },   // e.g. "Production Log – Entry 1"
  originalText: String,
  translations: [chunkTranslationSchema],
});

// Measured once per upload (see utils/metrics.js).
// Sizes in bytes, times in seconds. null on books
// uploaded before this field existed.
const processingMetricsSchema = new mongoose.Schema(
  {
    processedAt: { type: Date, default: Date.now },
    pdfBytes: Number,              // original file size (fs.stat)
    pdfMB: Number,
    totalPages: Number,
    extractedChars: Number,        // raw text from all pages
    extractedBytes: Number,        // same text, UTF-8 bytes
    cleanedChars: Number,          // after cleaning, before chunking
    totalChunks: Number,
    chunkChars: Number,            // characters across all chunks
    mongoDocumentBytes: Number,    // whole book document ($bsonSize)
    mongoChunksBytes: Number,      // embedded chunks — part of the above
    stagesSeconds: { type: Map, of: Number },   // "PDF text extraction" → 4.21 …
    totalSeconds: Number,          // upload start → MongoDB save done
  },
  { _id: false }
);

// Full-book translation (optional, for caching the whole book at once)
const bookTranslationSchema = new mongoose.Schema({
  language: String,
  translatedText: String,
  createdAt: { type: Date, default: Date.now },
});

// The main Book document
const bookSchema = new mongoose.Schema({
  title: { type: String, required: true },
  author: { type: String, default: "Unknown" },
  originalLanguage: { type: String, default: "en" },

  // e.g. ["islamic_mughal", "military_warfare"]
  bookContext: { type: Array, default: [] },

  coverImagePath: { type: String, default: null },

  // Where the book came from: "pdf" | "txt"
  sourceType: { type: String, default: "pdf" },
  sourceFile: { type: String, default: null },    // original file name

  // Id of the same book in the Books DB catalog (e.g. "gutenberg-1342"), null for uploaded files
  catalogId: { type: String, default: null, index: true },

  volume: { type: Number, default: null },        // e.g. 1, 2, 3
  part: { type: String, default: null },          // e.g. "Part One", "Part A"
  volumeTitle: { type: String, default: null },   // e.g. "The Early Years"
  totalVolumes: { type: Number, default: null },  // e.g. 3 (if book has 3 volumes)
  totalPages: { type: Number, default: 0 },

  // Where the chapter structure came from:
  // "outline" | "links" | "printed-page-numbers" | "text" | "none"
  tocSource: { type: String, default: null },

  // Segmentation stats (entries, resolved, chapters, sections…)
  tocStats: { type: mongoose.Schema.Types.Mixed, default: null },

  // Upload metrics: sizes + time per processing stage
  processingMetrics: { type: processingMetricsSchema, default: null },

  uploadedAt: { type: Date, default: Date.now },
  translations: [bookTranslationSchema],    // book-level cache
  chunks: [chunkSchema],
  coverText: { type: String, default: "" },
});

module.exports = mongoose.model("Book", bookSchema);