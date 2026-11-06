// function formatContent(text) {
//   return text
//     .replace(/\r?\n/g, " ")
//     .replace(/\t/g, " ")
//     .replace(/\s+/g, " ")
//     .trim();
// }
function removeRepeatingHeaders(text, title, authorName) 
{ 
  // Escape special regex characters in the strings
  const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  if (authorName) {
    const authorRegex = new RegExp(escapeRegex(authorName), 'gi');
    text = text.replace(authorRegex, '');
  }

  if (title) {
    const titleRegex = new RegExp(escapeRegex(title), 'gi');
    text = text.replace(titleRegex, '');
  }

  return text;
}
function cleanExtractedText(rawText) {
  let text = rawText;

  // ── FIX: Convert literal \n escape sequences to real newlines ──
  text = text.replace(/\\n/g, '\n');

  // Remove emails
  text = text.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '');

  // Remove URLs
  text = text.replace(/https?:\/\/[^\s]+/g, '');
  text = text.replace(/www\.[^\s]+/g, '');

  // Remove standalone page numbers
  text = text.replace(/^\s*\d+\s*$/gm, '');

  // Remove special characters
  text = text.replace(/[^a-zA-Z0-9\s.,!?'"();:\-–—\u0900-\u097F]/g, '');

  // Collapse excessive newlines and spaces
  text = text.replace(/\n{3,}/g, '\n\n');
  text = text.replace(/[ \t]{2,}/g, ' ');

  return text.trim();
}

module.exports = { removeRepeatingHeaders, cleanExtractedText };

// module.exports = formatContent;