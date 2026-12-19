import React from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, Mail, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../utils/format';

const Footer = () => {
  const { t } = useTranslation();
  return (
    <footer className="bg-blueprint bg-navy-950 text-slate-300">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <Link to="/" className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary-500 to-secondary-500 text-white shadow-glow">
                <GraduationCap size={19} />
              </span>
              <span className="font-display text-xl font-bold text-white">ARETE</span>
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">
              {t('footer.description')}
            </p>
            <p className="mt-5 flex items-center gap-2 text-sm text-slate-400">
              <Mail size={15} className="shrink-0 text-indigo-300" />
              {t('footer.contactPrefix')}{' '}
              <Link to="/contact" className="font-medium text-indigo-300 hover:text-white">{t('footer.contactLink')}</Link>{' '}
              {t('footer.contactSuffix')}
            </p>
          </div>

          <nav aria-label={t('footer.exploreHeading')}>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-white">{t('footer.exploreHeading')}</h3>
            <ul className="mt-4 space-y-3 text-sm">
              <li><Link to="/features" className="transition-colors hover:text-white">{t('footer.featuresLink')}</Link></li>
              <li><Link to="/how-it-works" className="transition-colors hover:text-white">{t('home.howItWorks')}</Link></li>
              <li><Link to="/about" className="transition-colors hover:text-white">{t('nav.aboutUs')}</Link></li>
              <li><Link to="/quiz" className="transition-colors hover:text-white">{t('footer.takeQuizLink')}</Link></li>
              <li><Link to="/chat" className="transition-colors hover:text-white">{t('nav.aiAssistant')}</Link></li>
              <li><Link to="/verify-certificate" className="transition-colors hover:text-white">{t('footer.verifyCertificateLink')}</Link></li>
            </ul>
          </nav>

          <nav aria-label={t('footer.accountHeading')}>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-white">{t('footer.accountHeading')}</h3>
            <ul className="mt-4 space-y-3 text-sm">
              <li><Link to="/login" className="transition-colors hover:text-white">{t('common.login')}</Link></li>
              <li><Link to="/register" className="transition-colors hover:text-white">{t('auth.createAccount')}</Link></li>
              <li><Link to="/forgot-password" className="transition-colors hover:text-white">{t('footer.forgotPasswordLink')}</Link></li>
              <li><Link to="/dashboard" className="transition-colors hover:text-white">{t('footer.myDashboardLink')}</Link></li>
              <li><Link to="/certificates" className="transition-colors hover:text-white">{t('nav.myCertificates')}</Link></li>
              <li><Link to="/contact" className="transition-colors hover:text-white">{t('nav.contact')}</Link></li>
            </ul>
          </nav>
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-6 text-center text-sm text-slate-400 lg:flex-row lg:text-left">
          <p>{t('footer.copyright', { year: formatNumber(new Date().getFullYear()) })}</p>
          <nav className="flex items-center gap-5" aria-label={t('footer.legalAriaLabel')}>
            <Link to="/privacy-policy" className="transition-colors hover:text-white">{t('footer.privacyPolicyLink')}</Link>
            <Link to="/terms-and-conditions" className="transition-colors hover:text-white">{t('footer.termsLink')}</Link>
          </nav>
          <p className="flex items-center gap-1.5">
            <ShieldCheck size={15} className="text-emerald-400" />
            {t('footer.trustLine')}
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
