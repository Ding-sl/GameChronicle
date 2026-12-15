import { createContext, useContext } from "react";
import { splitMatches, type Matching } from "../core/search";

interface Props {
  text: string;
  /** Folded words of the current search; none outside a search. */
  words: string[];
  matching?: Matching;
}

/** The text with the search words marked (`<mark>`, styled from the palette). */
export function Highlighted({ text, words, matching = "anywhere" }: Props) {
  if (words.length === 0) return <>{text}</>;
  return (
    <>
      {splitMatches(text, words, matching).map((part, i) => (part.isMatch ? <mark key={i}>{part.text}</mark> : part.text))}
    </>
  );
}

/** The search on a screen, for the texts of its parts: its folded words and how they match. */
export const SearchWords = createContext<{ words: string[]; matching: Matching }>({ words: [], matching: "anywhere" });

/** A text of a screen under search, marked with that search's words. */
export function Found({ text }: { text: string }) {
  const { words, matching } = useContext(SearchWords);
  return <Highlighted text={text} words={words} matching={matching} />;
}
