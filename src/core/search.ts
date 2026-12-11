/**
 * Search in the chronicle: case- and accent-insensitive, every word of the query must
 * appear somewhere in an item (episode or chapter), in any of its texts.
 */

/** A piece of text, marked when it matches one of the query's words. */
export interface TextPart {
  text: string;
  isMatch: boolean;
}

const MARKS = /\p{M}/gu;

/** Lower case without diacritics: "Forêt" and "foret" compare equal. */
export function foldForSearch(text: string): string {
  return text.normalize("NFD").replace(MARKS, "").toLowerCase();
}

/** The query's words, folded; empty when the query is blank. */
export function queryWords(query: string): string[] {
  return foldForSearch(query).split(/\s+/).filter((word) => word.length > 0);
}

/** True when every word appears in at least one of the texts. */
export function matchesAll(texts: (string | undefined)[], words: string[]): boolean {
  if (words.length === 0) return false;
  const folded = texts.filter((text): text is string => !!text).map(foldForSearch);
  return words.every((word) => folded.some((text) => text.includes(word)));
}

/**
 * Splits `text` into matching and other parts, for highlighting. Folding can change the
 * length of a character ("é" loses its accent), so each folded character keeps the index
 * of the original character it came from.
 */
export function splitMatches(text: string, words: string[]): TextPart[] {
  if (words.length === 0 || text === "") return [{ text, isMatch: false }];
  let folded = "";
  const origin: number[] = [];
  let index = 0;
  for (const char of text) {
    const piece = foldForSearch(char);
    for (let i = 0; i < piece.length; i++) origin.push(index);
    folded += piece;
    index += char.length;
  }
  origin.push(text.length);

  const isMatched = new Array<boolean>(text.length).fill(false);
  for (const word of words) {
    for (let at = folded.indexOf(word); at !== -1; at = folded.indexOf(word, at + 1)) {
      // Whole original characters: from the one the match starts in to the end of the one
      // it ends in (the sentinel at the end of `origin` stops the scan).
      const last = origin[at + word.length - 1];
      let next = at + word.length;
      while (origin[next] === last) next++;
      for (let i = origin[at]; i < origin[next]; i++) isMatched[i] = true;
    }
  }

  const parts: TextPart[] = [];
  for (let i = 0; i < text.length; i++) {
    const previous = parts[parts.length - 1];
    if (previous && previous.isMatch === isMatched[i]) previous.text += text[i];
    else parts.push({ text: text[i], isMatch: isMatched[i] });
  }
  return parts;
}
