// const fs = require("fs");
// const path = require("path");
 
// // pdf-parse ships its own copy of pdf.js — we use it directly
// // so one pass gives us text, metadata, outline and links.
// // (No new package needed.)
// const PDFJS = require("pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js");
// PDFJS.disableWorker = true;

// const chunkText = require("../utils/chunkText");
// const Book = require("../models/Book");
// const { detectContext } = require("../utils/contextDetector");
// const { ocrPages, hasTextLayer } = require("../utils/ocrExtract");
// const {
//   buildStructure,
//   entriesFromPrintedTOC,
//   indentLevels,
// } = require("../utils/tocParser");
 
// // How many leading pages to scan for a clickable TOC
// const TOC_SCAN_PAGES = 40;
 
// // ─────────────────────────────────────────────
// // Collapse letter-spaced text
// // "C o n t e n t s" → "Contents"
// // Used ONLY for detection — never rewrites body text.
// // ─────────────────────────────────────────────
 
// function collapseLetterSpacing(text) {
//   return text.replace(/\b(\w)(?: (\w)){2,}\b/g, (match) => {
//     const tokens = match.split(" ");
//     if (tokens.every((t) => t.length === 1)) return tokens.join("");
//     return match;
//   });
// }
 
// // ─────────────────────────────────────────────
// // Normalize typographic quotes / ellipsis
// // ’ → '   “ ” → "   … → ...
// // ─────────────────────────────────────────────
 
// function normalizeTypography(text) {
//   return String(text || "")
//     .replace(/[‘’‚‛′ʼ]/g, "'")
//     .replace(/[“”„‟″]/g, '"')
//     .replace(/…/g, "...")
//     .replace(/ /g, " ");
// }
 
// // ─────────────────────────────────────────────
// // Position-aware page text builder
// //
// // Reads each text item's x/y position:
// //   • y changes          → new line
// //   • gap > ~0.18 em     → word space
// //   • smaller gap        → same word
// // Fixes "P i p p a", "i n", "brot her" and merged
// // lines like "2017Production Log – Entry 1Interview".
// //
// // Returns { text, lines } where each line keeps its
// // x / y / fontSize — needed to split chapters that
// // start mid-page and to read TOC indentation.
// // ─────────────────────────────────────────────
 
// function buildPageText(textContent) {
//   // ── 1. Group items into visual lines by y position ──
//   const rawLines = [];
//   let current = null;
 
//   for (const item of textContent.items) {
//     const str = item.str;
//     if (!str) continue;
 
//     const t = item.transform || [1, 0, 0, 1, 0, 0];
//     const fontSize = Math.hypot(t[2], t[3]) || Math.abs(t[0]) || item.height || 10;
//     const entry = {
//       str,
//       x: t[4],
//       y: t[5],
//       width: item.width || 0,
//       fontSize,
//       rtl: item.dir === "rtl",
//     };
 
//     if (!str.trim()) {
//       // whitespace-only item → explicit space marker on current line
//       if (current) current.items.push({ ...entry, space: true });
//       continue;
//     }
 
//     const tolerance = current ? Math.max(fontSize, current.fontSize) * 0.5 : 0;
//     if (current && Math.abs(entry.y - current.y) <= tolerance) {
//       current.items.push(entry);
//       if (fontSize > current.fontSize) current.fontSize = fontSize;
//     } else {
//       current = { y: entry.y, fontSize, items: [entry] };
//       rawLines.push(current);
//     }
//   }
 
//   // ── 2. Within each line: order left→right (or right→left
//   //       for RTL scripts), then join using the gaps ──
//   const lines = [];
//   for (const raw of rawLines) {
//     const visible = raw.items.filter((it) => !it.space);
//     if (visible.length === 0) continue;
 
//     const rtl = visible.filter((it) => it.rtl).length > visible.length / 2;
//     const ordered = [...raw.items].sort((a, b) => (rtl ? b.x - a.x : a.x - b.x));
 
//     let text = "";
//     let prev = null;
//     for (const it of ordered) {
//       if (it.space) {
//         if (text && !/ $/.test(text)) text += " ";
//         continue;
//       }
//       if (prev) {
//         const gap = rtl ? prev.x - (it.x + it.width) : it.x - (prev.x + prev.width);
//         const threshold = Math.min(it.fontSize, prev.fontSize) * 0.18;
//         if (gap > threshold && !/ $/.test(text) && !/^\s/.test(it.str)) text += " ";
//       }
//       text += it.str;
//       prev = it;
//     }
 
//     text = text.replace(/[ \t]+$/, "");
//     if (!text.trim()) continue;
 
//     const startX = rtl
//       ? Math.max(...visible.map((it) => it.x + it.width))
//       : Math.min(...visible.map((it) => it.x));
 
//     lines.push({ text, x: startX, y: raw.y, fontSize: raw.fontSize });
//   }
 
//   return {
//     text: lines.map((l) => l.text).join("\n").trim(),
//     lines,
//   };
// }
 
// // Plain text → line objects (for OCR'd pages: no positions)
// function linesFromText(text) {
//   return String(text || "")
//     .split("\n")
//     .filter((t) => t.trim())
//     .map((t) => ({ text: t, x: null, y: null, fontSize: 10 }));
// }
 
// // ─────────────────────────────────────────────
// // Resolve a PDF destination → { pageIndex, top }
// // ─────────────────────────────────────────────
 
// async function resolveDest(doc, dest) {
//   try {
//     if (typeof dest === "string") dest = await doc.getDestination(dest);
//     if (!Array.isArray(dest) || dest.length === 0) return null;
 
//     const ref = dest[0];
//     let pageIndex = null;
//     if (typeof ref === "number") pageIndex = ref;
//     else if (ref && typeof ref === "object") pageIndex = await doc.getPageIndex(ref);
//     if (!Number.isInteger(pageIndex)) return null;
 
//     let top = null;
//     const kind = dest[1] && dest[1].name;
//     if (kind === "XYZ" && typeof dest[3] === "number") top = dest[3];
//     else if ((kind === "FitH" || kind === "FitBH") && typeof dest[2] === "number") top = dest[2];
 
//     return { pageIndex, top };
//   } catch (e) {
//     return null;
//   }
// }
 
// // ─────────────────────────────────────────────
// // Tier 1 — Outline (bookmarks)
// // Flattened in order with nesting depth.
// // ─────────────────────────────────────────────
 
// async function readOutline(doc) {
//   let outline = null;
//   try {
//     outline = await doc.getOutline();
//   } catch (e) {
//     return [];
//   }
//   if (!outline || outline.length === 0) return [];
 
//   const entries = [];
//   const walk = async (items, depth) => {
//     for (const item of items || []) {
//       if (item.dest) {
//         const target = await resolveDest(doc, item.dest);
//         entries.push({
//           title: normalizeTypography(item.title || "").trim(),
//           pageIndex: target ? target.pageIndex : null,
//           top: target ? target.top : null,
//           depth,
//         });
//       }
//       await walk(item.items, depth + 1);
//     }
//   };
//   await walk(outline, 0);
//   return entries;
// }
 
// // ─────────────────────────────────────────────
// // Tier 2 — Clickable TOC links
// //
// // Reads link boxes on the Contents pages: the text
// // under each box is the title, the box's x position
// // is the indentation, and its target is the page.
// // ─────────────────────────────────────────────
 
// async function readTOCLinks(doc, pageLinkData) {
//   // Resolve every internal link on the scanned pages
//   const perPage = [];
//   for (const { pageIndex, links, rawItems } of pageLinkData) {
//     const resolved = [];
//     for (const link of links) {
//       const target = await resolveDest(doc, link.dest);
//       if (!target) continue;
 
//       // Text under the link box
//       const [x1, y1, x2, y2] = link.rect;
//       const inside = rawItems.filter((it) => {
//         const t = it.transform || [1, 0, 0, 1, 0, 0];
//         const ix = t[4];
//         const iy = t[5];
//         const iw = it.width || 0;
//         return iy >= y1 - 3 && iy <= y2 + 3 && ix < x2 + 2 && ix + iw > x1 - 2;
//       });
//       const title = buildPageText({ items: inside }).text.replace(/\n/g, " ").trim();
//       if (!title) continue;
 
//       // Indentation = where the title TEXT starts on its first line.
//       // (A wrapped entry's box spans two lines, so its left edge
//       //  comes from the second line, not from the title start.)
//       const visible = inside.filter((it) => it.str && it.str.trim());
//       const firstY = Math.max(...visible.map((it) => it.transform[5]));
//       const textX = Math.min(
//         ...visible
//           .filter((it) => Math.abs(it.transform[5] - firstY) < 3)
//           .map((it) => it.transform[4])
//       );
 
//       resolved.push({
//         title,
//         x: Number.isFinite(textX) ? textX : x1,
//         yTop: y2,
//         ...target,
//         tocPage: pageIndex,
//       });
//     }
//     perPage.push({ pageIndex, links: resolved });
//   }
 
//   // TOC = longest run of consecutive pages that carry links
//   // (first page needs ≥ 5 links, following pages ≥ 2)
//   let bestRun = [];
//   let run = [];
//   for (const page of perPage) {
//     const n = page.links.length;
//     const continues = run.length > 0 && page.pageIndex === run[run.length - 1].pageIndex + 1 && n >= 2;
//     if (continues) run.push(page);
//     else run = n >= 5 ? [page] : [];
//     const total = run.reduce((s, p) => s + p.links.length, 0);
//     const bestTotal = bestRun.reduce((s, p) => s + p.links.length, 0);
//     if (total > bestTotal) bestRun = [...run];
//   }
//   if (bestRun.length === 0) return [];
 
//   // Reading order: page, then top → bottom, then left → right
//   const links = bestRun
//     .flatMap((p) => p.links)
//     .sort((a, b) => a.tocPage - b.tocPage || b.yTop - a.yTop || a.x - b.x);
 
//   // Merge wrapped entries: a second link box with the same target
//   // that is either indented differently (hanging wrap) or starts
//   // lowercase. Two entries at the SAME indent are kept separate,
//   // even when they point at the same page.
//   const merged = [];
//   for (const l of links) {
//     const last = merged[merged.length - 1];
//     const sameTarget = last && last.pageIndex === l.pageIndex && last.top === l.top;
//     const looksWrapped = last && (Math.abs(l.x - last.lineX) > 3 || /^[a-z]/.test(l.title));
//     if (sameTarget && looksWrapped) {
//       last.title = `${last.title} ${l.title}`.replace(/\s+/g, " ");
//       continue;
//     }
//     merged.push({ ...l, lineX: l.x });
//   }
 
//   const levelOf = indentLevels(merged.map((m) => m.x));
//   return merged.map((m) => ({
//     title: normalizeTypography(m.title),
//     pageIndex: m.pageIndex,
//     top: m.top,
//     depth: levelOf ? levelOf(m.x) : 0,
//   }));
// }
 
// // ─────────────────────────────────────────────
// // Extract metadata + text + TOC sources in ONE pass
// // ─────────────────────────────────────────────
 
// async function extractBookData(filePath) {
//   if (!fs.existsSync(filePath)) {
//     throw new Error(`File not found: ${filePath}`);
//   }
 
//   const dataBuffer = fs.readFileSync(filePath);
//   const doc = await PDFJS.getDocument(dataBuffer);
 
//   try {
//     let info = {};
//     try {
//       const meta = await doc.getMetadata();
//       info = (meta && meta.info) || {};
//     } catch (e) {
//       info = {};
//     }
 
//     const totalPages = doc.numPages;
//     const pages = [];
//     const pageLines = [];
//     const pageLinkData = [];
 
//     for (let p = 1; p <= totalPages; p++) {
//       const page = await doc.getPage(p);
//       const textContent = await page.getTextContent({
//         normalizeWhitespace: false,
//         disableCombineTextItems: false,
//       });
 
//       const built = buildPageText(textContent);
//       pages.push(built.text);
//       pageLines.push(built.lines);
 
//       if (p <= TOC_SCAN_PAGES) {
//         let annotations = [];
//         try {
//           annotations = await page.getAnnotations();
//         } catch (e) {
//           annotations = [];
//         }
//         const links = annotations.filter((a) => a.subtype === "Link" && a.dest && a.rect);
//         if (links.length) {
//           pageLinkData.push({ pageIndex: p - 1, links, rawItems: textContent.items });
//         }
//       }
//     }
 
//     const outline = await readOutline(doc);
//     const tocLinks = await readTOCLinks(doc, pageLinkData);
 
//     let title =
//       (info.Title && String(info.Title).trim()) ||
//       path.basename(filePath, path.extname(filePath));
 
//     let author =
//       (info.Author && String(info.Author).trim()) ||
//       "Unknown";
 
//     // ── OCR fallback for scanned front matter ──
//     const frontPagesHaveText = pages
//       .slice(0, 5)
//       .some((p) => hasTextLayer(p));
 
//     const metadataMissing =
//       title === path.basename(filePath, path.extname(filePath)) ||
//       author === "Unknown";
 
//     if (metadataMissing && !frontPagesHaveText) {
//       console.log("⚠️  Front matter appears scanned — trying OCR...");
//       try {
//         // Scan up to 15 pages to match detectFrontMatter's cap
//         const ocrText = await ocrPages(filePath, 1, Math.min(15, totalPages));
 
//         if (ocrText) {
//           if (title === path.basename(filePath, path.extname(filePath))) {
//             const titleMatch = ocrText.match(/^([A-Z][A-Za-z\s'':,-]{4,59})\s*$/m);
//             if (titleMatch) {
//               title = titleMatch[1].trim();
//               console.log(`📕 OCR recovered title: ${title}`);
//             }
//           }
 
//           if (author === "Unknown") {
//             const authorMatch = ocrText.match(
//               /\b(?:by|BY|By)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)/
//             );
//             if (authorMatch) {
//               author = authorMatch[1].trim();
//               console.log(`✍️  OCR recovered author: ${author}`);
//             }
//           }
 
//           // Put OCR text back into scanned pages so front matter
//           // and TOC detection can read them
//           const pageMatches = [
//             ...ocrText.matchAll(/--- Page (\d+) ---\n([\s\S]*?)(?=--- Page \d+ ---|$)/g),
//           ];
//           for (const m of pageMatches) {
//             const i = parseInt(m[1]) - 1;
//             if (!hasTextLayer(pages[i])) {
//               pages[i] = m[2].trim();
//               pageLines[i] = linesFromText(pages[i]);
//               console.log(`🔁 Replaced scanned page ${i + 1} with OCR text`);
//             }
//           }
//         }
//       } catch (err) {
//         console.log(`⚠️  OCR fallback failed: ${err.message}`);
//       }
//     }
 
//     return {
//       title,
//       author,
//       totalPages,
//       pages,
//       pageLines,
//       outline,
//       tocLinks,
//     };
//   } finally {
//     try { await doc.destroy(); } catch (e) { /* ignore */ }
//   }
// }
 
// // ─────────────────────────────────────────────
// // Detect volume information
// // ─────────────────────────────────────────────
 
// function detectVolumeInfo(title) {
//   const info = {
//     volume: null,
//     volumeTitle: null,
//     totalVolumes: null,
//   };
 
//   if (!title) return info;
 
//   const volMatch = title.match(
//     /\bvol(?:ume)?\.?\s*([IVXivx]+|\d+)\b/i
//   );
 
//   if (!volMatch) return info;
 
//   const raw = volMatch[1];
 
//   const romanMap = {
//     I: 1, II: 2, III: 3, IV: 4, V: 5,
//     VI: 6, VII: 7, VIII: 8, IX: 9, X: 10,
//     XI: 11, XII: 12, XIII: 13, XIV: 14, XV: 15,
//     XVI: 16, XVII: 17, XVIII: 18, XIX: 19, XX: 20,
//     XXI: 21, XXII: 22, XXIII: 23, XXIV: 24, XXV: 25,
//     XXX: 30,
//   };
 
//   const upper = raw.toUpperCase();
 
//   info.volume =
//     romanMap[upper] ||
//     parseInt(raw, 10) ||
//     null;
 
//   info.volumeTitle = title.trim();
 
//   return info;
// }
 
// // ─────────────────────────────────────────────
// // Detect front matter
// // Keyword detection + 15-page cap.
// // ─────────────────────────────────────────────
 
// function detectFrontMatter(pages) {
//   const frontMatterKeywords = [
//     "copyright",
//     "table of contents",
//     "contents",
//     "preface",
//     "foreword",
//     "introduction",
//     "acknowledgements",
//     "acknowledgments",
//     "dedication",
//     "title page",
//     "published by",
//     "translator",
//     "isbn",
//     "all rights reserved",
//   ];
 
//   let lastFrontMatterPage = -1;
//   const scanLimit = Math.min(pages.length, 15);
 
//   for (let i = 0; i < scanLimit; i++) {
//     const page = pages[i] || "";
//     const lower = collapseLetterSpacing(page).toLowerCase();
 
//     const hasFrontMatterKeyword =
//       frontMatterKeywords.some(keyword =>
//         lower.includes(keyword)
//       );
 
//     if (hasFrontMatterKeyword) {
//       lastFrontMatterPage = i;
//       continue;
//     }
 
//     const looksLikeChapter =
//       /\bchapter\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/i.test(page);
 
//     if (looksLikeChapter) {
//       break;
//     }
 
//     if (page.length > 800) {
//       break;
//     }
//   }
 
//   if (lastFrontMatterPage < 0) {
//     return {
//       startPage: 0,
//       endPage: 0,
//       pages: [],
//       text: "",
//     };
//   }
 
//   const frontMatterPages = pages.slice(
//     0,
//     lastFrontMatterPage + 1
//   );
 
//   return {
//     startPage: 0,
//     endPage: lastFrontMatterPage + 1,
//     pages: frontMatterPages,
//     text: frontMatterPages.join("\n\n"),
//   };
// }
 
// // ─────────────────────────────────────────────
// // Find the TOC page(s) inside front matter
// // (text-based path needs the TOC kept in the text)
// // ─────────────────────────────────────────────
 
// function findTOCPages(frontMatterPages) {
//   const headingRe = /(^|\n)[ \t]*(table\s+of\s+)?contents[ \t]*(\n|$)/i;
//   const blobRe = /(^|\n)[ \t]*(table\s+of\s+)?contents\s+\S/i;
 
//   let idx = frontMatterPages.findIndex((p) =>
//     headingRe.test(collapseLetterSpacing(p || ""))
//   );
 
//   if (idx === -1) {
//     idx = frontMatterPages.findIndex((p) =>
//       blobRe.test(collapseLetterSpacing(p || ""))
//     );
//   }
 
//   return idx === -1 ? [] : frontMatterPages.slice(idx);
// }
 
// // ─────────────────────────────────────────────
// // Remove repeated title / author headers
// // Only removes standalone lines, never mid-sentence.
// // ─────────────────────────────────────────────
 
// function removeRepeatingHeaders(text, title, authorName) {
//   const escapeRegex = (str) => {
//     return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
//   };
 
//   if (authorName && authorName !== "Unknown") {
//     text = text.replace(
//       new RegExp(`^[ \\t]*${escapeRegex(authorName)}[ \\t]*$`, "gim"),
//       ""
//     );
//   }
 
//   if (title) {
//     text = text.replace(
//       new RegExp(`^[ \\t]*${escapeRegex(title)}[ \\t]*$`, "gim"),
//       ""
//     );
//   }
 
//   return text;
// }
 
// // ─────────────────────────────────────────────
// // Clean extracted text
// // Lines are joined only when they look like wrapped
// // prose (≥ 40 chars, no sentence ending), so headings
// // and TOC entries keep their own line.
// // ─────────────────────────────────────────────
 
// function cleanExtractedText(rawText) {
//   if (!rawText) return "";
 
//   let text = rawText;
 
//   text = text.replace(/\r\n?/g, "\n");
//   text = text.replace(/\t+/g, " ");
//   text = text.replace(/\\n/g, "\n");
 
//   text = normalizeTypography(text);
 
//   // Remove emails
//   text = text.replace(
//     /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
//     ""
//   );
 
//   // Remove URLs
//   text = text.replace(/https?:\/\/[^\s]+/gi, "");
//   text = text.replace(/www\.[^\s]+/gi, "");
 
//   // Remove standalone page numbers
//   text = text.replace(/^\s*\d+\s*$/gm, "");
 
//   // Keep Latin, punctuation, / & % #, Latin Extended,
//   // Arabic/Urdu, Devanagari, Bengali, Tamil, Telugu
//   text = text.replace(
//     /[^a-zA-Z0-9\s.,!?'"();:\-–—\/&%#\u0080-ɏ؀-ۿऀ-ॿঀ-৿஀-௿ఀ-౿]/g,
//     ""
//   );
 
//   // Join words hyphenated across a line break
//   text = text.replace(/([a-zA-Z])-\n([a-z])/g, "$1$2");
 
//   // Smart line joining
//   const lines = text.split("\n");
//   let out = "";
//   for (let i = 0; i < lines.length; i++) {
//     const line = lines[i].replace(/[ \t]+$/, "");
//     out += line;
//     if (i === lines.length - 1) break;
 
//     const current = line.trim();
//     const next = lines[i + 1].trim();
 
//     const isWrappedProse =
//       current.length >= 40 &&
//       !/[.!?:"')\]]$/.test(current) &&
//       next.length > 0;
 
//     out += isWrappedProse ? " " : "\n";
//   }
//   text = out;
 
//   text = text.replace(/[ \t]{2,}/g, " ");
//   text = text.replace(/\n{3,}/g, "\n\n");
 
//   return text.trim();
// }
 
// // ─────────────────────────────────────────────
// // Resolve the book's TOC structure (Tiers 1–3)
// //
// //   1. Outline (bookmarks)
// //   2. Clickable TOC links
// //   3. Printed TOC with page numbers
// //
// // Returns { source, chapters, stats } or null →
// // chunkText then uses the text-based TOC (Tier 4).
// // ─────────────────────────────────────────────
 
// function resolveStructure(extracted, clean) {
//   const { outline, tocLinks, pageLines } = extracted;
//   const opts = (source) => ({ source, clean });
 
//   console.log("\n🧭 Resolving TOC structure...");
//   console.log(`   Outline entries   : ${outline.length}`);
//   console.log(`   TOC link entries  : ${tocLinks.length}`);
 
//   const outlineResult = outline.length >= 2 ? buildStructure(outline, pageLines, opts("outline")) : null;
//   const linkResult = tocLinks.length >= 2 ? buildStructure(tocLinks, pageLines, opts("links")) : null;
 
//   // Prefer the outline, unless it's flat and the links carry
//   // real nesting (chapters with sub-sections)
//   let chosen = outlineResult;
//   if (outlineResult && linkResult &&
//       outlineResult.stats.sections === 0 && linkResult.stats.sections > 0) {
//     chosen = linkResult;
//   }
//   if (!chosen) chosen = linkResult;
 
//   if (!chosen) {
//     const printed = entriesFromPrintedTOC(pageLines, TOC_SCAN_PAGES);
//     if (printed && printed.length >= 2) {
//       chosen = buildStructure(printed, pageLines, opts("printed-page-numbers"));
//     }
//   }
 
//   if (!chosen) {
//     console.log("   ℹ️  No page-based TOC — using text-based TOC matching");
//     return null;
//   }
 
//   const s = chosen.stats;
//   console.log(`   ✅ TOC source     : ${s.source}`);
//   console.log(`   📘 Parts          : ${s.parts}`);
//   console.log(`   📖 Chapters       : ${s.chapters}`);
//   console.log(`   🧩 Sections       : ${s.sections}`);
//   console.log(`   📊 Entries        : ${s.entries} (resolved ${s.resolved}, front matter skipped ${s.frontMatterSkipped}, out of order ${s.outOfOrder})`);
//   console.log(`   📏 Largest chapter: ${Math.round(s.largestChapterShare * 100)}% of text`);
 
//   return { source: s.source, chapters: chosen.chapters, stats: s };
// }
 
// // ─────────────────────────────────────────────
// // FULL PDF PROCESSING
// // ─────────────────────────────────────────────
 
// async function processPDF(filePath, options = {}) {
//   console.log("\n══════════════════════════════════════");
//   console.log(`📄 Processing: ${path.basename(filePath)}`);
//   console.log("══════════════════════════════════════");
 
//   if (!fs.existsSync(filePath)) {
//     throw new Error(`File not found: ${filePath}`);
//   }
 
//   // ─────────────────────────────────────────
//   // 1. Extract PDF (text + metadata + TOC sources)
//   // ─────────────────────────────────────────
 
//   const extracted = await extractBookData(filePath);
//   const { title, author, totalPages, pages } = extracted;
 
//   console.log(`📕 Title      : ${title}`);
//   console.log(`✍️  Author     : ${author}`);
//   console.log(`📄 Total Pages: ${totalPages}`);
 
//   // ─────────────────────────────────────────
//   // 2. Check duplicate
//   // ─────────────────────────────────────────
 
//   const existing = await Book.findOne({ title, author });
 
//   if (existing) {
//     console.log(`⚠️  Book already exists in MongoDB`);
//     console.log(`🆔 Existing ID: ${existing._id}`);
//     return existing;
//   }
 
//   // ─────────────────────────────────────────
//   // 3. Detect front matter
//   // ─────────────────────────────────────────
 
//   console.log("\n🔎 Detecting front matter...");
 
//   const frontMatter = detectFrontMatter(pages);
 
//   if (frontMatter.pages.length > 0) {
//     console.log(`📌 Front Matter detected`);
//     console.log(`   Pages: 1–${frontMatter.endPage}`);
//     console.log(`   Pages removed from main content: ${frontMatter.endPage}`);
//     console.log(`   Front matter length: ${frontMatter.text.length} chars`);
 
//     const frontPreview = cleanExtractedText(frontMatter.text);
 
//     console.log("\n──── FRONT MATTER PREVIEW ────");
//     console.log(frontPreview.substring(0, 2000));
 
//     if (frontPreview.length > 2000) {
//       console.log("\n... Front matter preview truncated ...");
//     }
 
//     console.log("──── END FRONT MATTER PREVIEW ────\n");
 
//   } else {
//     console.log("ℹ️  No front matter detected");
//   }
 
//   // ─────────────────────────────────────────
//   // 4. Separate actual book content
//   // ─────────────────────────────────────────
 
//   let contentPages = pages.slice(frontMatter.endPage);
//   let bodyWasOCRd = false;
 
//   console.log(
//     `📖 Book Content: pages ${frontMatter.endPage + 1}–${totalPages}`
//   );
 
//   // TOC lives in front matter — keep it for the text-based path
//   const tocPages = findTOCPages(frontMatter.pages);
//   if (tocPages.length > 0) {
//     console.log(`📑 Keeping ${tocPages.length} TOC page(s) from front matter for segmentation`);
//   }
 
//   // ── Optional: full-book OCR for fully scanned books ──
//   if (options.ocr) {
//     const bodyHasText = contentPages
//       .slice(0, 10)
//       .some((p) => hasTextLayer(p));
 
//     if (!bodyHasText) {
//       console.log("🖼️  Body pages appear fully scanned — running full OCR...");
//       console.log("⏳ This may take several minutes for large books.");
//       try {
//         const ocrText = await ocrPages(
//           filePath,
//           frontMatter.endPage + 1,
//           totalPages
//         );
//         contentPages = [ocrText];
//         bodyWasOCRd = true;
//         console.log(`✅ Full OCR complete — ${ocrText.length} chars extracted`);
//       } catch (err) {
//         console.log(`⚠️  Full OCR failed: ${err.message}`);
//       }
//     } else {
//       console.log("ℹ️  Body has text layer — skipping full OCR");
//     }
//   }
 
//   // ─────────────────────────────────────────
//   // 5. Build book content text
//   // ─────────────────────────────────────────
 
//   const cleanTitleText = normalizeTypography(title);
//   const cleanAuthorText = normalizeTypography(author);
 
//   const cleanSegment = (raw) =>
//     removeRepeatingHeaders(cleanExtractedText(raw), cleanTitleText, cleanAuthorText)
//       .replace(/\n{3,}/g, "\n\n")
//       .trim();
 
//   const contentText = cleanSegment([...tocPages, ...contentPages].join("\n\n"));
 
//   console.log(`🧹 Cleaned content length: ${contentText.length} chars`);
 
//   // ─────────────────────────────────────────
//   // 6. Context detection
//   // ─────────────────────────────────────────
 
//   const detectedContexts = detectContext(contentText) || [];
 
//   // ─────────────────────────────────────────
//   // 7. TOC structure (outline → links → printed page numbers)
//   //    Skipped when the body was fully OCR'd (no page positions)
//   // ─────────────────────────────────────────
 
//   let structure = null;
//   if (!bodyWasOCRd) {
//     try {
//       structure = resolveStructure(extracted, cleanSegment);
//     } catch (err) {
//       console.log(`⚠️  TOC structure resolution failed: ${err.message}`);
//       structure = null;
//     }
//   }
 
//   // ─────────────────────────────────────────
//   // 8. TOC-based chunking
//   // ─────────────────────────────────────────
 
//   console.log("\n📚 Starting TOC-based content chunking...");
 
//   const chunks = chunkText(contentText, 1000, structure
//     ? { structure: structure.chapters, source: structure.source }
//     : {});
 
//   // Which path actually produced the chunks
//   const tocSource = structure
//     ? structure.source
//     : chunks.some((c) => c.chapterNumber !== null)
//       ? "text"
//       : "none";
 
//   console.log(`📦 Chunks created: ${chunks.length}`);
 
//   // ─────────────────────────────────────────
//   // 9. Volume information
//   // ─────────────────────────────────────────
 
//   const volumeInfo = detectVolumeInfo(title);
 
//   // ─────────────────────────────────────────
//   // 10. Cover text
//   // ─────────────────────────────────────────
 
//   const coverText = pages.slice(0, 2).join("\n");
 
//   // ─────────────────────────────────────────
//   // 11. Create MongoDB document
//   // ─────────────────────────────────────────
 
//   const book = new Book({
//     title,
//     author,
//     totalPages,
 
//     originalLanguage: "en",
 
//     volume: volumeInfo.volume,
//     volumeTitle: volumeInfo.volumeTitle,
//     totalVolumes: volumeInfo.totalVolumes,
 
//     coverText: cleanExtractedText(coverText),
 
//     bookContext: detectedContexts,
 
//     tocSource,
//     tocStats: structure ? structure.stats : null,
 
//     chunks,
 
//     translations: [],
//   });
 
//   // ─────────────────────────────────────────
//   // 12. Save
//   // ─────────────────────────────────────────
 
//   await book.save();
 
//   console.log(
//     `\n🧠 Context: ${
//       detectedContexts.length
//         ? detectedContexts.join(", ")
//         : "none"
//     }`
//   );
//   console.log(`🧭 TOC source: ${tocSource}`);
//   console.log(`✅ Saved to MongoDB`);
//   console.log(`🆔 Book ID: ${book._id}`);
//   console.log("══════════════════════════════════════\n");
 
//   return book;
// }
 
// // ─────────────────────────────────────────────
// // Upload all PDFs
// // ─────────────────────────────────────────────
 
// async function uploadAllPDFs(folderPath, options = {}) {
 
//   if (!fs.existsSync(folderPath)) {
//     throw new Error(`Folder not found: ${folderPath}`);
//   }
 
//   const files = fs
//     .readdirSync(folderPath)
//     .filter(file =>
//       path.extname(file).toLowerCase() === ".pdf"
//     );
 
//   if (files.length === 0) {
//     console.log("⚠️  No PDF files found.");
//     return [];
//   }
 
//   console.log(`\n📚 Found ${files.length} PDF(s)`);
//   console.log("🚀 Starting batch processing...\n");
 
//   const results = [];
 
//   for (const file of files) {
//     const fullPath = path.join(folderPath, file);
 
//     try {
//       const book = await processPDF(fullPath, options);
 
//       results.push({
//         file,
//         status: "success",
//         bookId: book._id,
//         title: book.title,
//         author: book.author,
//         tocSource: book.tocSource,
//         chunks: book.chunks ? book.chunks.length : 0,
//       });
 
//     } catch (err) {
//       console.error(`❌ Failed: ${file}`);
//       console.error(`   ${err.message}`);
 
//       results.push({
//         file,
//         status: "failed",
//         error: err.message,
//       });
//     }
//   }
 
//   console.log("\n✅ Batch processing completed.");
 
//   return results;
// }
 
// // ─────────────────────────────────────────────
// // Exports
// // ─────────────────────────────────────────────
 
// module.exports = {
//   processPDF,
//   uploadAllPDFs,
//   extractBookData,
//   cleanExtractedText,
//   removeRepeatingHeaders,
//   detectVolumeInfo,
//   detectFrontMatter,
// };


const fs = require("fs");
const path = require("path");

// pdf-parse ships its own copy of pdf.js — we use it directly
// so one pass gives us text, metadata, outline and links.
// (No new package needed.)
const PDFJS = require("pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js");
PDFJS.disableWorker = true;

const chunkText = require("../utils/chunkText");
const Book = require("../models/Book");
const { detectContext } = require("../utils/contextDetector");
const { ocrPages, hasTextLayer } = require("../utils/ocrExtract");
const {
  buildStructure,
  entriesFromPrintedTOC,
  indentLevels,
} = require("../utils/tocParser");
const {
  StageTimer,
  utf8Bytes,
  measureBookDocument,
  printProcessingSummary,
  processingMetricsJSON,
  formatDuration,
} = require("../utils/metrics");

// How many leading pages to scan for a clickable TOC
const TOC_SCAN_PAGES = 40;

// ─────────────────────────────────────────────
// Collapse letter-spaced text
// "C o n t e n t s" → "Contents"
// Used ONLY for detection — never rewrites body text.
// ─────────────────────────────────────────────

function collapseLetterSpacing(text) {
  return text.replace(/\b(\w)(?: (\w)){2,}\b/g, (match) => {
    const tokens = match.split(" ");
    if (tokens.every((t) => t.length === 1)) return tokens.join("");
    return match;
  });
}

// ─────────────────────────────────────────────
// Normalize typographic quotes / ellipsis
// ’ → '   “ ” → "   … → ...
// ─────────────────────────────────────────────

function normalizeTypography(text) {
  return String(text || "")
    .replace(/[‘’‚‛′ʼ]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/…/g, "...")
    .replace(/ /g, " ");
}

// ─────────────────────────────────────────────
// Position-aware page text builder
//
// Reads each text item's x/y position:
//   • y changes          → new line
//   • gap > ~0.18 em     → word space
//   • smaller gap        → same word
// Fixes "P i p p a", "i n", "brot her" and merged
// lines like "2017Production Log – Entry 1Interview".
//
// Returns { text, lines } where each line keeps its
// x / y / fontSize — needed to split chapters that
// start mid-page and to read TOC indentation.
// ─────────────────────────────────────────────

function buildPageText(textContent) {
  // ── 1. Group items into visual lines by y position ──
  const rawLines = [];
  let current = null;

  for (const item of textContent.items) {
    const str = item.str;
    if (!str) continue;

    const t = item.transform || [1, 0, 0, 1, 0, 0];
    const fontSize = Math.hypot(t[2], t[3]) || Math.abs(t[0]) || item.height || 10;
    const entry = {
      str,
      x: t[4],
      y: t[5],
      width: item.width || 0,
      fontSize,
      rtl: item.dir === "rtl",
    };

    if (!str.trim()) {
      // whitespace-only item → explicit space marker on current line
      if (current) current.items.push({ ...entry, space: true });
      continue;
    }

    const tolerance = current ? Math.max(fontSize, current.fontSize) * 0.5 : 0;
    if (current && Math.abs(entry.y - current.y) <= tolerance) {
      current.items.push(entry);
      if (fontSize > current.fontSize) current.fontSize = fontSize;
    } else {
      current = { y: entry.y, fontSize, items: [entry] };
      rawLines.push(current);
    }
  }

  // ── 2. Within each line: order left→right (or right→left
  //       for RTL scripts), then join using the gaps ──
  const lines = [];
  for (const raw of rawLines) {
    const visible = raw.items.filter((it) => !it.space);
    if (visible.length === 0) continue;

    const rtl = visible.filter((it) => it.rtl).length > visible.length / 2;
    const ordered = [...raw.items].sort((a, b) => (rtl ? b.x - a.x : a.x - b.x));

    let text = "";
    let prev = null;
    for (const it of ordered) {
      if (it.space) {
        if (text && !/ $/.test(text)) text += " ";
        continue;
      }
      if (prev) {
        const gap = rtl ? prev.x - (it.x + it.width) : it.x - (prev.x + prev.width);
        const threshold = Math.min(it.fontSize, prev.fontSize) * 0.18;
        if (gap > threshold && !/ $/.test(text) && !/^\s/.test(it.str)) text += " ";
      }
      text += it.str;
      prev = it;
    }

    text = text.replace(/[ \t]+$/, "");
    if (!text.trim()) continue;

    const startX = rtl
      ? Math.max(...visible.map((it) => it.x + it.width))
      : Math.min(...visible.map((it) => it.x));

    lines.push({ text, x: startX, y: raw.y, fontSize: raw.fontSize });
  }

  return {
    text: lines.map((l) => l.text).join("\n").trim(),
    lines,
  };
}

// Plain text → line objects (for OCR'd pages: no positions)
function linesFromText(text) {
  return String(text || "")
    .split("\n")
    .filter((t) => t.trim())
    .map((t) => ({ text: t, x: null, y: null, fontSize: 10 }));
}

// ─────────────────────────────────────────────
// Resolve a PDF destination → { pageIndex, top }
// ─────────────────────────────────────────────

async function resolveDest(doc, dest) {
  try {
    if (typeof dest === "string") dest = await doc.getDestination(dest);
    if (!Array.isArray(dest) || dest.length === 0) return null;

    const ref = dest[0];
    let pageIndex = null;
    if (typeof ref === "number") pageIndex = ref;
    else if (ref && typeof ref === "object") pageIndex = await doc.getPageIndex(ref);
    if (!Number.isInteger(pageIndex)) return null;

    let top = null;
    const kind = dest[1] && dest[1].name;
    if (kind === "XYZ" && typeof dest[3] === "number") top = dest[3];
    else if ((kind === "FitH" || kind === "FitBH") && typeof dest[2] === "number") top = dest[2];

    return { pageIndex, top };
  } catch (e) {
    return null;
  }
}

// ─────────────────────────────────────────────
// Tier 1 — Outline (bookmarks)
// Flattened in order with nesting depth.
// ─────────────────────────────────────────────

async function readOutline(doc) {
  let outline = null;
  try {
    outline = await doc.getOutline();
  } catch (e) {
    return [];
  }
  if (!outline || outline.length === 0) return [];

  const entries = [];
  const walk = async (items, depth) => {
    for (const item of items || []) {
      if (item.dest) {
        const target = await resolveDest(doc, item.dest);
        entries.push({
          title: normalizeTypography(item.title || "").trim(),
          pageIndex: target ? target.pageIndex : null,
          top: target ? target.top : null,
          depth,
        });
      }
      await walk(item.items, depth + 1);
    }
  };
  await walk(outline, 0);
  return entries;
}

// ─────────────────────────────────────────────
// Tier 2 — Clickable TOC links
//
// Reads link boxes on the Contents pages: the text
// under each box is the title, the box's x position
// is the indentation, and its target is the page.
// ─────────────────────────────────────────────

async function readTOCLinks(doc, pageLinkData) {
  // Resolve every internal link on the scanned pages
  const perPage = [];
  for (const { pageIndex, links, rawItems } of pageLinkData) {
    const resolved = [];
    for (const link of links) {
      const target = await resolveDest(doc, link.dest);
      if (!target) continue;

      // Text under the link box
      const [x1, y1, x2, y2] = link.rect;
      const inside = rawItems.filter((it) => {
        const t = it.transform || [1, 0, 0, 1, 0, 0];
        const ix = t[4];
        const iy = t[5];
        const iw = it.width || 0;
        return iy >= y1 - 3 && iy <= y2 + 3 && ix < x2 + 2 && ix + iw > x1 - 2;
      });
      const title = buildPageText({ items: inside }).text.replace(/\n/g, " ").trim();
      if (!title) continue;

      // Indentation = where the title TEXT starts on its first line.
      // (A wrapped entry's box spans two lines, so its left edge
      //  comes from the second line, not from the title start.)
      const visible = inside.filter((it) => it.str && it.str.trim());
      const firstY = Math.max(...visible.map((it) => it.transform[5]));
      const textX = Math.min(
        ...visible
          .filter((it) => Math.abs(it.transform[5] - firstY) < 3)
          .map((it) => it.transform[4])
      );

      resolved.push({
        title,
        x: Number.isFinite(textX) ? textX : x1,
        yTop: y2,
        ...target,
        tocPage: pageIndex,
      });
    }
    perPage.push({ pageIndex, links: resolved });
  }

  // TOC = longest run of consecutive pages that carry links
  // (first page needs ≥ 5 links, following pages ≥ 2)
  let bestRun = [];
  let run = [];
  for (const page of perPage) {
    const n = page.links.length;
    const continues = run.length > 0 && page.pageIndex === run[run.length - 1].pageIndex + 1 && n >= 2;
    if (continues) run.push(page);
    else run = n >= 5 ? [page] : [];
    const total = run.reduce((s, p) => s + p.links.length, 0);
    const bestTotal = bestRun.reduce((s, p) => s + p.links.length, 0);
    if (total > bestTotal) bestRun = [...run];
  }
  if (bestRun.length === 0) return [];

  // Reading order: page, then top → bottom, then left → right
  const links = bestRun
    .flatMap((p) => p.links)
    .sort((a, b) => a.tocPage - b.tocPage || b.yTop - a.yTop || a.x - b.x);

  // Merge wrapped entries: a second link box with the same target
  // that is either indented differently (hanging wrap) or starts
  // lowercase. Two entries at the SAME indent are kept separate,
  // even when they point at the same page.
  const merged = [];
  for (const l of links) {
    const last = merged[merged.length - 1];
    const sameTarget = last && last.pageIndex === l.pageIndex && last.top === l.top;
    const looksWrapped = last && (Math.abs(l.x - last.lineX) > 3 || /^[a-z]/.test(l.title));
    if (sameTarget && looksWrapped) {
      last.title = `${last.title} ${l.title}`.replace(/\s+/g, " ");
      continue;
    }
    merged.push({ ...l, lineX: l.x });
  }

  const levelOf = indentLevels(merged.map((m) => m.x));
  return merged.map((m) => ({
    title: normalizeTypography(m.title),
    pageIndex: m.pageIndex,
    top: m.top,
    depth: levelOf ? levelOf(m.x) : 0,
  }));
}

// ─────────────────────────────────────────────
// Extract metadata + text + TOC sources in ONE pass
// ─────────────────────────────────────────────

async function extractBookData(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const dataBuffer = fs.readFileSync(filePath);
  const doc = await PDFJS.getDocument(dataBuffer);

  try {
    let info = {};
    try {
      const meta = await doc.getMetadata();
      info = (meta && meta.info) || {};
    } catch (e) {
      info = {};
    }

    const totalPages = doc.numPages;
    const pages = [];
    const pageLines = [];
    const pageLinkData = [];

    for (let p = 1; p <= totalPages; p++) {
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });

      const built = buildPageText(textContent);
      pages.push(built.text);
      pageLines.push(built.lines);

      if (p <= TOC_SCAN_PAGES) {
        let annotations = [];
        try {
          annotations = await page.getAnnotations();
        } catch (e) {
          annotations = [];
        }
        const links = annotations.filter((a) => a.subtype === "Link" && a.dest && a.rect);
        if (links.length) {
          pageLinkData.push({ pageIndex: p - 1, links, rawItems: textContent.items });
        }
      }
    }

    const outline = await readOutline(doc);
    const tocLinks = await readTOCLinks(doc, pageLinkData);

    let title =
      (info.Title && String(info.Title).trim()) ||
      path.basename(filePath, path.extname(filePath));

    let author =
      (info.Author && String(info.Author).trim()) ||
      "Unknown";

    // ── OCR fallback for scanned front matter ──
    const frontPagesHaveText = pages
      .slice(0, 5)
      .some((p) => hasTextLayer(p));

    const metadataMissing =
      title === path.basename(filePath, path.extname(filePath)) ||
      author === "Unknown";

    if (metadataMissing && !frontPagesHaveText) {
      console.log("⚠️  Front matter appears scanned — trying OCR...");
      try {
        // Scan up to 15 pages to match detectFrontMatter's cap
        const ocrText = await ocrPages(filePath, 1, Math.min(15, totalPages));

        if (ocrText) {
          if (title === path.basename(filePath, path.extname(filePath))) {
            const titleMatch = ocrText.match(/^([A-Z][A-Za-z\s'':,-]{4,59})\s*$/m);
            if (titleMatch) {
              title = titleMatch[1].trim();
              console.log(`📕 OCR recovered title: ${title}`);
            }
          }

          if (author === "Unknown") {
            const authorMatch = ocrText.match(
              /\b(?:by|BY|By)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)/
            );
            if (authorMatch) {
              author = authorMatch[1].trim();
              console.log(`✍️  OCR recovered author: ${author}`);
            }
          }

          // Put OCR text back into scanned pages so front matter
          // and TOC detection can read them
          const pageMatches = [
            ...ocrText.matchAll(/--- Page (\d+) ---\n([\s\S]*?)(?=--- Page \d+ ---|$)/g),
          ];
          for (const m of pageMatches) {
            const i = parseInt(m[1]) - 1;
            if (!hasTextLayer(pages[i])) {
              pages[i] = m[2].trim();
              pageLines[i] = linesFromText(pages[i]);
              console.log(`🔁 Replaced scanned page ${i + 1} with OCR text`);
            }
          }
        }
      } catch (err) {
        console.log(`⚠️  OCR fallback failed: ${err.message}`);
      }
    }

    return {
      title,
      author,
      totalPages,
      pages,
      pageLines,
      outline,
      tocLinks,
    };
  } finally {
    try { await doc.destroy(); } catch (e) { /* ignore */ }
  }
}

// ─────────────────────────────────────────────
// Detect volume information
// ─────────────────────────────────────────────

function detectVolumeInfo(title) {
  const info = {
    volume: null,
    volumeTitle: null,
    totalVolumes: null,
  };

  if (!title) return info;

  const volMatch = title.match(
    /\bvol(?:ume)?\.?\s*([IVXivx]+|\d+)\b/i
  );

  if (!volMatch) return info;

  const raw = volMatch[1];

  const romanMap = {
    I: 1, II: 2, III: 3, IV: 4, V: 5,
    VI: 6, VII: 7, VIII: 8, IX: 9, X: 10,
    XI: 11, XII: 12, XIII: 13, XIV: 14, XV: 15,
    XVI: 16, XVII: 17, XVIII: 18, XIX: 19, XX: 20,
    XXI: 21, XXII: 22, XXIII: 23, XXIV: 24, XXV: 25,
    XXX: 30,
  };

  const upper = raw.toUpperCase();

  info.volume =
    romanMap[upper] ||
    parseInt(raw, 10) ||
    null;

  info.volumeTitle = title.trim();

  return info;
}

// ─────────────────────────────────────────────
// Detect front matter
// Keyword detection + 15-page cap.
// ─────────────────────────────────────────────

function detectFrontMatter(pages) {
  const frontMatterKeywords = [
    "copyright",
    "table of contents",
    "contents",
    "preface",
    "foreword",
    "introduction",
    "acknowledgements",
    "acknowledgments",
    "dedication",
    "title page",
    "published by",
    "translator",
    "isbn",
    "all rights reserved",
  ];

  let lastFrontMatterPage = -1;
  const scanLimit = Math.min(pages.length, 15);

  for (let i = 0; i < scanLimit; i++) {
    const page = pages[i] || "";
    const lower = collapseLetterSpacing(page).toLowerCase();

    const hasFrontMatterKeyword =
      frontMatterKeywords.some(keyword =>
        lower.includes(keyword)
      );

    if (hasFrontMatterKeyword) {
      lastFrontMatterPage = i;
      continue;
    }

    const looksLikeChapter =
      /\bchapter\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/i.test(page);

    if (looksLikeChapter) {
      break;
    }

    if (page.length > 800) {
      break;
    }
  }

  if (lastFrontMatterPage < 0) {
    return {
      startPage: 0,
      endPage: 0,
      pages: [],
      text: "",
    };
  }

  const frontMatterPages = pages.slice(
    0,
    lastFrontMatterPage + 1
  );

  return {
    startPage: 0,
    endPage: lastFrontMatterPage + 1,
    pages: frontMatterPages,
    text: frontMatterPages.join("\n\n"),
  };
}

// ─────────────────────────────────────────────
// Find the TOC page(s) inside front matter
// (text-based path needs the TOC kept in the text)
// ─────────────────────────────────────────────

function findTOCPages(frontMatterPages) {
  const headingRe = /(^|\n)[ \t]*(table\s+of\s+)?contents[ \t]*(\n|$)/i;
  const blobRe = /(^|\n)[ \t]*(table\s+of\s+)?contents\s+\S/i;

  let idx = frontMatterPages.findIndex((p) =>
    headingRe.test(collapseLetterSpacing(p || ""))
  );

  if (idx === -1) {
    idx = frontMatterPages.findIndex((p) =>
      blobRe.test(collapseLetterSpacing(p || ""))
    );
  }

  return idx === -1 ? [] : frontMatterPages.slice(idx);
}

// ─────────────────────────────────────────────
// Remove repeated title / author headers
// Only removes standalone lines, never mid-sentence.
// ─────────────────────────────────────────────

function removeRepeatingHeaders(text, title, authorName) {
  const escapeRegex = (str) => {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  };

  if (authorName && authorName !== "Unknown") {
    text = text.replace(
      new RegExp(`^[ \\t]*${escapeRegex(authorName)}[ \\t]*$`, "gim"),
      ""
    );
  }

  if (title) {
    text = text.replace(
      new RegExp(`^[ \\t]*${escapeRegex(title)}[ \\t]*$`, "gim"),
      ""
    );
  }

  return text;
}

// ─────────────────────────────────────────────
// Clean extracted text
// Lines are joined only when they look like wrapped
// prose (≥ 40 chars, no sentence ending), so headings
// and TOC entries keep their own line.
// ─────────────────────────────────────────────

function cleanExtractedText(rawText) {
  if (!rawText) return "";

  let text = rawText;

  text = text.replace(/\r\n?/g, "\n");
  text = text.replace(/\t+/g, " ");
  text = text.replace(/\\n/g, "\n");

  text = normalizeTypography(text);

  // Remove emails
  text = text.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    ""
  );

  // Remove URLs
  text = text.replace(/https?:\/\/[^\s]+/gi, "");
  text = text.replace(/www\.[^\s]+/gi, "");

  // Remove standalone page numbers
  text = text.replace(/^\s*\d+\s*$/gm, "");

  // Keep Latin, punctuation, / & % #, Latin Extended,
  // Arabic/Urdu, Devanagari, Bengali, Tamil, Telugu
  text = text.replace(
    /[^a-zA-Z0-9\s.,!?'"();:\-–—\/&%#\u0080-ɏ؀-ۿऀ-ॿঀ-৿஀-௿ఀ-౿]/g,
    ""
  );

  // Join words hyphenated across a line break
  text = text.replace(/([a-zA-Z])-\n([a-z])/g, "$1$2");

  // Smart line joining
  const lines = text.split("\n");
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/[ \t]+$/, "");
    out += line;
    if (i === lines.length - 1) break;

    const current = line.trim();
    const next = lines[i + 1].trim();

    const isWrappedProse =
      current.length >= 40 &&
      !/[.!?:"')\]]$/.test(current) &&
      next.length > 0;

    out += isWrappedProse ? " " : "\n";
  }
  text = out;

  text = text.replace(/[ \t]{2,}/g, " ");
  text = text.replace(/\n{3,}/g, "\n\n");

  return text.trim();
}

// ─────────────────────────────────────────────
// Resolve the book's TOC structure (Tiers 1–3)
//
//   1. Outline (bookmarks)
//   2. Clickable TOC links
//   3. Printed TOC with page numbers
//
// Returns { source, chapters, stats } or null →
// chunkText then uses the text-based TOC (Tier 4).
// ─────────────────────────────────────────────

function resolveStructure(extracted, clean) {
  const { outline, tocLinks, pageLines } = extracted;
  const opts = (source) => ({ source, clean });

  console.log("\n🧭 Resolving TOC structure...");
  console.log(`   Outline entries   : ${outline.length}`);
  console.log(`   TOC link entries  : ${tocLinks.length}`);

  const outlineResult = outline.length >= 2 ? buildStructure(outline, pageLines, opts("outline")) : null;
  const linkResult = tocLinks.length >= 2 ? buildStructure(tocLinks, pageLines, opts("links")) : null;

  // Prefer the outline, unless it's flat and the links carry
  // real nesting (chapters with sub-sections)
  let chosen = outlineResult;
  if (outlineResult && linkResult &&
      outlineResult.stats.sections === 0 && linkResult.stats.sections > 0) {
    chosen = linkResult;
  }
  if (!chosen) chosen = linkResult;

  if (!chosen) {
    const printed = entriesFromPrintedTOC(pageLines, TOC_SCAN_PAGES);
    if (printed && printed.length >= 2) {
      chosen = buildStructure(printed, pageLines, opts("printed-page-numbers"));
    }
  }

  if (!chosen) {
    console.log("   ℹ️  No page-based TOC — using text-based TOC matching");
    return null;
  }

  const s = chosen.stats;
  console.log(`   ✅ TOC source     : ${s.source}`);
  console.log(`   📘 Parts          : ${s.parts}`);
  console.log(`   📖 Chapters       : ${s.chapters}`);
  console.log(`   🧩 Sections       : ${s.sections}`);
  console.log(`   📊 Entries        : ${s.entries} (resolved ${s.resolved}, front matter skipped ${s.frontMatterSkipped}, out of order ${s.outOfOrder})`);
  console.log(`   📏 Largest chapter: ${Math.round(s.largestChapterShare * 100)}% of text`);

  return { source: s.source, chapters: chosen.chapters, stats: s };
}

// ─────────────────────────────────────────────
// FULL PDF PROCESSING
// ─────────────────────────────────────────────

async function processPDF(filePath, options = {}) {
  console.log("\n══════════════════════════════════════");
  console.log(`📄 Processing: ${path.basename(filePath)}`);
  console.log("══════════════════════════════════════");

  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  // ── Metrics: timer starts here, size from the file itself ──
  const timer = new StageTimer();
  const metrics = {
    file: path.basename(filePath),
    status: "running",
    pdfBytes: fs.statSync(filePath).size,   // real file size, not estimated
  };

  try {

    // ─────────────────────────────────────────
    // 1. Extract PDF (text + metadata + TOC sources)
    // ─────────────────────────────────────────

    const extracted = await timer.time("PDF text extraction", () => extractBookData(filePath));
    const { title, author, totalPages, pages } = extracted;

    // Raw extracted size — measured, never logged
    const extractedChars = pages.reduce((n, p) => n + (p ? p.length : 0), 0);
    const extractedBytes = pages.reduce((n, p) => n + utf8Bytes(p), 0);
    Object.assign(metrics, { totalPages, extractedChars, extractedBytes });

    console.log(`📕 Title      : ${title}`);
    console.log(`✍️  Author     : ${author}`);
    console.log(`📄 Total Pages: ${totalPages}`);

    // ─────────────────────────────────────────
    // 2. Check duplicate
    // ─────────────────────────────────────────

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

    // ─────────────────────────────────────────
    // 3. Detect front matter
    // ─────────────────────────────────────────

    console.log("\n🔎 Detecting front matter...");

    const frontMatter = timer.timeSync("Front matter detection", () => detectFrontMatter(pages));

    if (frontMatter.pages.length > 0) {
      console.log(`📌 Front Matter detected`);
      console.log(`   Pages: 1–${frontMatter.endPage}`);
      console.log(`   Pages removed from main content: ${frontMatter.endPage}`);
      console.log(`   Front matter length: ${frontMatter.text.length} chars`);

      const frontPreview = cleanExtractedText(frontMatter.text);

      console.log("\n──── FRONT MATTER PREVIEW ────");
      console.log(frontPreview.substring(0, 2000));

      if (frontPreview.length > 2000) {
        console.log("\n... Front matter preview truncated ...");
      }

      console.log("──── END FRONT MATTER PREVIEW ────\n");

    } else {
      console.log("ℹ️  No front matter detected");
    }

    // ─────────────────────────────────────────
    // 4. Separate actual book content
    // ─────────────────────────────────────────

    let contentPages = pages.slice(frontMatter.endPage);
    let bodyWasOCRd = false;

    console.log(
      `📖 Book Content: pages ${frontMatter.endPage + 1}–${totalPages}`
    );

    // TOC lives in front matter — keep it for the text-based path
    const tocPages = findTOCPages(frontMatter.pages);
    if (tocPages.length > 0) {
      console.log(`📑 Keeping ${tocPages.length} TOC page(s) from front matter for segmentation`);
    }

    // ── Optional: full-book OCR for fully scanned books ──
    if (options.ocr) {
      const bodyHasText = contentPages
        .slice(0, 10)
        .some((p) => hasTextLayer(p));

      if (!bodyHasText) {
        console.log("🖼️  Body pages appear fully scanned — running full OCR...");
        console.log("⏳ This may take several minutes for large books.");
        try {
          const ocrText = await timer.time("Full-book OCR", () => ocrPages(
            filePath,
            frontMatter.endPage + 1,
            totalPages
          ));
          contentPages = [ocrText];
          bodyWasOCRd = true;
          console.log(`✅ Full OCR complete — ${ocrText.length} chars extracted`);
        } catch (err) {
          console.log(`⚠️  Full OCR failed: ${err.message}`);
        }
      } else {
        console.log("ℹ️  Body has text layer — skipping full OCR");
      }
    }

    // ─────────────────────────────────────────
    // 5. Build book content text
    // ─────────────────────────────────────────

    const cleanTitleText = normalizeTypography(title);
    const cleanAuthorText = normalizeTypography(author);

    const cleanSegment = (raw) =>
      removeRepeatingHeaders(cleanExtractedText(raw), cleanTitleText, cleanAuthorText)
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    const contentText = timer.timeSync("Text cleaning", () =>
      cleanSegment([...tocPages, ...contentPages].join("\n\n"))
    );
    metrics.cleanedChars = contentText.length;

    console.log(`🧹 Cleaned content length: ${contentText.length} chars`);

    // ─────────────────────────────────────────
    // 6. Context detection
    // ─────────────────────────────────────────

    const detectedContexts = timer.timeSync("Context detection", () => detectContext(contentText) || []);

    // ─────────────────────────────────────────
    // 7. TOC structure (outline → links → printed page numbers)
    //    Skipped when the body was fully OCR'd (no page positions)
    // ─────────────────────────────────────────

    let structure = null;
    if (!bodyWasOCRd) {
      structure = timer.timeSync("TOC resolution", () => {
        try {
          return resolveStructure(extracted, cleanSegment);
        } catch (err) {
          console.log(`⚠️  TOC structure resolution failed: ${err.message}`);
          return null;
        }
      });
    }

    // ─────────────────────────────────────────
    // 8. TOC-based chunking
    // ─────────────────────────────────────────

    console.log("\n📚 Starting TOC-based content chunking...");

    const chunks = timer.timeSync("Content chunking", () =>
      chunkText(contentText, 1000, structure
        ? { structure: structure.chapters, source: structure.source }
        : {})
    );

    // Which path actually produced the chunks
    const tocSource = structure
      ? structure.source
      : chunks.some((c) => c.chapterNumber !== null)
        ? "text"
        : "none";

    metrics.totalChunks = chunks.length;
    metrics.chunkChars = chunks.reduce((n, c) => n + (c.originalText ? c.originalText.length : 0), 0);

    console.log(`📦 Chunks created: ${chunks.length}`);

    // ─────────────────────────────────────────
    // 9. Volume information
    // ─────────────────────────────────────────

    const volumeInfo = detectVolumeInfo(title);

    // ─────────────────────────────────────────
    // 10. Cover text
    // ─────────────────────────────────────────

    const coverText = pages.slice(0, 2).join("\n");

    // ─────────────────────────────────────────
    // 11. Create MongoDB document
    // ─────────────────────────────────────────

    const book = new Book({
      title,
      author,
      totalPages,

      originalLanguage: "en",

      volume: volumeInfo.volume,
      volumeTitle: volumeInfo.volumeTitle,
      totalVolumes: volumeInfo.totalVolumes,

      coverText: cleanExtractedText(coverText),

      bookContext: detectedContexts,

      tocSource,
      tocStats: structure ? structure.stats : null,

      chunks,

      translations: [],
    });

    // ─────────────────────────────────────────
    // 12. Save
    // ─────────────────────────────────────────

    await timer.time("MongoDB save", () => book.save());

    // Processing ends at the save — the size lookup below is
    // measurement overhead, so it is NOT counted in the total
    metrics.totalMs = timer.elapsed();
    metrics.stages = [...timer.stages];
    metrics.status = "success";

    console.log(
      `\n🧠 Context: ${
        detectedContexts.length
          ? detectedContexts.join(", ")
          : "none"
      }`
    );
    console.log(`🧭 TOC source: ${tocSource}`);
    console.log(`✅ Saved to MongoDB`);
    console.log(`🆔 Book ID: ${book._id}`);

    metrics.mongo = await measureBookDocument(Book, book._id);

    printProcessingSummary(metrics);
    book.$locals.metrics = processingMetricsJSON(metrics);

    // Persist the metrics on the book. A small $set update, run
    // after the timer stopped, so it doesn't change the numbers.
    // (mongoDocumentBytes is measured just before this field is
    //  added, so it excludes the ~0.5 KB metrics object itself.)
    try {
      const stored = { ...book.$locals.metrics, processedAt: new Date() };
      delete stored.status;
      await Book.updateOne({ _id: book._id }, { $set: { processingMetrics: stored } });
      book.processingMetrics = stored;
      console.log("📊 Processing metrics saved to MongoDB");
    } catch (err) {
      // Never fail an upload because metrics couldn't be stored
      console.log(`⚠️  Could not save processing metrics: ${err.message}`);
    }

    return book;

  } catch (err) {
    // Timer is stopped on failure too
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
// Upload all PDFs
// ─────────────────────────────────────────────

async function uploadAllPDFs(folderPath, options = {}) {

  if (!fs.existsSync(folderPath)) {
    throw new Error(`Folder not found: ${folderPath}`);
  }

  const files = fs
    .readdirSync(folderPath)
    .filter(file =>
      path.extname(file).toLowerCase() === ".pdf"
    );

  if (files.length === 0) {
    console.log("⚠️  No PDF files found.");
    return [];
  }

  console.log(`\n📚 Found ${files.length} PDF(s)`);
  console.log("🚀 Starting batch processing...\n");

  const batchTimer = new StageTimer();
  const results = [];

  for (const file of files) {
    const fullPath = path.join(folderPath, file);

    try {
      const book = await processPDF(fullPath, options);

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

      results.push({
        file,
        status: "failed",
        error: err.message,
        metrics: err.metrics || null,
      });
    }
  }

  console.log("\n✅ Batch processing completed.");
  console.log(`⏱️  Batch time: ${formatDuration(batchTimer.elapsed())} for ${files.length} file(s)`);

  return results;
}

// ─────────────────────────────────────────────
// Exports
// ─────────────────────────────────────────────

module.exports = {
  processPDF,
  uploadAllPDFs,
  extractBookData,
  cleanExtractedText,
  removeRepeatingHeaders,
  detectVolumeInfo,
  detectFrontMatter,
};