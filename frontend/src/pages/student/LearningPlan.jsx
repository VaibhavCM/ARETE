import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Play, AlertCircle, TrendingUp, TrendingDown } from 'lucide-react';
import api, { apiErrorMessage } from '../../services/api';
import PersonalizedAnalysis from '../../components/learning/PersonalizedAnalysis';
import { useTranslation } from 'react-i18next';
import { formatDate, formatNumber, formatPercent } from '../../utils/format';

const LearningPlan = () => {
  const { t } = useTranslation();
  const [analysis, setAnalysis] = useState(null);
  const [topicHistory, setTopicHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const [latestRes, historyRes] = await Promise.allSettled([
          api.get('/recommendations/latest-analysis'),
          api.get('/performance/topic-history?page=1&limit=10'),
        ]);
        if (latestRes.status === 'fulfilled') {
          setAnalysis(latestRes.value.data.data || null);
          if (!latestRes.value.data.data && latestRes.value.data.message) setError(latestRes.value.data.message);
        } else {
          setError(apiErrorMessage(latestRes.reason, { fallback: t('learning.loadLearningPlanError') }));
        }
        if (historyRes.status === 'fulfilled') {
          setTopicHistory(historyRes.value.data.data || []);
        }
      } catch (err) {
        setError(apiErrorMessage(err, { fallback: t('learning.loadLearningPlanError') }));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading) {
    return (
      <div className="flex h-96 flex-col items-center justify-center">
        <div className="mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
        <p className="text-gray-600">{t('learning.loadingLearningPlan')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Link to="/dashboard" className="flex items-center gap-2 text-sm text-gray-500 transition-colors hover:text-primaryDark">
          <ArrowLeft size={16} /> {t('common.backToDashboard')}
        </Link>
      </div>

      <div className="card p-5">
        <h1 className="text-2xl font-bold text-gray-900">{t('learning.learningPlanTitle')}</h1>
        <p className="mt-1 text-gray-600">
          {t('learning.learningPlanSubtitle')}
        </p>
      </div>

      {error && !analysis && (
        <div className="card p-5 text-center">
          <AlertCircle size={36} className="mx-auto mb-3 text-amber-500" />
          <p className="mb-4 text-gray-600">{error}</p>
          <Link to="/quiz" className="btn-primary">
            <Play size={18} className="mr-2" /> {t('learning.takeAQuiz')}
          </Link>
        </div>
      )}

      {analysis && <PersonalizedAnalysis analysis={analysis} />}

      {topicHistory.length > 0 && (
        <section className="card p-5" aria-label={t('learning.topicImprovementHistoryAria')}>
          <h3 className="mb-1 flex items-center gap-2 text-lg font-bold text-gray-900">
            <TrendingUp size={20} className="text-primaryDark" /> {t('learning.topicImprovementHistory')}
          </h3>
          <p className="mb-4 text-sm text-gray-500">
            {t('learning.topicImprovementHistoryBody')}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-xs uppercase tracking-wide text-gray-500">
                  <th className="py-2 pr-3">{t('learning.topicColumn')}</th>
                  <th className="py-2 pr-3">{t('learning.attemptsColumn')}</th>
                  <th className="py-2 pr-3">{t('learning.previousColumn')}</th>
                  <th className="py-2 pr-3">{t('learning.currentColumn')}</th>
                  <th className="py-2 pr-3">{t('learning.changeColumn')}</th>
                  <th className="py-2">{t('learning.lastPractisedColumn')}</th>
                </tr>
              </thead>
              <tbody>
                {topicHistory.map((row) => (
                  <tr key={row.normalizedTopic || row.topic} className="border-b border-gray-50">
                    <td className="py-2 pr-3 font-medium text-gray-900">{row.topic}</td>
                    <td className="py-2 pr-3 text-gray-600">{formatNumber(row.attemptCount)}</td>
                    <td className="py-2 pr-3 text-gray-600">{row.previousAccuracy !== null && row.previousAccuracy !== undefined ? formatPercent(row.previousAccuracy / 100) : '—'}</td>
                    <td className="py-2 pr-3 text-gray-600">{row.currentAccuracy !== null && row.currentAccuracy !== undefined ? formatPercent(row.currentAccuracy / 100) : '—'}</td>
                    <td className="py-2 pr-3">
                      {row.accuracyDelta !== null && row.accuracyDelta !== undefined ? (
                        <span className={`inline-flex items-center gap-1 font-semibold ${row.accuracyDelta >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {row.accuracyDelta >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                          {t('learning.points', { value: `${row.accuracyDelta >= 0 ? '+' : ''}${formatNumber(row.accuracyDelta)}` })}
                        </span>
                      ) : <span className="text-slate-500 dark:text-slate-400">{t('learning.firstAttempt')}</span>}
                    </td>
                    <td className="py-2 text-gray-500">{row.lastPracticedAt ? formatDate(row.lastPracticedAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export default LearningPlan;
