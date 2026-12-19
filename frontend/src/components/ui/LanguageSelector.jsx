import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Globe, Search } from 'lucide-react';
import { LANGUAGES, LANGUAGE_GROUPS, findLanguage } from '../../i18n/languages';
import { applyInterfaceLanguage } from '../../i18n';
import useAuthStore from '../../store/authStore';
import api from '../../services/api';

/**
 * Professional interface-language selector: searchable dropdown grouped
 * by Popular Indian / Other Indian / International, native script names
 * with English labels, clear selected state. Switching is instant (no
 * reload) and, for signed-in learners, persisted to the profile via
 * PUT /auth/profile { interfaceLanguage } so it follows them across
 * devices. Guests keep the preference in localStorage.
 */
const LanguageSelector = ({ className = '' }) => {
  const { t, i18n } = useTranslation();
  const token = useAuthStore((state) => state.token);
  const updateUser = useAuthStore((state) => state.updateUser);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  const current = findLanguage(i18n.language);

  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    searchRef.current?.focus();
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LANGUAGES;
    return LANGUAGES.filter(
      (l) =>
        l.nativeName.toLowerCase().includes(q) ||
        l.englishName.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q)
    );
  }, [query]);

  const handleSelect = async (code) => {
    setOpen(false);
    setQuery('');
    const language = await applyInterfaceLanguage(code);
    if (token) {
      try {
        const response = await api.put('/auth/profile', { interfaceLanguage: language.code });
        if (response?.data?.data) updateUser(response.data.data);
      } catch (_) {
        // Preference stays in localStorage; backend sync retries next change/login.
      }
    }
  };

  return (
    <div className={`relative ${className}`} ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('language.selectLanguage')}
        title={t('language.selectLanguage')}
        className="flex max-w-[11rem] items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-primary-700 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <Globe size={17} className="shrink-0" aria-hidden="true" />
        <span className="truncate">{current.nativeName}</span>
        <ChevronDown
          size={14}
          className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t('language.selectLanguage')}
          className="animate-fade-up absolute end-0 top-[calc(100%+10px)] z-50 flex max-h-[min(28rem,80dvh)] w-[min(20rem,92vw)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lift dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="border-b border-slate-100 p-3 dark:border-slate-800">
            <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('language.selectLanguage')}
            </p>
            <label className="relative block">
              <Search
                size={16}
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('language.searchPlaceholder')}
                aria-label={t('language.searchPlaceholder')}
                className="input w-full py-2 ps-9 text-sm"
              />
            </label>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {filtered.length === 0 && (
              <p className="px-3 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                {t('language.noResults')}
              </p>
            )}
            {LANGUAGE_GROUPS.map((group) => {
              const items = filtered.filter((l) => l.group === group.id);
              if (items.length === 0) return null;
              return (
                <div key={group.id} className="mb-1 last:mb-0">
                  <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {t(group.key)}
                  </p>
                  {items.map((lang) => {
                    const selected = lang.code === current.code;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => handleSelect(lang.code)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm transition-colors ${
                          selected
                            ? 'bg-primary-50 font-semibold text-primary-700 dark:bg-primary-900/40 dark:text-primary-300'
                            : 'text-slate-700 hover:bg-slate-50 hover:text-primary-700 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          <span className="block truncate">{lang.nativeName}</span>
                          <span className="block truncate text-xs font-normal text-slate-400 dark:text-slate-500">
                            {lang.englishName}
                          </span>
                        </span>
                        {selected && <Check size={16} className="shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>

          <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] leading-relaxed text-slate-400 dark:border-slate-800 dark:text-slate-500">
            {t('language.contentLanguageNote')}
          </p>
        </div>
      )}
    </div>
  );
};

export default LanguageSelector;
