import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, User, Eye, EyeOff, CheckCircle, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../../store/authStore';
import AuthShell from '../../components/auth/AuthShell';

const Register = () => {
  const { t } = useTranslation();
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const navigate = useNavigate();
  const { setUser } = useAuthStore();

  const passwordStrength = (() => {
    const p = formData.password;
    if (!p) return 0;
    let score = 1;
    if (p.length >= 8) score += 1;
    if (/[A-Za-z]/.test(p) && /\d/.test(p)) score += 1;
    if (/[^A-Za-z0-9]/.test(p) || p.length >= 12) score += 1;
    return score;
  })();
  const strengthLabels = ['', t('auth.strengthWeak'), t('auth.strengthFair'), t('auth.strengthGood'), t('auth.strengthStrong')];
  const strengthColors = ['', 'bg-red-500', 'bg-amber-500', 'bg-blue-500', 'bg-emerald-500'];

  const validate = () => {
    const newErrors = {};
    if (!formData.name.trim()) newErrors.name = t('auth.nameRequired');
    else if (formData.name.length < 2) newErrors.name = t('auth.nameMinLength');
    if (!formData.email) newErrors.email = t('auth.emailRequired');
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) newErrors.email = t('auth.emailInvalid');
    if (!formData.password) newErrors.password = t('auth.passwordRequired');
    else if (formData.password.length < 6) newErrors.password = t('auth.passwordMin6');
    if (!formData.confirmPassword) newErrors.confirmPassword = t('auth.confirmRequired');
    else if (formData.confirmPassword !== formData.password) newErrors.confirmPassword = t('auth.passwordsDoNotMatch');
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          email: formData.email,
          password: formData.password,
        }),
      });

      const data = await response.json();

      if (response.ok) {
        setUser(data, data.token);
        navigate('/dashboard');
      } else {
        setErrors({ server: data.error || t('auth.registerFailedShort') });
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
            <User size={24} />
          </div>
          <h2 className="text-2xl font-bold text-gray-900">{t('auth.createAccount')}</h2>
          <p className="text-gray-600 mt-2">{t('auth.registerJoinSubtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">{t('auth.fullName')}</label>
            <div className="relative">
              <User size={18} className="absolute start-3.5 top-3 text-slate-500 dark:text-slate-400" />
              <input
                type="text"
                className={`w-full ps-10 pe-4 py-3 rounded-lg border ${errors.name ? 'border-red-500' : 'border-gray-200'} focus:ring-2 focus:ring-primary focus:border-primary outline-none transition-all ${errors.name ? 'ring-red-500' : ''}`}
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder={t('auth.namePlaceholder')}
              />
            </div>
            {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name}</p>}
          </div>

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
            />
            {errors.password && <p className="text-xs text-red-600 mt-1">{errors.password}</p>}
            {formData.password && (
              <div className="mt-2" aria-live="polite">
                <div className="flex gap-1.5">
                  {[1, 2, 3, 4].map((level) => (
                    <span
                      key={level}
                      className={`h-1.5 flex-1 rounded-full ${level <= passwordStrength ? strengthColors[passwordStrength] : 'bg-slate-200'}`}
                    />
                  ))}
                </div>
                <p className="mt-1 text-xs text-gray-500">
                  {t('auth.passwordStrengthPrefix')} <span className="font-semibold text-gray-700">{strengthLabels[passwordStrength]}</span>
                </p>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-medium text-gray-700">{t('auth.confirmPassword')}</label>
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                aria-label={showConfirmPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                className="rounded-md p-0.5 text-gray-500 transition-colors hover:text-primaryDark"
              >
                {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <input
              type={showConfirmPassword ? 'text' : 'password'}
              className="w-full px-4 py-3 rounded-lg border border-gray-200 focus:ring-2 focus:ring-primary focus:border-primary outline-none transition-all"
              value={formData.confirmPassword}
              onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
              placeholder="••••••••"
            />
            {errors.confirmPassword && <p className="text-xs text-red-600 mt-1">{errors.confirmPassword}</p>}
          </div>

          {errors.server && (
            <div className="p-3 bg-red-50 border border-red-100 rounded-lg text-sm text-red-700">
              {errors.server}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full py-3"
          >
            {loading ? (
              <><Loader2 size={18} className="me-2 animate-spin" /> {t('auth.creatingAccount')}</>
            ) : (
              t('auth.createAccount')
            )}
          </button>
        </form>

        <div className="mt-8 text-center">
          <p className="text-sm text-gray-600">
            {t('auth.alreadyAccount')}{' '}
            <Link to="/login" className="font-medium text-primaryDark hover:underline">
              {t('auth.signInLink')}
            </Link>
          </p>
        </div>
      </div>
    </AuthShell>
  );
};

export default Register;
