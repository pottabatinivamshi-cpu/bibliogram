

// const { parseByTOC } = require("./tocParser");

// // ─────────────────────────────────────────────
// // Sentence-aware chunker
// // ─────────────────────────────────────────────

// function sentenceChunk(
//   text,
//   size,
//   sectionNumber = null,
//   sectionTitle = null
// ) {
//   if (!text || !text.trim()) {
//     return [];
//   }

//   // Split into sentences while preserving punctuation.
//   // Also keeps the final sentence even if it has no punctuation.
//   const sentences =
//     text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [text];

//   const chunks = [];
//   let current = "";

//   for (const sentence of sentences) {
//     const cleanSentence = sentence.trim();

//     if (!cleanSentence) {
//       continue;
//     }

//     // If this sentence would make the chunk larger than
//     // the requested size, save the current chunk first.
//     if (
//       current.length + cleanSentence.length + 1 > size &&
//       current.length > 0
//     ) {
//       chunks.push({
//         chunkIndex: 0,

//         // Keep these fields compatible with your existing DB
//         chapterNumber: sectionNumber,
//         chapterTitle: sectionTitle,

//         originalText: current.trim(),
//         translations: []
//       });

//       current = cleanSentence;
//     } else {
//       current +=
//         (current.length > 0 ? " " : "") + cleanSentence;
//     }
//   }

//   // Save remaining text
//   if (current.trim()) {
//     chunks.push({
//       chunkIndex: 0,

//       chapterNumber: sectionNumber,
//       chapterTitle: sectionTitle,

//       originalText: current.trim(),
//       translations: []
//     });
//   }

//   return chunks;
// }


// // ─────────────────────────────────────────────
// // Validate TOC sections
// // ─────────────────────────────────────────────

// function validateTOCSections(sections) {
//   if (!Array.isArray(sections)) {
//     return false;
//   }

//   if (sections.length === 0) {
//     return false;
//   }

//   const validSections = sections.filter(section => {
//     return (
//       section &&
//       typeof section.text === "string" &&
//       section.text.trim().length > 0
//     );
//   });

//   return validSections.length > 0;
// }


// // ─────────────────────────────────────────────
// // Get section number
// // ─────────────────────────────────────────────

// function getSectionNumber(section, index) {
//   return (
//     section.sectionNumber ??
//     section.chapterNumber ??
//     section.number ??
//     index + 1
//   );
// }


// // ─────────────────────────────────────────────
// // Get section title
// // ─────────────────────────────────────────────

// function getSectionTitle(section, index) {
//   return (
//     section.sectionTitle ??
//     section.chapterTitle ??
//     section.title ??
//     `Section ${index + 1}`
//   );
// }


// // ─────────────────────────────────────────────
// // Main TOC-based chunker
// // ─────────────────────────────────────────────

// function chunkText(text, size = 1000) {

//   console.log(
//     "   📚 Starting TOC-based document segmentation..."
//   );

//   if (!text || !text.trim()) {
//     console.log("   ⚠️ Empty text received.");
//     return [];
//   }


//   // ───────────────────────────────────────────
//   // STEP 1: Find TOC
//   // ───────────────────────────────────────────

//   console.log(
//     "   🔍 Looking for Table of Contents..."
//   );

//   let tocSections = null;

//   try {

//     tocSections = parseByTOC(text);

//   } catch (error) {

//     console.error(
//       "   ❌ TOC parser error:",
//       error.message
//     );

//     console.log(
//       "   📄 Falling back to unstructured content."
//     );

//     const chunks = sentenceChunk(
//       text,
//       size,
//       null,
//       "Unstructured Content"
//     );

//     return chunks.map((chunk, index) => ({
//       ...chunk,
//       chunkIndex: index
//     }));
//   }


//   // ───────────────────────────────────────────
//   // STEP 2: Validate TOC
//   // ───────────────────────────────────────────

//   if (!validateTOCSections(tocSections)) {

//     console.log(
//       "   ⚠️ No valid Table of Contents detected."
//     );

//     console.log(
//       "   📄 Keeping complete document as unstructured content."
//     );

//     /*
//       IMPORTANT:

//       There is intentionally NO chapter-regex fallback.

//       The system does NOT attempt to detect:

//         CHAPTER ONE
//         CHAPTER 1
//         CHAPTER II
//         PROLOGUE
//         EPILOGUE

//       This keeps the research methodology
//       strictly TOC-based.
//     */

//     const chunks = sentenceChunk(
//       text,
//       size,
//       null,
//       "Unstructured Content"
//     );

//     return chunks.map((chunk, index) => ({
//       ...chunk,
//       chunkIndex: index
//     }));
//   }


//   // ───────────────────────────────────────────
//   // STEP 3: TOC detected
//   // ───────────────────────────────────────────

//   console.log(
//     `   ✅ Valid TOC detected — ${tocSections.length} section(s)`
//   );

//   console.log(
//     "   📋 TOC structure:"
//   );


//   // ───────────────────────────────────────────
//   // STEP 4: Process every TOC section
//   // ───────────────────────────────────────────

//   const allChunks = [];

//   for (let i = 0; i < tocSections.length; i++) {

//     const section = tocSections[i];

//     if (!section) {
//       continue;
//     }

//     const sectionText =
//       typeof section.text === "string"
//         ? section.text.trim()
//         : "";


//     // ─────────────────────────────────────────
//     // FRONT MATTER
//     // ─────────────────────────────────────────

//     /*
//       If tocParser identifies front matter, we DO NOT
//       remove it.

//       Instead it is stored as its own section.

//       Examples:

//         Preface
//         Foreword
//         Introduction
//         Acknowledgements
//         Dedication
//         Author's Note

//       can therefore remain available to the user.
//     */

//     const isFrontMatter =
//       section.isFrontMatter === true ||
//       section.type === "front-matter" ||
//       section.type === "frontMatter" ||
//       section.sectionType === "front-matter" ||
//       section.sectionType === "frontMatter";


//     // ─────────────────────────────────────────
//     // Empty section
//     // ─────────────────────────────────────────

//     if (!sectionText) {

//       console.log(
//         `   ⚠️ Skipping empty section ${i + 1}`
//       );

//       continue;
//     }


//     // ─────────────────────────────────────────
//     // Determine section metadata
//     // ─────────────────────────────────────────

//     let sectionNumber;
//     let sectionTitle;


//     if (isFrontMatter) {

//       sectionNumber =
//         section.sectionNumber ??
//         null;

//       sectionTitle =
//         section.sectionTitle ??
//         section.chapterTitle ??
//         section.title ??
//         "Front Matter";

//     } else {

//       sectionNumber =
//         getSectionNumber(section, i);

//       sectionTitle =
//         getSectionTitle(section, i);
//     }


//     // ─────────────────────────────────────────
//     // Display in terminal
//     // ─────────────────────────────────────────

//     if (isFrontMatter) {

//       console.log(
//         `   📄 FRONT MATTER: "${sectionTitle}"`
//       );

//     } else {

//       console.log(
//         `   📖 TOC SECTION ${sectionNumber}: "${sectionTitle}"`
//       );
//     }


//     // ─────────────────────────────────────────
//     // Chunk section
//     // ─────────────────────────────────────────

//     const subChunks = sentenceChunk(
//       sectionText,
//       size,
//       sectionNumber,
//       sectionTitle
//     );


//     allChunks.push(...subChunks);


//     console.log(
//       `      → ${subChunks.length} chunk(s)`
//     );
//   }


//   // ───────────────────────────────────────────
//   // STEP 5: Assign global chunk indexes
//   // ───────────────────────────────────────────

//   const finalChunks = allChunks.map(
//     (chunk, index) => ({
//       ...chunk,
//       chunkIndex: index
//     })
//   );


//   // ───────────────────────────────────────────
//   // STEP 6: Summary
//   // ───────────────────────────────────────────

//   console.log(
//     `   📦 Total TOC-based chunks created: ${finalChunks.length}`
//   );


//   return finalChunks;
// }


// // ─────────────────────────────────────────────
// // Export
// // ─────────────────────────────────────────────

// module.exports = chunkText;


const { parseByTOC } = require("./tocParser");
 
// ─────────────────────────────────────────────
// Sentence-aware chunker
//
// Every chunk carries:
//   chapterNumber, chapterTitle   (as before)
//   partTitle, sectionTitle       (new — null when not known)
// ─────────────────────────────────────────────
 
function sentenceChunk(
  text,
  size,
  sectionNumber = null,
  sectionTitle = null,
  extra = {}
) {
  if (!text || !text.trim()) {
    return [];
  }
 
  const meta = {
    partTitle: extra.partTitle ?? null,
    sectionTitle: extra.sectionTitle ?? null,
  };
 
  // Split into sentences while preserving punctuation.
  // Closing quotes / brackets stay with their sentence
  // ("Oh dear!" — not "Oh dear! " + '"').
  // Also keeps the final sentence even if it has no punctuation.
  const rawSentences =
    text.match(/[^.!?]+[.!?]+["'”’)\]]*|[^.!?]+$/g) || [text];
 
  // A "sentence" with no punctuation for a very long stretch
  // (lists, poetry, tables) would make one giant chunk —
  // split those at the nearest space instead.
  const sentences = [];
  for (const s of rawSentences) {
    if (s.length <= size * 2) {
      sentences.push(s);
      continue;
    }
    let rest = s;
    while (rest.length > size) {
      let cut = rest.lastIndexOf(" ", size);
      if (cut < size * 0.5) cut = size;
      sentences.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest.trim()) sentences.push(rest);
  }
 
  const chunks = [];
  let current = "";
 
  const pushChunk = () => {
    chunks.push({
      chunkIndex: 0,
 
      // Keep these fields compatible with your existing DB
      chapterNumber: sectionNumber,
      chapterTitle: sectionTitle,
 
      partTitle: meta.partTitle,
      sectionTitle: meta.sectionTitle,
 
      originalText: current.trim(),
      translations: []
    });
  };
 
  for (const sentence of sentences) {
    const cleanSentence = sentence.trim();

    if (!cleanSentence) {
      continue;
    }

    // A blank line before the sentence = new paragraph — keep it
    const separator = /^[ \t]*\n[ \t]*\n/.test(sentence) ? "\n\n" : " ";

    // If this sentence would make the chunk larger than
    // the requested size, save the current chunk first.
    if (
      current.length + cleanSentence.length + 1 > size &&
      current.length > 0
    ) {
      pushChunk();
      current = cleanSentence;
    } else {
      current +=
        (current.length > 0 ? separator : "") + cleanSentence;
    }
  }
 
  // Save remaining text
  if (current.trim()) {
    pushChunk();
  }
 
  return chunks;
}
 
 
// ─────────────────────────────────────────────
// Validate TOC sections (text-based path)
// ─────────────────────────────────────────────
 
function validateTOCSections(sections) {
  if (!Array.isArray(sections)) {
    return false;
  }
 
  if (sections.length < 2) {
    return false;
  }
 
  const validSections = sections.filter(section => {
    return (
      section &&
      typeof section.text === "string" &&
      section.text.trim().length > 100
    );
  });
 
  return validSections.length >= 2;
}
 
 
// ─────────────────────────────────────────────
// Validate structure (page-based path)
// [{ chapterNumber, chapterTitle, partTitle,
//    sections: [{ sectionTitle, text }] }]
// ─────────────────────────────────────────────
 
function validateStructure(chapters) {
  if (!Array.isArray(chapters) || chapters.length < 2) {
    return false;
  }
 
  const withText = chapters.filter(ch =>
    ch &&
    Array.isArray(ch.sections) &&
    ch.sections.some(s => typeof s.text === "string" && s.text.trim().length > 0)
  );
 
  return withText.length >= 2;
}
 
 
// ─────────────────────────────────────────────
// Get section number / title (text-based path)
// ─────────────────────────────────────────────
 
function getSectionNumber(section, index) {
  return (
    section.chapterNumber ??
    section.sectionNumber ??
    section.number ??
    index + 1
  );
}
 
function getSectionTitle(section, index) {
  return (
    section.sectionTitle ??
    section.chapterTitle ??
    section.title ??
    `Section ${index + 1}`
  );
}
 
 
// ─────────────────────────────────────────────
// Fallback: whole document as unstructured content
// ─────────────────────────────────────────────
 
function unstructured(text, size) {
  const chunks = sentenceChunk(
    text,
    size,
    null,
    "Unstructured Content"
  );
 
  return chunks.map((chunk, index) => ({
    ...chunk,
    chunkIndex: index
  }));
}
 
 
// ─────────────────────────────────────────────
// Structured chunker (Tiers 1–3)
// Chunks never cross a section boundary, so a chunk
// never mixes the end of one section with the start
// of the next.
// ─────────────────────────────────────────────
 
function chunkStructured(chapters, size, source) {
 
  console.log(
    `   ✅ Structured TOC (${source}) — ${chapters.length} chapter(s)`
  );
 
  const allChunks = [];
  let lastPart = undefined;
  let sectionTotal = 0;
 
  for (const chapter of chapters) {
 
    if (chapter.partTitle && chapter.partTitle !== lastPart) {
      console.log(`   📘 ${chapter.partTitle}`);
    }
    lastPart = chapter.partTitle;
 
    let chapterChunkCount = 0;
 
    for (const section of chapter.sections) {
      const sub = sentenceChunk(
        section.text,
        size,
        chapter.chapterNumber,
        chapter.chapterTitle,
        {
          partTitle: chapter.partTitle ?? null,
          sectionTitle: section.sectionTitle ?? null,
        }
      );
      chapterChunkCount += sub.length;
      allChunks.push(...sub);
      if (section.sectionTitle) sectionTotal++;
    }
 
    console.log(
      `   📖 CHAPTER ${chapter.chapterNumber}: "${chapter.chapterTitle}"` +
      ` → ${chapterChunkCount} chunk(s)`
    );
 
    for (const section of chapter.sections) {
      if (section.sectionTitle) {
        console.log(`      🧩 ${section.sectionTitle}`);
      }
    }
  }
 
  const finalChunks = allChunks.map((chunk, index) => ({
    ...chunk,
    chunkIndex: index
  }));
 
  console.log(`\n   📊 Chunking Statistics:`);
  console.log(`      TOC source    : ${source}`);
  console.log(`      Chapters      : ${chapters.length}`);
  console.log(`      Sections      : ${sectionTotal}`);
  console.log(`      Total chunks  : ${finalChunks.length}`);
  console.log(`      Avg per chap  : ${Math.round(finalChunks.length / chapters.length)}`);
  console.log(`   📦 Total TOC-based chunks created: ${finalChunks.length}\n`);
 
  return finalChunks;
}
 
 
// ─────────────────────────────────────────────
// Main TOC-based chunker
//
// chunkText(text)                         → text-based TOC (Tier 4)
// chunkText(text, 1000, { structure })    → page-based TOC (Tiers 1–3)
//
// If the structure is missing or invalid, it falls
// back to the text-based path automatically.
// ─────────────────────────────────────────────
 
function chunkText(text, size = 1000, options = {}) {
 
  console.log(
    "   📚 Starting TOC-based document segmentation..."
  );
 
  // ── Page-based structure (outline / links / printed page numbers)
  if (options.structure) {
    if (validateStructure(options.structure)) {
      return chunkStructured(options.structure, size, options.source || "structure");
    }
    console.log("   ⚠️ Structure invalid — falling back to text-based TOC.");
  }
 
  if (!text || !text.trim()) {
    console.log("   ⚠️ Empty text received.");
    return [];
  }
 
 
  // ───────────────────────────────────────────
  // STEP 1: Find TOC in text
  // ───────────────────────────────────────────
 
  console.log(
    "   🔍 Looking for Table of Contents..."
  );
 
  let tocSections = null;
 
  try {
    tocSections = parseByTOC(text);
  } catch (error) {
    console.error("   ❌ TOC parser error:", error.message);
    console.log("   📄 Falling back to unstructured content.");
    return unstructured(text, size);
  }
 
 
  // ───────────────────────────────────────────
  // STEP 2: Validate TOC
  // ───────────────────────────────────────────
 
  if (!validateTOCSections(tocSections)) {
 
    console.log("   ⚠️ No valid Table of Contents detected.");
    console.log("   📄 Keeping complete document as unstructured content.");
 
    /*
      IMPORTANT:
      There is intentionally NO chapter-regex fallback.
      The system does NOT attempt to detect CHAPTER ONE,
      CHAPTER 1, PROLOGUE etc. on its own. This keeps the
      research methodology strictly TOC-based.
    */
 
    return unstructured(text, size);
  }
 
 
  // ───────────────────────────────────────────
  // STEP 3: TOC detected
  // ───────────────────────────────────────────
 
  console.log(`   ✅ Valid TOC detected — ${tocSections.length} section(s)`);
  console.log("   📋 TOC structure:");
 
  const allChunks = [];
 
  for (let i = 0; i < tocSections.length; i++) {
 
    const section = tocSections[i];
    if (!section) continue;
 
    const sectionText =
      typeof section.text === "string"
        ? section.text.trim()
        : "";
 
    if (!sectionText) {
      console.log(`   ⚠️ Skipping empty section ${i + 1}`);
      continue;
    }
 
    const sectionNumber = getSectionNumber(section, i);
    const sectionTitle = getSectionTitle(section, i);
 
    console.log(`   📖 TOC SECTION ${sectionNumber}: "${sectionTitle}"`);
 
    const subChunks = sentenceChunk(
      sectionText,
      size,
      sectionNumber,
      sectionTitle
    );
 
    allChunks.push(...subChunks);
 
    console.log(`      → ${subChunks.length} chunk(s)`);
  }
 
  const finalChunks = allChunks.map((chunk, index) => ({
    ...chunk,
    chunkIndex: index
  }));
 
  console.log(`\n   📊 Chunking Statistics:`);
  console.log(`      TOC source    : text`);
  console.log(`      Chapters      : ${tocSections.length}`);
  console.log(`      Total chunks  : ${finalChunks.length}`);
  console.log(`      Avg per chap  : ${Math.round(finalChunks.length / tocSections.length)}`);
  console.log(`   📦 Total TOC-based chunks created: ${finalChunks.length}\n`);
 
  return finalChunks;
}
 
 
module.exports = chunkText;