/**
 * Languages the app speaks. The interface language and the writing language (the one the
 * recaps are written in) are chosen separately; both come from this list.
 */
export const LANGUAGES = ["fr", "en", "zh-CN", "ru", "es", "pt-BR"] as const;

/** A BCP 47 tag, usable as is for `lang` attributes and `Intl`. */
export type Language = (typeof LANGUAGES)[number];

/** Text in every supported language. */
export type Localized = Record<Language, string>;

/** Each language named in itself, as language pickers show it. */
export const LANGUAGE_NAMES: Localized = {
  fr: "Français",
  en: "English",
  "zh-CN": "简体中文",
  ru: "Русский",
  es: "Español",
  "pt-BR": "Português (Brasil)",
};

/** When none of the system's languages is supported. */
export const FALLBACK_LANGUAGE: Language = "en";

/** Recaps written before the writing language could be chosen were all in French. */
export const LEGACY_WRITING_LANGUAGE: Language = "fr";

export const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.includes(value as Language);

/**
 * Best supported language for a list of preferred tags, most preferred first (as in
 * `navigator.languages`). An exact tag wins, then the same base language: "pt-PT" gives
 * "pt-BR", "zh-TW" gives "zh-CN", "en-GB" gives "en".
 */
export function matchLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const exact = LANGUAGES.find((l) => l.toLowerCase() === tag.toLowerCase());
    if (exact) return exact;
    const base = tag.split("-")[0].toLowerCase();
    const sameBase = LANGUAGES.find((l) => l.split("-")[0] === base);
    if (sameBase) return sameBase;
  }
  return FALLBACK_LANGUAGE;
}

export interface LanguageChoice {
  uiLanguage?: Language;
  writingLanguage?: Language;
}

/**
 * Languages in effect: unset in the config, the interface follows the system and the
 * writing follows the interface.
 */
export function resolveLanguages(
  config: LanguageChoice,
  preferred: readonly string[],
): { uiLanguage: Language; writingLanguage: Language } {
  const uiLanguage = isLanguage(config.uiLanguage) ? config.uiLanguage : matchLanguage(preferred);
  const writingLanguage = isLanguage(config.writingLanguage) ? config.writingLanguage : uiLanguage;
  return { uiLanguage, writingLanguage };
}
