// // ─────────────────────────────────────────────
// // TOC Parser — Fixed for pdf-parse word merging
// // and Unicode chapter titles
// // ─────────────────────────────────────────────

// // ── Normalize text for matching ───────────────
// // Strips diacritics, normalizes apostrophes and spaces
// function normalize(str) {
//   return str
//     .normalize('NFD')
//     .replace(/[\u0300-\u036f]/g, '')   // strip diacritics (ā→a, ī→i etc.)
//     .replace(/[''ʻʼ\u2018\u2019]/g, "'") // normalize all apostrophe variants
//     .replace(/\s+/g, ' ')               // normalize whitespace
//     .trim()
//     .toLowerCase();
// }

// // ── Fix merged words from pdf-parse ──────────
// // "SecondNew" → "Second New", "NewYear's" → "New Year's"
// function fixMergedWords(str) {
//   return str
//     .replace(/([a-z])([A-Z])/g, '$1 $2')   // camelCase split
//     .replace(/([a-zA-Z])(\d)/g, '$1 $2')   // letter+digit
//     .replace(/(\d)([a-zA-Z])/g, '$1 $2');  // digit+letter
// }

// // ── Step 1: Find TOC section ──────────────────
// function extractTOCSection(fullText) {
//   // Look for "Contents" as its own line
//   const idx = fullText.search(/\nContents\n/i);

//   if (idx === -1) {
//     console.log('   ⚠️  No Table of Contents found');
//     return null;
//   }

//   // Take 2500 chars — enough for 12 chapter entries
//   const tocText = fullText.slice(idx, idx + 2500);
//   console.log('   📋 Table of Contents found');
//   return { tocText, tocStart: idx };
// }

// // ── Step 2: Parse TOC entries ─────────────────
// function parseTOCEntries(tocText) {
//   const entries = [];
//   const lines = tocText.split('\n');

//   for (const line of lines) {
//     const trimmed = line.trim();
//     if (!trimmed) continue;

//     // Skip the header
//     if (/^(contents|table of contents)$/i.test(trimmed)) continue;

//     // Only process lines that end with page number pattern (dots + number)
//     if (!/\.\.\s*\d+\s*$/.test(trimmed)) continue;

//     // Remove trailing dots and page number
//     let cleaned = trimmed
//       .replace(/[\s\.]+\d+\s*$/, '')   // remove ".. 54"
//       .replace(/\s{2,}/g, ' ')
//       .trim();

//     if (cleaned.length < 4) continue;

//     // Fix merged words caused by pdf-parse
//     cleaned = fixMergedWords(cleaned);

//     // Normalize apostrophes
//     cleaned = cleaned.replace(/[''ʻʼ\u2018\u2019]/g, "'");

//     entries.push(cleaned);
//   }

//   console.log(`   📑 Found ${entries.length} TOC entries:`);
//   entries.forEach((e, i) => console.log(`      ${i + 1}. ${e}`));
//   return entries;
// }

// // ── Step 3: Find chapter positions in body ────
// function findChapterPositions(fullText, tocEntries) {
//   const positions = [];

//   // Pre-normalize the entire body text once
//   const normalizedBody = normalize(fullText);

//   for (const title of tocEntries) {
//     const normalizedTitle = normalize(title);
//     const escaped = normalizedTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
//     // Allow flexible spaces between words
//     const flexible = escaped.replace(/\s+/g, '\\s+');

//     const match = normalizedBody.search(new RegExp(flexible, 'i'));

//     if (match !== -1) {
//       positions.push({ title, position: match });
//       console.log(`   ✅ Found: "${title}"`);
//     } else {
//       console.log(`   ⚠️  Not found: "${title}"`);
//     }
//   }

//   // Sort by position
//   positions.sort((a, b) => a.position - b.position);

//   // Remove duplicates (positions within 50 chars of each other)
//   const unique = positions.filter((p, i) =>
//     i === 0 || Math.abs(p.position - positions[i - 1].position) > 50
//   );

//   console.log(`   ✅ Matched ${unique.length}/${tocEntries.length} chapters`);
//   return unique;
// }

// // ── Step 4: Split text by chapter positions ───
// function splitByTOC(fullText, chapterPositions) {
//   const sections = [];

//   for (let i = 0; i < chapterPositions.length; i++) {
//     const start = chapterPositions[i].position;
//     const end = chapterPositions[i + 1]?.position ?? fullText.length;
//     const text = fullText.slice(start, end).trim();

//     if (text.length > 50) {
//       sections.push({
//         chapterNumber: i + 1,
//         chapterTitle: chapterPositions[i].title,
//         text,
//       });
//     }
//   }

//   return sections;
// }

// // ── Main export ───────────────────────────────
// function parseByTOC(fullText) {
//   const toc = extractTOCSection(fullText);
//   if (!toc) return null;

//   const entries = parseTOCEntries(toc.tocText);
//   if (entries.length === 0) return null;

//   // Search only after TOC section ends
//   const contentText = fullText.slice(toc.tocStart + toc.tocText.length);
//   const positions = findChapterPositions(contentText, entries);

//   if (positions.length === 0) return null;

//   // Adjust positions back to full text
//   const adjusted = positions.map(p => ({
//     ...p,
//     position: p.position + toc.tocStart + toc.tocText.length,
//   }));

//   const sections = splitByTOC(fullText, adjusted);
//   console.log(`   📚 Split into ${sections.length} chapters using TOC`);
//   return sections;
// }

// module.exports = { parseByTOC };
// utils/tocParser.js
// utils/tocParser.js

// ── Normalize text for matching ───────────────
// Strips diacritics, normalizes apostrophes and spaces
// ─────────────────────────────────────────────
// TOC Parser — fixed for pdf-parse output
// ─────────────────────────────────────────────

// ── Normalize for fuzzy matching ──────────────
// function normalize(str) {
//   return str
//     .normalize('NFD')
//     .replace(/[\u0300-\u036f]/g, '')             // strip diacritics ā→a ī→i
//     .replace(/[''ʻʼ\u2018\u2019]/g, "'")         // normalize apostrophes
//     .replace(/\.$/, '')                           // remove trailing period
//     .replace(/\s+/g, ' ')
//     .trim()
//     .toLowerCase();
// }

// // ── Fix merged words from pdf-parse ──────────
// function fixMergedWords(str) {
//   return str
//     .replace(/([a-z])([A-Z])/g, '$1 $2')
//     .replace(/([a-zA-Z])(\d)/g, '$1 $2')
//     .replace(/(\d)([a-zA-Z])/g, '$1 $2');
// }

// // ── Step 1: Find TOC section ──────────────────
// function extractTOCSection(fullText) {
//   // Must be on its own line — not mid-sentence
//   // "contents of the bag" should NOT match
//   // "Contents\n" should match
//   const strictIdx = fullText.search(/(?:^|\n)[ \t]*(Table of Contents|Contents)[ \t]*(\r?\n)/im);

//   if (strictIdx === -1) {
//     console.log('   ⚠️  No Table of Contents found');
//     return null;
//   }

//   const rest = fullText.slice(strictIdx);
//   const doubleBreak = rest.search(/\n\s*\n/);
//   const tocLength = doubleBreak !== -1 ? Math.min(doubleBreak + 10, 2000) : 1000;

//   const tocText = fullText.slice(strictIdx, strictIdx + tocLength);
//   console.log('   📋 Table of Contents found');
//   return { tocText, tocStart: strictIdx };
// }

// // ── Step 2: Parse TOC entries ─────────────────
// function parseTOCEntries(tocText) {
//   const entries = [];
//   const lines = tocText.split(/\n|\r/);

//   for (const line of lines) {
//     let trimmed = line.trim();
//     if (!trimmed) continue;

//     // Skip the header itself
//     if (/^(contents|table of contents)$/i.test(trimmed)) continue;

//     // Only accept lines ending with dots + page number
//     // Matches: "....54", ".. 54", "· 54", "   54"
//     if (!(/[.\s·]{2,}\d+\s*$/.test(trimmed))) continue;

//     // Strip page number and dots
//     let cleaned = trimmed
//       .replace(/[\s\.·]+\d+\s*$/, '')
//       .replace(/\s{2,}/g, ' ')
//       .trim();

//     if (cleaned.length < 4) continue;

//     cleaned = fixMergedWords(cleaned);
//     cleaned = cleaned.replace(/[''ʻʼ\u2018\u2019]/g, "'");

//     entries.push(cleaned);
//   }

//   console.log(`   📑 Found ${entries.length} TOC entries`);
//   if (entries.length > 0) {
//     entries.forEach((e, i) => console.log(`      ${i + 1}. "${e}"`));
//   }
//   return entries;
// }

// // ── Step 3: Find each chapter in body text ────
// function findChapterPositions(fullText, tocEntries) {
//   const positions = [];
//   const normBody = normalize(fullText);

//   for (const title of tocEntries) {
//     const normTitle = normalize(title);
//     const escaped = normTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
//     const flexible = escaped.replace(/\s+/g, '[\\s]{0,4}');

//     let matched = false;

//     // Primary: fuzzy regex match on normalized text
//     try {
//       const match = normBody.search(new RegExp(flexible, 'i'));
//       if (match !== -1) {
//         // Map back to raw text using first 5 words
//         const firstWords = title.split(' ').slice(0, 5).join(' ');
//         const rawMatch = fullText.indexOf(firstWords);
//         if (rawMatch !== -1) {
//           positions.push({ title, position: rawMatch });
//           console.log(`   ✅ Found: "${title}"`);
//           matched = true;
//         }
//       }
//     } catch (e) {}

//     // Fallback: first 3 words raw search
//     if (!matched) {
//       const short = title.split(' ').slice(0, 3).join(' ');
//       const rawMatch = fullText.indexOf(short);
//       if (rawMatch !== -1) {
//         positions.push({ title, position: rawMatch });
//         console.log(`   ⚡ Found (short): "${title}"`);
//       } else {
//         console.log(`   ⚠️  Not found: "${title}"`);
//       }
//     }
//   }

//   positions.sort((a, b) => a.position - b.position);

//   // Remove duplicates within 200 chars
//   const unique = positions.filter((p, i) =>
//     i === 0 || (p.position - positions[i - 1].position) > 200
//   );

//   console.log(`   Matched ${unique.length}/${tocEntries.length} chapters inside main text`);
//   return unique;
// }

// // ── Step 4: Split text into sections ─────────
// function splitByTOC(fullText, chapterPositions) {
//   const sections = [];

//   for (let i = 0; i < chapterPositions.length; i++) {
//     const start = chapterPositions[i].position;
//     const end   = chapterPositions[i + 1]?.position ?? fullText.length;
//     const text  = fullText.slice(start, end).trim();

//     if (text.length > 100) {
//       sections.push({
//         chapterNumber: i + 1,
//         chapterTitle:  chapterPositions[i].title,
//         text,
//       });
//     }
//   }

//   return sections;
// }

// // ── Main export ───────────────────────────────
// function parseByTOC(fullText) {

//   // Guard: empty input
//   if (!fullText || fullText.trim().length === 0) {
//     console.log('   ⚠️  Empty text passed to TOC parser');
//     return null;
//   }

//   // Step 1 — Find TOC
//   const toc = extractTOCSection(fullText);
//   if (!toc) return null;

//   // Step 2 — Parse entries
//   const entries = parseTOCEntries(toc.tocText);
//   if (entries.length === 0) {
//     console.log('   ⚠️  No valid TOC entries found — falling back to regex');
//     return null;
//   }

//   // Step 3 — Find positions in body after TOC
//   const afterTOC = fullText.slice(toc.tocStart + toc.tocText.length);
//   const positions = findChapterPositions(afterTOC, entries);

//   // ── KEY FIX: Return null instead of fallback ──
//   // Lets chunkText.js use its regex chapter detection
//   if (positions.length < 2) {
//     console.log(`   ⚠️  Only ${positions.length} chapter(s) matched — falling back to regex`);
//     return null;
//   }

//   // Step 4 — Adjust positions to full text coordinates
//   const offset = toc.tocStart + toc.tocText.length;
//   let adjusted = positions.map(p => ({
//     ...p,
//     position: p.position + offset,
//   }));

//   // Inject Chapter 1 using "In the Name of God" anchor (Tuzuk specific)
//   const bodyAnchor = fullText.indexOf('In the Name of God', toc.tocStart);
//   if (bodyAnchor !== -1 && bodyAnchor < adjusted[0].position) {
//     const segment = fullText.slice(toc.tocStart, bodyAnchor);
//     const lines   = segment.split('\n');

//     for (let i = lines.length - 1; i >= 0; i--) {
//       const l = lines[i].trim().replace(/\.$/, '');
//       if (l.length > 5 && !/copyright|sanipanhwar|tuzuk|volume/i.test(l)) {
//         const ch1Pos = toc.tocStart + lines.slice(0, i).join('\n').length + 1;
//         if (ch1Pos < adjusted[0].position) {
//           adjusted.unshift({ title: l, position: ch1Pos });
//           console.log(`   ✅ Chapter 1 injected: "${l}"`);
//         }
//         break;
//       }
//     }
//   }

//   // Re-number sequentially
//   adjusted = adjusted.map((p, i) => ({ ...p, chapterNumber: i + 1 }));

//   // Step 5 — Split
//   const sections = splitByTOC(fullText, adjusted);

//   // One more safety check
//   if (sections.length < 2) {
//     console.log(`   ⚠️  TOC split produced only ${sections.length} section — falling back to regex`);
//     return null;
//   }

//   console.log(`   📚 Split into ${sections.length} chapters using TOC`);
//   return sections;
// }

// module.exports = { parseByTOC };

// // utils/tocParser.js
// // ─────────────────────────────────────────────
// // TOC Parser — genre-agnostic, general purpose
// // Works across historical, fiction, academic,
// // non-fiction and any structured book format
// // ─────────────────────────────────────────────

// // ── Normalize for fuzzy matching ──────────────
// // Strips diacritics, normalizes apostrophes/spaces
// function normalize(str) {
//   return str
//     .normalize('NFD')
//     .replace(/[\u0300-\u036f]/g, '')           // strip diacritics ā→a ī→i
//     .replace(/[''ʻʼ\u2018\u2019]/g, "'")       // normalize apostrophe variants
//     .replace(/\.$/, '')                         // remove trailing period
//     .replace(/\s+/g, ' ')
//     .trim()
//     .toLowerCase();
// }

// // ── Fix merged words from pdf-parse ──────────
// // "SecondNew" → "Second New", "NewYear's" → "New Year's"
// function fixMergedWords(str) {
//   return str
//     .replace(/([a-z])([A-Z])/g, '$1 $2')       // camelCase split
//     .replace(/([a-zA-Z])(\d)/g, '$1 $2')        // letter+digit
//     .replace(/(\d)([a-zA-Z])/g, '$1 $2');       // digit+letter
// }

// // ─────────────────────────────────────────────
// // Step 1: Find TOC section
// // ─────────────────────────────────────────────
// function extractTOCSection(fullText) {

//   // Match "Contents" or "Table of Contents" only when it appears
//   // on its own line — tabs/spaces allowed around it, but nothing else.
//   // "contents of the bag" will NOT match.
//   // Handles both \n and \r\n line endings.
//   const tocRegex = /(?:^|\r?\n)[ \t]*(Table\s+of\s+Contents|Contents)[ \t]*(?:\r?\n|$)/im;
//   const match = tocRegex.exec(fullText);

//   if (!match) {
//     console.log('   ⚠️  No Table of Contents found');
//     return null;
//   }

//   const tocStart = match.index;

//   // Dynamically size the TOC window:
//   // Scan forward for the first fully blank line that ends the TOC block.
//   // Cap at 4000 chars to handle large books with many chapters.
//   const rest = fullText.slice(tocStart + match[0].length);
//   const blankLineIdx = rest.search(/\n[ \t]*\n[ \t]*\n/); // two consecutive blank lines = section end

//   let tocLength;
//   if (blankLineIdx !== -1 && blankLineIdx < 4000) {
//     tocLength = match[0].length + blankLineIdx + 20;
//   } else {
//     // No double blank found — take up to 4000 chars
//     tocLength = Math.min(4000, fullText.length - tocStart);
//   }

//   const tocText = fullText.slice(tocStart, tocStart + tocLength);

//   console.log(`   📋 Table of Contents found (window: ${tocLength} chars)`);
//   return { tocText, tocStart };
// }

// // ─────────────────────────────────────────────
// // Step 2: Parse TOC entries
// // Handles all common TOC formats:
// //   Chapter One..........5
// //   CHAPTER 1 ............12
// //   I. Introduction....1
// //   1 Introduction    5
// //   Part One..........10
// // ─────────────────────────────────────────────
// function parseTOCEntries(tocText) {
//   const entries = [];
//   const lines = tocText.split(/\r?\n|\r/);

//   for (const line of lines) {
//     let trimmed = line.trim();
//     if (!trimmed) continue;

//     // Skip the TOC heading itself
//     if (/^(contents|table of contents)$/i.test(trimmed)) continue;

//     // Accept lines that end with a page number, with any separator:
//     //   dots:   "Chapter One........5"
//     //   spaces: "Chapter One      5"
//     //   middle-dots: "Chapter One ·····5"
//     //   single space before number: "Chapter One 5"
//     if (!/[\s.·_-]*\d+\s*$/.test(trimmed)) continue;

//     // Must have at least some title text before the number
//     // Reject lines that are purely numeric like "2005" or "12"
//     if (/^\d+\s*$/.test(trimmed)) continue;

//     // Strip trailing page number and separators
//     let cleaned = trimmed
//       .replace(/[\s.·_-]+\d+\s*$/, '')
//       .replace(/\s{2,}/g, ' ')
//       .trim();

//     if (cleaned.length < 3) continue;

//     // Fix merged words (pdf-parse artifact)
//     cleaned = fixMergedWords(cleaned);

//     // Normalize apostrophes
//     cleaned = cleaned.replace(/[''ʻʼ\u2018\u2019]/g, "'");

//     entries.push(cleaned);
//   }

//   console.log(`   📑 Found ${entries.length} TOC entries`);
//   entries.forEach((e, i) => console.log(`      ${i + 1}. "${e}"`));

//   return entries;
// }

// // ─────────────────────────────────────────────
// // Step 3: Find each chapter's actual position
// // in the body text (after the TOC section)
// //
// // Fix: matches on normalized body but maps back
// // to raw text by scanning a window around the
// // normalized match position — avoids landing on
// // the TOC line itself instead of the chapter.
// // ─────────────────────────────────────────────
// function findChapterPositions(bodyText, tocEntries) {
//   const positions   = [];
//   const normBody    = normalize(bodyText);
//   let   matchedCount = 0;

//   for (const title of tocEntries) {
//     const normTitle = normalize(title);
//     const escaped   = normTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
//     // Allow 0–6 whitespace chars between words (handles line-break merging)
//     const flexible  = escaped.replace(/\s+/g, '[\\s]{0,6}');

//     let matched = false;

//     // ── Primary: match on normalized body ────
//     try {
//       const normMatch = normBody.search(new RegExp(flexible, 'i'));

//       if (normMatch !== -1) {
//         // Map normalized position back to raw text.
//         // Scan a ±300 char window around the normalized index
//         // to find the actual raw position of the title.
//         const windowStart = Math.max(0, normMatch - 300);
//         const windowEnd   = Math.min(bodyText.length, normMatch + title.length + 300);
//         const rawWindow   = bodyText.slice(windowStart, windowEnd);

//         // Try exact first words match inside the raw window
//         const firstWords  = title.split(' ').slice(0, 4).join(' ');
//         const windowIdx   = rawWindow.indexOf(firstWords);

//         if (windowIdx !== -1) {
//           positions.push({ title, position: windowStart + windowIdx });
//           console.log(`   ✅ Matched: "${title}"`);
//           matched = true;
//           matchedCount++;
//         }
//       }
//     } catch (e) {
//       // Regex compile error — skip this entry
//     }

//     // ── Fallback: first 3 words raw search ───
//     if (!matched) {
//       const short    = title.split(' ').slice(0, 3).join(' ');
//       const rawMatch = bodyText.indexOf(short);

//       if (rawMatch !== -1) {
//         positions.push({ title, position: rawMatch });
//         console.log(`   ⚡ Matched (short): "${title}"`);
//         matchedCount++;
//       } else {
//         console.log(`   ⚠️  Not found: "${title}"`);
//       }
//     }
//   }

//   // Sort by position (chronological order in text)
//   positions.sort((a, b) => a.position - b.position);

//   // Remove duplicates — positions within 300 chars of each other
//   const unique = positions.filter((p, i) =>
//     i === 0 || (p.position - positions[i - 1].position) > 300
//   );

//   // ── Validation stats ──────────────────────
//   console.log(`\n   📊 TOC Match Statistics:`);
//   console.log(`      Entries parsed  : ${tocEntries.length}`);
//   console.log(`      Matched in body : ${matchedCount}`);
//   console.log(`      After dedup     : ${unique.length}`);
//   console.log(`      Match rate      : ${Math.round((matchedCount / tocEntries.length) * 100)}%\n`);

//   return unique;
// }

// // ─────────────────────────────────────────────
// // Step 4: Split full text by chapter positions
// // ─────────────────────────────────────────────
// function splitByTOC(fullText, chapterPositions) {
//   const sections = [];

//   for (let i = 0; i < chapterPositions.length; i++) {
//     const start = chapterPositions[i].position;
//     const end   = chapterPositions[i + 1]?.position ?? fullText.length;
//     const text  = fullText.slice(start, end).trim();

//     // Skip ghost sections (position artifacts with no real content)
//     if (text.length > 100) {
//       sections.push({
//         chapterNumber : i + 1,
//         chapterTitle  : chapterPositions[i].title,
//         text,
//       });
//     }
//   }

//   return sections;
// }

// // ─────────────────────────────────────────────
// // Main export
// // Returns array of { chapterNumber, chapterTitle, text }
// // Returns null if TOC not found or matching fails —
// // caller (chunkText.js) handles the null case.
// // NO regex fallback here — TOC-only methodology.
// // ─────────────────────────────────────────────
// function parseByTOC(fullText) {

//   if (!fullText || fullText.trim().length === 0) {
//     console.log('   ⚠️  Empty text passed to TOC parser');
//     return null;
//   }

//   // Step 1 — Find TOC heading
//   const toc = extractTOCSection(fullText);
//   if (!toc) return null;

//   // Step 2 — Parse TOC entries
//   const entries = parseTOCEntries(toc.tocText);
//   if (entries.length === 0) {
//     console.log('   ⚠️  No valid TOC entries found');
//     return null;
//   }

//   // Step 3 — Find chapter positions in body (after TOC)
//   const afterTOC  = fullText.slice(toc.tocStart + toc.tocText.length);
//   const positions = findChapterPositions(afterTOC, entries);

//   if (positions.length < 2) {
//     console.log(`   ⚠️  Only ${positions.length} chapter(s) located — TOC matching insufficient`);
//     return null;
//   }

//   // Step 4 — Adjust positions back to full-text coordinates
//   const offset   = toc.tocStart + toc.tocText.length;
//   const adjusted = positions.map((p, i) => ({
//     ...p,
//     chapterNumber : i + 1,
//     position      : p.position + offset,
//   }));

//   // Step 5 — Split into sections
//   const sections = splitByTOC(fullText, adjusted);

//   if (sections.length < 2) {
//     console.log(`   ⚠️  Split produced only ${sections.length} section — returning null`);
//     return null;
//   }

//   console.log(`   📚 Successfully split into ${sections.length} chapters via TOC`);
//   return sections;
// }

// module.exports = { parseByTOC };


// // utils/tocParser.js
// // ─────────────────────────────────────────────
// // TOC Parser — genre-agnostic, general purpose
// // Works across historical, fiction, academic,
// // non-fiction, and ebook/hyperlink-style TOCs
// //
// // TOC-only methodology: chapter boundaries come
// // from the book's own Table of Contents. There is
// // NO regex chapter-detection fallback.
// // ─────────────────────────────────────────────
 
// // ── Collapse letter-spaced text ──────────────
// // "C o n t e n t s" → "Contents"
// // Used for detection only, never on body text.
// function collapseLetterSpacing(text) {
//   return text.replace(/\b(\w)(?: (\w)){2,}\b/g, (match) => {
//     const tokens = match.split(' ');
//     if (tokens.every((t) => t.length === 1)) return tokens.join('');
//     return match;
//   });
// }
 
// // ── Fold text for matching ────────────────────
// // Lowercase, strip diacritics (ā→a), unify
// // apostrophes and dashes. Keeps the SAME length
// // as the input so a match index in the folded
// // text is also the index in the raw text.
// function fold(str) {
//   let out = '';
//   for (let i = 0; i < str.length; i++) {
//     const ch = str[i];
//     let f;
//     if (/[‘’ʼ`´]/.test(ch))      f = "'";
//     else if (/[“”]/.test(ch))                    f = '"';
//     else if (/[‐-―−]/.test(ch))             f = '-';
//     else f = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
//     if (f.length !== 1) f = ch;   // never change length
//     out += f;
//   }
//   return out;
// }
 
// function escapeRegex(str) {
//   return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// }
 
// // ── Page-number patterns ─────────────────────
// // Strong: dot leaders or wide gap before the number
// //   "Chapter One ........ 12"   "Preface ..... ix"
// // Weak: single space before the number
// //   "Introduction 5"  (also matches "Entry 1" — so
// //   we only trust it when MOST lines look like this)
// const STRONG_PAGE_RE = /^(.+?)(?:\s*[.·_…]{2,}\s*|\s{2,})([ivxlcdm]+|\d{1,4})\s*$/i;
// const WEAK_PAGE_RE   = /^(.+?)\s+(\d{1,4})\s*$/;
 
// function stripPageNumber(line) {
//   const m = STRONG_PAGE_RE.exec(line) || WEAK_PAGE_RE.exec(line);
//   return m ? m[1].replace(/[\s.·_…]+$/, '').trim() : line;
// }
 
// // ── Does a line look like a TOC entry? ───────
// // TOC entries are short titles, not sentences.
// //   "One" / "Part I" / "Production Log – Entry 1"
// //   "Chapter 3 ......... 41" / "Acknowledgements"
// function looksLikeTOCLine(line) {
//   const t = line.trim();
//   if (!t || t.length > 120) return false;
//   if (STRONG_PAGE_RE.test(t)) return true;
//   if (/^(isbn|copyright ©|©|all rights reserved|www\.|http)/i.test(t)) return false;
//   if (/[.!?]["')\]]?$/.test(t)) return false;            // ends like a sentence
//   if (t.split(/\s+/).length > 16) return false;          // too long for a title
//   return true;
// }
 
// // ─────────────────────────────────────────────
// // Step 1: Find TOC section
// // Finds the "Contents" heading, then walks line
// // by line while the lines still look like TOC
// // entries. The TOC ends when:
// //   • the body starts repeating an entry title
// //     ("One" appears again as the chapter heading)
// //   • two prose lines appear in a row
// //   • a very long line (paragraph) appears
// // ─────────────────────────────────────────────
// function extractTOCSection(fullText) {
//   const lines   = fullText.split('\n');
//   const offsets = [];
//   let   acc     = 0;
//   for (const l of lines) { offsets.push(acc); acc += l.length + 1; }
 
//   // ── Heading on its own line ────────────────
//   let headingLine = -1;
//   let blobLine    = false;
//   for (let i = 0; i < lines.length; i++) {
//     const t = collapseLetterSpacing(lines[i]).trim();
//     if (/^(table\s+of\s+)?contents$/i.test(t)) { headingLine = i; break; }
//   }
 
//   // ── Fallback: whole TOC flattened onto one line
//   //    "Contents Cover Title page One Two ..."
//   if (headingLine === -1) {
//     for (let i = 0; i < lines.length; i++) {
//       const t = collapseLetterSpacing(lines[i]).trim();
//       if (/^(table\s+of\s+)?contents\s+\S/i.test(t) && t.length > 40) {
//         headingLine = i;
//         blobLine    = true;
//         break;
//       }
//     }
//   }
 
//   if (headingLine === -1) {
//     console.log('   ⚠️  No Table of Contents found');
//     return null;
//   }
 
//   const tocStart = offsets[headingLine];
 
//   if (blobLine) {
//     const tocEnd = tocStart + lines[headingLine].length;
//     console.log(`   📋 Table of Contents found on a single line (${tocEnd - tocStart} chars)`);
//     return { tocText: fullText.slice(tocStart, tocEnd), tocStart, tocEnd };
//   }
 
//   // ── Walk forward line by line ──────────────
//   const seen   = new Set();
//   let endLine  = headingLine;
//   let prose    = 0;
 
//   const nextNonEmpty = (from) => {
//     for (let j = from; j < lines.length; j++) {
//       const t = collapseLetterSpacing(lines[j]).trim();
//       if (t) return t;
//     }
//     return null;
//   };
 
//   for (let i = headingLine + 1; i < lines.length; i++) {
//     if (offsets[i] - tocStart > 12000) break;           // hard safety cap
 
//     const t = collapseLetterSpacing(lines[i]).trim();
//     if (!t) continue;
 
//     const key = fold(stripPageNumber(t));
 
//     // A title we've already listed → maybe the body has started.
//     // Check what follows: a new TOC-like entry means it was just a
//     // repeated running header; prose or another repeat means the
//     // body has begun.
//     if (seen.has(key)) {
//       const next = nextNonEmpty(i + 1);
//       const nextKey = next ? fold(stripPageNumber(next)) : null;
//       if (!next || !looksLikeTOCLine(next) || seen.has(nextKey)) break;
//       continue;
//     }
 
//     if (looksLikeTOCLine(t)) {
//       seen.add(key);
//       endLine = i;
//       prose   = 0;
//     } else {
//       prose++;
//       if (prose >= 2 || t.length > 200) break;
//     }
//   }
 
//   const tocEnd  = offsets[endLine] + lines[endLine].length;
//   const tocText = fullText.slice(tocStart, tocEnd);
 
//   console.log(`   📋 Table of Contents found (${endLine - headingLine} lines, ${tocText.length} chars)`);
//   return { tocText, tocStart, tocEnd };
// }
 
// // ─────────────────────────────────────────────
// // Step 2: Parse TOC entries
// // Two formats, decided by majority vote:
// //
// // A) Page-numbered TOC (print books)
// //      Chapter One..........5
// //      I. Introduction....1
// //      1 Introduction    5
// //
// // B) Hyperlink TOC (ebooks) — no page numbers
// //      One
// //      Production Log – Entry 1
// //      Transcript of interview with Ravi Singh
// //
// // Majority vote matters: in an ebook TOC, a title
// // like "Production Log – Entry 1" ends in a digit
// // but that digit is part of the title, not a page.
// // ─────────────────────────────────────────────
// function parseTOCEntries(tocText) {
//   const text = collapseLetterSpacing(tocText);
//   let lines  = text.split(/\r?\n|\r/).map((l) => l.trim()).filter(Boolean);
 
//   // Drop the heading itself
//   if (lines.length && /^(table\s+of\s+)?contents$/i.test(lines[0])) lines.shift();
 
//   // ── Single-line blob → split it ────────────
//   if (lines.length <= 2 && lines.join(' ').length > 60) {
//     const blob = lines.join(' ').replace(/^(table\s+of\s+)?contents\s+/i, '');
//     const splitRe = /\s+(?=(?:Cover|Title\s+page|Copyright|Dedication|Epigraph|Contents|Preface|Foreword|Introduction|Prologue|Epilogue|Afterword|Acknowledg\w*|Appendix|Index|Glossary|Bibliography|Notes|Endnotes|About\s+the\s+Author|Part\s+[IVXLC\d]+|Chapter\s+\w+|Book\s+\w+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|Fourteen|Fifteen|Sixteen|Seventeen|Eighteen|Nineteen|Twenty|Thirty|Forty|Fifty|Sixty|Seventy|Eighty|Ninety)\b)/;
//     lines = blob.split(splitRe).map((l) => l.trim()).filter(Boolean);
//     console.log(`   📋 TOC was flattened onto one line — split into ${lines.length} candidates`);
//   }
 
//   const candidates = lines.filter(looksLikeTOCLine);
//   if (candidates.length === 0) {
//     console.log('   📑 Found 0 TOC entries');
//     return [];
//   }
 
//   // ── Majority vote: page-numbered or not? ───
//   const strong = candidates.filter((l) => STRONG_PAGE_RE.test(l)).length;
//   const weak   = candidates.filter((l) => !STRONG_PAGE_RE.test(l) && WEAK_PAGE_RE.test(l)).length;
//   const pageNumbered =
//     strong >= candidates.length * 0.4 ||
//     (strong + weak) >= candidates.length * 0.7;
 
//   const entries = [];
//   for (const line of candidates) {
//     let title = pageNumbered ? stripPageNumber(line) : line;
//     title = title
//       .replace(/[‘’ʼ]/g, "'")
//       .replace(/\s{2,}/g, ' ')
//       .trim();
//     if (title.length < 2) continue;
//     if (/^\d+$/.test(title)) continue;                    // pure numbers
//     entries.push(title);
//   }
 
//   console.log(
//     `   📑 Found ${entries.length} TOC entries ` +
//     `(${pageNumbered ? 'page-numbered format' : 'ebook/hyperlink format — no page numbers'})`
//   );
//   entries.forEach((e, i) => console.log(`      ${i + 1}. "${e}"`));
 
//   return entries;
// }
 
// // ─────────────────────────────────────────────
// // Step 3: Find each chapter's actual position
// // in the body text (after the TOC section)
// //
// // • Sequential: each title is searched only AFTER
// //   the previous match. A book's chapters appear in
// //   TOC order, so "Two" can never match before "One",
// //   and repeated titles ("Interlude") match in turn.
// // • Line-anchored first: a chapter heading sits on
// //   its own line. "One" will not match "One day she
// //   walked…" or "someone".
// // • Loose fallback only for titles of 3+ words —
// //   short titles are too ambiguous to match mid-line.
// // ─────────────────────────────────────────────
// function findChapterPositions(bodyText, tocEntries) {
//   const positions = [];
//   const folded    = fold(bodyText);
//   let   cursor    = 0;
//   let   matchedCount = 0;
 
//   for (const title of tocEntries) {
//     const words = fold(title).replace(/[.:;,]+$/, '').trim().split(/\s+/).filter(Boolean);
//     if (words.length === 0) continue;
 
//     const strictPat = words.map(escapeRegex).join('[ \\t]+');
//     const loosePat  = words.map(escapeRegex).join('\\s+');
 
//     let position = -1;
//     let how      = '';
 
//     // ── Primary: title alone on its line ─────
//     // Optional "Chapter"/"Part" prefix in the body
//     const strictRe = new RegExp(
//       `(^|\\n)[ \\t]*(?:(?:chapter|part)[ \\t]+)?${strictPat}[ \\t]*(?=\\n|$)`, 'g'
//     );
//     strictRe.lastIndex = cursor;
//     const sm = strictRe.exec(folded);
//     if (sm) {
//       position = sm.index + sm[1].length;
//       how      = '✅ Matched';
//     }
 
//     // ── Fallback: anywhere, word-bounded ─────
//     if (position === -1 && words.length >= 3) {
//       const looseRe = new RegExp(`(?<![\\w'])${loosePat}(?![\\w'])`, 'g');
//       looseRe.lastIndex = cursor;
//       const lm = looseRe.exec(folded);
//       if (lm) {
//         position = lm.index;
//         how      = '⚡ Matched (inline)';
//       }
//     }
 
//     if (position === -1) {
//       console.log(`   ⚠️  Not found: "${title}"`);
//       continue;
//     }
 
//     positions.push({ title, position });
//     cursor = position + 1;
//     matchedCount++;
//     console.log(`   ${how}: "${title}"`);
//   }
 
//   // ── Validation stats ──────────────────────
//   console.log(`\n   📊 TOC Match Statistics:`);
//   console.log(`      Entries parsed  : ${tocEntries.length}`);
//   console.log(`      Matched in body : ${matchedCount}`);
//   console.log(`      Match rate      : ${Math.round((matchedCount / tocEntries.length) * 100)}%\n`);
 
//   return positions;
// }
 
// // ─────────────────────────────────────────────
// // Step 4: Split full text by chapter positions
// // Sections under 100 chars (e.g. a "Part I" page
// // that holds only its title) are skipped, and
// // chapter numbers stay continuous.
// // ─────────────────────────────────────────────
// function splitByTOC(fullText, chapterPositions) {
//   const sections = [];
 
//   for (let i = 0; i < chapterPositions.length; i++) {
//     const start = chapterPositions[i].position;
//     const end   = chapterPositions[i + 1]?.position ?? fullText.length;
//     const text  = fullText.slice(start, end).trim();
 
//     if (text.length > 100) {
//       sections.push({
//         chapterNumber : sections.length + 1,
//         chapterTitle  : chapterPositions[i].title,
//         text,
//       });
//     }
//   }
 
//   return sections;
// }
 
// // ─────────────────────────────────────────────
// // Main export
// // Returns array of { chapterNumber, chapterTitle, text }
// // Returns null if TOC not found or matching fails —
// // caller (chunkText.js) handles the null case.
// // NO regex fallback here — TOC-only methodology.
// // ─────────────────────────────────────────────
// function parseByTOC(fullText) {
 
//   if (!fullText || fullText.trim().length === 0) {
//     console.log('   ⚠️  Empty text passed to TOC parser');
//     return null;
//   }
 
//   // Step 1 — Find TOC
//   const toc = extractTOCSection(fullText);
//   if (!toc) return null;
 
//   // Step 2 — Parse TOC entries
//   const entries = parseTOCEntries(toc.tocText);
//   if (entries.length < 2) {
//     console.log('   ⚠️  No valid TOC entries found');
//     return null;
//   }
 
//   // Step 3 — Find chapter positions in body (after TOC)
//   const afterTOC  = fullText.slice(toc.tocEnd);
//   const positions = findChapterPositions(afterTOC, entries);
 
//   if (positions.length < 2) {
//     console.log(`   ⚠️  Only ${positions.length} chapter(s) located — TOC matching insufficient`);
//     return null;
//   }
 
//   // Step 4 — Shift positions back to full-text coordinates
//   const adjusted = positions.map((p) => ({
//     ...p,
//     position: p.position + toc.tocEnd,
//   }));
 
//   // Step 5 — Split into sections
//   const sections = splitByTOC(fullText, adjusted);
 
//   if (sections.length < 2) {
//     console.log(`   ⚠️  Split produced only ${sections.length} section — returning null`);
//     return null;
//   }
 
//   console.log(`   📚 Successfully split into ${sections.length} chapters via TOC`);
//   return sections;
// }
 
// module.exports = { parseByTOC };


// utils/tocParser.js
// ─────────────────────────────────────────────
// TOC Parser — genre-agnostic, general purpose
//
// TOC-only methodology. Chapter boundaries always
// come from the book's own Table of Contents.
// There is NO regex chapter-detection fallback.
//
// The TOC is read from the most reliable source
// the PDF offers, in this order:
//
//   Tier 1  PDF outline (bookmarks)      exact pages + nesting
//   Tier 2  Clickable TOC links          exact pages + indentation
//   Tier 3  Printed TOC with page nos.   page numbers → PDF pages
//   Tier 4  Printed TOC titles only      title matching in text
//
// Tiers 1–3 are resolved in pdfservice.js and built
// here with buildStructure(). Tier 4 is parseByTOC().
// ─────────────────────────────────────────────
 
// ─────────────────────────────────────────────
// Shared helpers
// ─────────────────────────────────────────────
 
// "C o n t e n t s" → "Contents" (detection only)
function collapseLetterSpacing(text) {
  return text.replace(/\b(\w)(?: (\w)){2,}\b/g, (match) => {
    const tokens = match.split(' ');
    if (tokens.every((t) => t.length === 1)) return tokens.join('');
    return match;
  });
}
 
// Lowercase, strip diacritics (ā→a), unify apostrophes
// and dashes. Keeps the SAME length as the input so a
// match index in folded text is also the raw index.
function fold(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    let f;
    if (/[‘’ʼ`´]/.test(ch))  f = "'";
    else if (/[“”]/.test(ch))                f = '"';
    else if (/[‐-―−]/.test(ch))         f = '-';
    else f = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (f.length !== 1) f = ch;
    out += f;
  }
  return out;
}
 
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
 
// Comparable key for a title: folded, punctuation-free
function titleKey(str) {
  return fold(collapseLetterSpacing(str))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
 
// Title key without leading numbering:
// "Chapter 12: The End" / "12. The End" / "XII The End" → "the end"
function coreKey(str) {
  const k = titleKey(str)
    .replace(/^(chapter|chap|ch|section|lesson|unit)\s+/, '')
    .replace(/^(\d+|[ivxlcdm]+)(\s+|$)/, '')
    .trim();
  return k || titleKey(str);
}
 
function cleanTitle(str) {
  return String(str || '')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}
 
// ── Entry classification ─────────────────────
// Labels that point at front matter, not content
const FRONT_MATTER_RE = /^(cover|front cover|title|title page|half title|half-title|copyright|copyright page|dedication|contents|table of contents|also by\b.*|praise for\b.*|epigraph|frontispiece)$/i;
 
// Back matter — never belongs to the last Part
const BACK_MATTER_RE = /^(acknowledg(e)?ments?|about the authors?|endnotes|notes|bibliography|references|index|glossary|afterword|author'?s note|appendix\b.*)$/i;
 
// "Part I", "Book Two", "Volume 3"
const PART_RE = /^(part|book|volume)\s+([ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|first|second|third|fourth|fifth|sixth)\b/i;
 
// ── Page-number patterns (printed TOCs) ──────
// Strong: dot leaders or wide gap → "Chapter One ........ 12"
// Weak:   single space            → "Introduction 5"
//         (also matches "Entry 1", so only trusted when MOST lines look like this)
const STRONG_PAGE_RE = /^(.+?)(?:\s*[.·_…]{2,}\s*|\s{2,})([ivxlcdm]+|\d{1,4})\s*$/i;
const WEAK_PAGE_RE   = /^(.+?)\s+(\d{1,4})\s*$/;
 
function stripPageNumber(line) {
  const m = STRONG_PAGE_RE.exec(line) || WEAK_PAGE_RE.exec(line);
  return m ? m[1].replace(/[\s.·_…]+$/, '').trim() : line;
}
 
// TOC entries are short titles, not sentences
function looksLikeTOCLine(line) {
  const t = line.trim();
  if (!t || t.length > 120) return false;
  if (STRONG_PAGE_RE.test(t)) return true;
  if (/^(isbn|copyright ©|©|all rights reserved|www\.|http)/i.test(t)) return false;
  if (/[.!?]["')\]]?$/.test(t)) return false;
  if (t.split(/\s+/).length > 16) return false;
  return true;
}
 
// Group x positions into indentation levels (0, 1, 2…)
// Returns null when the layout doesn't look like a
// real indented TOC (centered text, ragged layout).
function indentLevels(xs) {
  const valid = xs.filter((x) => typeof x === 'number');
  if (valid.length < 2) return null;
  const sorted = [...new Set(valid.map((x) => Math.round(x)))].sort((a, b) => a - b);
  const clusters = [];
  for (const x of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && x - last[last.length - 1] <= 8) last.push(x);
    else clusters.push([x]);
  }
  if (clusters.length > 4) return null;
  const starts = clusters.map((c) => c[0]);
  return (x) => {
    if (typeof x !== 'number') return 0;
    let level = 0;
    for (let i = 0; i < starts.length; i++) if (Math.round(x) >= starts[i] - 2) level = i;
    return level;
  };
}
 
// Longest subsequence (keeps order) whose keys never
// go backwards. Used so one out-of-order entry can't
// break every entry after it.
function longestOrdered(items, keyFn, weightFn = () => 1) {
  const n = items.length;
  if (n === 0) return [];
  const best = new Array(n).fill(0);
  const prev = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    best[i] = weightFn(items[i]);
    for (let j = 0; j < i; j++) {
      if (keyFn(items[j]) <= keyFn(items[i]) && best[j] + weightFn(items[i]) > best[i]) {
        best[i] = best[j] + weightFn(items[i]);
        prev[i] = j;
      }
    }
  }
  let end = 0;
  for (let i = 1; i < n; i++) if (best[i] > best[end]) end = i;
  const out = [];
  for (let i = end; i !== -1; i = prev[i]) out.push(items[i]);
  return out.reverse();
}
 
// ─────────────────────────────────────────────
// Page slicing (Tiers 1–3)
// pageLines[p] = [{ text, x, y, fontSize }]
// PDF y grows upward: a line is "at or below" a
// destination when its baseline is under the
// destination's top (with a small tolerance so the
// heading line itself is included).
// ─────────────────────────────────────────────
 
function atOrBelow(line, top) {
  if (top == null || line.y == null) return true;
  return line.y <= top + (line.fontSize || 10) * 0.8;
}
 
function sliceText(pageLines, start, end) {
  const out = [];
  const lastPage = end ? end.pageIndex : pageLines.length - 1;
 
  for (let p = start.pageIndex; p <= lastPage; p++) {
    for (const line of pageLines[p] || []) {
      if (p === start.pageIndex && !atOrBelow(line, start.top)) continue;
      if (end && p === end.pageIndex && atOrBelow(line, end.top)) continue;
      out.push(line.text);
    }
    out.push(''); // page break → blank line
  }
 
  return out.join('\n').trim();
}
 
// ─────────────────────────────────────────────
// buildStructure — Tiers 1, 2, 3
//
// entries: [{ title, pageIndex, top, depth }] in TOC order
// Returns { chapters, stats } or null if the result
// fails the quality checks.
//
// chapters: [{
//   chapterNumber, chapterTitle, partTitle, text,
//   sections: [{ sectionTitle, text }]   // first may be the
// }]                                     // chapter intro (null title)
// ─────────────────────────────────────────────
 
function buildStructure(rawEntries, pageLines, options = {}) {
  const source = options.source || 'structure';
  const clean  = options.clean  || ((t) => t.trim());
  const totalEntries = rawEntries.length;
 
  // 1. Keep entries that resolved to a real page
  let entries = rawEntries
    .filter((e) => e && Number.isInteger(e.pageIndex) && e.pageIndex >= 0 && e.pageIndex < pageLines.length)
    .map((e) => ({ ...e, title: cleanTitle(e.title), depth: e.depth || 0 }))
    .filter((e) => e.title.length > 0);
 
  const resolved = entries.length;
 
  // 2. Drop front-matter labels (Cover, Title page, Contents…)
  const frontDropped = entries.filter((e) => FRONT_MATTER_RE.test(titleKey(e.title))).length;
  entries = entries.filter((e) => !FRONT_MATTER_RE.test(titleKey(e.title)));
 
  // 3a. Refine each position to the title's own line.
  //     Many ebooks point every link at the top of the page; when
  //     two entries share a page, the title line tells them apart.
  for (const e of entries) {
    const lines = (pageLines[e.pageIndex] || []).filter((l) => atOrBelow(l, e.top));
    const hit = findTitleOnPage(lines, e.title, 400);
    if (hit && hit.y != null) e.top = hit.y + 0.01;
  }
 
  // 3b. Keep the longest run that moves forward through the book
  const posKey = (e) => e.pageIndex * 100000 + (e.top == null ? 0 : 99999 - Math.min(99999, Math.max(0, e.top)));
  const ordered = longestOrdered(entries, posKey);
  const outOfOrder = entries.length - ordered.length;
  entries = ordered;
 
  if (entries.length < 2) {
    console.log(`   ⚠️  [${source}] fewer than 2 usable entries`);
    return null;
  }
 
  if (totalEntries > 0 && (resolved / totalEntries) < 0.5) {
    console.log(`   ⚠️  [${source}] only ${resolved}/${totalEntries} entries resolved to pages`);
    return null;
  }
 
  // 4. Parts ("Part I") are markers when there are real chapters too
  const isPart = (e) => PART_RE.test(e.title.trim());
  const nonPart = entries.filter((e) => !isPart(e));
  const partsAreMarkers = nonPart.length >= 2 && nonPart.length < entries.length;
 
  // 5. Effective depth
  //    Parts can be PARENTS of chapters (outline: Part I → One)
  //    or SIBLINGS (TOC: "Part I" then "One" at the same indent).
  //    Only shift depth up when parts really are parents.
  let nestedVotes = 0;
  let partVotes = 0;
  entries.forEach((e, i) => {
    if (!(partsAreMarkers && isPart(e))) return;
    const next = entries.slice(i + 1).find((n) => !isPart(n));
    if (!next) return;
    partVotes++;
    if (next.depth > e.depth) nestedVotes++;
  });
  const partsNest = partVotes > 0 && nestedVotes / partVotes >= 0.5;
 
  let currentPart = null;
  for (const e of entries) {
    if (partsAreMarkers && isPart(e)) {
      e.kind = 'part';
      currentPart = e;
      continue;
    }
    // An entry leaves the current Part when it's back matter, or
    // (for nested parts) when it sits at the Part's own level
    if (BACK_MATTER_RE.test(titleKey(e.title))) currentPart = null;
    if (partsNest && currentPart && e.depth <= currentPart.depth) currentPart = null;
    e.partTitle = currentPart ? currentPart.title : null;
    e.effDepth  = partsNest && currentPart && e.depth > currentPart.depth ? e.depth - 1 : e.depth;
  }
 
  const contentEntries = entries.filter((e) => e.kind !== 'part');
  const chapterDepth = Math.min(...contentEntries.map((e) => e.effDepth));
 
  // 6. Slice text between consecutive entries
  const segments = entries.map((e, i) => ({
    entry: e,
    text: clean(sliceText(pageLines, e, entries[i + 1] || null)),
  }));
 
  // 7. Group into chapters → sections
  const chapters = [];
  let current = null;
 
  for (const seg of segments) {
    const e = seg.entry;
    if (e.kind === 'part') continue; // Part title pages carry no chapter text
 
    if (e.effDepth <= chapterDepth || !current) {
      current = {
        chapterTitle: e.title,
        partTitle: e.partTitle || null,
        sections: [{ sectionTitle: null, text: seg.text }],
      };
      chapters.push(current);
    } else {
      current.sections.push({ sectionTitle: e.title, text: seg.text });
    }
  }
 
  // 8. Tidy: a chapter intro that's just the heading ("One")
  //    is folded into its first real section
  for (const ch of chapters) {
    const intro = ch.sections[0];
    if (ch.sections.length > 1 && intro.sectionTitle === null && intro.text.length < 80) {
      ch.sections[1].text = (intro.text + '\n' + ch.sections[1].text).trim();
      ch.sections.shift();
    }
    ch.sections = ch.sections.filter((s) => s.text.trim().length > 0);
    ch.text = ch.sections.map((s) => s.text).join('\n\n');
  }
 
  const finalChapters = chapters
    .filter((ch) => ch.text.trim().length > 0)
    .map((ch, i) => ({ chapterNumber: i + 1, ...ch }));
 
  if (finalChapters.length < 2) {
    console.log(`   ⚠️  [${source}] produced fewer than 2 chapters with text`);
    return null;
  }
 
  // 9. Quality stats
  const totalChars   = finalChapters.reduce((s, c) => s + c.text.length, 0);
  const largestChars = Math.max(...finalChapters.map((c) => c.text.length));
  const sectionCount = finalChapters.reduce((s, c) => s + c.sections.filter((x) => x.sectionTitle).length, 0);
  const partCount    = entries.filter((e) => e.kind === 'part').length;
 
  const stats = {
    source,
    entries: totalEntries,
    resolved,
    frontMatterSkipped: frontDropped,
    outOfOrder,
    parts: partCount,
    chapters: finalChapters.length,
    sections: sectionCount,
    largestChapterShare: totalChars ? +(largestChars / totalChars).toFixed(3) : 0,
  };
 
  return { chapters: finalChapters, stats };
}
 
// ─────────────────────────────────────────────
// Tier 3 — Printed TOC with page numbers
//
// Reads the TOC lines (with their x positions) from
// the first pages, then works out the gap between
// printed page numbers and PDF pages (printed page 1
// is often PDF page 9) by checking where the titles
// actually appear.
// ─────────────────────────────────────────────
 
function findTitleOnPage(lines, title, maxLines = 25) {
  if (!lines || !lines.length) return null;
  const core = coreKey(title);
  const full = titleKey(title);
  if (!core) return null;
 
  for (let i = 0; i < Math.min(lines.length, maxLines); i++) {
    const one = titleKey(lines[i].text);
    const two = i + 1 < lines.length ? titleKey(lines[i].text + ' ' + lines[i + 1].text) : one;
    const cands = [one, two, coreKey(lines[i].text), i + 1 < lines.length ? coreKey(lines[i].text + ' ' + lines[i + 1].text) : ''];
    for (const c of cands) {
      if (!c) continue;
      if (c === core || c === full) return lines[i];
      if (core.length >= 12 && (c.startsWith(core) || c.startsWith(full))) return lines[i];
    }
  }
  return null;
}
 
function entriesFromPrintedTOC(pageLines, scanPages = 40) {
  const limit = Math.min(pageLines.length, scanPages);
 
  // Find the "Contents" heading line
  let startPage = -1;
  let startLine = -1;
  for (let p = 0; p < limit && startPage === -1; p++) {
    const lines = pageLines[p] || [];
    for (let i = 0; i < lines.length; i++) {
      if (/^(table of )?contents$/i.test(titleKey(lines[i].text))) {
        startPage = p;
        startLine = i;
        break;
      }
    }
  }
  if (startPage === -1) return null;
 
  // Collect TOC lines: heading page + following pages that
  // still look like TOC pages (mostly page-numbered lines)
  const tocLines = [];
  for (let p = startPage; p < Math.min(limit, startPage + 8); p++) {
    const lines = (pageLines[p] || []).slice(p === startPage ? startLine + 1 : 0);
    const nonEmpty = lines.filter((l) => l.text.trim());
    const numbered = nonEmpty.filter((l) => STRONG_PAGE_RE.test(l.text.trim()) || WEAK_PAGE_RE.test(l.text.trim()));
    if (p > startPage && (nonEmpty.length === 0 || numbered.length / nonEmpty.length < 0.4)) break;
    tocLines.push(...nonEmpty);
  }
 
  // Majority vote: is this a page-numbered TOC?
  const candidates = tocLines.filter((l) => looksLikeTOCLine(l.text));
  const numberedLines = candidates.filter((l) => STRONG_PAGE_RE.test(l.text.trim()) || WEAK_PAGE_RE.test(l.text.trim()));
  if (candidates.length < 3 || numberedLines.length / candidates.length < 0.6) return null;
 
  // Parse entries; join wrapped titles, keep Part headings as markers
  const entries = [];
  let pending = [];
  for (const l of candidates) {
    const t = l.text.trim();
    const m = STRONG_PAGE_RE.exec(t) || WEAK_PAGE_RE.exec(t);
    if (!m) {
      if (PART_RE.test(t)) entries.push({ title: t, printed: null, x: l.x, isPart: true });
      else pending.push(l);
      continue;
    }
    const titleText = [...pending.map((p) => p.text.trim()), m[1].replace(/[\s.·_…]+$/, '')].join(' ');
    const x = pending.length ? pending[0].x : l.x;
    pending = [];
    const pageNo = /^\d+$/.test(m[2]) ? parseInt(m[2], 10) : null; // roman = front matter
    entries.push({ title: titleText, printed: pageNo, x });
  }
 
  const numbered = entries.filter((e) => e.printed != null);
  if (numbered.length < 2) return null;
 
  // Find the printed→PDF page offset by voting
  const votes = new Map();
  for (const e of numbered) {
    for (let k = -5; k <= 100; k++) {
      const pi = e.printed - 1 + k;
      if (pi < 0 || pi >= pageLines.length) continue;
      if (findTitleOnPage(pageLines[pi], e.title)) votes.set(k, (votes.get(k) || 0) + 1);
    }
  }
  let bestK = null;
  let bestVotes = 0;
  for (const [k, v] of votes) if (v > bestVotes) { bestK = k; bestVotes = v; }
  if (bestK === null || bestVotes < Math.max(2, Math.ceil(numbered.length * 0.3))) return null;
 
  // Resolve each entry; allow a small local drift (inserted plates, blank pages)
  const levelOf = indentLevels(entries.map((e) => e.x));
  const resolved = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    let printed = e.printed;
    if (printed == null) {
      // Part marker: borrow the next numbered entry's page
      const next = entries.slice(i + 1).find((n) => n.printed != null);
      if (!next) continue;
      printed = next.printed;
    }
    const predicted = printed - 1 + bestK;
    let pageIndex = Math.min(Math.max(predicted, 0), pageLines.length - 1);
    let top = null;
    // Roman-numbered entries (Preface ix, Introduction xiii) sit
    // BEFORE page 1 — search backwards further for those
    const drift = e.printed == null && !e.isPart
      ? [0, 1, -1, 2, -2, ...Array.from({ length: 40 }, (_, i) => -(i + 3))]
      : [0, 1, -1, 2, 3, -2];
    for (const d of drift) {
      const pi = predicted + d;
      if (pi < 0 || pi >= pageLines.length) continue;
      const line = findTitleOnPage(pageLines[pi], e.title);
      if (line) { pageIndex = pi; top = line.y; break; }
    }
    resolved.push({
      title: e.title,
      pageIndex,
      top: e.isPart ? null : top,
      depth: levelOf ? levelOf(e.x) : 0,
    });
  }
 
  console.log(`   📑 Printed TOC: ${entries.length} entries, page offset ${bestK >= 0 ? '+' : ''}${bestK} (${bestVotes} confirmations)`);
  return resolved;
}
 
// ═════════════════════════════════════════════
// Tier 4 — title matching on cleaned text
// (used when the PDF has no outline, no links
// and no printed page numbers)
// ═════════════════════════════════════════════
 
// ── Step 1: Find TOC section ─────────────────
function extractTOCSection(fullText) {
  const lines   = fullText.split('\n');
  const offsets = [];
  let   acc     = 0;
  for (const l of lines) { offsets.push(acc); acc += l.length + 1; }
 
  let headingLine = -1;
  let blobLine    = false;
  for (let i = 0; i < lines.length; i++) {
    const t = collapseLetterSpacing(lines[i]).trim();
    if (/^(table\s+of\s+)?contents$/i.test(t)) { headingLine = i; break; }
  }
 
  // Whole TOC flattened onto one line
  if (headingLine === -1) {
    for (let i = 0; i < lines.length; i++) {
      const t = collapseLetterSpacing(lines[i]).trim();
      if (/^(table\s+of\s+)?contents\s+\S/i.test(t) && t.length > 40) {
        headingLine = i;
        blobLine    = true;
        break;
      }
    }
  }
 
  if (headingLine === -1) {
    console.log('   ⚠️  No Table of Contents found');
    return null;
  }
 
  const tocStart = offsets[headingLine];
 
  if (blobLine) {
    const tocEnd = tocStart + lines[headingLine].length;
    console.log(`   📋 Table of Contents found on a single line (${tocEnd - tocStart} chars)`);
    return { tocText: fullText.slice(tocStart, tocEnd), tocStart, tocEnd };
  }
 
  // Walk forward while lines still look like TOC entries
  const seen  = new Set();
  let endLine = headingLine;
  let prose   = 0;
 
  const nextNonEmpty = (from) => {
    for (let j = from; j < lines.length; j++) {
      const t = collapseLetterSpacing(lines[j]).trim();
      if (t) return t;
    }
    return null;
  };
 
  for (let i = headingLine + 1; i < lines.length; i++) {
    if (offsets[i] - tocStart > 12000) break;
 
    const t = collapseLetterSpacing(lines[i]).trim();
    if (!t) continue;
 
    const key = titleKey(stripPageNumber(t));
 
    // A repeated title: either a running header (TOC continues)
    // or the body has started (stop)
    if (seen.has(key)) {
      const next = nextNonEmpty(i + 1);
      const nextKey = next ? titleKey(stripPageNumber(next)) : null;
      if (!next || !looksLikeTOCLine(next) || seen.has(nextKey)) break;
      continue;
    }
 
    if (looksLikeTOCLine(t)) {
      seen.add(key);
      endLine = i;
      prose   = 0;
    } else {
      prose++;
      if (prose >= 2 || t.length > 200) break;
    }
  }
 
  const tocEnd  = offsets[endLine] + lines[endLine].length;
  const tocText = fullText.slice(tocStart, tocEnd);
 
  console.log(`   📋 Table of Contents found (${endLine - headingLine} lines, ${tocText.length} chars)`);
  return { tocText, tocStart, tocEnd };
}
 
// ── Step 2: Parse TOC entries ────────────────
function parseTOCEntries(tocText) {
  const text = collapseLetterSpacing(tocText);
  let lines  = text.split(/\r?\n|\r/).map((l) => l.trim()).filter(Boolean);
 
  if (lines.length && /^(table\s+of\s+)?contents$/i.test(lines[0])) lines.shift();
 
  // Single-line blob → split it
  if (lines.length <= 2 && lines.join(' ').length > 60) {
    const blob = lines.join(' ').replace(/^(table\s+of\s+)?contents\s+/i, '');
    const splitRe = /\s+(?=(?:Cover|Title\s+page|Copyright|Dedication|Epigraph|Contents|Preface|Foreword|Introduction|Prologue|Epilogue|Afterword|Acknowledg\w*|Appendix|Index|Glossary|Bibliography|Notes|Endnotes|About\s+the\s+Author|Part\s+[IVXLC\d]+|Chapter\s+\w+|Book\s+\w+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|Fourteen|Fifteen|Sixteen|Seventeen|Eighteen|Nineteen|Twenty|Thirty|Forty|Fifty|Sixty|Seventy|Eighty|Ninety)\b)/;
    lines = blob.split(splitRe).map((l) => l.trim()).filter(Boolean);
    console.log(`   📋 TOC was flattened onto one line — split into ${lines.length} candidates`);
  }
 
  const candidates = lines.filter(looksLikeTOCLine);
  if (candidates.length === 0) {
    console.log('   📑 Found 0 TOC entries');
    return [];
  }
 
  const strong = candidates.filter((l) => STRONG_PAGE_RE.test(l)).length;
  const weak   = candidates.filter((l) => !STRONG_PAGE_RE.test(l) && WEAK_PAGE_RE.test(l)).length;
  const pageNumbered =
    strong >= candidates.length * 0.4 ||
    (strong + weak) >= candidates.length * 0.7;
 
  const entries = [];
  for (const line of candidates) {
    let title = pageNumbered ? stripPageNumber(line) : line;
    title = cleanTitle(title);
    if (title.length < 2) continue;
    if (/^\d+$/.test(title)) continue;
    if (FRONT_MATTER_RE.test(titleKey(title))) continue;
    entries.push(title);
  }
 
  console.log(
    `   📑 Found ${entries.length} TOC entries ` +
    `(${pageNumbered ? 'page-numbered format' : 'title-only format'})`
  );
 
  return entries;
}
 
// ── Step 3: Find chapter positions ───────────
// Collects EVERY candidate position for every title,
// then picks the best set that stays in TOC order.
// One wrong match can no longer hide all later chapters.
function findChapterPositions(bodyText, tocEntries) {
  const folded = fold(bodyText);
  const cands  = [];
 
  tocEntries.forEach((title, entryIdx) => {
    const words = fold(title).replace(/[.:;,]+$/, '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return;
 
    const strictPat = words.map(escapeRegex).join('[ \\t]+');
    const loosePat  = words.map(escapeRegex).join('\\s+');
 
    // Heading on its own line (optional "Chapter"/"Part" prefix)
    const strictRe = new RegExp(`(^|\\n)[ \\t]*(?:(?:chapter|part)[ \\t]+)?${strictPat}[ \\t]*(?=\\n|$)`, 'g');
    let m, count = 0;
    while ((m = strictRe.exec(folded)) !== null && count < 40) {
      cands.push({ entryIdx, title, position: m.index + m[1].length, weight: 3 });
      count++;
    }
 
    // Inline match — only for titles long enough to be distinctive
    if (words.length >= 3) {
      const looseRe = new RegExp(`(?<![\\w'])${loosePat}(?![\\w'])`, 'g');
      count = 0;
      while ((m = looseRe.exec(folded)) !== null && count < 40) {
        cands.push({ entryIdx, title, position: m.index, weight: 1 });
        count++;
      }
    }
  });
 
  // Best ordered alignment: positions AND TOC order both increasing
  cands.sort((a, b) => a.position - b.position || a.entryIdx - b.entryIdx);
  const n = cands.length;
  const best = new Array(n).fill(0);
  const prev = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    best[i] = cands[i].weight;
    for (let j = 0; j < i; j++) {
      if (cands[j].entryIdx < cands[i].entryIdx &&
          cands[j].position < cands[i].position &&
          best[j] + cands[i].weight > best[i]) {
        best[i] = best[j] + cands[i].weight;
        prev[i] = j;
      }
    }
  }
  let end = -1;
  for (let i = 0; i < n; i++) if (end === -1 || best[i] > best[end]) end = i;
 
  const positions = [];
  for (let i = end; i !== -1; i = prev[i]) positions.push(cands[i]);
  positions.reverse();
 
  const matchedIdx = new Set(positions.map((p) => p.entryIdx));
  tocEntries.forEach((t, i) => {
    const p = positions.find((x) => x.entryIdx === i);
    if (p) console.log(`   ${p.weight === 3 ? '✅ Matched' : '⚡ Matched (inline)'}: "${t}"`);
    else   console.log(`   ⚠️  Not found: "${t}"`);
  });
 
  console.log(`\n   📊 TOC Match Statistics:`);
  console.log(`      Entries parsed  : ${tocEntries.length}`);
  console.log(`      Matched in body : ${matchedIdx.size}`);
  console.log(`      Match rate      : ${Math.round((matchedIdx.size / tocEntries.length) * 100)}%\n`);
 
  return positions.map((p) => ({ title: p.title, position: p.position }));
}
 
// ── Step 4: Split by positions ───────────────
function splitByTOC(fullText, chapterPositions) {
  const sections = [];
 
  for (let i = 0; i < chapterPositions.length; i++) {
    const start = chapterPositions[i].position;
    const end   = chapterPositions[i + 1]?.position ?? fullText.length;
    const text  = fullText.slice(start, end).trim();
 
    if (text.length > 100) {
      sections.push({
        chapterNumber : sections.length + 1,
        chapterTitle  : chapterPositions[i].title,
        text,
      });
    }
  }
 
  return sections;
}
 
// ── Tier 4 entry point ───────────────────────
// Returns [{ chapterNumber, chapterTitle, text }] or null
function parseByTOC(fullText) {
 
  if (!fullText || fullText.trim().length === 0) {
    console.log('   ⚠️  Empty text passed to TOC parser');
    return null;
  }
 
  const toc = extractTOCSection(fullText);
  if (!toc) return null;
 
  const entries = parseTOCEntries(toc.tocText);
  if (entries.length < 2) {
    console.log('   ⚠️  No valid TOC entries found');
    return null;
  }
 
  const afterTOC  = fullText.slice(toc.tocEnd);
  const positions = findChapterPositions(afterTOC, entries);
 
  if (positions.length < 2) {
    console.log(`   ⚠️  Only ${positions.length} chapter(s) located — TOC matching insufficient`);
    return null;
  }
 
  const adjusted = positions.map((p) => ({ ...p, position: p.position + toc.tocEnd }));
  const sections = splitByTOC(fullText, adjusted);
 
  if (sections.length < 2) {
    console.log(`   ⚠️  Split produced only ${sections.length} section — returning null`);
    return null;
  }
 
  console.log(`   📚 Successfully split into ${sections.length} chapters via TOC`);
  return sections;
}
 
module.exports = {
  parseByTOC,               // Tier 4 (text)
  buildStructure,           // Tiers 1–3 (page-based)
  entriesFromPrintedTOC,    // Tier 3 entry reader
  indentLevels,
};