import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import {
  ArrowLeft,
  CheckCircle,
  AlertCircle,
  TrendingUp,
  Lightbulb,
  FileText,
  ChevronRight,
  Play,
  ImagePlus,
  Loader2,
  Award,
  Download,
  Mail,
} from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import CircularProgress from '../../components/ui/CircularProgress';
import { downloadCertificateFile, certificateDownloadFileName } from '../../utils/downloadCertificate';
import CertificatePreviewModal from '../../components/certificates/CertificatePreviewModal';
import ShareCertificateModal from '../../components/certificates/ShareCertificateModal';
import { useTranslation } from 'react-i18next';

import PersonalizedAnalysis from '../../components/learning/PersonalizedAnalysis';
import { apiErrorMessage } from '../../services/api';

const Result = () => {
  const { t } = useTranslation();
  const DIFFICULTY_LABELS = { easy: t('quiz.beginner'), medium: t('quiz.intermediate'), hard: t('quiz.advanced') };
  const { id: attemptId } = useParams();
  const navigate = useNavigate();
  const [result, setResult] = useState(null);
  const [resultError, setResultError] = useState('');
  const [loading, setLoading] = useState(true);
  const [showReview, setShowReview] = useState(false);
  const [downloadingCert, setDownloadingCert] = useState(false);
  const [sendingCertId, setSendingCertId] = useState(null);
  const [certEmailFeedback, setCertEmailFeedback] = useState(null); // { type, message }
  const [previewCert, setPreviewCert] = useState(null);
  const [shareCert, setShareCert] = useState(null);
  // Local email-status overrides after a manual retry on this page.
  const [certStatusOverrides, setCertStatusOverrides] = useState({});
  const reduceMotion = useReducedMotion();
  const [visualAid, setVisualAid] = useState(null); // { imageUrl, topic }
  const [visualLoading, setVisualLoading] = useState(false);
  const [visualError, setVisualError] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [analysisChecked, setAnalysisChecked] = useState(false);
  const [generatingAnalysis, setGeneratingAnalysis] = useState(false);
  const [analysisActionError, setAnalysisActionError] = useState('');
  const [certRetrying, setCertRetrying] = useState(false);
  const [certActionError, setCertActionError] = useState('');

  const fetchResult = async () => {
    setResultError('');
    try {
      const response = await api.get(`/quizzes/${attemptId}/result`);
      setResult(response.data.data);
      // Personalized analysis is included in the result payload. If an
      // older attempt predates it, load/generate lazily below — the
      // result itself must never depend on this succeeding.
      const inlineAnalysis = response.data.data.analysis;
      if (inlineAnalysis) {
        setAnalysis(inlineAnalysis);
        setAnalysisChecked(true);
      } else {
        try {
          const analysisRes = await api.get(`/performance/analysis/${attemptId}`);
          setAnalysis(analysisRes.data.data || null);
        } catch (_) {
          setAnalysis(null);
        } finally {
          setAnalysisChecked(true);
        }
      }
    } catch (error) {
      console.error('Failed to load result:', error);
      const status = error.response?.status;
      if (status === 401 || status === 403) {
        setResultError(t('quiz.certificateStatusAuthFailure'));
      } else if (status === 404) {
        setResultError(t('quiz.certificateStatusInvalidAttempt'));
      } else {
        setResultError(apiErrorMessage(error, { fallback: t('quiz.certificateStatusServerFailure') }));
      }
    } finally {
      setLoading(false);
    }
  };

  const generateAnalysis = async () => {
    setGeneratingAnalysis(true);
    setAnalysisActionError('');
    try {
      const response = await api.post(`/performance/analysis/${attemptId}/generate`, {}, { timeout: 120000 });
      setAnalysis(response.data.data || null);
      setAnalysisChecked(true);
    } catch (error) {
      setAnalysisActionError(apiErrorMessage(error, { fallback: t('quiz.analysisActionFailedFallback') }));
    } finally {
      setGeneratingAnalysis(false);
    }
  };

  useEffect(() => {
    fetchResult();
  }, [attemptId]);

  // While written answers are awaiting AI evaluation (provisional), the
  // backend keeps evaluating them in the background. Poll the result a
  // bounded number of times so the finalized percentage, marks and any
  // certificate appear without a manual refresh. Stops as soon as the
  // attempt is finalized and cleans up on unmount or attempt change.
  const pendingCount = result?.attempt?.pendingCount || 0;
  const evaluationStatus = result?.attempt?.evaluationStatus;
  useEffect(() => {
    if (!result || (evaluationStatus !== 'provisional' && pendingCount === 0)) return undefined;
    let cancelled = false;
    let polls = 0;
    let timer;
    const poll = async () => {
      if (cancelled || polls >= 5) return;
      polls += 1;
      await fetchResult();
      if (!cancelled && polls < 5) {
        timer = setTimeout(poll, 8000);
      }
    };
    timer = setTimeout(poll, 8000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId, evaluationStatus, pendingCount]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-96">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mb-4"></div>
        <p className="text-gray-600">{t('quiz.loadingResults')}</p>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="flex flex-col items-center justify-center h-96">
        <p className="text-gray-600">{t('quiz.resultNotFound')}</p>
      </div>
    );
  }

  const { attempt, questions, userAnswers, aiAnalysis, certificate } = result;
  const certificates = result.certificates && result.certificates.length > 0
    ? result.certificates
    : certificate
      ? [certificate]
      : [];
  const cutoffPercent = attempt.recommendationCutoffPercent ?? 60;
  const certificateCutoff = result.certificateEligibilityPercent ?? 80;
  const isPassed = attempt.percentage >= cutoffPercent;
  const isProvisional = attempt.evaluationStatus === 'provisional' || (attempt.pendingCount || 0) > 0;
  const belowCutoff = attempt.belowCutoff ?? (!isProvisional && attempt.percentage < cutoffPercent);

  const certificateStatusKeys = {
    issued: 'quiz.certificateStatusIssued',
    already_earned: 'quiz.certificateStatusAlreadyEarned',
    not_eligible: 'quiz.certificateStatusNotEligible',
    invalid_attempt: 'quiz.certificateStatusInvalidAttempt',
    auth_failure: 'quiz.certificateStatusAuthFailure',
    server_failure: 'quiz.certificateStatusServerFailure',
    pending: 'quiz.certificateStatusPending',
  };
  const serverStatus = result.certificateStatus
    || (result.certificateIssueError ? 'server_failure' : '');
  const certificateStatusKey = certificateStatusKeys[serverStatus]
    || (certificates.length > 0
      ? certificates.some((cert) => !cert.alreadyEarned)
        ? certificateStatusKeys.issued
        : certificateStatusKeys.already_earned
      : isProvisional
        ? certificateStatusKeys.pending
        : certificateStatusKeys.not_eligible);

  const handleDownloadCertificate = async (cert) => {
    if (!cert) return;
    setDownloadingCert(true);
    setCertEmailFeedback(null);
    try {
      await downloadCertificateFile(
        cert.certificateId,
        cert.certificateId,
        certificateDownloadFileName(cert)
      );
    } catch (error) {
      console.error('Certificate download failed:', error);
      setCertEmailFeedback({ type: 'error', message: t('quiz.certificateDownloadFailed') });
    } finally {
      setDownloadingCert(false);
    }
  };

  const handleSendCertificateEmail = async (cert) => {
    if (!cert) return;
    setSendingCertId(cert.certificateId);
    setCertEmailFeedback(null);
    try {
      // No recipient override: the backend sends to the learner's
      // registered account email and only reports success after the
      // SMTP provider accepts the message.
      const response = await api.post(`/certificates/${cert.certificateId}/send-email`, { confirm: true });
      setCertStatusOverrides((prev) => ({ ...prev, [cert.certificateId]: 'sent' }));
      setCertEmailFeedback({ type: 'success', message: response.data.message || t('quiz.certificateSentToEmail') });
    } catch (error) {
      setCertStatusOverrides((prev) => ({ ...prev, [cert.certificateId]: 'failed' }));
      setCertEmailFeedback({
        type: 'error',
        message: error.response?.data?.error || t('quiz.certEmailFailedFallback'),
      });
    } finally {
      setSendingCertId(null);
    }
  };

  // Certificate issuance is server-side only. This retries the SAME saved
  // attempt; it never fabricates a score or creates a second certificate.
  const handleRetryCertificate = async () => {
    setCertRetrying(true);
    setCertActionError('');
    try {
      const response = await api.post('/certificates/issue', { attemptId });
      await fetchResult();
      setCertActionError(t(
        response.data?.alreadyExists
          ? 'quiz.certificateStatusAlreadyEarned'
          : 'quiz.certificateRetrySuccess'
      ));
    } catch (error) {
      const status = error.response?.status;
      if (status === 401 || status === 403) {
        setCertActionError(t('quiz.certificateRetryAuthFailure'));
      } else if (status === 404) {
        setCertActionError(t('quiz.certificateRetryInvalidAttempt'));
      } else if (status === 422) {
        setCertActionError(t('quiz.certificateRetryNotEligible'));
      } else {
        setCertActionError(apiErrorMessage(error, { fallback: t('quiz.certificateRetryFailed') }));
      }
    } finally {
      setCertRetrying(false);
    }
  };

  const certEmailStatus = (cert) =>
    certStatusOverrides[cert.certificateId] || cert.emailStatus || 'not_sent';

  const visualTopic =
    aiAnalysis?.weakConcepts?.[0] ||
    attempt.topicResults?.find((t) => t.accuracy < 61)?.topic ||
    questions?.[0]?.topic ||
    'the quiz topic';

  const generateVisualAid = async () => {
    setVisualLoading(true);
    setVisualError('');
    try {
      const response = await api.post('/ai/visual-aid', { topic: visualTopic }, { timeout: 90000 });
      setVisualAid({
        imageUrl: response.data.data.imageUrl,
        topic: response.data.data.topic,
        visualAidType: response.data.data.visualAidType,
        note: response.data.data.note,
      });
    } catch (error) {
      setVisualError(
        error.response?.data?.error || t('quiz.visualAidFailedFallback')
      );
    } finally {
      setVisualLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 mb-6">
        <button
          onClick={() => navigate('/dashboard')}
          className="text-sm text-gray-500 hover:text-primaryDark transition-colors flex items-center gap-2"
        >
          <ArrowLeft size={16} /> {t('profile.backToDashboard')}
        </button>
      </div>

      {resultError && (
        <div role="alert" className="card flex flex-wrap items-center gap-3 border-red-200 bg-red-50 p-5 text-sm text-red-700">
          <AlertCircle size={18} className="shrink-0" />
          <span className="flex-1">{resultError}</span>
          <button type="button" onClick={fetchResult} className="btn-secondary px-3 py-1.5 text-xs">
            {t('common.retry')}
          </button>
        </div>
      )}

      {/* Result/certificate metadata from the authenticated attempt */}
      <div className="card p-5">
        <h3 className="mb-4 text-lg font-bold text-gray-900">{t('quiz.certificateMetaTitle')}</h3>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('quiz.quizTitle')}</dt>
            <dd className="mt-0.5 font-medium text-gray-900">{result.quizTitle || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('quiz.subjectLabel')}</dt>
            <dd className="mt-0.5 font-medium text-gray-900">{result.subject || attempt.subjectName || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('certificates.topic')}</dt>
            <dd className="mt-0.5 font-medium text-gray-900">{result.topic || attempt.topicResults?.map((item) => item.topic).join(', ') || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('quiz.difficulty')}</dt>
            <dd className="mt-0.5 font-medium text-gray-900">
              {DIFFICULTY_LABELS[result.difficulty || attempt.difficulty] || result.difficulty || attempt.difficulty || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('quiz.studentName')}</dt>
            <dd className="mt-0.5 font-medium text-gray-900">{result.studentName || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('quiz.correctOutOfTotal', { correct: attempt.correctAnswers, total: attempt.totalQuestions })}</dt>
            <dd className="mt-0.5 font-medium text-gray-900">
              {attempt.score} / {attempt.totalQuestions} · {t('certificates.score')} {attempt.percentage}%
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('quiz.resultStatus')}</dt>
            <dd className={`mt-0.5 font-semibold ${attempt.passed ? 'text-green-700' : 'text-amber-700'}`}>
              {attempt.passed ? t('quiz.resultPassed') : t('quiz.resultFailed')}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('common.status')}</dt>
            <dd className="mt-0.5 font-semibold text-gray-900">{t(certificateStatusKey)}</dd>
          </div>
        </dl>
        {certActionError && (
          <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            {certActionError}
          </p>
        )}
      </div>

      {/* Score Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        <div className="card card-hover p-5 text-center">
          <div className="w-16 h-16 bg-primary-100 text-primary-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle size={32} />
          </div>
          <div className="font-display text-3xl font-bold text-navy">{attempt.score}</div>
          <div className="text-sm text-gray-500">{t('certificates.score')}</div>
        </div>
        <div className="card card-hover p-5 text-center">
          <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <TrendingUp size={32} />
          </div>
          <div className="font-display text-3xl font-bold text-navy">{attempt.percentage}%</div>
          <div className="text-sm text-gray-500">{t('quiz.percentageLabel')}</div>
        </div>
        <div className="card card-hover p-5 text-center">
          <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle size={32} />
          </div>
          <div className="font-display text-3xl font-bold text-navy">{attempt.correctAnswers}</div>
          <div className="text-sm text-gray-500">{t('quiz.correct')}</div>
        </div>
        <div className="card card-hover p-5 text-center">
          <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle size={32} />
          </div>
          <div className="font-display text-3xl font-bold text-navy">{attempt.incorrectAnswers}</div>
          <div className="text-sm text-gray-500">{t('quiz.incorrect')}</div>
        </div>
      </div>

      {/* Circular Progress */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="card p-5 flex items-center justify-center">
          <CircularProgress
            value={attempt.percentage}
            size={120}
            color={isPassed ? '#10b981' : '#ef4444'}
            label={t('quiz.quizScoreLabel')}
          />
        </div>
        <div className="card p-5 flex items-center justify-center">
          <CircularProgress
            value={Math.round((attempt.correctAnswers / attempt.totalQuestions) * 100)}
            size={120}
            color="#3b82f6"
            label={t('quiz.accuracyLabel')}
          />
        </div>
        <div className="card p-5 flex flex-col items-center justify-center">
          <h3 className="text-sm font-semibold text-gray-700 mb-2">{t('quiz.timeTakenLabel')}</h3>
          <div className="text-2xl font-bold text-gray-900">
            {t('quiz.timeElapsed', { minutes: Math.floor(attempt.timeTaken / 60), seconds: attempt.timeTaken % 60 })}
          </div>
        </div>
      </div>

      {/* Topic Results */}
      <div className="card p-5">
        <h3 className="text-lg font-bold text-gray-900 mb-4">{t('quiz.topicWisePerformance')}</h3>
        <div className="space-y-3">
          {attempt.topicResults.map((topic) => (
            <div key={topic.topic} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-100">
              <div>
                <h4 className="text-sm font-medium text-gray-900">{topic.topic}</h4>
                <p className="text-xs text-gray-500">{t('quiz.correctCountSlash', { correct: topic.correctAnswers, total: topic.totalQuestions })}</p>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-20 h-4 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      topic.accuracy >= 70 ? 'bg-green-500' : topic.accuracy >= 50 ? 'bg-yellow-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${topic.accuracy}%` }}
                  ></div>
                </div>
                <span className="text-xs font-medium">
                  {topic.accuracy}%
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* AI Analysis */}
      {aiAnalysis && (
        <div className="card p-5 bg-primary-50 border border-primary-100">
          <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
            <Lightbulb size={20} className="text-primary-600" /> {t('quiz.aiAnalysisTitle')}
          </h3>
          <div className="space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-gray-700 mb-2">{t('quiz.performanceSummaryLabel')}</h4>
              <p className="text-sm text-gray-700">{aiAnalysis.performanceSummary || t('quiz.analysisNotAvailable')}</p>
            </div>
            {aiAnalysis.weakConcepts && aiAnalysis.weakConcepts.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold text-gray-700 mb-2">{t('quiz.weakConceptsLabel')}</h4>
                <div className="flex flex-wrap gap-2">
                  {aiAnalysis.weakConcepts.map((concept, i) => (
                    <span key={i} className="px-2.5 py-1 bg-red-100 text-red-700 text-xs rounded-md">
                      {concept}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {aiAnalysis.strongConcepts && aiAnalysis.strongConcepts.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold text-gray-700 mb-2">{t('quiz.strongConceptsLabel')}</h4>
                <div className="flex flex-wrap gap-2">
                  {aiAnalysis.strongConcepts.map((concept, i) => (
                    <span key={i} className="px-2.5 py-1 bg-green-100 text-green-700 text-xs rounded-md">
                      {concept}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {aiAnalysis.recommendedNextDifficulty && (
              <div className="pt-4 border-t border-primary-200">
                <h4 className="text-sm font-semibold text-gray-700 mb-2">{t('quiz.recommendedNextStepLabel')}</h4>
                <p className="text-sm text-gray-700">
                  {t('quiz.recommendedNextStepBefore')}
                  <span className="font-semibold">{DIFFICULTY_LABELS[aiAnalysis.recommendedNextDifficulty] || aiAnalysis.recommendedNextDifficulty}</span>
                  {t('quiz.recommendedNextStepAfter')}
                </p>
              </div>
            )}

            {/* AI visual learning aid */}
            <div className="pt-4 border-t border-primary-200">
              <h4 className="text-sm font-semibold text-gray-700 mb-2">{t('quiz.visualLearningAidLabel')}</h4>
              <p className="text-sm text-gray-700">
                {t('quiz.visualAidIntroBeforeTopic')}<span className="font-semibold">{visualTopic}</span>{t('quiz.visualAidIntroAfterTopic')}
              </p>
              {visualError && (
                <p role="alert" className="mt-2 flex items-center gap-1.5 text-sm text-red-600">
                  <AlertCircle size={15} /> {visualError}
                </p>
              )}
              {visualAid?.imageUrl && (
                <>
                  <img
                    src={visualAid.imageUrl}
                    alt={t('quiz.visualAidAlt', { topic: visualAid.topic })}
                    className="mt-3 w-full max-w-md rounded-xl border border-gray-200 shadow-sm"
                  />
                  {visualAid.visualAidType === 'diagram' && (
                    <p className="mt-2 max-w-md text-xs text-gray-500">
                      <strong>{t('quiz.conceptDiagramLabel')}</strong>{' '}
                      {visualAid.note ||
                        t('quiz.conceptDiagramFallbackNote')}
                    </p>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={generateVisualAid}
                disabled={visualLoading}
                className="btn-secondary mt-3 px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
              >
                {visualLoading ? (
                  <>
                    <Loader2 size={16} className="mr-2 animate-spin" /> {t('quiz.generatingImage')}
                  </>
                ) : (
                  <>
                    <ImagePlus size={16} className="mr-2" />
                    {visualAid ? t('quiz.generateAnotherImage') : t('quiz.generateVisualAid')}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Below the configured cutoff: point the learner at revision of the
          exact mistakes + weak concepts (full resources/videos/plan are
          in the personalized analysis rendered right below). */}
      {belowCutoff && (
        <div className="card border-amber-200 bg-amber-50 p-5" role="status">
          <h3 className="flex items-center gap-2 text-lg font-bold text-amber-900">
            <AlertCircle size={20} className="text-amber-700" />
            {t('quiz.belowCutoffTitle', { cutoff: cutoffPercent })}
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-amber-900">
            {t('quiz.belowCutoffBody')}
          </p>
          {aiAnalysis?.weakConcepts?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {aiAnalysis.weakConcepts.map((concept, i) => (
                <span key={i} className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-medium text-red-700">
                  {concept}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Personalized learning analysis: topic/difficulty/trend charts,
          patterns, resources, videos and a completable study plan.
          Generated server-side at submission for every score band; if an
          older attempt has none yet, offer explicit generation. */}
      {analysis ? (
        <PersonalizedAnalysis analysis={analysis} />
      ) : analysisChecked ? (
        <div className="card p-5">
          <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900">
            <Lightbulb size={20} className="text-primary-600" /> {t('quiz.personalizedRecommendationsTitle')}
          </h3>
          <p className="mt-2 text-sm text-gray-600">
            {t('quiz.noAnalysisYetBody')}
          </p>
          {analysisActionError && (
            <p role="alert" className="mt-2 flex items-center gap-1.5 text-sm text-red-600">
              <AlertCircle size={15} /> {analysisActionError}
            </p>
          )}
          <button
            type="button"
            onClick={generateAnalysis}
            disabled={generatingAnalysis}
            className="btn-primary mt-3 px-4 py-2 text-sm disabled:opacity-60"
          >
            {generatingAnalysis ? (
              <><Loader2 size={16} className="mr-2 animate-spin" /> {t('quiz.generatingAnalysis')}</>
            ) : (
              <><Lightbulb size={16} className="mr-2" /> {t('quiz.generateMyRecommendations')}</>
            )}
          </button>
        </div>
      ) : (
        <div className="card flex items-center gap-3 p-5 text-sm text-gray-600">
          <Loader2 size={18} className="animate-spin text-primary-600" /> {t('quiz.preparingRecommendations')}
        </div>
      )}

      {/* Certificate earned (>= 80% for a topic+difficulty) */}
      {certificates.length > 0 ? (
        <div className="space-y-4">
          {certificates.map((cert) => (
            <motion.section
              key={cert.certificateId}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ type: 'spring', stiffness: 160, damping: 18 }}
              className="animate-certificate-pop overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white dark:from-slate-800 dark:to-slate-900 p-6 sm:p-8"
              aria-label={t('quiz.certificateEarnedLabel')}
            >
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                  <Award size={34} />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xl font-bold text-gray-900">
                    {cert.alreadyEarned
                      ? t('quiz.certificateAlreadyEarned')
                      : t('quiz.certificateCongrats')}
                  </h3>
                  {!cert.alreadyEarned && (
                    <p className="mt-1 text-sm font-medium text-green-700">{t('quiz.certificateGeneratedSuccess')}</p>
                  )}
                  <p className="mt-1 text-sm leading-relaxed text-gray-600">
                    {cert.topicName
                      ? <><strong>{cert.topicName}</strong> ? {DIFFICULTY_LABELS[cert.difficulty || cert.level] || cert.difficulty || cert.level} {t('quiz.levelWord')} ? </>
                      : null}
                    {t('certificates.score')} <strong>{cert.score}%</strong>. {t('certificates.certificateId')}:{' '}
                    <span className="font-mono font-semibold text-gray-900">{cert.certificateId}</span>
                  </p>
                  <div className="mt-2 grid gap-1 text-sm text-gray-700 sm:grid-cols-2">
                    <p><span className="font-medium text-gray-900">{t('certificates.status', { defaultValue: 'Certificate status' })}:</span> {t('certificates.issuedStatus', { defaultValue: 'Issued' })}</p>
                    <p><span className="font-medium text-gray-900">{t('certificates.emailDeliveryStatus', { defaultValue: 'Registered email delivery status' })}:</span> {String(certEmailStatus(cert)).replace('_', ' ')}</p>
                  </div>
                  {certEmailStatus(cert) === 'sent' ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-green-700">
                      <CheckCircle size={15} />
                      {t('quiz.certificateSentMessage')}
                    </p>
                  ) : certEmailStatus(cert) === 'pending' ? (
                    <p className="mt-1.5 text-sm text-gray-600">
                      {t('quiz.certificatePendingMessage')}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-sm text-amber-700">
                      {t('quiz.certificateEmailFailedMessage')}
                    </p>
                  )}
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  onClick={() => setPreviewCert(cert)}
                  className="btn-secondary px-4 py-2 text-sm"
                >
                  <Award size={16} className="mr-2" /> {t('quiz.viewCertificate')}
                </button>
                <button
                  onClick={() => handleDownloadCertificate(cert)}
                  disabled={downloadingCert}
                  className="btn-primary px-4 py-2 text-sm disabled:opacity-60"
                >
                  {downloadingCert ? (
                    <><Loader2 size={16} className="mr-2 animate-spin" /> {t('quiz.preparingPdf')}</>
                  ) : (
                    <><Download size={16} className="mr-2" /> {t('quiz.downloadCertificate')}</>
                  )}
                </button>
                <button
                  onClick={() => setShareCert(cert)}
                  className="btn-secondary px-4 py-2 text-sm"
                >
                  <Mail size={16} className="mr-2" /> {t('quiz.shareCertificateViaEmail')}
                </button>
                {certEmailStatus(cert) === 'failed' || certEmailStatus(cert) === 'not_sent' ? (
                  <button
                    onClick={() => handleSendCertificateEmail(cert)}
                    disabled={sendingCertId === cert.certificateId}
                    className="btn-secondary px-4 py-2 text-sm disabled:opacity-60"
                  >
                    {sendingCertId === cert.certificateId ? (
                      <><Loader2 size={16} className="mr-2 animate-spin" /> {t('quiz.sendingEllipsis')}</>
                    ) : (
                      <><Mail size={16} className="mr-2" /> {certEmailStatus(cert) === 'failed' ? t('quiz.retryEmail') : t('quiz.sendToMyEmail')}</>
                    )}
                  </button>
                ) : null}
                <Link to="/certificates" className="btn-secondary px-4 py-2 text-sm">
                  {t('nav.myCertificates')}
                </Link>
              </div>
            </motion.section>
          ))}
          {certEmailFeedback && (
            <div
              role="alert"
              className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
                certEmailFeedback.type === 'success'
                  ? 'border-green-200 bg-green-50 text-green-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {certEmailFeedback.type === 'success'
                ? <CheckCircle size={16} className="mt-0.5 shrink-0" />
                : <AlertCircle size={16} className="mt-0.5 shrink-0" />}
              <span>{certEmailFeedback.message}</span>
            </div>
          )}
        </div>
      ) : !isProvisional && (attempt.percentage < certificateCutoff || attempt.passed === false) ? (
        <div
          className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"
          role="status"
        >
          <strong>{t('quiz.yourScorePercent', { percent: attempt.percentage })}</strong>{' '}
          {t('quiz.certificateNotEarnedBody', { percent: certificateCutoff })}
        </div>
      ) : null}

      {/* A genuine issuance failure keeps the saved attempt/result intact and
          offers a safe, idempotent retry of the same attempt. */}
      {!isProvisional && certificates.length === 0 && (result.certificateIssueError || result.certificateStatus === 'server_failure') && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
          <div className="flex flex-wrap items-center gap-3">
            <AlertCircle size={18} className="shrink-0" />
            <strong className="flex-1">{t('quiz.certificateStatusServerFailure')}</strong>
            <button
              type="button"
              onClick={handleRetryCertificate}
              disabled={certRetrying}
              className="btn-primary px-3 py-1.5 text-xs disabled:opacity-60"
            >
              {certRetrying ? (
                <><Loader2 size={13} className="mr-1.5 animate-spin" /> {t('quiz.retryingCertificate')}</>
              ) : (
                t('quiz.retryCertificate')
              )}
            </button>
          </div>
          <p className="mt-2">{t('quiz.certificateRetryFailed')}</p>
        </div>
      )}

      {/* Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          onClick={() => {
            const params = new URLSearchParams();
            if (aiAnalysis?.recommendedNextDifficulty) {
              params.set('difficulty', aiAnalysis.recommendedNextDifficulty);
            }
            if (aiAnalysis?.weakConcepts?.length > 0) {
              params.set('topics', aiAnalysis.weakConcepts.join(','));
            }
            const qs = params.toString();
            navigate(qs ? `/quiz?${qs}` : '/quiz');
          }}
          className="btn-primary py-3"
        >
          <Play size={18} className="mr-2" />
          {aiAnalysis?.weakConcepts?.length > 0
            ? t('quiz.practiceAgain', { topic: aiAnalysis.weakConcepts[0] })
            : t('quiz.takeAnotherQuiz')}
        </button>
        <button
          onClick={() => setShowReview(!showReview)}
          className="btn-outline py-3"
        >
          {showReview ? t('quiz.hideReview') : t('quiz.reviewAnswers')}
        </button>
      </div>

      {(attempt.evaluationStatus === 'provisional' || (attempt.pendingCount || 0) > 0) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800" role="status">
          <strong>{t('quiz.provisionalTitle')}</strong> {t('quiz.provisionalBody', { count: attempt.pendingCount })}
        </div>
      )}

      {/* Review Section */}
      {showReview && (
        <div className="card p-5">
          <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
            <FileText size={20} className="text-gray-500" /> {t('quiz.questionReviewTitle')}
          </h3>
          <div className="space-y-4">
            {questions.map((q, index) => {
              const userAnswer = userAnswers.find((a) => a.questionId === q._id);
              const ev = (attempt.evaluationResults || []).find(
                (e) => String(e.questionId) === String(q._id)
              );
              const status = ev?.correctnessStatus;
              const isCorrect = status ? status === 'correct' : userAnswer?.isCorrect;
              const statusLabel = status === 'pending'
                ? t('quiz.pendingEvaluation')
                : status === 'partially_correct'
                  ? t('quiz.partiallyCorrect')
                  : isCorrect ? t('quiz.correct') : t('quiz.incorrect');
              const statusClass = status === 'pending'
                ? 'bg-amber-100 text-amber-700'
                : status === 'partially_correct'
                  ? 'bg-yellow-100 text-yellow-800'
                  : isCorrect ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700';
              return (
                <div key={q._id} className="p-4 rounded-lg border border-gray-100 bg-gray-50">
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-gray-900">
                        {index + 1}.
                      </span>
                      <span className="text-sm">{q.question}</span>
                    </div>
                    <span className={`text-xs font-bold px-2 py-0.5 rounded ${statusClass}`}>
                      {statusLabel}
                      {ev && <> · {t('quiz.marksSlash', { obtained: ev.marksObtained, maximum: ev.maximumMarks })}</>}
                    </span>
                  </div>
                  {ev?.feedback && (
                    <p className="mb-2 text-sm text-gray-700">{ev.feedback}</p>
                  )}
                  {status === 'pending' ? (
                    <p className="text-sm text-amber-700">
                      {t('quiz.pendingAnswerBody')}
                    </p>
                  ) : !isCorrect && (
                    <div className="space-y-2">
                      <div className="text-sm text-red-600">
                        {t('quiz.yourAnswer')}: <span className="font-medium">{userAnswer?.selectedAnswer || t('quiz.notAnsweredLabel')}</span>
                      </div>
                      <div className="text-sm text-green-600">
                        {t('quiz.correctAnswerLabel')} <span className="font-medium">{q.correctAnswer}</span>
                      </div>
                      <div className="text-sm text-gray-700 bg-white p-3 rounded border border-gray-100">
                        {q.explanation}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="text-center">
        <Link
          to="/weak-topics"
          className="inline-flex items-center gap-2 text-primaryDark font-medium hover:underline"
        >
          {t('quiz.viewWeakTopics')} <ChevronRight size={16} />
        </Link>
      </div>

      {previewCert && (
        <CertificatePreviewModal
          certificate={previewCert}
          onClose={() => setPreviewCert(null)}
          onShare={(cert) => setShareCert(cert)}
        />
      )}
      {shareCert && (
        <ShareCertificateModal
          certificate={shareCert}
          onClose={() => setShareCert(null)}
        />
      )}
    </div>
  );
};

export default Result;
