import { AppError, errorDetail } from "../../core/errors";
import type { Language } from "../../core/language";
import { en } from "./en";
import { es } from "./es";
import { fr, type Messages } from "./fr";
import { ptBR } from "./pt-BR";
import { ru } from "./ru";
import { zhCN } from "./zh-CN";

export type { Messages };

export const MESSAGES: Record<Language, Messages> = {
  fr,
  en,
  "zh-CN": zhCN,
  ru,
  es,
  "pt-BR": ptBR,
};

/** The system's preferred languages, most preferred first. */
export function systemLanguages(): readonly string[] {
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

/** A sentence for the user: errors from the core are translated, others shown as they are. */
export function errorText(t: Messages, error: unknown): string {
  return error instanceof AppError ? t.error(error.info) : errorDetail(error);
}

export function formatDate(ms: number, language: Language): string {
  return new Date(ms).toLocaleDateString(language, { weekday: "long", day: "numeric", month: "long" });
}

export function formatDateTime(ms: number, language: Language): string {
  return new Date(ms).toLocaleString(language, {
    day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}

/** Time an update took, to the second ("1 min 05 s", "25 s"). */
export function formatElapsed(ms: number, t: Messages): string {
  const sec = Math.max(1, Math.round(ms / 1000));
  return t.common.elapsed(Math.floor(sec / 60), sec % 60);
}

export function formatDuration(sec: number, t: Messages): string {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return t.common.duration(h, m);
}

const SIZE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;

/** A size on disk in the largest fitting unit ("1,2 Go" in French). */
export function formatSize(bytes: number, language: Language): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: SIZE_UNITS[unit],
    unitDisplay: "short",
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
}

/** A percentage given as a number of percent (115 -> "115 %" in French). */
export function formatPercent(percent: number, language: Language): string {
  return new Intl.NumberFormat(language, { style: "percent" }).format(percent / 100);
}
