import { useEffect } from "react";
import type { Palette, TextSize, Theme } from "../core/appearance";

const LIGHT_QUERY = "(prefers-color-scheme: light)";

/**
 * Applies the theme, the palette and the text size to the page: `data-theme` on `<html>`
 * (always "light" or "dark", "system" is resolved here and follows Windows when it
 * changes), `data-palette`, and the root font size, which every `rem` in the stylesheet
 * scales with.
 */
export function useAppearance(theme: Theme, palette: Palette, textSize: TextSize): void {
  useEffect(() => {
    const root = document.documentElement;
    const media = matchMedia(LIGHT_QUERY);
    const apply = () => {
      root.dataset.theme = theme === "system" ? (media.matches ? "light" : "dark") : theme;
    };
    apply();
    if (theme !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.palette = palette;
  }, [palette]);

  useEffect(() => {
    document.documentElement.style.fontSize = `${textSize}%`;
  }, [textSize]);
}
