import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Download, Mail, Loader2, AlertCircle, Award, Printer } from 'lucide-react';
import api from '../../services/api';
import { downloadCertificateFile, certificateDownloadFileName } from '../../utils/downloadCertificate';

const DIFFICULTY_LABEL_KEYS = {
  easy: 'certificates.difficultyBeginner',
  medium: 'certificates.difficultyIntermediate',
  hard: 'certificates.difficultyAdvanced',
};

/**
 * In-app preview of the actual saved certificate PDF (fetched through the
 * authenticated download endpoint and rendered by the browser's PDF
 * viewer in an iframe). Responsive on desktop and mobile, with Download
 * and Share actions alongside Close.
 */
const CertificatePreviewModal = ({ certificate, onClose, onShare }) => {
  const { t } = useTranslation();
  const [pdfUrl, setPdfUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = null;
    (async () => {
      try {
        const response = await api.get(`/certificates/${certificate.certificateId}/download`, {
          responseType: 'blob',
        });
        if (cancelled) return;
        objectUrl = URL.createObjectURL(response.data);
        setPdfUrl(objectUrl);
      } catch (err) {
        if (!cancelled) {
          setError(err.response?.data?.error || err.message || t('certificates.previewLoadFailed'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [certificate.certificateId]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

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

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadCertificateFile(
        certificate.certificateId,
        certificate.certificateId,
        certificateDownloadFileName(certificate)
      );
    } catch (err) {
      setError(err.response?.data?.error || t('certificates.downloadFailed'));
    } finally {
      setDownloading(false);
    }
  };

  // Print the actual certificate PDF (same file as the preview/download)
  // in its own window so no app navigation or dashboard chrome prints.
  const handlePrint = () => {
    if (!pdfUrl) return;
    const printWindow = window.open(pdfUrl, '_blank');
    if (printWindow) {
      printWindow.addEventListener('load', () => {
        try { printWindow.print(); } catch (_) { /* user can print manually */ }
      });
      return;
    }
    // Popup blocked: fall back to a hidden iframe on this page.
    const frame = document.createElement('iframe');
    frame.style.display = 'none';
    frame.src = pdfUrl;
    frame.onload = () => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch (_) { /* download remains available */ }
      setTimeout(() => frame.remove(), 1000);
    };
    document.body.appendChild(frame);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t('certificates.previewAriaLabel')}
      onClick={onClose}
    >
      <div
        className="card flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 p-4 sm:p-5">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-bold text-gray-900 sm:text-lg">
              <Award size={20} className="shrink-0 text-amber-600" />
              <span className="truncate">{topicLabel}</span>
            </h3>
            <p className="mt-0.5 text-xs text-gray-500 sm:text-sm">
              {difficultyLabel ? `${difficultyLabel} ${t('certificates.levelLowercase')} · ` : ''}{t('certificates.score')} {certificate.score}% · {t('certificates.idWord')}{' '}
              <span className="font-mono">{certificate.certificateId}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('certificates.closePreview')}
            className="rounded-full p-1.5 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
          >
            <X size={20} />
          </button>
        </div>

        <div className="min-h-0 flex-1 bg-gray-100">
          {loading ? (
            <div className="flex h-64 flex-col items-center justify-center sm:h-96">
              <Loader2 size={28} className="animate-spin text-primary" />
              <p className="mt-2 text-sm text-gray-500">{t('certificates.loadingCertificate')}</p>
            </div>
          ) : error ? (
            <div className="flex h-64 flex-col items-center justify-center p-6 text-center sm:h-96">
              <AlertCircle size={28} className="text-red-500" />
              <p className="mt-2 max-w-sm text-sm text-red-600">{error}</p>
            </div>
          ) : (
            <iframe
              title={t('certificates.certificateForTopic', { topic: topicLabel })}
              src={pdfUrl}
              className="h-[52vh] w-full sm:h-[62vh]"
            />
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-gray-100 p-4 sm:p-5">
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="btn-primary flex-1 px-4 py-2.5 text-sm disabled:opacity-60 sm:flex-none"
          >
            {downloading ? (
              <><Loader2 size={16} className="mr-1.5 animate-spin" /> {t('certificates.preparingPdf')}</>
            ) : (
              <><Download size={16} className="mr-1.5" /> {t('certificates.downloadCertificate')}</>
            )}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={!pdfUrl || loading}
            className="btn-secondary flex-1 px-4 py-2.5 text-sm disabled:opacity-60 sm:flex-none"
          >
            <Printer size={16} className="mr-1.5" /> {t('certificates.printCertificate')}
          </button>
          {onShare && (
            <button
              type="button"
              onClick={() => onShare(certificate)}
              className="btn-secondary flex-1 px-4 py-2.5 text-sm sm:flex-none"
            >
              <Mail size={16} className="mr-1.5" /> {t('certificates.shareViaEmail')}
            </button>
          )}
          <button type="button" onClick={onClose} className="btn-secondary px-4 py-2.5 text-sm">
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CertificatePreviewModal;
