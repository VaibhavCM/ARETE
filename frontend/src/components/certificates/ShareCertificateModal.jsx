import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Mail, Loader2, CheckCircle2, AlertCircle, Send } from 'lucide-react';
import api from '../../services/api';

const DIFFICULTY_LABEL_KEYS = {
  easy: 'certificates.difficultyBeginner',
  medium: 'certificates.difficultyIntermediate',
  hard: 'certificates.difficultyAdvanced',
};
const MAX_RECIPIENTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * "Share Certificate via Email": sends the already-generated certificate
 * PDF to 1-5 additional email addresses chosen by the learner. This is
 * separate from automatic delivery to the learner's registered email —
 * sharing never changes the automatic email status. The backend
 * re-validates ownership, addresses and limits.
 */
const ShareCertificateModal = ({ certificate, onClose, onShared }) => {
  const { t } = useTranslation();
  const [recipientsText, setRecipientsText] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type, message }

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !sending) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, sending]);

  if (!certificate) return null;

  const topicLabel =
    (certificate.topicName || '').trim() || certificate.subjectId?.name || t('certificates.topicAchievement');
  const difficultyLabel =
    (DIFFICULTY_LABEL_KEYS[certificate.difficulty || certificate.level]
      ? t(DIFFICULTY_LABEL_KEYS[certificate.difficulty || certificate.level])
      : null) ||
    certificate.difficulty ||
    certificate.level ||
    '';

  const parseRecipients = (text) => {
    const seen = new Set();
    const list = [];
    for (const raw of String(text || '').split(/[\s,;]+/)) {
      const email = raw.trim().toLowerCase();
      if (!email || seen.has(email)) continue;
      seen.add(email);
      list.push(email);
    }
    return list;
  };

  const handleSend = async () => {
    const recipients = parseRecipients(recipientsText);
    if (recipients.length === 0) {
      setFeedback({ type: 'error', message: t('certificates.shareNoRecipients') });
      return;
    }
    if (recipients.length > MAX_RECIPIENTS) {
      setFeedback({ type: 'error', message: t('certificates.shareTooMany', { max: MAX_RECIPIENTS }) });
      return;
    }
    const invalid = recipients.filter((email) => !EMAIL_RE.test(email));
    if (invalid.length > 0) {
      setFeedback({ type: 'error', message: t('certificates.shareInvalidEmails', { emails: invalid.join(', ') }) });
      return;
    }

    setSending(true);
    setFeedback(null);
    try {
      const response = await api.post(`/certificates/${certificate.certificateId}/share-email`, { recipients });
      const data = response.data?.data || {};
      const sentCount = (data.sent || []).length;
      const failedCount = (data.failed || []).length;
      setFeedback({
        type: failedCount > 0 ? 'error' : 'success',
        message:
          response.data?.message ||
          (failedCount > 0
            ? t('certificates.sharePartial', { sent: sentCount, failed: failedCount })
            : t('certificates.shareSuccess')),
      });
      if (onShared) onShared(data);
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error.response?.data?.error || t('certificates.shareFailed'),
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t('certificates.shareDialogLabel')}
      onClick={() => !sending && onClose()}
    >
      <div
        className="card w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 p-4 sm:p-5">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900 sm:text-lg">
              <Mail size={20} className="shrink-0 text-primaryDark" />
              {t('certificates.shareViaEmail')}
            </h3>
            <p className="mt-1 text-xs text-gray-500 sm:text-sm">
              <strong className="text-gray-700">{topicLabel}</strong>
              {difficultyLabel ? ` · ${difficultyLabel} ${t('certificates.levelLowercase')}` : ''} · {t('certificates.score')} {certificate.score}%
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {t('certificates.certificateId')}: {certificate.certificateId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            aria-label={t('certificates.closeShareDialog')}
            className="rounded-full p-1.5 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-3 p-4 sm:p-5">
          <div>
            <label htmlFor="share-recipient-emails" className="label">
              {t('certificates.recipientEmails')}
            </label>
            <textarea
              id="share-recipient-emails"
              rows={3}
              className="input resize-y"
              placeholder={t('certificates.recipientPlaceholder')}
              value={recipientsText}
              onChange={(e) => { setRecipientsText(e.target.value); setFeedback(null); }}
              disabled={sending}
            />
            <p className="mt-1 text-xs text-gray-500">
              {t('certificates.shareHint', { max: MAX_RECIPIENTS })}
            </p>
          </div>

          {feedback && (
            <div
              role="alert"
              className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
                feedback.type === 'success'
                  ? 'border-green-200 bg-green-50 text-green-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
              ) : (
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={handleSend}
              disabled={sending || !recipientsText.trim()}
              className="btn-primary flex-1 px-4 py-2.5 text-sm disabled:opacity-60"
            >
              {sending ? (
                <><Loader2 size={16} className="mr-1.5 animate-spin" /> {t('certificates.sending')}</>
              ) : (
                <><Send size={16} className="mr-1.5" /> {t('certificates.sendCertificate')}</>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className="btn-secondary px-4 py-2.5 text-sm disabled:opacity-60"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ShareCertificateModal;
