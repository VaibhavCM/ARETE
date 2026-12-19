import React, { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Quote, Sparkles, MapPin, BookOpenCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getInitialInspiration, nextInspiration } from '../../data/inspirations';

const initialsOf = (name) =>
  name.replace(/^(Dr\.|Sir|General)\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase()).join('');

/**
 * Home-page "great personalities" spotlight. A different personality is
 * shown on every refresh: the data layer keeps a shuffled deck in
 * localStorage, so nobody repeats until everyone has appeared once, and a
 * person's quotations cycle too. Rendered only by the public Home page.
 */
const DailyInspiration = () => {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const [person, setPerson] = useState(() => getInitialInspiration());
  const [imageFailed, setImageFailed] = useState(false);

  const showAnother = () => { setImageFailed(false); setPerson(nextInspiration()); };

  return (
    <section className="relative overflow-hidden py-20 lg:py-24" aria-label={t('inspiration.ariaLabel')}>
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-10 max-w-2xl text-center">
          <p className="eyebrow justify-center">{t('inspiration.title')}</p>
          <h2 className="mt-3 font-display text-3xl font-bold text-navy dark:text-white sm:text-4xl">
            {t('inspiration.heading')}
          </h2>
          <p className="mt-3 text-lg text-slate-600 dark:text-slate-300">
            {t('inspiration.subtitle')}
          </p>
        </div>

        <motion.article
          key={person.id}
          initial={reduceMotion ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-80px' }}
          transition={{ duration: 0.55, ease: 'easeOut' }}
          className="group mx-auto grid max-w-5xl overflow-hidden rounded-3xl shadow-lift ring-1 ring-slate-900/10 transition-shadow duration-300 hover:shadow-2xl focus-within:ring-2 focus-within:ring-indigo-400 md:grid-cols-[42%_58%]"
        >
          {/* Portrait (left) — always a navy surface, readable in both themes */}
          <div className="relative min-h-[340px] overflow-hidden bg-gradient-to-br from-primary-700 via-navy to-navy-950 md:min-h-[480px]">
            {person.image && !imageFailed ? (
              <img
                src={person.image}
                alt={person.imageAlt}
                loading="lazy"
                onError={() => setImageFailed(true)}
                className="absolute inset-0 h-full w-full object-cover object-[center_top] transition-transform duration-700 ease-out group-hover:scale-105"
              />
            ) : (
              <div className="flex h-full min-h-[340px] flex-col items-center justify-center gap-3 md:min-h-[480px]" aria-hidden="true">
                <span className="flex h-28 w-28 items-center justify-center rounded-full bg-white/10 font-serif text-5xl italic text-white ring-1 ring-white/25">
                  {initialsOf(person.name)}
                </span>
                <span className="px-6 text-center text-sm text-indigo-200">{t('inspiration.portraitUnavailable')}</span>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-navy-950/90 via-navy-950/45 to-transparent p-5 pt-16">
              <p className="font-display text-xl font-bold text-white">{person.name}</p>
              <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-indigo-100">
                <MapPin size={12} aria-hidden="true" /> {person.country}
              </p>
            </div>
          </div>

          {/* Quotation (right) */}
          <div className="relative flex flex-col justify-center bg-navy-950 bg-gradient-to-br from-navy-800 via-navy to-navy-950 p-8 text-white sm:p-12">
            <div className="mb-6 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/25 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-indigo-100 ring-1 ring-indigo-300/40">
                <Sparkles size={12} aria-hidden="true" /> {person.thoughtType}
              </span>
              <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-100 ring-1 ring-white/20">
                {person.personCategory}
              </span>
            </div>
            <span className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110" aria-hidden="true">
              <Quote size={22} className="text-indigo-200" />
            </span>
            <blockquote aria-live="polite" className="font-serif text-2xl italic leading-snug text-slate-50 sm:text-[2rem] sm:leading-[1.35]">
              &ldquo;{person.quote}&rdquo;
            </blockquote>
            <footer className="mt-8">
              <p className="font-display text-lg font-semibold text-white">{person.name}</p>
              <p className="mt-1 text-sm text-indigo-100">{person.profession}</p>
              <p className="mt-4 flex items-start gap-1.5 text-xs leading-relaxed text-slate-300">
                <BookOpenCheck size={13} className="mt-px shrink-0" aria-hidden="true" />
                <span>{t('inspiration.sourcePhotograph', { source: person.source })}</span>
              </p>
            </footer>
            <button
              type="button"
              onClick={showAnother}
              className="mt-8 inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-sm font-medium text-white transition-all hover:-translate-y-px hover:bg-white/20 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
            >
              <Sparkles size={15} className="text-indigo-200" aria-hidden="true" /> {t('inspiration.showAnotherInspiration')}
            </button>
          </div>
        </motion.article>

        <p className="mx-auto mt-6 max-w-xl text-center text-xs text-slate-500 dark:text-slate-400">
          {t('inspiration.refreshHint')}
        </p>
      </div>
    </section>
  );
};

export default DailyInspiration;
