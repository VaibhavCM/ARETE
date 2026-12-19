import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldAlert } from 'lucide-react';
import useAuthStore from '../../store/authStore';

const Unauthorized = () => {
  const { t } = useTranslation();
  const { user } = useAuthStore();
  const dashboardPath = user?.role === 'admin' ? '/admin' : '/dashboard';

  return (
    <section className="mx-auto flex max-w-2xl flex-col items-center px-4 py-24 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600">
        <ShieldAlert size={32} />
      </span>
      <p className="mt-6 text-sm font-semibold uppercase tracking-wider text-red-600">403</p>
      <h1 className="mt-2 text-3xl font-bold text-gray-900">{t('info.unauthorized.title')}</h1>
      <p className="mt-3 text-gray-600">
        {user?.role
          ? t('info.unauthorized.descriptionWithRole', { role: user.role })
          : t('info.unauthorized.descriptionWithoutRole')}
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link to={dashboardPath} className="btn-primary">
          {t('info.unauthorized.backToMyDashboard')}
        </Link>
        <Link to="/" className="btn-secondary">
          {t('errors.goHome')}
        </Link>
      </div>
    </section>
  );
};

export default Unauthorized;
