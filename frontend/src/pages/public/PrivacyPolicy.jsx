import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldCheck } from 'lucide-react';
import { formatDate } from '../../utils/format';

const SECTION_KEYS = ['privacyS1', 'privacyS2', 'privacyS3', 'privacyS4', 'privacyS5', 'privacyS6'];

const PrivacyPolicy = () => {
  const { t } = useTranslation();
  return (
    <section className="bg-slate-50 py-14 lg:py-20">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <article className="card p-7 sm:p-10">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-50 text-primary-700 ring-1 ring-primary-100">
            <ShieldCheck size={24} />
          </span>
          <h1 className="mt-5 font-display text-3xl font-bold text-navy">{t('legal.privacyTitle')}</h1>
          <p className="mt-2 text-sm text-slate-500">
            {t('legal.lastUpdated', { date: formatDate(new Date(2026, 11, 1), { month: 'long', year: 'numeric' }) })}
          </p>
          <p className="mt-5 leading-relaxed text-slate-600">{t('legal.privacyIntro')}</p>
          {SECTION_KEYS.map((key) => (
            <section key={key} className="mt-7">
              <h2 className="font-display text-lg font-semibold text-navy">{t(`legal.${key}H`)}</h2>
              <p className="mt-2 leading-relaxed text-slate-600">{t(`legal.${key}B`)}</p>
            </section>
          ))}
          <p className="mt-8 border-t border-slate-100 pt-5 text-sm text-slate-500">
            {t('legal.privacyFooterStart')}{' '}
            <Link to="/contact" className="font-medium text-primary-700 hover:underline">{t('legal.contactForm')}</Link>{' '}
            {t('legal.privacyFooterEnd')}
          </p>
        </article>
      </div>
    </section>
  );
};

export default PrivacyPolicy;
