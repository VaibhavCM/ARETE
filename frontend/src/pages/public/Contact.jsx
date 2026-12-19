import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Mail, Send, CheckCircle2, AlertCircle, KeyRound, GraduationCap } from 'lucide-react';
import api from '../../services/api';

// NOTE: The default subject below is intentionally kept in English — it is the
// value actually sent to the backend in the POST /contact payload (and shown
// pre-filled in the subject field), so translating it would change payload
// semantics. Only the subject placeholder/label are translated.
const INITIAL_FORM = { name: '', email: '', subject: 'General enquiry', message: '' };

const Contact = () => {
  const { t } = useTranslation();
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState(null); // { type: 'success' | 'error', message }
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const validate = () => {
    const next = {};
    if (!form.name.trim()) next.name = t('info.contact.validation.nameRequired');
    if (!form.email.trim()) next.email = t('info.contact.validation.emailRequired');
    else if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) next.email = t('info.contact.validation.emailInvalid');
    if (!form.subject.trim()) next.subject = t('info.contact.validation.subjectRequired');
    if (!form.message.trim()) next.message = t('info.contact.validation.messageRequired');
    else if (form.message.trim().length < 10) next.message = t('info.contact.validation.messageTooShort');
    return next;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setStatus(null);
      return;
    }

    setSubmitting(true);
    setStatus(null);
    try {
      const response = await api.post('/contact', {
        name: form.name.trim(),
        email: form.email.trim(),
        subject: form.subject.trim(),
        message: form.message.trim(),
      });
      setStatus({ type: 'success', message: response.data.message || t('info.contact.successFallback') });
      setForm(INITIAL_FORM);
    } catch (error) {
      const message =
        error.response?.data?.error || t('info.contact.errorFallback');
      setStatus({ type: 'error', message });
    } finally {
      setSubmitting(false);
    }
  };

  const fieldError = (name) =>
    errors[name] ? <p className="mt-1 text-sm text-red-600">{errors[name]}</p> : null;

  return (
    <section className="bg-gray-50 py-16 lg:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-3xl font-bold text-gray-900 sm:text-4xl">{t('info.contact.title')}</h1>
          <p className="mt-4 text-lg leading-relaxed text-gray-600">{t('info.contact.subtitle')}</p>
        </div>

        <div className="mt-12 grid gap-8 lg:grid-cols-5">
          {/* Contact form */}
          <form
            onSubmit={handleSubmit}
            className="card p-6 sm:p-8 lg:col-span-3"
            noValidate
          >
            {status && (
              <div
                role="alert"
                className={`mb-6 flex items-start gap-3 rounded-lg border p-4 text-sm ${
                  status.type === 'success'
                    ? 'border-green-200 bg-green-50 text-green-800'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {status.type === 'success' ? (
                  <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
                ) : (
                  <AlertCircle size={18} className="mt-0.5 shrink-0" />
                )}
                <span>{status.message}</span>
              </div>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="contact-name" className="label">
                  {t('info.contact.nameLabel')}
                </label>
                <input
                  id="contact-name"
                  name="name"
                  type="text"
                  className="input"
                  placeholder={t('info.contact.namePlaceholder')}
                  value={form.name}
                  onChange={handleChange}
                  autoComplete="name"
                />
                {fieldError('name')}
              </div>

              <div>
                <label htmlFor="contact-email" className="label">
                  {t('info.contact.emailLabel')}
                </label>
                <input
                  id="contact-email"
                  name="email"
                  type="email"
                  className="input"
                  placeholder={t('info.contact.emailPlaceholder')}
                  value={form.email}
                  onChange={handleChange}
                  autoComplete="email"
                />
                {fieldError('email')}
              </div>
            </div>

            <div className="mt-5">
              <label htmlFor="contact-subject" className="label">
                {t('info.contact.subjectLabel')}
              </label>
              <input
                id="contact-subject"
                name="subject"
                type="text"
                className="input"
                placeholder={t('info.contact.subjectPlaceholder')}
                value={form.subject}
                onChange={handleChange}
              />
              {fieldError('subject')}
            </div>

            <div className="mt-5">
              <label htmlFor="contact-message" className="label">
                {t('info.contact.messageLabel')}
              </label>
              <textarea
                id="contact-message"
                name="message"
                rows={6}
                className="input resize-y"
                placeholder={t('info.contact.messagePlaceholder')}
                value={form.message}
                onChange={handleChange}
              />
              {fieldError('message')}
            </div>

            <button type="submit" className="btn-primary mt-6 w-full sm:w-auto" disabled={submitting}>
              <Send size={18} className="mr-2" />
              {submitting ? t('info.contact.sending') : t('info.contact.sendMessage')}
            </button>
          </form>

          {/* Helpful alternatives (no fabricated contact details) */}
          <aside className="space-y-6 lg:col-span-2">
            <div className="card p-6">
              <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-primary-50 text-primaryDark">
                <Mail size={20} />
              </span>
              <h2 className="text-base font-semibold text-gray-900">{t('info.contact.replyByEmailTitle')}</h2>
              <p className="mt-2 text-sm leading-relaxed text-gray-600">
                {t('info.contact.replyByEmailDescription')}
              </p>
            </div>

            <div className="card p-6">
              <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-blue-100 text-blue-600">
                <KeyRound size={20} />
              </span>
              <h2 className="text-base font-semibold text-gray-900">{t('info.contact.lockedOutTitle')}</h2>
              <p className="mt-2 text-sm leading-relaxed text-gray-600">{t('info.contact.lockedOutDescription')}</p>
              <Link to="/forgot-password" className="mt-3 inline-block text-sm font-medium text-primaryDark hover:underline">
                {t('info.contact.resetPasswordLink')}
              </Link>
            </div>

            <div className="card p-6">
              <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-green-100 text-green-600">
                <GraduationCap size={20} />
              </span>
              <h2 className="text-base font-semibold text-gray-900">{t('info.contact.newToAreteTitle')}</h2>
              <p className="mt-2 text-sm leading-relaxed text-gray-600">{t('info.contact.newToAreteDescription')}</p>
              <Link to="/register" className="mt-3 inline-block text-sm font-medium text-primaryDark hover:underline">
                {t('info.contact.createAccountLink')}
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
};

export default Contact;
