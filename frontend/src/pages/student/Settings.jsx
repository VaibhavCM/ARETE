import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, AlertCircle, Lock, SlidersHorizontal, Loader2, Sun, Moon, Palette, Globe } from 'lucide-react';
import useAuthStore from '../../store/authStore';
import { useTheme } from '../../context/ThemeContext';
import LanguageSelector from '../../components/ui/LanguageSelector';
import api from '../../services/api';

const Alert = ({ status }) => {
  if (!status) return null;
  const isSuccess = status.type === 'success';
  return (
    <div
      role="alert"
      className={`mb-5 flex items-start gap-3 rounded-lg border p-4 text-sm ${
        isSuccess
          ? 'border-green-200 bg-green-50 text-green-800'
          : 'border-red-200 bg-red-50 text-red-700'
      }`}
    >
      {isSuccess ? (
        <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
      ) : (
        <AlertCircle size={18} className="mt-0.5 shrink-0" />
      )}
      <span>{status.message}</span>
    </div>
  );
};

const Settings = () => {
  const { t } = useTranslation();
  const { user, updateUser, logout } = useAuthStore();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();

  const [prefs, setPrefs] = useState({
    preferredLanguage: 'en',
    preferredDifficulty: 'easy',
    studyReminderTime: '',
    notificationsEnabled: true,
  });
  const [prefsStatus, setPrefsStatus] = useState(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordStatus, setPasswordStatus] = useState(null);
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    if (user) {
      setPrefs({
        preferredLanguage: user.preferredLanguage || 'en',
        preferredDifficulty: user.learningPreferences?.preferredDifficulty || 'easy',
        studyReminderTime: user.learningPreferences?.studyReminderTime || '',
        notificationsEnabled: user.learningPreferences?.notificationsEnabled ?? true,
      });
    }
  }, [user]);

  const handlePrefsChange = (e) => {
    const { name, type, checked, value } = e.target;
    setPrefs((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const savePreferences = async (e) => {
    e.preventDefault();
    setSavingPrefs(true);
    setPrefsStatus(null);
    try {
      // Note: role is intentionally never sent from the frontend; the
      // backend decides permissions from the authenticated token.
      const response = await api.put('/auth/profile', {
        preferredLanguage: prefs.preferredLanguage,
        learningPreferences: {
          preferredDifficulty: prefs.preferredDifficulty,
          studyReminderTime: prefs.studyReminderTime || undefined,
          notificationsEnabled: prefs.notificationsEnabled,
        },
      });
      updateUser(response.data.data);
      setPrefsStatus({ type: 'success', message: t('settings.saved') });
    } catch (error) {
      setPrefsStatus({
        type: 'error',
        message: error.response?.data?.error || t('settings.saveFailed'),
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handlePasswordChange = (e) => {
    setPasswordForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setPasswordStatus(null);

    if (passwordForm.newPassword.length < 6) {
      setPasswordStatus({ type: 'error', message: t('settings.passwordTooShort') });
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordStatus({ type: 'error', message: t('settings.passwordMismatch') });
      return;
    }

    setChangingPassword(true);
    try {
      await api.put('/auth/update-password', {
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordStatus({
        type: 'success',
        message: t('settings.passwordUpdated'),
      });
      // The backend invalidates all existing tokens on password change.
      setTimeout(() => {
        logout();
        navigate('/login');
      }, 1200);
    } catch (error) {
      setPasswordStatus({
        type: 'error',
        message: error.response?.data?.error || t('settings.passwordUpdateFailed'),
      });
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-navy">{t('settings.title')}</h2>
        <p className="mt-1 text-sm text-gray-600">
          {t('settings.subtitle')}
        </p>
      </div>

      <section className="card p-6 sm:p-8" aria-labelledby="appearance-heading">
        <h3 id="appearance-heading" className="flex items-center gap-2 font-display text-lg font-semibold text-navy">
          <Palette size={20} className="text-primaryDark" /> {t('settings.appearance')}
        </h3>
        <p className="mt-2 text-sm text-gray-600 dark:text-slate-300" role="note">
          {t('settings.appearanceDescription')}
        </p>
        <div className="mt-4 flex flex-wrap gap-3" role="group" aria-label={t('settings.theme')}>
          {[{ value: 'light', label: t('settings.lightMode'), Icon: Sun }, { value: 'dark', label: t('settings.darkMode'), Icon: Moon }].map(({ value, label, Icon }) => {
            const active = theme === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                aria-pressed={active}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${active ? 'border-indigo-500 bg-indigo-600 text-white shadow-glow' : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-indigo-300'}`}
              >
                <Icon size={17} aria-hidden="true" /> {label}
              </button>
            );
          })}
        </div>
      </section>

      <section className="card p-6 sm:p-8" aria-labelledby="language-heading">
        <h3 id="language-heading" className="flex items-center gap-2 font-display text-lg font-semibold text-navy">
          <Globe size={20} className="text-primaryDark" /> {t('settings.languageSection')}
        </h3>
        <p className="mt-2 text-sm text-gray-600 dark:text-slate-300" role="note">
          {t('settings.languageDescription')}
        </p>
        <div className="mt-4">
          <LanguageSelector />
        </div>
      </section>

      <section className="card p-6 sm:p-8" aria-labelledby="prefs-heading">
        <h3 id="prefs-heading" className="flex items-center gap-2 font-display text-lg font-semibold text-navy">
          <SlidersHorizontal size={20} className="text-primaryDark" /> {t('settings.learningPreferences')}
        </h3>
        <form onSubmit={savePreferences} className="mt-6 space-y-5">
          <Alert status={prefsStatus} />

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="preferredLanguage" className="label">
                {t('settings.preferredLanguage')}
              </label>
              <select
                id="preferredLanguage"
                name="preferredLanguage"
                className="input"
                value={prefs.preferredLanguage}
                onChange={handlePrefsChange}
              >
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
              </select>
            </div>

            <div>
              <label htmlFor="preferredDifficulty" className="label">
                {t('settings.defaultDifficulty')}
              </label>
              <select
                id="preferredDifficulty"
                name="preferredDifficulty"
                className="input"
                value={prefs.preferredDifficulty}
                onChange={handlePrefsChange}
              >
                <option value="easy">{t('quiz.beginner')}</option>
                <option value="medium">{t('quiz.intermediate')}</option>
                <option value="hard">{t('quiz.advanced')}</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="studyReminderTime" className="label">
              {t('settings.studyReminder')}
            </label>
            <input
              id="studyReminderTime"
              name="studyReminderTime"
              type="time"
              className="input sm:max-w-xs"
              value={prefs.studyReminderTime}
              onChange={handlePrefsChange}
            />
          </div>

          <label className="flex cursor-pointer items-center gap-3 text-sm text-gray-700">
            <input
              type="checkbox"
              name="notificationsEnabled"
              checked={prefs.notificationsEnabled}
              onChange={handlePrefsChange}
              className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
            />
            {t('settings.enableReminders')}
          </label>

          <button type="submit" className="btn-primary" disabled={savingPrefs}>
            {savingPrefs ? (
              <><Loader2 size={17} className="mr-2 animate-spin" /> {t('settings.saving')}</>
            ) : (
              t('settings.savePreferences')
            )}
          </button>
        </form>
      </section>

      <section className="card p-6 sm:p-8" aria-labelledby="password-heading">
        <h3 id="password-heading" className="flex items-center gap-2 font-display text-lg font-semibold text-navy">
          <Lock size={20} className="text-primaryDark" /> {t('settings.changePassword')}
        </h3>
        <form onSubmit={changePassword} className="mt-6 space-y-5">
          <Alert status={passwordStatus} />

          <div>
            <label htmlFor="currentPassword" className="label">
              {t('settings.currentPassword')}
            </label>
            <input
              id="currentPassword"
              name="currentPassword"
              type="password"
              className="input"
              value={passwordForm.currentPassword}
              onChange={handlePasswordChange}
              autoComplete="current-password"
              required
            />
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="newPassword" className="label">
                {t('auth.newPassword')}
              </label>
              <input
                id="newPassword"
                name="newPassword"
                type="password"
                className="input"
                placeholder={t('settings.passwordPlaceholder')}
                value={passwordForm.newPassword}
                onChange={handlePasswordChange}
                autoComplete="new-password"
                required
              />
            </div>
            <div>
              <label htmlFor="confirmPassword" className="label">
                {t('settings.confirmNewPassword')}
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                className="input"
                value={passwordForm.confirmPassword}
                onChange={handlePasswordChange}
                autoComplete="new-password"
                required
              />
            </div>
          </div>

          <button type="submit" className="btn-primary" disabled={changingPassword}>
            {changingPassword ? (
              <><Loader2 size={17} className="mr-2 animate-spin" /> {t('settings.updating')}</>
            ) : (
              t('settings.updatePassword')
            )}
          </button>
        </form>
      </section>
    </div>
  );
};

export default Settings;
