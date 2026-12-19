import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, ArrowRight, MailCheck, GraduationCap, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../../store/authStore';
import AuthShell from '../../components/auth/AuthShell';

const Login = () => {
  const { t } = useTranslation();
  const [formData, setFormData] = useState({ email: '', password: '', rememberMe: false });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();
  const { setUser } = useAuthStore();

  const validate = () => {
    const newErrors = {};
    if (!formData.email) newErrors.email = t('auth.emailRequired');
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) newErrors.email = t('auth.emailInvalid');
    if (!formData.password) newErrors.password = t('auth.passwordRequired');
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email, password: formData.password }),
      });

      const data = await response.json();

      if (response.ok) {
        setUser(data, data.token);
        navigate(data.role === 'admin' ? '/admin' : '/dashboard');
      } else {
        setErrors({ server: data.error || t('auth.loginFailedShort') });
      }
    } catch (error) {
      setErrors({ server: t('auth.serverUnreachable') });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <div className="w-full rounded-3xl border border-slate-100 bg-white p-8 shadow-lift md:p-10">
        <div className="text-center mb-8">
          <div className="w-12 h-12 bg-primary rounded-xl flex items-center justify-center text-white mx-auto mb-4">
            <GraduationCap size={24} />
          </div>
          <h2 className="text-2xl font-bold text-gray-900">{t('auth.welcomeBack')}</h2>
          <p className="text-gray-600 mt-2">{t('auth.loginAccountSubtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">{t('auth.email')}</label>
            <div className="relative">
              <Mail size={18} className="absolute start-3.5 top-3 text-slate-500 dark:text-slate-400" />
              <input
                type="email"
                className={`w-full ps-10 pe-4 py-3 rounded-lg border ${errors.email ? 'border-red-500' : 'border-gray-200'} focus:ring-2 focus:ring-primary focus:border-primary outline-none transition-all ${errors.email ? 'ring-red-500' : ''}`}
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder={t('auth.emailPlaceholder')}
                autoComplete="email"
              />
            </div>
            {errors.email && <p className="text-xs text-red-600 mt-1">{errors.email}</p>}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-medium text-gray-700">{t('auth.password')}</label>
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                className="rounded-md p-0.5 text-gray-500 transition-colors hover:text-primaryDark"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <input
              type={showPassword ? 'text' : 'password'}
              className="w-full px-4 py-3 rounded-lg border border-gray-200 focus:ring-2 focus:ring-primary focus:border-primary outline-none transition-all"
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              placeholder="••••••••"
              autoComplete="current-password"
            />
            {errors.password && <p className="text-xs text-red-600 mt-1">{errors.password}</p>}
          </div>

          {errors.server && (
            <div className="p-3 bg-red-50 border border-red-100 rounded-lg text-sm text-red-700">
              {errors.server}
            </div>
          )}

          <div className="flex items-center gap-3">
            <input
              id="remember-me"
              type="checkbox"
              className="w-4 h-4 rounded border-gray-200 text-primary focus:ring-primary"
              checked={formData.rememberMe}
              onChange={(e) => setFormData({ ...formData, rememberMe: e.target.checked })}
            />
            <label htmlFor="remember-me" className="text-sm text-gray-600">
              {t('auth.rememberMe')}
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full py-3"
          >
            {loading ? (
              <><Loader2 size={18} className="me-2 animate-spin" /> {t('auth.signingIn')}</>
            ) : (
              <>{t('auth.signIn')} <ArrowRight size={17} className="ms-1.5 rtl:-scale-x-100" /></>
            )}
          </button>
        </form>

        <div className="mt-8 text-center">
          <p className="text-sm text-gray-600">
            {t('auth.noAccount')}{' '}
            <Link to="/register" className="font-medium text-primaryDark hover:underline">
              {t('auth.createAccountLink')}
            </Link>
          </p>
        </div>

        <div className="mt-6 text-center">
          <p className="text-sm text-gray-600">
            <Link to="/forgot-password" className="font-medium text-primaryDark hover:underline">
              {t('auth.forgotYourPassword')}
            </Link>
          </p>
        </div>
      </div>
    </AuthShell>
  );
};

export default Login;
