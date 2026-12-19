import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation, Trans } from 'react-i18next';
import { formatDate } from '../../utils/format';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Award,
  Download,
  Mail,
  Eye,
  CheckCircle2,
  AlertCircle,
  Loader2,
  GraduationCap,
  RefreshCw,
} from 'lucide-react';
import api from '../../services/api';
import useAuthStore from '../../store/authStore';
import { downloadCertificateFile, certificateDownloadFileName } from '../../utils/downloadCertificate';
import CertificatePreviewModal from '../../components/certificates/CertificatePreviewModal';
import ShareCertificateModal from '../../components/certificates/ShareCertificateModal';

const capitalize = (value = '') =>
  value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value;

const DIFFICULTY_LABEL_KEYS = {
  easy: 'certificates.difficultyBeginner',
  medium: 'certificates.difficultyIntermediate',
  hard: 'certificates.difficultyAdvanced',
};
const difficultyLabel = (certificate, t) =>
  (DIFFICULTY_LABEL_KEYS[certificate.difficulty || certificate.level]
    ? t(DIFFICULTY_LABEL_KEYS[certificate.difficulty || certificate.level])
    : null) ||
  capitalize(certificate.difficulty || certificate.level || '');

const EMAIL_STATUS_META = {
  sent: { labelKey: 'certificates.emailSent', badge: 'badge-success' },
  failed: { labelKey: 'certificates.emailFailedRetry', badge: 'badge-danger' },
  pending: { labelKey: 'certificates.emailSending', badge: 'badge-warning' },
  not_sent: { labelKey: 'certificates.emailNotSent', badge: 'badge-warning' },
};

const CertificateCard = ({ certificate, onEmailStatus, onView, onShare }) => {
  const { t } = useTranslation();
  const { user } = useAuthStore();
  const registeredEmail = user?.email || certificate.learnerEmailSnapshot || '';
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type, message }

  const difficulty = certificate.difficulty || certificate.level || '';
  const topicLabel =
    (certificate.topicName || '').trim() ||
    certificate.subjectId?.name ||
    t('certificates.topicAchievement');
  const emailStatus = certificate.emailStatus || 'not_sent';
  const emailMeta = EMAIL_STATUS_META[emailStatus] || EMAIL_STATUS_META.not_sent;

  const handleDownload = async () => {
    setDownloading(true);
    setFeedback(null);
    try {
      await downloadCertificateFile(
        certificate.certificateId,
        certificate.certificateId,
        certificateDownloadFileName(certificate)
      );
      setFeedback({ type: 'success', message: t('certificates.pdfDownloaded') });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error.response?.data?.error || t('certificates.downloadFailed'),
      });
    } finally {
      setDownloading(false);
    }
  };

  // View opens the in-app preview modal with the actual saved PDF.
  const handleView = () => {
    if (onView) onView(certificate);
  };

  // Manual retry/resend to the learner's REGISTERED email only (the
  // automatic-delivery retry path). Sending to other addresses is the
  // separate Share flow, which never alters this email status.
  const handleSend = async () => {
    setSending(true);
    setFeedback(null);
    try {
      const response = await api.post(`/certificates/${certificate.certificateId}/send-email`, {
        confirm: true,
      });
      setFeedback({ type: 'success', message: response.data.message || t('certificates.certificateSent') });
      setConfirming(false);
      if (onEmailStatus) onEmailStatus(certificate.certificateId, 'sent');
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error.response?.data?.error || t('certificates.emailSendFailed'),
      });
      if (onEmailStatus) onEmailStatus(certificate.certificateId, 'failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="card card-hover animate-certificate-pop flex h-full flex-col border-amber-200/70 p-6">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-white shadow-[0_10px_24px_-8px_rgba(217,119,6,0.6)]">
          <Award size={24} />
        </span>
        <div className="min-w-0">
          <h3 className="truncate text-lg font-bold text-gray-900" title={topicLabel}>
            {topicLabel}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge badge-success">{t('certificates.difficultyLevel', { difficulty: difficultyLabel(certificate, t) })}</span>
            <span className={`badge ${emailMeta.badge}`}>{t(emailMeta.labelKey)}</span>
          </div>
        </div>
      </div>

      <dl className="mt-4 space-y-1.5 text-sm text-gray-600">
        <div className="flex justify-between gap-3">
          <dt>{t('certificates.finalScore')}</dt>
          <dd className="font-semibold text-gray-900">{certificate.score}%</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>{t('certificates.issued')}</dt>
          <dd className="font-medium text-gray-900">
            {certificate.issuedAt ? formatDate(certificate.issuedAt) : '—'}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>{t('certificates.certificateId')}</dt>
          <dd className="font-mono text-xs font-semibold text-gray-900">{certificate.certificateId}</dd>
        </div>
        {certificate.subjectId?.name && (
          <div className="flex justify-between gap-3">
            <dt>{t('certificates.subject')}</dt>
            <dd className="font-medium text-gray-900">{certificate.subjectId.name}</dd>
          </div>
        )}
        {certificate.verificationCode && (
          <div className="flex justify-between gap-3">
            <dt>{t('certificates.verificationCode')}</dt>
            <dd className="font-mono text-xs font-semibold text-gray-900">{certificate.verificationCode}</dd>
          </div>
        )}
        {certificate.certificateId && (
          <div className="flex justify-between gap-3">
            <dt>{t('certificates.verificationCode')}</dt>
            <dd>
              <Link
                to={`/verify-certificate/${encodeURIComponent(certificate.certificateId)}`}
                className="text-xs font-semibold text-primaryDark hover:underline"
              >
                {t('certificates.verificationLink')}
              </Link>
            </dd>
          </div>
        )}
        {certificate.emailSentAt && (
          <div className="flex justify-between gap-3">
            <dt>{t('certificates.emailSent')}</dt>
            <dd className="font-medium text-gray-900">
              {formatDate(certificate.emailSentAt)}
            </dd>
          </div>
        )}
        {certificate.sharedRecipients?.length > 0 && (
          <div className="flex justify-between gap-3">
            <dt>{t('certificates.sharedViaEmail')}</dt>
            <dd className="font-medium text-gray-900">
              {t('certificates.recipientsCount', { count: certificate.sharedRecipients.length })}
            </dd>
          </div>
        )}
      </dl>

      {feedback && (
        <div
          role="alert"
          className={`mt-4 flex items-start gap-2 rounded-lg border p-3 text-sm ${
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

      <div className="mt-auto pt-5">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleDownload}
            disabled={downloading}
            className="btn-primary flex-1 py-2.5 text-sm disabled:opacity-60"
          >
            {downloading ? (
              <><Loader2 size={16} className="mr-2 animate-spin" /> {t('certificates.preparingPdf')}</>
            ) : (
              <><Download size={16} className="mr-2" /> {t('certificates.downloadCertificate')}</>
            )}
          </button>
          <button
            onClick={handleView}
            className="btn-secondary flex-1 py-2.5 text-sm"
          >
            <Eye size={16} className="mr-2" /> {t('certificates.viewCertificate')}
          </button>
        </div>

        <button
          onClick={() => onShare && onShare(certificate)}
          className="btn-secondary mt-3 w-full py-2.5 text-sm"
        >
          <Mail size={16} className="mr-2" /> {t('certificates.shareViaEmail')}
        </button>

        {/* Retry applies only to automatic delivery to the registered
            email, and only while that delivery has not succeeded. */}
        {emailStatus === 'failed' || emailStatus === 'not_sent' ? (
          !confirming ? (
            <button
              onClick={() => { setConfirming(true); setFeedback(null); }}
              className="btn-secondary mt-3 w-full py-2.5 text-sm"
            >
              <Mail size={16} className="mr-2" />
              {emailStatus === 'failed' ? t('certificates.retryEmail') : t('certificates.sendToMyEmail')}
            </button>
          ) : (
            <div className="mt-3 space-y-2">
              <p className="text-xs text-gray-500">
                <Trans
                  i18nKey="certificates.confirmSendToRegistered"
                  values={{ email: registeredEmail || '—' }}
                  components={{ strong: <strong /> }}
                />
              </p>
              <div className="flex gap-2">
                <button
                  onClick={handleSend}
                  disabled={sending}
                  className="btn-primary flex-1 py-2 text-sm disabled:opacity-60"
                >
                  {sending ? t('certificates.sending') : t('certificates.confirmAndSend')}
                </button>
                <button
                  onClick={() => setConfirming(false)}
                  disabled={sending}
                  className="btn-secondary flex-1 py-2 text-sm"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
};

const Certificates = () => {
  const { t } = useTranslation();
  const [certificates, setCertificates] = useState([]);
  const [eligibilityPercent, setEligibilityPercent] = useState(80);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [previewCertificate, setPreviewCertificate] = useState(null);
  const [shareCertificate, setShareCertificate] = useState(null);
  const reduceMotion = useReducedMotion();

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/certificates');
      const data = response.data.data || {};
      setCertificates(data.certificates || []);
      if (typeof data.eligibilityPercent === 'number') setEligibilityPercent(data.eligibilityPercent);
    } catch (err) {
      setError(err.response?.data?.error || t('certificates.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const [downloadingId, setDownloadingId] = useState(null);

  const handleTableDownload = async (certificate) => {
    setDownloadingId(certificate.certificateId);
    setError('');
    try {
      await downloadCertificateFile(
        certificate.certificateId,
        certificate.certificateId,
        certificateDownloadFileName(certificate)
      );
    } catch (err) {
      setError(err.response?.data?.error || t('certificates.downloadFailed'));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleShared = useCallback((certificateId, sharedRecipients) => {
    if (!Array.isArray(sharedRecipients)) return;
    setCertificates((prev) =>
      prev.map((c) => (c.certificateId === certificateId ? { ...c, sharedRecipients } : c))
    );
  }, []);

  const handleEmailStatus = useCallback((certificateId, status) => {
    setCertificates((prev) =>
      prev.map((c) =>
        c.certificateId === certificateId
          ? { ...c, emailStatus: status, emailSentAt: status === 'sent' ? new Date().toISOString() : c.emailSentAt }
          : c
      )
    );
  }, []);

  const earned = certificates.length;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
        <p className="mt-3 text-sm text-gray-500">{t('certificates.loadingAchievements')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 font-display text-2xl font-bold text-navy">
          <Award size={26} className="text-amber-600" /> {t('certificates.title')}
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          <Trans
            i18nKey="certificates.earnDescription"
            values={{ percent: eligibilityPercent }}
            components={{ strong: <strong /> }}
          />
        </p>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={18} className="shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={load} className="btn-secondary px-3 py-1.5 text-xs">
            <RefreshCw size={13} className="mr-1.5" /> {t('certificates.retry')}
          </button>
        </div>
      )}

      <section className="card flex flex-col items-center gap-4 p-6 text-center sm:flex-row sm:text-left" aria-label={t('certificates.certificateSummaryLabel')}>
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-3xl bg-gradient-to-br from-amber-400 to-amber-600 text-white shadow-[0_14px_30px_-10px_rgba(217,119,6,0.65)]">
          <Award size={32} />
        </span>
        <div className="flex-1">
          <h3 className="font-display text-lg font-bold text-navy">
            {earned === 0
              ? t('certificates.noCertificatesYet')
              : t('certificates.earnedCount', { count: earned })}
          </h3>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-gray-600">
            {earned === 0
              ? t('certificates.summaryEmpty', { percent: eligibilityPercent })
              : t('certificates.summaryEarned', { percent: eligibilityPercent })}
          </p>
        </div>
        <Link to="/quiz" className="btn-primary shrink-0 px-4 py-2 text-sm">
          <GraduationCap size={16} className="mr-2" /> {t('certificates.takeAQuiz')}
        </Link>
      </section>

      {earned === 0 && !error ? (
        <div className="card flex flex-col items-center gap-3 p-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-slate-500 dark:text-slate-400">
            <Award size={26} />
          </span>
          <h3 className="text-base font-bold text-gray-900">{t('certificates.emptyHeading')}</h3>
          <p className="max-w-md text-sm text-gray-600">
            {t('certificates.emptyDescription', { percent: eligibilityPercent })}
          </p>
          <Link to="/quiz" className="btn-primary mt-2 px-4 py-2 text-sm">
            <GraduationCap size={16} className="mr-2" /> {t('certificates.startAQuiz')}
          </Link>
        </div>
      ) : (
        <>
          <section className="card p-5" aria-label={t('certificates.historyLabel')}>
            <h3 className="mb-4 text-lg font-bold text-gray-900">{t('certificates.history')}</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('certificates.topic')}</th>
                    <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('certificates.difficulty')}</th>
                    <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('certificates.score')}</th>
                    <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('certificates.completionDate')}</th>
                    <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('certificates.certificateColumn')}</th>
                  </tr>
                </thead>
                <tbody>
                  {certificates.map((certificate) => (
                    <tr key={certificate._id || certificate.certificateId} className="border-b border-gray-50 last:border-0">
                      <td className="py-3 pr-4 font-medium text-gray-900">
                        {(certificate.topicName || '').trim() || certificate.subjectId?.name || t('certificates.topicAchievement')}
                      </td>
                      <td className="py-3 pr-4 text-gray-700">
                        {difficultyLabel(certificate, t)}
                      </td>
                      <td className="py-3 pr-4 text-gray-700">{certificate.score}%</td>
                      <td className="py-3 pr-4 text-gray-700">
                        {certificate.issuedAt ? formatDate(certificate.issuedAt) : '—'}
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewCertificate(certificate)}
                            className="btn-secondary px-3 py-1.5 text-xs"
                          >
                            <Eye size={13} className="mr-1.5" /> {t('certificates.view')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTableDownload(certificate)}
                            disabled={downloadingId === certificate.certificateId}
                            className="btn-primary px-3 py-1.5 text-xs disabled:opacity-60"
                          >
                            {downloadingId === certificate.certificateId ? (
                              <><Loader2 size={13} className="mr-1.5 animate-spin" /> {t('certificates.preparing')}</>
                            ) : (
                              <><Download size={13} className="mr-1.5" /> {t('certificates.download')}</>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShareCertificate(certificate)}
                            className="btn-secondary px-3 py-1.5 text-xs"
                          >
                            <Mail size={13} className="mr-1.5" /> {t('certificates.shareViaEmailShort')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {certificates.map((certificate, index) => (
            <motion.div
              key={certificate._id || certificate.certificateId}
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(index, 6) * 0.08, duration: 0.35 }}
              className="h-full"
            >
              <CertificateCard
                certificate={certificate}
                onEmailStatus={handleEmailStatus}
                onView={setPreviewCertificate}
                onShare={setShareCertificate}
              />
            </motion.div>
          ))}
        </div>
        </>
      )}

      {previewCertificate && (
        <CertificatePreviewModal
          certificate={previewCertificate}
          onClose={() => setPreviewCertificate(null)}
          onShare={(cert) => setShareCertificate(cert)}
        />
      )}
      {shareCertificate && (
        <ShareCertificateModal
          certificate={shareCertificate}
          onClose={() => setShareCertificate(null)}
          onShared={(data) => handleShared(shareCertificate.certificateId, data.sharedRecipients)}
        />
      )}
    </div>
  );
};

export default Certificates;
