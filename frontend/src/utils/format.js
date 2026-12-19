import i18n from '../i18n';

/**
 * Locale-aware display formatting (Intl). These only change how values
 * are *shown* with the active interface language — stored dates, scores
 * and progress are never modified.
 */
export function activeLocale() {
  return i18n.language || 'en';
}

export function formatDate(value, options = { year: 'numeric', month: 'short', day: 'numeric' }) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(activeLocale(), options).format(date);
  } catch (_) {
    return date.toLocaleDateString();
  }
}

export function formatDateTime(value) {
  return formatDate(value, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatNumber(value, options) {
  const num = Number(value);
  if (Number.isNaN(num)) return String(value ?? '—');
  try {
    return new Intl.NumberFormat(activeLocale(), options).format(num);
  } catch (_) {
    return String(num);
  }
}

export function formatPercent(value, digits = 0) {
  const num = Number(value);
  if (Number.isNaN(num)) return '—';
  return formatNumber(num, {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}
