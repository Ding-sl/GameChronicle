/** A right-hand page, its spine at x = 50; mirrored, it is the left-hand one. */
function Page() {
  return (
    <>
      <path className="book-page" d="M50 13 C60 6 78 6 94 10 L94 60 C78 56 60 56 50 63 Z" />
      <path className="book-lines" d="M58 21 C66 17 76 17 86 19 M58 31 C66 27 76 27 86 29 M58 41 C66 37 76 37 86 39 M58 51 C64 48 70 47 76 47" />
    </>
  );
}

/** A leaf hinged on the spine: the stylesheet turns it from the right to the left. */
function Leaf() {
  return (
    <svg className="book-leaf" viewBox="50 0 50 70">
      <Page />
    </svg>
  );
}

/**
 * An open book turning its pages, in the palette's colours. Decorative: the text beside it
 * says what the app is doing. Under reduced motion the book stays open, still.
 */
export function BookLoader({ isLarge = false }: { isLarge?: boolean }) {
  return (
    <span className={isLarge ? "book is-large" : "book"} aria-hidden="true">
      <span className="book-tilt">
        <svg className="book-base" viewBox="0 0 100 70">
          <path className="book-cover" d="M2 14 L98 14 L98 65 C80 61 60 61 50 68 C40 61 20 61 2 65 Z" />
          <Page />
          <g transform="translate(100 0) scale(-1 1)"><Page /></g>
        </svg>
        <Leaf />
        <Leaf />
      </span>
    </span>
  );
}

/** A wait that takes the place of a screen's content: the book above what is being done. */
export function Loading({ text }: { text: string }) {
  return (
    <div className="loading">
      <BookLoader />
      <p className="muted" role="status">{text}</p>
    </div>
  );
}
