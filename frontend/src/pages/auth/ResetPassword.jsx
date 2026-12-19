import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Lock, ArrowLeft, CheckCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import AuthShell from '../../components/auth/AuthShell';

const ResetPassword = () => {
  const { t } = useTranslation();
  const { token } = useParams();
  const [formData, setFormData] = useState({ password: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  const navigate = useNavigate();

  const validate = () => {
    const newErrors = {};
    if (!formData.password) newErrors.password = t('auth.passwordRequired');
    else if (formData.password.length < 8) newErrors.password = t('auth.passwordMin8');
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
      const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetToken: token, password: formData.password }),
      });

      const data = await response.json();

      if (response.ok) {
        setResetSuccess(true);
      } else {
        setErrors({ server: data.error || t('auth.resetFailedShort') });
      }
    } catch (err) {
      setErrors({ server: t('auth.serverUnreachable') });
    } finally {
      setLoading(false);
    }
  };

  if (resetSuccess) {
    return (
      <AuthShell>
        <div className="w-full rounded-3xl border border-slate-100 bg-white p-8 text-center shadow-lift md:p-10">
          <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-6">
            <CheckCircle size={32} />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">{t('auth.passwordResetSuccessfulTitle')}</h2>
          <p className="text-gray-600 mb-6">
            {t('auth.passwordResetSuccessBody')}
          </p>
          <button
            onClick={() => navigate('/login')}
            className="btn-primary w-full py-3"
          >
            {t('auth.signIn')}
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="w-full rounded-3xl border border-slate-100 bg-white p-8 shadow-lift md:p-10">
        <div className="flex items-center gap-2 mb-6">
          <button
            onClick={() => navigate('/login')}
            className="text-sm text-gray-500 hover:text-gray-700 transition-colors"
          >
            <ArrowLeft size={16} /> {t('auth.backToLogin')}
          </button>
        </div>
        <div className="text-center mb-8">
          <h2 className="text-2xl font-bold text-gray-900">{t('auth.resetTitle')}</h2>
          <p className="text-gray-600 mt-2">{t('auth.resetEnterNewPasswordSubtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-medium text-gray-700">{t('auth.newPassword')}</label>
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                className="text-sm text-gray-500 hover:text-primaryDark transition-colors"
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
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-medium text-gray-700">{t('auth.confirmNewPassword')}</label>
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                aria-label={showConfirmPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                className="text-sm text-gray-500 hover:text-primaryDark transition-colors"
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
              <><Loader2 size={18} className="me-2 animate-spin" /> {t('auth.resettingShort')}</>
            ) : (
              t('auth.resetPassword')
            )}
          </button>
        </form>
      </div>
    </AuthShell>
  );
};

export default ResetPassword;
