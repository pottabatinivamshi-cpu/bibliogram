// utils/ocrExtract.js
// ─────────────────────────────────────────────
// OCR fallback for scanned PDF pages
// Used when a page has no text layer
// (scanned covers, front matter, whole books)
//
// Install once:
//   npm install tesseract.js canvas pdfjs-dist@3.11.174
//
// pdfjs-dist is pinned to v3: v4+ ships ES modules
// only and cannot be loaded with require().
//
// The heavy packages are loaded only when OCR is
// actually needed, so normal uploads never fail
// because of a missing OCR dependency.
// ─────────────────────────────────────────────
 
const fs = require("fs");
 
let deps = null;
 
function loadDeps() {
  if (deps) return deps;
  try {
    const { createWorker } = require("tesseract.js");
    const pdfjsLib = require("pdfjs-dist/legacy/build/pdf.js");
    const { createCanvas } = require("canvas");
    deps = { createWorker, pdfjsLib, createCanvas };
    return deps;
  } catch (err) {
    throw new Error(
      "OCR packages missing — run: npm install tesseract.js canvas pdfjs-dist@3.11.174 " +
      `(${err.message})`
    );
  }
}
 
// ─────────────────────────────────────────────
// Render one PDF page → PNG buffer
// scale 2.0 gives good OCR accuracy
// ─────────────────────────────────────────────
 
async function renderPageToBuffer(pdf, pageNum) {
  const { createCanvas } = loadDeps();
  const page = await pdf.getPage(pageNum);
 
  const viewport = page.getViewport({ scale: 2.0 });
  const canvas = createCanvas(viewport.width, viewport.height);
  const ctx = canvas.getContext("2d");
 
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toBuffer("image/png");
}
 
// ─────────────────────────────────────────────
// OCR a range of pages (1-indexed, inclusive)
// lang: "eng" by default — e.g. "eng+hin" for mixed books
// Output format per page:
//   --- Page N ---
//   <text>
// ─────────────────────────────────────────────
 
async function ocrPages(pdfPath, startPage, endPage, lang = "eng") {
  if (!fs.existsSync(pdfPath)) {
    throw new Error(`OCR: File not found: ${pdfPath}`);
  }
 
  const { createWorker, pdfjsLib } = loadDeps();
 
  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
 
  const last = Math.min(endPage, pdf.numPages);
  const worker = await createWorker(lang);
  let fullText = "";
 
  try {
    for (let i = startPage; i <= last; i++) {
      try {
        console.log(`🔍 OCR scanning page ${i}...`);
        const imgBuffer = await renderPageToBuffer(pdf, i);
        const { data: { text } } = await worker.recognize(imgBuffer);
        fullText += `\n--- Page ${i} ---\n` + text;
      } catch (err) {
        console.log(`⚠️  OCR failed on page ${i}: ${err.message}`);
      }
    }
  } finally {
    await worker.terminate();
    try { await pdf.destroy(); } catch (e) { /* ignore */ }
  }
 
  return fullText.trim();
}
 
// ─────────────────────────────────────────────
// Does a page have a real text layer?
// ─────────────────────────────────────────────
 
function hasTextLayer(pageText) {
  if (!pageText) return false;
  const cleaned = pageText.replace(/\s+/g, "").trim();
  return cleaned.length > 30;
}
 
module.exports = { ocrPages, hasTextLayer };