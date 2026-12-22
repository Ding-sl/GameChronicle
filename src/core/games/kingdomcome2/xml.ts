/**
 * A small XML scanner for the game's own files: elements and attributes, no text content
 * (none of the files read here uses it, but the string tables, see texts.ts). The core also
 * runs outside a browser, where there is no DOMParser.
 */
const COMMENT = /<!--[\s\S]*?-->/g;
const TAG = /<(\/?)([^\s\/>?!]+)((?:\s+[^\s=\/>]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=]+)\s*=\s*"([^"]*)"/g;
const ENTITY = /&(?:#x([0-9a-fA-F]+)|#(\d+)|(lt|gt|amp|quot|apos));/g;
const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function unescapeXml(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(ENTITY, (_, hex?: string, decimal?: string, name?: string) =>
    name ? NAMED[name] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal)),
  );
}

/** A string of its own: a part of a file's text would keep the whole of it in memory. */
export const detached = (text: string): string => JSON.parse(JSON.stringify(text)) as string;

export type Attributes = Record<string, string>;

function parseAttributes(source: string): Attributes {
  const attributes: Attributes = {};
  for (const [, name, value] of source.matchAll(ATTRIBUTE)) attributes[name] = unescapeXml(value);
  return attributes;
}

export interface XmlVisitor {
  /** `attributes` parses them: most elements do not need it. */
  open(tag: string, attributes: () => Attributes): void;
  close(tag: string): void;
}

/** Calls the visitor for each element, in order; throws when they are not balanced. */
export function scanXml(xml: string, visitor: XmlVisitor): void {
  const stack: string[] = [];
  for (const [, isClosing, tag, attributes, isEmpty] of xml.replace(COMMENT, "").matchAll(TAG)) {
    if (isClosing) {
      if (stack.pop() !== tag) throw new Error(`Unbalanced XML at </${tag}>`);
      visitor.close(tag);
      continue;
    }
    visitor.open(tag, () => parseAttributes(attributes));
    if (isEmpty) visitor.close(tag);
    else stack.push(tag);
  }
  if (stack.length > 0) throw new Error(`XML cut short inside <${stack[stack.length - 1]}>`);
}

export interface XmlElement {
  tag: string;
  attributes: Attributes;
  children: XmlElement[];
}

export function parseXml(xml: string): XmlElement {
  const root: XmlElement = { tag: "", attributes: {}, children: [] };
  const stack = [root];
  scanXml(xml, {
    open(tag, attributes) {
      const element: XmlElement = { tag, attributes: attributes(), children: [] };
      stack[stack.length - 1].children.push(element);
      stack.push(element);
    },
    close: () => void stack.pop(),
  });
  if (root.children.length === 0) throw new Error("No XML element");
  return root.children[0];
}

export const childOf = (element: XmlElement, tag: string) => element.children.find((c) => c.tag === tag);

/** Every element with this tag below `element`, in document order. */
export function descendants(element: XmlElement, tag: string, found: XmlElement[] = []): XmlElement[] {
  for (const child of element.children) {
    if (child.tag === tag) found.push(child);
    descendants(child, tag, found);
  }
  return found;
}
