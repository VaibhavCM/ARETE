import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

// Backwards-compat: some call sites pass Tailwind size classes.
const SIZE_CLASS_MAP = {
  'w-10 h-10': 40,
  'w-12 h-12': 48,
  'w-16 h-16': 64,
  'w-20 h-20': 80,
  'w-24 h-24': 96,
  'w-28 h-28': 112,
  'w-32 h-32': 128,
};

const resolveSize = (size) => {
  if (typeof size === 'number') return size;
  if (SIZE_CLASS_MAP[size]) return SIZE_CLASS_MAP[size];
  const parsed = parseInt(size, 10);
  return Number.isFinite(parsed) ? parsed : 120;
};

/**
 * Circular progress indicator with a properly centered percentage value.
 * `value` is always clamped to 0–100 so rings can never overflow.
 */
const CircularProgress = ({
  value = 0,
  size = 120,
  thickness = 10,
  color = '#6366f1',
  label,
  showLabel = true,
}) => {
  const { t } = useTranslation();
  const px = resolveSize(size);
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    let frame;
    const duration = 800;
    const startTime = Date.now();
    const animate = () => {
      const elapsed = Date.now() - startTime;
      const t = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(clamped * ease));
      if (t < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [clamped]);

  const radius = Math.max((px - thickness) / 2, 1);
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (display / 100) * circumference;
  const center = px / 2;

  const valueClass =
    px >= 96 ? 'text-2xl' : px >= 64 ? 'text-lg' : px >= 48 ? 'text-sm' : 'text-[11px]';
  const labelClass = px >= 80 ? 'text-xs' : 'hidden';

  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{ width: px, height: px }}
      role="img"
      aria-label={`${t('common.progressAria', { value: display })}${label ? ` — ${label}` : ''}`}
    >
      <svg
        width={px}
        height={px}
        viewBox={`0 0 ${px} ${px}`}
        style={{ transform: 'rotate(-90deg)' }}
        aria-hidden="true"
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          style={{ stroke: 'var(--surface-3)' }}
          strokeWidth={thickness}
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 120ms linear' }}
        />
      </svg>

      {showLabel && (
        <div className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
          <span className={`font-bold leading-none text-gray-900 dark:text-slate-50 ${valueClass}`}>{display}%</span>
          {label && <span className={`mt-1 leading-tight text-gray-500 dark:text-slate-300 ${labelClass}`}>{label}</span>}
        </div>
      )}
    </div>
  );
};

export default CircularProgress;
