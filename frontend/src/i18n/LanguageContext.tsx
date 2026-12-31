/**
 * React Language Context (English / Hindi)
 *
 * Defaults to English (`en`) on load, persists explicit user selection under
 * `rr_ui_lang`, and updates `<html lang="...">` in real time. Safe default
 * fallback ensures standalone component unit tests work without a provider.
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { TRANSLATIONS, type Translations, type UiLanguage } from './translations';

const STORAGE_KEY = 'rr_ui_lang';

interface LanguageContextValue {
  lang: UiLanguage;
  setLang: (next: UiLanguage) => void;
  t: Translations;
}

const defaultValue: LanguageContextValue = {
  lang: 'en',
  setLang: () => undefined,
  t: TRANSLATIONS.en,
};

const LanguageContext = createContext<LanguageContextValue>(defaultValue);

function readInitialLanguage(): UiLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

/**
 * Wraps the application with instant `English | हिन्दी` UI translation state.
 *
 * Args:
 *     props.children (React.ReactNode): Subtree receiving language context.
 *
 * Returns:
 *     React.ReactElement: Context provider element.
 */
export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<UiLanguage>(readInitialLanguage);

  const setLang = useCallback((next: UiLanguage) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage failures in restricted/private browser contexts.
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  return (
    <LanguageContext.Provider value={{ lang, setLang, t: TRANSLATIONS[lang] }}>
      {children}
    </LanguageContext.Provider>
  );
};

/**
 * Returns the active UI language (`'en' | 'hi'`), setter, and typed strings.
 *
 * Returns:
 *     LanguageContextValue: Current language state and translation bundle.
 */
export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
