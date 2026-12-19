import React from 'react';
import { Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/**
 * Search input with a consistently positioned leading icon and a clear
 * button that never overlaps the typed text.
 */
const SearchInput = ({ id, value, onChange, placeholder, disabled = false, className = '' }) => {
  const { t } = useTranslation();
  const clear = () => onChange({ target: { value: '' } });

  return (
    <div className={`relative ${className}`}>
      <Search
        size={18}
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400"
      />
      <input
        id={id}
        type="search"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        disabled={disabled}
        className="input input-with-icon [&::-webkit-search-cancel-button]:hidden"
      />
      {value && !disabled && (
        <button
          type="button"
          onClick={clear}
          aria-label={t('common.clearSearch')}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-500 dark:text-slate-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
};

export default SearchInput;
