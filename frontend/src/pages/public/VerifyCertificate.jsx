import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldCheck, ShieldX, Search, Award, Loader2 } from 'lucide-react';
import api from '../../services/api';
import SearchInput from '../../components/ui/SearchInput';
import { formatDate } from '../../utils/format';

const LEVEL_LABEL_KEYS = {
  easy: 'certificates.difficultyBeginner',
  medium: 'certificates.difficultyIntermediate',
  hard: 'certificates.difficultyAdvanced',
};

/**
 * Public certificate verification page.
 * Route: /verify-certificate/:certificateId (and /verify-certificate for
 * manual lookup). Shows only minimal data needed to validate ownership.
 */
const VerifyCertificate = () => {
  const { t } = useTranslation();
  const { certificateId: paramId } = useParams();
  const navigate = useNavigate();
  const [input, setInput] = useState(paramId || '');
  const [result, setResult] = useState(null); // { status: 'valid'|'invalid', data?, error? }
  const [loading, setLoading] = useState(false);

  const lookup = useCallback(async (id) => {
    const clean = String(id || '').trim();
    if (!clean) return;
    setLoading(true);
    setResult(null);
    try {
      const response = await api.get(`/certificates/verify/${encodeURIComponent(clean)}`);
      setResult({ status: 'valid', data: response.data.data });
    } catch (error) {
      setResult({
        status: 'invalid',
        error: error.response?.data?.error || t('certificates.notFound'),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (paramId) {
      setInput(paramId);
      lookup(paramId);
    }
  }, [paramId, lookup]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean) return;
    navigate(`/verify-certificate/${encodeURIComponent(clean)}`, { replace: true });
    lookup(clean);
  };

  return (
    <section className="bg-gray-50 py-16 lg:py-20">
      <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary-50 text-primaryDark">
            <Award size={28} />
          </span>
          <h1 className="font-display text-3xl font-bold text-navy">{t('certificates.verifyHeading')}</h1>
          <p className="mt-3 text-gray-600">
            {t('certificates.verifyDescription')}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="card mt-8 p-5 sm:p-6">
          <label htmlFor="verify-cert-id" className="label">
            {t('certificates.certificateId')}
          </label>
          <div className="flex gap-2">
            <SearchInput
              id="verify-cert-id"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('certificates.certificateIdPlaceholder')}
              className="flex-1"
            />
            <button type="submit" disabled={loading || !input.trim()} className="btn-primary shrink-0 disabled:opacity-50">
              {loading ? <Loader2 size={18} className="animate-spin" /> : <><Search size={18} className="mr-1" /> {t('certificates.verify')}</>}
            </button>
          </div>
        </form>

        {loading && (
          <div className="mt-8 flex flex-col items-center py-10">
            <Loader2 size={32} className="animate-spin text-primary" />
            <p className="mt-3 text-sm text-gray-500">{t('certificates.checkingCertificate')}</p>
          </div>
        )}

        {!loading && result?.status === 'valid' && (
          <div className="card animate-certificate-pop mt-8 border-green-200 p-6 sm:p-8" role="status">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-green-100 text-green-700">
                <ShieldCheck size={26} />
              </span>
              <div>
                <h2 className="text-xl font-bold text-gray-900">{t('certificates.validCertificate')}</h2>
                <p className="text-sm text-gray-500">{t('certificates.issuedBy', { issuer: result.data.issuer })}</p>
              </div>
            </div>
            <dl className="mt-6 space-y-2.5 text-sm">
              <div className="flex justify-between gap-3 border-b border-gray-100 pb-2">
                <dt className="text-gray-500">{t('certificates.student')}</dt>
                <dd className="font-medium text-gray-900">{result.data.studentName}</dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-gray-100 pb-2">
                <dt className="text-gray-500">{t('certificates.achievement')}</dt>
                <dd className="font-medium text-gray-900">{t('certificates.levelCertificate', { level: LEVEL_LABEL_KEYS[result.data.level] ? t(LEVEL_LABEL_KEYS[result.data.level]) : result.data.level })}</dd>
              </div>
              {result.data.subject && (
                <div className="flex justify-between gap-3 border-b border-gray-100 pb-2">
                  <dt className="text-gray-500">{t('certificates.subject')}</dt>
                  <dd className="font-medium text-gray-900">{result.data.subject}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3 border-b border-gray-100 pb-2">
                <dt className="text-gray-500">{t('certificates.finalScore')}</dt>
                <dd className="font-medium text-gray-900">{result.data.score}%</dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-gray-100 pb-2">
                <dt className="text-gray-500">{t('certificates.issued')}</dt>
                <dd className="font-medium text-gray-900">
                  {result.data.issuedAt ? formatDate(result.data.issuedAt) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-gray-500">{t('certificates.certificateId')}</dt>
                <dd className="font-mono text-sm font-semibold text-gray-900">{result.data.certificateId}</dd>
              </div>
            </dl>
          </div>
        )}

        {!loading && result?.status === 'invalid' && (
          <div className="card mt-8 border-red-200 p-6 sm:p-8" role="alert">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-600">
                <ShieldX size={26} />
              </span>
              <div>
                <h2 className="text-xl font-bold text-gray-900">{t('certificates.invalidCertificate')}</h2>
                <p className="text-sm text-gray-500">{result.error}</p>
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-gray-600">
              {t('certificates.verifyInvalidHelp')}
            </p>
          </div>
        )}
      </div>
    </section>
  );
};

export default VerifyCertificate;
