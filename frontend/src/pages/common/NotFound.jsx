import React from 'react';
import { Link } from 'react-router-dom';
import { SearchX } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const NotFound = () => {
  const { t } = useTranslation();
  return (
    <section className="mx-auto flex max-w-2xl flex-col items-center px-4 py-24 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary-50 text-primaryDark">
        <SearchX size={32} />
      </span>
      <p className="mt-6 text-sm font-semibold uppercase tracking-wider text-primaryDark">404</p>
      <h1 className="mt-2 text-3xl font-bold text-gray-900">{t('errors.notFoundTitle')}</h1>
      <p className="mt-3 text-gray-600">
        {t('errors.notFoundBodyLong')}
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link to="/" className="btn-primary">
          {t('errors.goHome')}
        </Link>
        <Link to="/dashboard" className="btn-secondary">
          {t('errors.goToDashboard')}
        </Link>
      </div>
    </section>
  );
};

export default NotFound;
