/**
 * ARETE interface-language registry.
 *
 * `coverage: 'complete'` languages ship a full bundled translation file
 * (see ./locales). Every other language is selectable in the UI and uses
 * the managed English fallback until its translation file is added.
 * The registry is data-driven, so adding a language never needs code
 * changes beyond dropping in its locale file and flipping coverage.
 *
 * `rtl: true` languages lay the whole app out right-to-left (applied via
 * document.dir in ./index.js).
 */
export const LANGUAGES = [
  // ---- Popular Indian languages (full translations bundled) ----
  { code: 'en', nativeName: 'English', englishName: 'English', group: 'popular', rtl: false, coverage: 'complete' },
  { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', group: 'popular', rtl: false, coverage: 'complete' },
  { code: 'kn', nativeName: 'ಕನ್ನಡ', englishName: 'Kannada', group: 'popular', rtl: false, coverage: 'complete' },
  { code: 'te', nativeName: 'తెలుగు', englishName: 'Telugu', group: 'popular', rtl: false, coverage: 'complete' },
  { code: 'ta', nativeName: 'தமிழ்', englishName: 'Tamil', group: 'popular', rtl: false, coverage: 'complete' },
  { code: 'ml', nativeName: 'മലയാളം', englishName: 'Malayalam', group: 'popular', rtl: false, coverage: 'complete' },
  { code: 'bn', nativeName: 'বাংলা', englishName: 'Bengali', group: 'popular', rtl: false, coverage: 'complete' },
  { code: 'mr', nativeName: 'मराठी', englishName: 'Marathi', group: 'popular', rtl: false, coverage: 'complete' },
  { code: 'gu', nativeName: 'ગુજરાતી', englishName: 'Gujarati', group: 'popular', rtl: false, coverage: 'complete' },
  { code: 'pa', nativeName: 'ਪੰਜਾਬੀ', englishName: 'Punjabi', group: 'popular', rtl: false, coverage: 'complete' },

  // ---- Other Indian languages (fallback until translated) ----
  { code: 'or', nativeName: 'ଓଡ଼ିଆ', englishName: 'Odia', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'as', nativeName: 'অসমীয়া', englishName: 'Assamese', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'ur', nativeName: 'اردو', englishName: 'Urdu', group: 'indian', rtl: true, coverage: 'partial' },
  { code: 'sa', nativeName: 'संस्कृतम्', englishName: 'Sanskrit', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'kok', nativeName: 'कोंकणी', englishName: 'Konkani', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'ks', nativeName: 'कॉशुर', englishName: 'Kashmiri', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'ne', nativeName: 'नेपाली', englishName: 'Nepali', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'sd', nativeName: 'سنڌي', englishName: 'Sindhi', group: 'indian', rtl: true, coverage: 'partial' },
  { code: 'mai', nativeName: 'मैथिली', englishName: 'Maithili', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'doi', nativeName: 'डोगरी', englishName: 'Dogri', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'brx', nativeName: 'बड़ो', englishName: 'Bodo', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'mni', nativeName: 'মৈতৈলোন্', englishName: 'Manipuri', group: 'indian', rtl: false, coverage: 'partial' },
  { code: 'sat', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ', englishName: 'Santali', group: 'indian', rtl: false, coverage: 'partial' },

  // ---- International languages (fallback until translated) ----
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'fr', nativeName: 'Français', englishName: 'French', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'it', nativeName: 'Italiano', englishName: 'Italian', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'uk', nativeName: 'Українська', englishName: 'Ukrainian', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'nl', nativeName: 'Nederlands', englishName: 'Dutch', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'pl', nativeName: 'Polski', englishName: 'Polish', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'sv', nativeName: 'Svenska', englishName: 'Swedish', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'no', nativeName: 'Norsk', englishName: 'Norwegian', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'da', nativeName: 'Dansk', englishName: 'Danish', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'el', nativeName: 'Ελληνικά', englishName: 'Greek', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'ro', nativeName: 'Română', englishName: 'Romanian', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'tr', nativeName: 'Türkçe', englishName: 'Turkish', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'cs', nativeName: 'Čeština', englishName: 'Czech', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'fi', nativeName: 'Suomi', englishName: 'Finnish', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'hu', nativeName: 'Magyar', englishName: 'Hungarian', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'zh', nativeName: '简体中文', englishName: 'Chinese (Simplified)', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'zh-TW', nativeName: '繁體中文', englishName: 'Chinese (Traditional)', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', group: 'international', rtl: true, coverage: 'partial' },
  { code: 'fa', nativeName: 'فارسی', englishName: 'Persian', group: 'international', rtl: true, coverage: 'partial' },
  { code: 'he', nativeName: 'עברית', englishName: 'Hebrew', group: 'international', rtl: true, coverage: 'partial' },
  { code: 'id', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'ms', nativeName: 'Bahasa Melayu', englishName: 'Malay', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'th', nativeName: 'ไทย', englishName: 'Thai', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'vi', nativeName: 'Tiếng Việt', englishName: 'Vietnamese', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'fil', nativeName: 'Filipino', englishName: 'Filipino', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'my', nativeName: 'မြန်မာဘာသာ', englishName: 'Burmese', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'km', nativeName: 'ភាសាខ្មែរ', englishName: 'Khmer', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'si', nativeName: 'සිංහල', englishName: 'Sinhala', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'sw', nativeName: 'Kiswahili', englishName: 'Swahili', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'am', nativeName: 'አማርኛ', englishName: 'Amharic', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'ha', nativeName: 'Hausa', englishName: 'Hausa', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'yo', nativeName: 'Yorùbá', englishName: 'Yoruba', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'ig', nativeName: 'Igbo', englishName: 'Igbo', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'zu', nativeName: 'isiZulu', englishName: 'Zulu', group: 'international', rtl: false, coverage: 'partial' },
  { code: 'so', nativeName: 'Soomaali', englishName: 'Somali', group: 'international', rtl: false, coverage: 'partial' },
];

const byCode = new Map(LANGUAGES.map((l) => [l.code.toLowerCase(), l]));

export const RTL_CODES = new Set(
  LANGUAGES.filter((l) => l.rtl).map((l) => l.code.toLowerCase())
);

export function findLanguage(code) {
  if (!code) return LANGUAGES[0];
  const normalized = String(code).trim();
  return (
    byCode.get(normalized.toLowerCase()) ||
    byCode.get(normalized.toLowerCase().split('-')[0]) ||
    LANGUAGES[0]
  );
}

export function isRtlLanguage(code) {
  return RTL_CODES.has(String(code || '').toLowerCase().split('-')[0]);
}

/** Group titles are translated in the UI via i18n keys (language.*). */
export const LANGUAGE_GROUPS = [
  { id: 'popular', key: 'language.popularIndian' },
  { id: 'indian', key: 'language.otherIndian' },
  { id: 'international', key: 'language.international' },
];
