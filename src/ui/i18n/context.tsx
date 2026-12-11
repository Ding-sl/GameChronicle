import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Language } from "../../core/language";
import { MESSAGES, type Messages } from "./index";

interface I18n {
  /** Interface language. */
  language: Language;
  t: Messages;
}

const I18nContext = createContext<I18n>({ language: "fr", t: MESSAGES.fr });

export function I18nProvider({ language, children }: { language: Language; children: ReactNode }) {
  const value = useMemo(() => ({ language, t: MESSAGES[language] }), [language]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
