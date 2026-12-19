import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import {
  ArrowLeft,
  Activity,
  Clock,
  Filter,
  Search,
  ChevronRight,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, formatNumber, formatPercent } from '../../utils/format';

const History = () => {
  const { t } = useTranslation();
  const difficultyLabel = (level) => {
    if (level === 'easy') return t('quiz.beginner');
    if (level === 'medium') return t('quiz.intermediate');
    if (level === 'hard') return t('quiz.advanced');
    return level;
  };
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ subject: '', difficulty: '', date: '' });
  const navigate = useNavigate();

  const fetchHistory = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filters.subject) params.set('subjectId', filters.subject);
      if (filters.difficulty) params.set('difficulty', filters.difficulty);

      const response = await api.get(`/performance/history?${params.toString()}`);
      setAttempts(response.data.data || []);
    } catch (error) {
      console.error('Failed to load history:', error);
      setError(error.response?.data?.error || t('dashboard.loadFailedFallback'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, [filters]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 mb-6">
        <button
          onClick={() => navigate('/dashboard')}
          className="text-sm text-gray-500 hover:text-primaryDark transition-colors flex items-center gap-2"
        >
          <ArrowLeft size={16} /> {t('common.backToDashboard')}
        </button>
      </div>

      <h1 className="text-2xl font-bold text-gray-900">{t('learning.historyTitle')}</h1>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" className="font-semibold underline" onClick={fetchHistory}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {loading ? (
        <div className="card p-10 flex items-center justify-center">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
        </div>
      ) : (
      <div className="card p-5">
        <div className="flex gap-3 mb-5">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-3.5 top-3 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              className="w-full pl-10 pr-4 py-3 rounded-lg border border-gray-200 focus:ring-2 focus:ring-primary focus:border-primary outline-none"
              placeholder={t('quiz.searchTopics')}
            />
          </div>

          <select
            value={filters.difficulty}
            onChange={(e) => setFilters({ ...filters, difficulty: e.target.value })}
            className="px-4 py-3 rounded-lg border border-gray-200 focus:ring-2 focus:ring-primary focus:border-primary outline-none bg-white text-sm"
          >
            <option value="">{t('learning.allDifficulties')}</option>
            <option value="easy">{t('quiz.beginner')}</option>
            <option value="medium">{t('quiz.intermediate')}</option>
            <option value="hard">{t('quiz.advanced')}</option>
          </select>

          <button
            onClick={() => setFilters({ ...filters, date: '' })}
            className="px-4 py-3 rounded-lg border border-gray-200 text-gray-700 font-medium hover:bg-gray-50"
          >
            <Filter size={18} className="mr-2" /> {t('learning.filterButton')}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-100">
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('learning.dateColumn')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('learning.topicColumn')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('quiz.difficulty')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('certificates.score')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('learning.percentageLabel')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('learning.timeColumn')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase text-right">{t('learning.actionColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {attempts.length > 0 ? (
                attempts.map((attempt) => (
                  <tr key={attempt._id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                    <td className="py-3 text-sm text-gray-700">
                      {formatDate(attempt.completedAt)}
                    </td>
                    <td className="py-3 text-sm text-gray-700">
                      {attempt.topics?.join(', ') || t('learning.generalTopic')}
                    </td>
                    <td className="py-3 text-sm">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        attempt.difficulty === 'easy' ? 'bg-green-100 text-green-700' :
                        attempt.difficulty === 'medium' ? 'bg-yellow-100 text-yellow-700' :
                        'bg-red-100 text-red-700'
                      }`}>
                        {difficultyLabel(attempt.difficulty)}
                      </span>
                    </td>
                    <td className="py-3 text-sm font-medium text-gray-900">
                      {formatNumber(attempt.score)}/{formatNumber(attempt.totalQuestions)}
                    </td>
                    <td className="py-3 text-sm font-semibold">
                      {attempt.percentage >= 70 ? (
                        <span className="text-green-600">{formatPercent(attempt.percentage / 100)}</span>
                      ) : attempt.percentage >= 50 ? (
                        <span className="text-yellow-600">{formatPercent(attempt.percentage / 100)}</span>
                      ) : (
                        <span className="text-red-600">{formatPercent(attempt.percentage / 100)}</span>
                      )}
                    </td>
                    <td className="py-3 text-sm text-gray-500">
                      {t('learning.timeTaken', { minutes: formatNumber(Math.floor(attempt.timeTaken / 60)), seconds: formatNumber(attempt.timeTaken % 60) })}
                    </td>
                    <td className="py-3 text-right">
                      <Link
                        to={`/history/${attempt._id}`}
                        className="text-primaryDark font-medium hover:underline flex items-center gap-1"
                      >
                        {t('learning.viewDetails')} <ChevronRight size={14} />
                      </Link>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="7" className="py-8 text-center text-gray-500">
                    {t('learning.historyEmpty')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
};

export default History;
