import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Mail,
  ArrowLeft,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  RotateCw,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import AuthShell from '../../components/auth/AuthShell';
import { formatNumber } from '../../utils/format';

const OTP_LENGTH = 6;
const OTP_TTL_SECONDS = 10 * 60; // matches backend OTP expiry
const RESEND_COOLDOWN_SECONDS = 60; // matches backend resend restriction

const formatCountdown = (seconds) => {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

const serverError = (error, fallback) =>
  error.response?.data?.error || error.response?.data?.message || fallback;

const Alert = ({ message, type = 'error' }) => {
  if (!message) return null;
  return (
    <div
      role="alert"
      className={`flex items-start gap-2.5 rounded-lg border p-3 text-sm ${
        type === 'success'
          ? 'border-green-200 bg-green-50 text-green-800'
          : 'border-red-200 bg-red-50 text-red-700'
      }`}
    >
      {type === 'success' ? (
        <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
      ) : (
        <AlertCircle size={18} className="mt-0.5 shrink-0" />
      )}
      <span>{message}</span>
    </div>
  );
};

/**
 * Secure password recovery flow:
 *  1) email  -> generic confirmation (no account enumeration)
 *  2) OTP    -> 6-digit code, countdown, resend cooldown, server-side attempt limits
 *  3) reset  -> new password via the single-use reset token issued on OTP success
 *  4) done   -> redirect to login
 */
const ForgotPassword = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [step, setStep] = useState('email'); // email | otp | reset | done
  const [email, setEmail] = useState('');
  const [otpDigits, setOtpDigits] = useState(Array(OTP_LENGTH).fill(''));
  const [resetAuthToken, setResetAuthToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [expiresIn, setExpiresIn] = useState(0);
  const [resendIn, setResendIn] = useState(0);
  const otpRefs = useRef([]);

  // Countdown timers for OTP expiry and resend cooldown.
  useEffect(() => {
    if (step !== 'otp') return undefined;
    const interval = setInterval(() => {
      setExpiresIn((s) => Math.max(0, s - 1));
      setResendIn((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [step]);

  const startTimers = () => {
    setExpiresIn(OTP_TTL_SECONDS);
    setResendIn(RESEND_COOLDOWN_SECONDS);
  };

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError(t('auth.enterEmailAddress'));
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      setError(t('auth.enterValidEmailAddress'));
      return;
    }

    setLoading(true);
    try {
      const response = await api.post('/auth/forgot-password', { email: cleanEmail });
      setEmail(cleanEmail);
      setNotice(response.data.message || t('auth.otpSentGenericNotice'));
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setStep('otp');
      startTimers();
      setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } catch (err) {
      setError(serverError(err, t('auth.requestFailedGeneric')));
      const status = err.response?.status;
      // Always show the OTP screen unless the email itself was rejected
      // (400): the user may already hold a valid code from an earlier
      // email, and the resend button stays available either way.
      if (status !== 400) {
        setStep('otp');
        startTimers();
        setTimeout(() => otpRefs.current[0]?.focus(), 50);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendIn > 0 || loading) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const response = await api.post('/auth/forgot-password', { email });
      setNotice(response.data.message || t('auth.resendSentNotice'));
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      startTimers();
      setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } catch (err) {
      setError(serverError(err, t('auth.resendFailedGeneric')));
      if (err.response?.status === 429) setResendIn(RESEND_COOLDOWN_SECONDS);
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (index, value) => {
    const digitsOnly = value.replace(/\D/g, '');
    if (!digitsOnly) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }
    const next = [...otpDigits];
    // Support typing/pasting multiple digits into a focused box.
    let cursor = index;
    for (const ch of digitsOnly.slice(0, OTP_LENGTH - index)) {
      next[cursor] = ch;
      cursor += 1;
    }
    setOtpDigits(next);
    const focusIndex = Math.min(cursor, OTP_LENGTH - 1);
    otpRefs.current[focusIndex]?.focus();
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const otpValue = otpDigits.join('');

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (otpValue.length !== OTP_LENGTH) {
      setError(t('auth.enterOtpDigitCode', { count: formatNumber(OTP_LENGTH) }));
      return;
    }
    if (expiresIn === 0) {
      setError(t('auth.codeExpiredRequestNew'));
      return;
    }

    setLoading(true);
    try {
      const response = await api.post('/auth/verify-otp', { email, otp: otpValue });
      setResetAuthToken(response.data.resetAuthToken);
      setStep('reset');
    } catch (err) {
      setError(serverError(err, t('auth.invalidVerificationCodeGeneric')));
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } finally {
      setLoading(false);
    }
  };

  const passwordChecks = {
    length: newPassword.length >= 8,
    letterAndNumber: /[A-Za-z]/.test(newPassword) && /\d/.test(newPassword),
    matches: confirmPassword.length > 0 && newPassword === confirmPassword,
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    if (newPassword.length < 8) {
      setError(t('auth.passwordMin8Long'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t('auth.passwordsDoNotMatchLong'));
      return;
    }

    setLoading(true);
    try {
      await api.post('/auth/reset-password', { resetAuthToken, password: newPassword });
      setResetAuthToken('');
      setNewPassword('');
      setConfirmPassword('');
      setStep('done');
    } catch (err) {
      setError(serverError(err, t('auth.resetPasswordFailedGeneric')));
      if (err.response?.status === 400) {
        // Token expired/invalid: restart the flow from the OTP step.
        setStep('otp');
        setOtpDigits(Array(OTP_LENGTH).fill(''));
      }
    } finally {
      setLoading(false);
    }
  };

  const stepHeading = {
    email: {
      icon: <KeyRound size={24} />,
      title: t('auth.forgotTitle'),
      text: t('auth.forgotRegisteredSubtitle'),
    },
    otp: {
      icon: <Mail size={24} />,
      title: t('auth.otpVerifyEmailTitle'),
      text: email ? t('auth.otpSentToEmail', { email }) : t('auth.otpSubtitle'),
    },
    reset: {
      icon: <ShieldCheck size={24} />,
      title: t('auth.resetSetNewPasswordTitle'),
      text: t('auth.resetChooseStrongText'),
    },
    done: {
      icon: <CheckCircle2 size={24} />,
      title: t('auth.passwordResetSuccessfulTitle'),
      text: t('auth.passwordChangedSessionsText'),
    },
  }[step];
  const headingStyles = {
    email: 'bg-blue-100 text-blue-600',
    otp: 'bg-indigo-100 text-indigo-600',
    reset: 'bg-green-100 text-green-600',
    done: 'bg-green-100 text-green-600',
  };

  return (
    <AuthShell>
      <div className="w-full rounded-3xl border border-slate-100 bg-white p-8 shadow-lift md:p-10">
        <button
          onClick={() => (step === 'email' ? navigate('/login') : setStep('email'))}
          className="mb-6 flex items-center gap-2 text-sm text-gray-500 transition-colors hover:text-gray-700"
        >
          <ArrowLeft size={16} /> {step === 'email' ? t('auth.backToLogin') : t('auth.startOver')}
        </button>

        <div className="mb-8 text-center">
          <div
            className={`mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl ${headingStyles[step]}`}
          >
            {stepHeading.icon}
          </div>
          <h1 className="text-2xl font-bold text-gray-900">{stepHeading.title}</h1>
          <p className="mt-2 text-gray-600">{stepHeading.text}</p>
        </div>

        {notice && step === 'otp' && <div className="mb-5"><Alert message={notice} type="success" /></div>}
        <div className="mb-5"><Alert message={error} /></div>

        {step === 'email' && (
          <form onSubmit={handleRequestOtp} className="space-y-5" noValidate>
            <div>
              <label htmlFor="forgot-email" className="label">{t('auth.email')}</label>
              <div className="relative">
                <Mail size={18} className="absolute start-3.5 top-3.5 text-slate-500 dark:text-slate-400" />
                <input
                  id="forgot-email"
                  type="email"
                  className="input input-with-icon"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('auth.emailPlaceholder')}
                  autoComplete="email"
                  autoFocus
                />
              </div>
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full py-3">
              {loading ? t('auth.sendingCode') : t('auth.sendCode')}
            </button>
            <p className="text-center text-sm text-gray-500">
              {t('auth.rememberedPasswordPrompt')}{' '}
              <Link to="/login" className="font-medium text-primaryDark hover:underline">
                {t('auth.logInLink')}
              </Link>
            </p>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={handleVerifyOtp} className="space-y-6" noValidate>
            <div>
              <label className="label text-center">{t('auth.verificationCodeLabel')}</label>
              <div className="flex justify-center gap-2">
                {otpDigits.map((digit, i) => (
                  <input
                    key={i}
                    ref={(el) => { otpRefs.current[i] = el; }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    maxLength={OTP_LENGTH}
                    value={digit}
                    onChange={(e) => handleOtpChange(i, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    onFocus={(e) => e.target.select()}
                    aria-label={t('auth.otpDigitLabel', { digit: formatNumber(i + 1) })}
                    className="h-14 w-11 rounded-lg border border-gray-200 text-center text-xl font-bold text-gray-900 outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/30 sm:w-12"
                  />
                ))}
              </div>
              <p className="mt-3 text-center text-sm text-gray-500">
                {expiresIn > 0 ? (
                  <>{t('auth.codeExpiresIn')} <span className="font-semibold text-gray-700">{formatCountdown(expiresIn)}</span></>
                ) : (
                  <span className="font-medium text-red-600">{t('auth.codeExpiredResendPrompt')}</span>
                )}
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || otpValue.length !== OTP_LENGTH}
              className="btn-primary w-full py-3"
            >
              {loading ? t('auth.verifying') : t('auth.verifyCode')}
            </button>

            <div className="text-center text-sm text-gray-500">
              {t('auth.didntReceivePrompt')}{' '}
              <button
                type="button"
                onClick={handleResend}
                disabled={loading || resendIn > 0}
                className="inline-flex items-center gap-1 font-medium text-primaryDark hover:underline disabled:cursor-not-allowed disabled:text-slate-500 dark:text-slate-400"
              >
                <RotateCw size={14} />
                {resendIn > 0 ? t('auth.resendInCountdown', { seconds: formatNumber(resendIn) }) : t('auth.resendCode')}
              </button>
            </div>
          </form>
        )}

        {step === 'reset' && (
          <form onSubmit={handleResetPassword} className="space-y-5" noValidate>
            <div>
              <label htmlFor="new-password" className="label">{t('auth.newPassword')}</label>
              <input
                id="new-password"
                type="password"
                className="input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t('auth.newPasswordPlaceholder')}
                autoComplete="new-password"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="confirm-password" className="label">{t('auth.confirmNewPassword')}</label>
              <input
                id="confirm-password"
                type="password"
                className="input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t('auth.confirmNewPasswordPlaceholder')}
                autoComplete="new-password"
              />
            </div>

            <ul className="space-y-1.5 text-sm">
              {[
                { ok: passwordChecks.length, text: t('auth.newPasswordPlaceholder') },
                { ok: passwordChecks.letterAndNumber, text: t('auth.checkContainsLettersNumbers') },
                { ok: passwordChecks.matches, text: t('auth.checkPasswordsMatch') },
              ].map((check) => (
                <li key={check.text} className={`flex items-center gap-2 ${check.ok && newPassword ? 'text-green-700' : 'text-gray-500'}`}>
                  <CheckCircle2 size={15} className={check.ok && newPassword ? 'text-green-600' : 'text-gray-300'} />
                  {check.text}
                </li>
              ))}
            </ul>

            <button type="submit" disabled={loading} className="btn-primary w-full py-3">
              {loading ? t('auth.resettingPassword') : t('auth.resetPassword')}
            </button>
          </form>
        )}

        {step === 'done' && (
          <div className="space-y-4">
            <Alert type="success" message={t('auth.resetSuccessSessionsAlert')} />
            <button onClick={() => navigate('/login')} className="btn-primary w-full py-3">
              {t('auth.goToLogin')}
            </button>
          </div>
        )}
      </div>
    </AuthShell>
  );
};

export default ForgotPassword;
