const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** The word around `offset` in `text`, and where it starts; null between words. */
export function wordAt(text, offset) {
  let from = offset;
  let to = offset;
  while (from > 0 && WORD_CHAR.test(text[from - 1])) from--;
  while (to < text.length && WORD_CHAR.test(text[to])) to++;
  return from < to ? { word: text.slice(from, to), from } : null;
}

/** How many times `word` stands as a whole word in `text`. */
export function countWord(text, word) {
  return [...text.matchAll(wholeWord(word))].length;
}

/**
 * Where the `occurrence`-th (0-based) whole `word` stands in source lines `fromLine`..`toLine`
 * (0-based, inclusive): `{ line, column }`, column in UTF-16 units. Falls back to the last
 * occurrence found, then to the start of `fromLine`.
 */
export function locate(lines, fromLine, toLine, word, occurrence) {
  let found = { line: fromLine, column: 0 };
  let seen = 0;
  for (let line = fromLine; line <= Math.min(toLine, lines.length - 1); line++) {
    for (const m of lines[line].matchAll(wholeWord(word))) {
      found = { line, column: m.index };
      if (seen++ === occurrence) return found;
    }
  }
  return found;
}

function wholeWord(word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "gu");
}
