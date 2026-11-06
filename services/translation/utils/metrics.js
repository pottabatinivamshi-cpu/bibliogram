// utils/metrics.js
// ─────────────────────────────────────────────
// Runtime metrics: timers, sizes and summaries
// for PDF processing and translation.
// No new dependencies — uses Node's perf_hooks
// and the BSON library that ships with mongoose.
// ─────────────────────────────────────────────

const { performance } = require("perf_hooks");
const mongoose = require("mongoose");

const MONGO_DOC_LIMIT = 16 * 1024 * 1024; // MongoDB's 16 MB document limit

const now = () => performance.now();

// 845 → "845 ms" · 18450 → "18.45 seconds" · 155000 → "2 min 35 sec"
function formatDuration(ms) {
  if (ms == null || Number.isNaN(ms)) return "n/a";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(2)} seconds`;
  const min = Math.floor(s / 60);
  const sec = Math.round(s - min * 60);
  return `${min} min ${sec} sec`;
}

// 4456448 → "4.25 MB (4352.00 KB)"
function formatBytes(bytes) {
  if (bytes == null || Number.isNaN(bytes)) return "n/a";
  const kb = bytes / 1024;
  const mb = kb / 1024;
  if (mb >= 1) return `${mb.toFixed(2)} MB (${kb.toFixed(2)} KB)`;
  return `${kb.toFixed(2)} KB (${bytes.toLocaleString("en-US")} bytes)`;
}

const formatNumber = (n) => (n == null ? "n/a" : Number(n).toLocaleString("en-US"));
const utf8Bytes = (str) => Buffer.byteLength(String(str || ""), "utf8");
const seconds = (ms) => (ms == null ? null : +(ms / 1000).toFixed(3));

// ─────────────────────────────────────────────
// Stage timer
//   const t = new StageTimer();
//   const x = await t.time("PDF text extraction", () => extract());
//   t.elapsed()  → total ms since creation
// Each stage is recorded even if it throws.
// ─────────────────────────────────────────────
class StageTimer {
  constructor() {
    this.startedAt = now();
    this.stages = [];
  }

  async time(name, fn) {
    const t = now();
    try {
      return await fn();
    } finally {
      this.stages.push({ name, ms: now() - t });
    }
  }

  timeSync(name, fn) {
    const t = now();
    try {
      return fn();
    } finally {
      this.stages.push({ name, ms: now() - t });
    }
  }

  stage(name) {
    const s = this.stages.find((x) => x.name === name);
    return s ? s.ms : null;
  }

  elapsed() {
    return now() - this.startedAt;
  }
}

// ─────────────────────────────────────────────
// Actual size of a saved book document.
//
// Chunks are EMBEDDED in the book document (not a
// separate collection), so the document size already
// includes them — chunk size is reported as a share
// of it, never added on top.
//
// 1st choice: MongoDB's own $bsonSize (MongoDB 4.4+)
// Fallback:   BSON.calculateObjectSize on the client
// ─────────────────────────────────────────────
async function measureBookDocument(Model, id) {
  try {
    const [row] = await Model.aggregate([
      { $match: { _id: new mongoose.Types.ObjectId(String(id)) } },
      {
        $project: {
          documentBytes: { $bsonSize: "$$ROOT" },
          chunksBytes: { $bsonSize: { chunks: { $ifNull: ["$chunks", []] } } },
          bookTranslationsBytes: { $bsonSize: { t: { $ifNull: ["$translations", []] } } },
        },
      },
    ]);
    if (row) {
      return {
        method: "MongoDB $bsonSize",
        documentBytes: row.documentBytes,
        chunksBytes: row.chunksBytes,
        bookTranslationsBytes: row.bookTranslationsBytes,
        limitShare: row.documentBytes / MONGO_DOC_LIMIT,
      };
    }
  } catch (err) {
    // $bsonSize not supported (MongoDB < 4.4) → fall back below
  }

  try {
    const BSON = mongoose.mongo && mongoose.mongo.BSON;
    if (!BSON || typeof BSON.calculateObjectSize !== "function") return null;
    const doc = await Model.findById(id).lean();
    if (!doc) return null;
    const documentBytes = BSON.calculateObjectSize(doc);
    return {
      method: "BSON.calculateObjectSize (client)",
      documentBytes,
      chunksBytes: BSON.calculateObjectSize({ chunks: doc.chunks || [] }),
      bookTranslationsBytes: BSON.calculateObjectSize({ t: doc.translations || [] }),
      limitShare: documentBytes / MONGO_DOC_LIMIT,
    };
  } catch (err) {
    return null;
  }
}

// ─────────────────────────────────────────────
// Terminal summaries
// ─────────────────────────────────────────────
const row = (label, value) => console.log(`${label.padEnd(26)}: ${value}`);

function printProcessingSummary(m) {
  console.log("\n══════════════════════════════════════");
  console.log(`📊 ${m.sourceType === "txt" ? "TEXT FILE" : "PDF"} PROCESSING SUMMARY${m.status === "failed" ? " (FAILED)" : ""}`);
  console.log("══════════════════════════════════════");

  if (m.file) row("📄 File", m.file);
  if (m.status === "duplicate") row("⚠️  Status", "Already in MongoDB — nothing saved");
  if (m.status === "failed") row("❌ Error", m.error);

  console.log("\n── Size ───────────────────────────────");
  row(m.sourceType === "txt" ? "📦 Original file size" : "📦 Original PDF size", formatBytes(m.pdfBytes));
  if (m.totalPages != null) row("📄 Total pages", formatNumber(m.totalPages));
  if (m.extractedChars != null) {
    row("🔤 Extracted text", `${formatNumber(m.extractedChars)} characters`);
    row("🔤 Extracted text", formatBytes(m.extractedBytes));
  }
  if (m.cleanedChars != null) row("🧹 Cleaned content", `${formatNumber(m.cleanedChars)} characters`);
  if (m.totalChunks != null) {
    row("🧩 Total chunks", formatNumber(m.totalChunks));
    row("🧩 Characters in chunks", formatNumber(m.chunkChars));
  }
  if (m.mongo) {
    row("🍃 MongoDB document", `${formatBytes(m.mongo.documentBytes)} (${(m.mongo.limitShare * 100).toFixed(1)}% of 16 MB limit)`);
    row("   ↳ embedded chunks", `${formatBytes(m.mongo.chunksBytes)} (included above)`);
    row("   ↳ measured with", m.mongo.method);
  }

  console.log("\n── Time ───────────────────────────────");
  for (const s of m.stages || []) row(`⏱️  ${s.name}`, formatDuration(s.ms));
  row("⏱️  TOTAL PROCESSING TIME", formatDuration(m.totalMs));
  console.log("══════════════════════════════════════\n");
}

function printTranslationSummary(m) {
  console.log("\n══════════════════════════════════════");
  console.log(`🌐 TRANSLATION SUMMARY — "${m.language}"${m.status === "failed" ? " (FAILED)" : ""}`);
  console.log("══════════════════════════════════════");
  if (m.status === "failed") row("❌ Error", m.error);
  row("📚 Total chunks in book", formatNumber(m.chunksTotal));
  row("⚡ Already cached (skipped)", formatNumber(m.chunksFromCache));
  row("📨 Chunks requested", formatNumber(m.chunksRequested));
  row("✅ Chunks translated", formatNumber(m.chunksTranslated));
  row("❌ Chunks failed", formatNumber(m.chunksFailed));
  if (m.chunksUnsaved) row("⚠️  Translated, NOT saved", formatNumber(m.chunksUnsaved));
  row("⏱️  Translation time", formatDuration(m.translationMs));
  row("💾 MongoDB save time", formatDuration(m.saveMs));
  row("⏱️  TOTAL TIME", formatDuration(m.totalMs));
  row(
    "📈 Average per chunk",
    m.chunksTranslated > 0 ? formatDuration(m.translationMs / m.chunksTranslated) : "n/a (nothing translated)"
  );
  console.log("══════════════════════════════════════\n");
}

// Compact numbers for JSON responses (seconds, bytes)
function processingMetricsJSON(m) {
  return {
    status: m.status,
    pdfBytes: m.pdfBytes,
    pdfMB: m.pdfBytes != null ? +(m.pdfBytes / 1024 / 1024).toFixed(2) : null,
    totalPages: m.totalPages ?? null,
    extractedChars: m.extractedChars ?? null,
    extractedBytes: m.extractedBytes ?? null,
    cleanedChars: m.cleanedChars ?? null,
    totalChunks: m.totalChunks ?? null,
    chunkChars: m.chunkChars ?? null,
    mongoDocumentBytes: m.mongo ? m.mongo.documentBytes : null,
    mongoChunksBytes: m.mongo ? m.mongo.chunksBytes : null,
    stagesSeconds: Object.fromEntries((m.stages || []).map((s) => [s.name, seconds(s.ms)])),
    totalSeconds: seconds(m.totalMs),
  };
}

function translationMetricsJSON(m) {
  return {
    status: m.status,
    chunksTotal: m.chunksTotal,
    chunksFromCache: m.chunksFromCache,
    chunksRequested: m.chunksRequested,
    chunksTranslated: m.chunksTranslated,
    chunksFailed: m.chunksFailed,
    ...(m.chunksUnsaved ? { chunksTranslatedButNotSaved: m.chunksUnsaved } : {}),
    translationSeconds: seconds(m.translationMs),
    saveSeconds: seconds(m.saveMs),
    totalSeconds: seconds(m.totalMs),
    averageSecondsPerChunk: m.chunksTranslated > 0 ? seconds(m.translationMs / m.chunksTranslated) : null,
  };
}

module.exports = {
  now,
  StageTimer,
  formatDuration,
  formatBytes,
  utf8Bytes,
  measureBookDocument,
  printProcessingSummary,
  printTranslationSummary,
  processingMetricsJSON,
  translationMetricsJSON,
};