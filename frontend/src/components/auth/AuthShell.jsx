import React, { useState } from 'react';
import { Brain, TrendingUp, Award, GraduationCap } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const POINTS = [
  { icon: Brain, key: 'auth.shellPoint1' },
  { icon: TrendingUp, key: 'auth.shellPoint2' },
  { icon: Award, key: 'auth.shellPoint3' },
];

/**
 * Premium split-screen shell for authentication pages: an educational
 * visual panel (desktop) beside the form panel. The local image carries
 * a navy gradient fallback, so the layout stays intact even if the asset
 * fails to load. Forms themselves are unchanged — this only frames them.
 */
const AuthShell = ({ children }) => {
  const { t } = useTranslation();
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <div className="grid lg:min-h-[calc(100svh-69px)] lg:grid-cols-2">
      {/* Visual panel (desktop) */}
      <div className="relative hidden overflow-hidden bg-navy-950 lg:block">
        <div className="absolute inset-0 bg-gradient-to-br from-navy-950 via-navy-800 to-primary-900" aria-hidden="true" />
        {!imageFailed && (
          <img
            src="/images/auth-learning.jpg"
            alt=""
            aria-hidden="true"
            onError={() => setImageFailed(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-55"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950/95 via-navy-950/35 to-primary-900/20" aria-hidden="true" />
        <div className="bg-blueprint absolute inset-0" aria-hidden="true" />

        <div className="relative flex h-full flex-col justify-end p-10 xl:p-14">
          <span className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-white ring-1 ring-white/25 backdrop-blur">
            <GraduationCap size={24} />
          </span>
          <h2 className="max-w-md font-display text-3xl font-bold leading-tight text-white xl:text-4xl">
            {t('auth.shellHeadline')}
          </h2>
          <ul className="mt-7 space-y-3.5">
            {POINTS.map((point) => {
              const Icon = point.icon;
              return (
                <li key={point.key} className="flex items-center gap-3 text-[15px] font-medium text-slate-200">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
                    <Icon size={17} className="text-indigo-300" />
                  </span>
                  {t(point.key)}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Mobile banner */}
      <div className="relative h-36 overflow-hidden bg-navy-950 sm:h-44 lg:hidden">
        <div className="absolute inset-0 bg-gradient-to-r from-navy-950 via-navy-800 to-primary-900" aria-hidden="true" />
        {!imageFailed && (
          <img
            src="/images/auth-learning.jpg"
            alt=""
            aria-hidden="true"
            onError={() => setImageFailed(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-50"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950/90 to-transparent" aria-hidden="true" />
        <p className="absolute bottom-4 start-5 font-display text-lg font-bold text-white">
          {t('auth.shellMobileTagline')}
        </p>
      </div>

      {/* Form panel */}
      <div className="relative flex items-center justify-center bg-[#f5f7fc] px-4 py-10 sm:px-8">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-primary-100/60 to-transparent dark:from-slate-800/50" aria-hidden="true" />
        <div className="animate-fade-up relative w-full max-w-md">{children}</div>
      </div>
    </div>
  );
};

export default AuthShell;
