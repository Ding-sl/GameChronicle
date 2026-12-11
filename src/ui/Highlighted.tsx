import { splitMatches } from "../core/search";

interface Props {
  text: string;
  /** Folded words of the current search; none outside a search. */
  words: string[];
}

/** The text with the search words marked (`<mark>`, styled from the palette). */
export function Highlighted({ text, words }: Props) {
  if (words.length === 0) return <>{text}</>;
  return (
    <>
      {splitMatches(text, words).map((part, i) => (part.isMatch ? <mark key={i}>{part.text}</mark> : part.text))}
    </>
  );
}
