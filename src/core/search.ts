/**
 * Search in the chronicle and the settings: case- and accent-insensitive, every word of
 * the query must appear somewhere in an item (episode, chapter, setting), in any of its
 * texts. The chronicle finds a word anywhere; the settings only at the start of a word.
 */

/** A piece of text, marked when it matches one of the query's words. */
export interface TextPart {
  text: string;
  isMatch: boolean;
}

const MARKS = /\p{M}/gu;
const WORD_CHAR = /[\p{L}\p{N}]/u;
/** Scripts written without spaces: each of their characters may start a word. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Where a query word is found: anywhere in a text, or only where a word of it starts. */
export type Matching = "anywhere" | "wordStart";

/** Lower case without diacritics: "Forêt" and "foret" compare equal. */
export function foldForSearch(text: string): string {
  return text.normalize("NFD").replace(MARKS, "").toLowerCase();
}

/** The query's words, folded; empty when the query is blank. */
export function queryWords(query: string): string[] {
  return foldForSearch(query).split(/\s+/).filter((word) => word.length > 0);
}

/** True when a word of `folded` starts at `at`. */
function isWordStart(folded: string, at: number): boolean {
  if (at === 0) return true;
  const before = folded[at - 1];
  return !WORD_CHAR.test(before) || UNSPACED.test(before) || UNSPACED.test(folded[at]);
}

/** Where `word` is found in `folded` from `from` on, as `matching` allows; -1 when nowhere. */
function findWord(folded: string, word: string, from: number, matching: Matching): number {
  for (let at = folded.indexOf(word, from); at !== -1; at = folded.indexOf(word, at + 1)) {
    if (matching === "anywhere" || isWordStart(folded, at)) return at;
  }
  return -1;
}

/** True when every word appears in at least one of the texts. */
export function matchesAll(texts: (string | undefined)[], words: string[], matching: Matching = "anywhere"): boolean {
  if (words.length === 0) return false;
  const folded = texts.filter((text): text is string => !!text).map(foldForSearch);
  return words.every((word) => folded.some((text) => findWord(text, word, 0, matching) !== -1));
}

/**
 * Splits `text` into matching and other parts, for highlighting. Folding can change the
 * length of a character ("é" loses its accent), so each folded character keeps the index
 * of the original character it came from.
 */
export function splitMatches(text: string, words: string[], matching: Matching = "anywhere"): TextPart[] {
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
    for (let at = findWord(folded, word, 0, matching); at !== -1; at = findWord(folded, word, at + 1, matching)) {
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

/** A part of a screen a search can keep or hide, found by its texts. */
export interface SearchItem {
  id: string;
  texts: (string | undefined)[];
}

/** A titled group of items; a group without items is searched as one block. */
export interface SearchGroup extends SearchItem {
  items: SearchItem[];
}

/** What a search leaves on screen. */
export interface SearchResult {
  /** Ids of the groups and items kept. */
  shown: Set<string>;
  /** Items kept, each block counting as one. */
  count: number;
}

/**
 * Filters a screen's groups: an item stays when every word is found in its texts and its
 * group's together, so a group's title found keeps the whole group, and "colours dark"
 * finds an item whose group is "colours". A group stays when it keeps an item, or, without
 * items, when its own texts match.
 */
export function filterGroups(groups: SearchGroup[], words: string[], matching: Matching): SearchResult {
  const shown = new Set<string>();
  let count = 0;
  for (const group of groups) {
    const kept = group.items.filter((item) => matchesAll([...group.texts, ...item.texts], words, matching));
    const isBlockFound = group.items.length === 0 && matchesAll(group.texts, words, matching);
    if (kept.length === 0 && !isBlockFound) continue;
    shown.add(group.id);
    for (const item of kept) shown.add(item.id);
    count += isBlockFound ? 1 : kept.length;
  }
  return { shown, count };
}
