// const translate = require("google-translate-api-x");
// const splitText = require("../utils/chunkText");

// async function translateText(text, targetLang) {
//   console.log("🔥 Translation started...");

//   const chunks = splitText(text, 500); // Increased chunk size for better handling of large texts
//   let result = [];

//   for (let i = 0; i < chunks.length; i++) {
//     console.log(`➡️ Translating chunk ${i + 1}/${chunks.length}`);

//     try {
//       const res = await translate(chunks[i], { to: targetLang });

//       console.log("✅ Got response:", res.text);

//       if (!res.text) {
//         console.log("⚠️ Empty response from API");
//         continue;
//       }

//       result.push(res.text);

//     } catch (err) {
//       console.error("❌ Translation error FULL:", err);
//     }
//   }

//   const finalText = result.join(" ");
//   console.log("🎉 Final Translated Text:", finalText);

//   return finalText;
// }

// module.exports = translateText;
const translate = require('google-translate-api-x');
const { applyContextCorrections } = require('../utils/contextDetector');

// ── Retry with delay ──────────────────────────
async function translateWithRetry(text, lang, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const result = await translate(text, { to: lang });
      const translated = result.text?.trim();

      // Validate output — if empty or suspiciously short, retry
      if (!translated || translated.length < text.length * 0.2) {
        console.log(`   ⚠️  Attempt ${attempt} — bad output, retrying...`);
        await new Promise(r => setTimeout(r, 1000 * attempt));
        continue;
      }

      return translated;

    } catch (err) {
      console.log(`   ❌ Attempt ${attempt} failed — ${err.message}`);
      if (attempt === retries) return text; // fallback to original
      await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }

  return text;
}

// ── Main export ───────────────────────────────
async function translateText(text, lang, bookContext = null) {
  // Fix 1 — Rate limit gap between every call
  await new Promise(r => setTimeout(r, 300));

  // Translate with retry
  let translated = await translateWithRetry(text, lang);

  // Apply context corrections
  if (bookContext && bookContext.length > 0) {
    translated = applyContextCorrections(translated, bookContext, lang);
  }

  return translated;
}

module.exports = translateText;