import { useEffect, useRef } from "react";

/**
 * Keeps the CSS variable `name` on the root element at the height of the returned ref's
 * element, in px, as it follows the text size, the zoom and its own content. For what is
 * fixed at the bottom of the window and must not hide a focused field (scroll padding).
 */
export function useHeightVariable<T extends HTMLElement>(name: string) {
  const ref = useRef<T>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const root = document.documentElement.style;
    const observer = new ResizeObserver(() => root.setProperty(name, `${element.offsetHeight}px`));
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.removeProperty(name);
    };
  }, [name]);

  return ref;
}
