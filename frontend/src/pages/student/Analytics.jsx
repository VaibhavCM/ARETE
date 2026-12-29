import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import { useTheme } from '../../context/ThemeContext';
import {
  ArrowLeft,
  BarChart3,
  AlertCircle,
  Award,
  RotateCcw,
} from 'lucide-react';
import {
  LineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { useTranslation } from 'react-i18next';
import { formatDate, formatNumber, formatPercent } from '../../utils/format';

const EMPTY_TRENDS = {
  scoreTrend: [],
  monthlyTrend: [],
  difficultyComparison: {
    easy: { attempts: 0, averagePercentage: 0 },
    medium: { attempts: 0, averagePercentage: 0 },
    hard: { attempts: 0, averagePercentage: 0 },
  },
  weeklyActivity: [],
  totalAttempts: 0,
};

const shortDate = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : formatDate(value, { month: 'short', day: 'numeric' });
};

const ChartEmpty = ({ message }) => (
  <div className="flex h-full min-h-[180px] flex-col items-center justify-center text-slate-500 dark:text-slate-400">
    <BarChart3 size={32} className="mb-2" />
    <p className="px-4 text-center text-sm">{message}</p>
  </div>
);

const Analytics = () => {
  const { t } = useTranslation();
  const difficultyLabel = (level) => {
    if (level === 'easy') return t('quiz.beginner');
    if (level === 'medium') return t('quiz.intermediate');
    if (level === 'hard') return t('quiz.advanced');
    return level;
  };
  const { isDark } = useTheme();
  const chart = isDark
    ? { grid: '#2c3d63', tick: '#cbd5e1', tooltipStyle: { backgroundColor: '#16223c', border: '1px solid #2c3d63', borderRadius: 12, color: '#e2e8f0' } }
    : { grid: '#e2e8f0', tick: '#64748b', tooltipStyle: { backgroundColor: '#ffffff', border: '1px solid #dbe3f0', borderRadius: 12, color: '#0f172a' } };
  const navigate = useNavigate();
  const [subjects, setSubjects] = useState([]);
  const [filters, setFilters] = useState({ subjectId: '', difficulty: '', sourceType: '', from: '', to: '' });
  const [trends, setTrends] = useState(EMPTY_TRENDS);
  const [subjectPerformance, setSubjectPerformance] = useState([]);
  const [topicPerformance, setTopicPerformance] = useState([]);
  const [history, setHistory] = useState([]);
  const [certificatesEarned, setCertificatesEarned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/subjects')
      .then((res) => setSubjects(res.data.data || []))
      .catch(() => {});
    api
      .get('/certificates')
      .then((res) => setCertificatesEarned(res.data.data?.progress?.earned ?? 0))
      .catch(() => {});
  }, []);

  const requestSeq = useRef(0);
  const abortRef = useRef(null);

  const fetchAnalytics = useCallback(async () => {
    const seq = ++requestSeq.current;
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    const qs = params.toString();
    try {
      const cfg = { signal: controller.signal };
      const [trendsRes, subjectsRes, topicsRes, historyRes] = await Promise.all([
        api.get(`/performance/trends${qs ? `?${qs}` : ''}`, cfg),
        api.get(`/performance/subjects${qs ? `?${qs}` : ''}`, cfg),
        api.get(`/performance/topics${qs ? `?${qs}` : ''}`, cfg),
        api.get(`/performance/history?page=1&limit=10${qs ? `&${qs}` : ''}`, cfg),
      ]);
      if (seq !== requestSeq.current) return; // stale response
      setTrends({ ...EMPTY_TRENDS, ...(trendsRes.data.data || {}) });
      setSubjectPerformance(subjectsRes.data.data || []);
      setTopicPerformance(topicsRes.data.data || []);
      setHistory(historyRes.data.data || []);
    } catch (err) {
      if (controller.signal.aborted || err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
      if (seq !== requestSeq.current) return;
      setError(err.response?.data?.error || t('learning.loadAnalyticsError'));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchAnalytics();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetchAnalytics]);

  const handleFilterChange = (e) => {
    setFilters((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const clearFilters = () => setFilters({ subjectId: '', difficulty: '', sourceType: '', from: '', to: '' });

  const hasActiveFilters = Object.values(filters).some(Boolean);

  const difficultyBars = ['easy', 'medium', 'hard'].map((level) => ({
    level,
    label: difficultyLabel(level),
    attempts: trends.difficultyComparison[level]?.attempts || 0,
    averagePercentage: trends.difficultyComparison[level]?.averagePercentage || 0,
  }));

  const difficultyColor = (level) =>
    level === 'easy' ? '#10b981' : level === 'medium' ? '#f59e0b' : '#ef4444';

  return (
    <div className="animate-fade-up space-y-6">
      <button
        onClick={() => navigate('/dashboard')}
        className="flex items-center gap-2 text-sm text-gray-500 transition-colors hover:text-primaryDark"
      >
        <ArrowLeft size={16} /> {t('common.backToDashboard')}
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t('learning.analyticsTitle')}</h2>
          <p className="mt-1 text-sm text-gray-600">
            {t('learning.analyticsSubtitle')}
          </p>
        </div>
        <Link
          to="/certificates"
          className="btn-secondary inline-flex items-center gap-2 px-4 py-2 text-sm"
        >
          <Award size={16} className="text-amber-600" />
          {t('learning.certificatesEarnedCount', { count: formatNumber(certificatesEarned) })}
        </Link>
      </div>

      {/* Filters */}
      <section className="card p-4 sm:p-5" aria-label={t('learning.filtersAria')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label htmlFor="filter-subject" className="label">{t('learning.subjectLabel')}</label>
            <select
              id="filter-subject"
              name="subjectId"
              className="input bg-white"
              value={filters.subjectId}
              onChange={handleFilterChange}
            >
              <option value="">{t('learning.allSubjects')}</option>
              {subjects.map((s) => (
                <option key={s._id} value={s._id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="filter-difficulty" className="label">{t('quiz.difficulty')}</label>
            <select
              id="filter-difficulty"
              name="difficulty"
              className="input bg-white"
              value={filters.difficulty}
              onChange={handleFilterChange}
            >
              <option value="">{t('learning.allLevels')}</option>
              <option value="easy">{t('quiz.beginner')}</option>
              <option value="medium">{t('quiz.intermediate')}</option>
              <option value="hard">{t('quiz.advanced')}</option>
            </select>
          </div>
          <div>
            <label htmlFor="filter-sourceType" className="label">{t('learning.quizTypeFilterLabel')}</label>
            <select
              id="filter-sourceType"
              name="sourceType"
              className="input bg-white"
              value={filters.sourceType}
              onChange={handleFilterChange}
            >
              <option value="">{t('learning.allQuizzes')}</option>
              <option value="normal">{t('learning.normalQuizzes')}</option>
              <option value="document">{t('learning.documentQuizzes')}</option>
            </select>
          </div>
          <div>
            <label htmlFor="filter-from" className="label">{t('learning.fromLabel')}</label>
            <input
              id="filter-from"
              name="from"
              type="date"
              className="input"
              value={filters.from}
              onChange={handleFilterChange}
            />
          </div>
          <div>
            <label htmlFor="filter-to" className="label">{t('learning.toLabel')}</label>
            <input
              id="filter-to"
              name="to"
              type="date"
              className="input"
              value={filters.to}
              onChange={handleFilterChange}
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={clearFilters}
              disabled={!hasActiveFilters}
              className="btn-secondary w-full px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw size={15} className="mr-1.5" /> {t('learning.clearFilters')}
            </button>
          </div>
        </div>
      </section>

      {/* Normal vs document split */}
      {!loading && (trends.sourceTypePerformance || history.some(h => h.sourceType)) && (() => {
        const st = trends.sourceTypePerformance || {
          normal: { attempts: history.filter(h => (h.sourceType||'normal') !== 'document').length, averagePercentage: 0 },
          document: { attempts: history.filter(h => h.sourceType === 'document').length, averagePercentage: 0 },
        };
        // compute averages from history if not provided
        const calc = (type) => {
          const items = history.filter(h => type === 'document' ? h.sourceType === 'document' : (h.sourceType || 'normal') !== 'document');
          const avg = items.length ? Math.round((items.reduce((s,i)=>s+(i.percentage||0),0)/items.length)*100)/100 : (st[type]?.averagePercentage||0);
          return { attempts: st[type]?.attempts ?? items.length, averagePercentage: st[type]?.averagePercentage ?? avg };
        };
        const normal = calc('normal');
        const doc = calc('document');
        return (
          <section className="grid gap-4 sm:grid-cols-2" aria-label={t('learning.normalVsDocumentAria')}>
            <div className="card p-5">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">{t('learning.normalQuizPerformance')}</p>
              <p className="mt-2 text-3xl font-bold text-gray-900">{formatPercent((normal.averagePercentage||0)/100)}</p>
              <p className="mt-1 text-sm text-gray-600">{t('learning.attemptsCount', { count: formatNumber(normal.attempts||0) })}</p>
            </div>
            <div className="card p-5">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">{t('learning.documentQuizPerformance')}</p>
              <p className="mt-2 text-3xl font-bold text-gray-900">{formatPercent((doc.averagePercentage||0)/100)}</p>
              <p className="mt-1 text-sm text-gray-600">{t('learning.attemptsCount', { count: formatNumber(doc.attempts||0) })}</p>
            </div>
          </section>
        );
      })()}

      {error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-6" aria-label={t('learning.loadingAnalytics')}>
          <div className="skeleton h-72 rounded-xl" />
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="skeleton h-64 rounded-xl" />
            <div className="skeleton h-64 rounded-xl" />
          </div>
        </div>
      ) : (
        <>
          {/* Score trend */}
          <section className="card p-5" aria-label={t('learning.ariaScoreTrend')}>
            <div className="mb-5 flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900">{t('learning.scoreTrendTitle')}</h3>
              <span className="text-xs text-gray-500">
                {t('learning.attemptsShown', { count: formatNumber(trends.scoreTrend.length) })}
              </span>
            </div>
            <div className="h-64 w-full">
              {trends.scoreTrend.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trends.scoreTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                    <XAxis dataKey="date" tickFormatter={shortDate} stroke={chart.tick} fontSize={12} />
                    <YAxis stroke={chart.tick} fontSize={12} domain={[0, 100]} unit="%" />
                    <Tooltip contentStyle={chart.tooltipStyle} labelStyle={{ color: chart.tick }} itemStyle={{ color: chart.tick }}
                      formatter={(value, name) => [formatPercent(value / 100), t('certificates.score')]}
                      labelFormatter={(label) => formatDate(label)}
                    />
                    <Line type="monotone" dataKey="percentage" stroke="#6366f1" strokeWidth={3} dot={{ fill: '#6366f1' }} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <ChartEmpty message={t('learning.scoreTrendEmpty')} />
              )}
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Monthly trend */}
            <section className="card p-5" aria-label={t('learning.ariaMonthlyTrend')}>
              <h3 className="mb-5 text-lg font-bold text-gray-900">{t('learning.monthlyPerformance')}</h3>
              <div className="h-60 w-full">
                {trends.monthlyTrend.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trends.monthlyTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis dataKey="month" stroke={chart.tick} fontSize={12} />
                      <YAxis stroke={chart.tick} fontSize={12} domain={[0, 100]} unit="%" />
                      <Tooltip contentStyle={chart.tooltipStyle} labelStyle={{ color: chart.tick }} itemStyle={{ color: chart.tick }} formatter={(value, name) => [formatPercent(value / 100), t('dashboard.averageScore')]} />
                      <Area type="monotone" dataKey="averagePercentage" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.15} strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <ChartEmpty message={t('learning.monthlyPerformanceEmpty')} />
                )}
              </div>
            </section>

            {/* Difficulty comparison */}
            <section className="card p-5" aria-label={t('learning.ariaDifficultyComparison')}>
              <h3 className="mb-5 text-lg font-bold text-gray-900">{t('learning.easyVsMediumVsHard', { easy: t('quiz.beginner'), medium: t('quiz.intermediate'), hard: t('quiz.advanced') })}</h3>
              <div className="h-60 w-full">
                {trends.totalAttempts > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={difficultyBars}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis dataKey="label" stroke={chart.tick} fontSize={12} />
                      <YAxis stroke={chart.tick} fontSize={12} domain={[0, 100]} unit="%" />
                      <Tooltip contentStyle={chart.tooltipStyle} labelStyle={{ color: chart.tick }} itemStyle={{ color: chart.tick }} formatter={(value, name, props) => [t('learning.attemptsTooltipValue', { percentage: formatPercent(value / 100), attempts: formatNumber(props.payload.attempts) }), t('dashboard.averageScore')]} />
                      <Bar dataKey="averagePercentage" radius={[6, 6, 0, 0]}>
                        {difficultyBars.map((entry) => (
                          <Cell key={entry.level} fill={difficultyColor(entry.level)} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <ChartEmpty message={t('learning.difficultyComparisonEmpty')} />
                )}
              </div>
              <div className="mt-3 flex justify-center gap-6 text-xs text-gray-500">
                {difficultyBars.map((d) => (
                  <span key={d.level}>
                    <strong className="text-gray-800">{d.label}:</strong> {t('learning.attemptsLegend', { attempts: formatNumber(d.attempts), percentage: formatPercent(d.averagePercentage / 100) })}
                  </span>
                ))}
              </div>
            </section>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Subject-wise */}
            <section className="card p-5" aria-label={t('learning.ariaSubjectWisePerformance')}>
              <h3 className="mb-5 text-lg font-bold text-gray-900">{t('learning.subjectWisePerformance')}</h3>
              <div className="h-64 w-full">
                {subjectPerformance.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={subjectPerformance} layout="vertical" margin={{ left: 8, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis type="number" domain={[0, 100]} unit="%" stroke={chart.tick} fontSize={12} />
                      <YAxis type="category" dataKey="subjectName" width={110} stroke={chart.tick} fontSize={12} />
                      <Tooltip contentStyle={chart.tooltipStyle} labelStyle={{ color: chart.tick }} itemStyle={{ color: chart.tick }} formatter={(value) => [formatPercent(value / 100), t('dashboard.averageScore')]} />
                      <Bar dataKey="averagePercentage" fill="#6366f1" radius={[0, 6, 6, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <ChartEmpty message={t('learning.subjectPerformanceEmpty')} />
                )}
              </div>
            </section>

            {/* Topic-wise */}
            <section className="card p-5" aria-label={t('learning.ariaTopicWiseAccuracy')}>
              <div className="mb-5 flex items-center justify-between">
                <h3 className="text-lg font-bold text-gray-900">{t('learning.topicWiseAccuracy')}</h3>
                <Link to="/weak-topics" className="text-sm font-medium text-primaryDark hover:underline">
                  {t('nav.weakTopics')}
                </Link>
              </div>
              <div className="h-64 w-full">
                {topicPerformance.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topicPerformance} layout="vertical" margin={{ left: 8, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis type="number" domain={[0, 100]} unit="%" stroke={chart.tick} fontSize={12} />
                      <YAxis type="category" dataKey="topic" width={110} stroke={chart.tick} fontSize={12} />
                      <Tooltip contentStyle={chart.tooltipStyle} labelStyle={{ color: chart.tick }} itemStyle={{ color: chart.tick }} formatter={(value) => [formatPercent(value / 100), t('learning.accuracyLabel')]} />
                      <Bar dataKey="averagePercentage" radius={[0, 6, 6, 0]}>
                        {topicPerformance.map((entry) => (
                          <Cell
                            key={entry.topic}
                            fill={entry.isWeak ? '#ef4444' : entry.isStrong ? '#10b981' : '#6366f1'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <ChartEmpty message={t('learning.topicAccuracyEmpty')} />
                )}
              </div>
            </section>
          </div>

          {/* Weekly activity */}
          <section className="card p-5" aria-label={t('learning.ariaWeeklyLearningActivity')}>
            <h3 className="mb-5 text-lg font-bold text-gray-900">{t('learning.weeklyLearningActivity')}</h3>
            <div className="h-56 w-full">
              {trends.weeklyActivity.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trends.weeklyActivity}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                    <XAxis dataKey="weekStart" tickFormatter={shortDate} stroke={chart.tick} fontSize={12} />
                    <YAxis stroke={chart.tick} fontSize={12} allowDecimals={false} />
                    <Tooltip contentStyle={chart.tooltipStyle} labelStyle={{ color: chart.tick }} itemStyle={{ color: chart.tick }}
                      formatter={(value) => [`${formatNumber(value)}`, t('learning.activitiesLabel')]}
                      labelFormatter={(label) => t('learning.weekOf', { date: shortDate(label) })}
                    />
                    <Bar dataKey="activities" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ChartEmpty message={t('learning.weeklyEmpty')} />
              )}
            </div>
          </section>

          {/* Quiz history */}
          <section className="card p-5" aria-label={t('learning.ariaQuizHistory')}>
            <div className="mb-5 flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900">{t('learning.quizHistoryTitle')}</h3>
              <Link to="/quiz-history" className="text-sm font-medium text-primaryDark hover:underline">
                {t('learning.fullHistory')}
              </Link>
            </div>
            {history.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="pb-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('learning.dateColumn')}</th>
                      <th className="pb-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('learning.topicsColumn')}</th>
                      <th className="pb-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('quiz.difficulty')}</th>
                      <th className="pb-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('certificates.score')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr key={item._id} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="py-3 text-sm text-gray-500">
                          {item.completedAt ? formatDate(item.completedAt) : '—'}
                        </td>
                        <td className="py-3 text-sm text-gray-700">{item.topics?.join(', ') || t('learning.generalTopic')}</td>
                        <td className="py-3 text-sm">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                              item.difficulty === 'easy'
                                ? 'bg-green-100 text-green-700'
                                : item.difficulty === 'medium'
                                  ? 'bg-yellow-100 text-yellow-700'
                                  : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {difficultyLabel(item.difficulty)}
                          </span>
                        </td>
                        <td className="py-3 text-sm font-semibold text-gray-900">
                          {formatNumber(item.score)}/{formatNumber(item.totalQuestions)} ({formatPercent(item.percentage / 100)})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-gray-500">
                {t('learning.noQuizAttemptsFilters')}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
};

export default Analytics;
