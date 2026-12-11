/** Colour theme: "system" follows Windows' light or dark mode. */
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

/** Colour palettes, each with a light and a dark version (styles.css). */
export const PALETTES = ["gold", "frost", "forest", "blood"] as const;
export type Palette = (typeof PALETTES)[number];

/** Text size steps, in percent of the default size (16 px). */
export const TEXT_SIZES = [50, 75, 100, 115, 130, 150] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** How the games screens show each game: tiles with a wide banner, or table rows. */
export const TILE_STYLES = ["banner", "table"] as const;
export type TileStyle = (typeof TILE_STYLES)[number];

/** Size of a game's square icon in the table and the games sidebar, in px at 100 % text. */
export const ICON_SIZES = [32, 48, 64] as const;
export type IconSize = (typeof ICON_SIZES)[number];

/** Order of the games: by name either way, or the last played first. */
export const GAME_SORTS = ["name", "name-desc", "recent"] as const;
export type GameSort = (typeof GAME_SORTS)[number];

export const DEFAULT_THEME: Theme = "system";
export const DEFAULT_PALETTE: Palette = "gold";
export const DEFAULT_TEXT_SIZE: TextSize = 100;
export const DEFAULT_TILE_STYLE: TileStyle = "banner";
export const DEFAULT_ICON_SIZE: IconSize = 32;
export const DEFAULT_GAME_SORT: GameSort = "name";

export const isTheme = (value: unknown): value is Theme => THEMES.includes(value as Theme);
export const isPalette = (value: unknown): value is Palette => PALETTES.includes(value as Palette);
export const isTextSize = (value: unknown): value is TextSize => TEXT_SIZES.includes(value as TextSize);
export const isTileStyle = (value: unknown): value is TileStyle => TILE_STYLES.includes(value as TileStyle);
export const isIconSize = (value: unknown): value is IconSize => ICON_SIZES.includes(value as IconSize);
export const isGameSort = (value: unknown): value is GameSort => GAME_SORTS.includes(value as GameSort);

export interface AppearanceChoice {
  theme?: Theme;
  palette?: Palette;
  textSize?: TextSize;
  tileStyle?: TileStyle;
  iconSize?: IconSize;
  gameSort?: GameSort;
}

/** Appearance in effect; values missing or unknown in the config fall back to the defaults. */
export function resolveAppearance(config: AppearanceChoice): Required<AppearanceChoice> {
  return {
    theme: isTheme(config.theme) ? config.theme : DEFAULT_THEME,
    palette: isPalette(config.palette) ? config.palette : DEFAULT_PALETTE,
    textSize: isTextSize(config.textSize) ? config.textSize : DEFAULT_TEXT_SIZE,
    tileStyle: isTileStyle(config.tileStyle) ? config.tileStyle : DEFAULT_TILE_STYLE,
    iconSize: isIconSize(config.iconSize) ? config.iconSize : DEFAULT_ICON_SIZE,
    gameSort: isGameSort(config.gameSort) ? config.gameSort : DEFAULT_GAME_SORT,
  };
}
