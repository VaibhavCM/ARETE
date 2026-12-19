import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';

/** Accessible light/dark switcher. variant="dark-surface" for use on navy bars. */
const ThemeToggle = ({ variant = 'default', className = '' }) => {
  const { t } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const tone = variant === 'dark-surface'
    ? 'border-white/25 bg-white/10 text-indigo-100 hover:bg-white/20 hover:text-white'
    : 'border-slate-200 bg-white text-slate-600 hover:border-primary-300 hover:bg-primary-50 hover:text-primary-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-indigo-300';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-pressed={isDark}
      aria-label={isDark ? t('settings.switchToLight') : t('settings.switchToDark')}
      title={isDark ? t('settings.switchToLight') : t('settings.switchToDark')}
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border shadow-sm transition-all hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${tone} ${className}`}
    >
      {isDark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
      <span className="sr-only">{isDark ? t('settings.lightMode') : t('settings.darkMode')}</span>
    </button>
  );
};
export default ThemeToggle;
