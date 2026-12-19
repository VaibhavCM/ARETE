import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { LANGUAGES, findLanguage, isRtlLanguage } from './languages';
import en from './locales/en.json';
import hi from './locales/hi.json';
import kn from './locales/kn.json';
import te from './locales/te.json';
import ta from './locales/ta.json';
import ml from './locales/ml.json';
import bn from './locales/bn.json';
import mr from './locales/mr.json';
import gu from './locales/gu.json';
import pa from './locales/pa.json';

/**
 * Interface i18n core (i18next + react-i18next).
 *
 * - Bundled resources for the fully translated languages; every other
 *   registry language falls back to English (fallbackLng) until its
 *   locale file is added — never a raw key is shown to learners.
 * - The chosen interface language is persisted in localStorage
 *   (`arete-language`) for instant, flash-free startup (see the inline
 *   script in index.html) and synced to the user profile by
 *   LanguageSelector for signed-in learners.
 * - Switching is instant: no reload, route/session/progress untouched.
 *   This is independent from the AI *content* language
 *   (user.preferredLanguage / the Quiz page selector).
 */
export const LANGUAGE_STORAGE_KEY = 'arete-language';

const resources = {
  en: { translation: en.translation },
  hi: { translation: hi.translation },
  kn: { translation: kn.translation },
  te: { translation: te.translation },
  ta: { translation: ta.translation },
  ml: { translation: ml.translation },
  bn: { translation: bn.translation },
  mr: { translation: mr.translation },
  gu: { translation: gu.translation },
  pa: { translation: pa.translation },
};

export function getStoredLanguage() {
  try {
    return window.localStorage.getItem(LANGUAGE_STORAGE_KEY) || null;
  } catch (_) {
    return null;
  }
}

/** Apply lang/dir to <html> so scripts and RTL layouts are correct from first paint. */
export function applyDocumentLanguage(code) {
  const language = findLanguage(code);
  const doc = document.documentElement;
  doc.lang = language.code;
  doc.dir = isRtlLanguage(language.code) ? 'rtl' : 'ltr';
  return language;
}

export async function applyInterfaceLanguage(code, { persist = true } = {}) {
  const language = findLanguage(code);
  if (persist) {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language.code);
    } catch (_) {
      /* private mode */
    }
  }
  applyDocumentLanguage(language.code);
  if (i18n.language !== language.code) {
    await i18n.changeLanguage(language.code);
  }
  return language;
}

const initialLanguage = findLanguage(getStoredLanguage()).code;
applyDocumentLanguage(initialLanguage);

i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage,
  fallbackLng: 'en',
  // Every registry language is "supported" as an active language;
  // untranslated ones resolve strings from the English fallback.
  supportedLngs: LANGUAGES.map((l) => l.code),
  nonExplicitSupportedLngs: true,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
  returnNull: false,
});

export default i18n;
