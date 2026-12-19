import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { apiErrorMessage } from '../../services/api';
import {
  BookOpen,
  BarChart3,
  Activity,
  Target,
  Lightbulb,
  TrendingUp,
  Clock,
  AlertCircle,
  CheckCircle,
  GraduationCap,
  Flame,
  CalendarDays,
  Award,
  XCircle,
  ArrowRight,
  MessageCircle,
  FileText,
} from 'lucide-react';
import CircularProgress from '../../components/ui/CircularProgress';
import useAuthStore from '../../store/authStore';
import { useTranslation } from 'react-i18next';
import { formatDate } from '../../utils/format';

const clampPercent = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));

const ScoreTrendChart = ({ points }) => {
  const { t } = useTranslation();
  if (!points || points.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-gray-500">
        {t('dashboard.scoreTrendEmpty')}
      </p>
    );
  }

  const width = 560;
  const height = 200;
  const padding = 24;
  const innerW = width - padding * 2;
  const innerH = height - padding * 2;

  const coords = points.map((point, i) => {
    const x = points.length === 1 ? width / 2 : padding + (i / (points.length - 1)) * innerW;
    const y = padding + innerH - (clampPercent(point.percentage) / 100) * innerH;
    return { x, y, ...point };
  });

  const line = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const area = `${padding},${height - padding} ${line} ${width - padding},${height - padding}`;

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-52 w-full"
        role="img"
        aria-label={t('dashboard.scoreTrendChartLabel')}
      >
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line
            key={f}
            x1={padding}
            x2={width - padding}
            y1={height - padding - innerH * f}
            y2={height - padding - innerH * f}
            style={{ stroke: 'var(--line)' }}
            strokeDasharray="4 4"
          />
        ))}
        {points.length > 1 && (
          <>
            <polygon points={area} fill="#6366f1" opacity="0.12" />
            <polyline
              points={line}
              fill="none"
              stroke="#6366f1"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {coords.map((c, i) => (
          <g key={i}>
            <circle cx={c.x} cy={c.y} r="5" fill="#6366f1" stroke="#fff" strokeWidth="2" />
            <text
              x={c.x}
              y={Math.max(c.y - 10, 12)}
              textAnchor="middle"
              fontSize="12"
              fontWeight="600"
              style={{ fill: 'var(--accent-ink)' }}
            >
              {clampPercent(c.percentage)}%
            </text>
          </g>
        ))}
      </svg>
      <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>
          {points[0].date ? formatDate(points[0].date) : t('dashboard.firstQuiz')}
        </span>
        <span>
          {points.length > 1 && points[points.length - 1].date
            ? formatDate(points[points.length - 1].date)
            : t('dashboard.latest')}
        </span>
      </div>
    </div>
  );
};

const ActivityCalendar = ({ activities }) => {
  const { t } = useTranslation();
  const days = useMemo(() => {
    const counts = new Map();
    (activities || []).forEach((a) => {
      const key = new Date(a.date).toDateString();
      counts.set(key, (counts.get(key) || 0) + 1);
    });

    const result = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // Last 84 days (12 weeks), oldest first.
    for (let i = 83; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      result.push({ date: d, count: counts.get(d.toDateString()) || 0 });
    }
    return result;
  }, [activities]);

  const levelColor = (count) => {
    if (count === 0) return 'bg-gray-100';
    if (count === 1) return 'bg-indigo-200';
    if (count === 2) return 'bg-indigo-400';
    return 'bg-primary';
  };

  if (!activities || activities.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-gray-500">
        {t('dashboard.activityCalendarEmpty')}
      </p>
    );
  }

  return (
    <div>
      <div className="grid grid-flow-col grid-rows-7 gap-1.5" aria-label={t('dashboard.activityCalendarLabel')}>
        {days.map(({ date, count }) => (
          <span
            key={date.toISOString()}
            title={count === 1 ? t('dashboard.activityDaySingular', { date: formatDate(date, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }), count }) : t('dashboard.activityDayPlural', { date: formatDate(date, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }), count })}
            className={`h-3.5 w-3.5 rounded-[3px] ${levelColor(count)}`}
          />
        ))}
      </div>
      <div className="mt-4 flex items-center justify-end gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <span>{t('dashboard.less')}</span>
        <span className="h-3 w-3 rounded-[3px] bg-gray-100" />
        <span className="h-3 w-3 rounded-[3px] bg-indigo-200" />
        <span className="h-3 w-3 rounded-[3px] bg-indigo-400" />
        <span className="h-3 w-3 rounded-[3px] bg-primary" />
        <span>{t('dashboard.more')}</span>
      </div>
    </div>
  );
};

const Dashboard = () => {
  const { t } = useTranslation();
  const DIFFICULTY_LABELS = { easy: t('quiz.beginner'), medium: t('quiz.intermediate'), hard: t('quiz.advanced') };
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const firstName = (user?.name || t('dashboard.learnerFallback')).trim().split(/\s+/)[0];
  const [stats, setStats] = useState({
    totalQuizzes: 0,
    totalQuizzesGenerated: 0,
    totalQuizzesAttempted: 0,
    qualifiedAssessments: 0,
    failedAssessments: 0,
    totalCertificatesEarned: 0,
    totalCorrect: 0,
    totalIncorrect: 0,
    highestPercentage: 0,
    lowestPercentage: 0,
    masteredTopics: 0,
    trackedTopics: 0,
    totalQuestionsAttempted: 0,
    totalTopicsCovered: 0,
    averagePercentage: 0,
    overallProgress: 0,
    weakTopics: [],
    strongTopics: [],
    recentAttempts: [],
    learningStreak: 0,
  });
  const [progressData, setProgressData] = useState({
    subjectProgress: [],
    topicProgress: [],
    scoreTrend: [],
    difficultyDistribution: { easy: 0, medium: 0, hard: 0 },
  });
  const [recommendations, setRecommendations] = useState([]);
  const [activities, setActivities] = useState([]);
  const [certificatesEarned, setCertificatesEarned] = useState(0);
  const [totalTopicsAvailable, setTotalTopicsAvailable] = useState(0);
  const [sourceTypePerformance, setSourceTypePerformance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [overviewRes, progressRes, recRes, activityRes, perfRes] = await Promise.all([
        api.get('/dashboard/overview'),
        api.get('/dashboard/progress'),
        api.get('/dashboard/recommendations'),
        api.get('/dashboard/activity'),
        api.get('/performance/overview'),
      ]);

      const overview = overviewRes.data.data || {};
      setStats({
        ...overview,
        learningStreak: perfRes.data.data?.learningStreak || 0,
      });
      setSourceTypePerformance(perfRes.data.data?.sourceTypePerformance || null);
      setProgressData({
        subjectProgress: [],
        topicProgress: [],
        scoreTrend: [],
        difficultyDistribution: { easy: 0, medium: 0, hard: 0 },
        ...(progressRes.data.data || {}),
      });
      setRecommendations(recRes.data.data || []);
      setActivities(activityRes.data.data || []);

      try {
        const certRes = await api.get('/certificates');
        setCertificatesEarned(certRes.data.data?.progress?.earned ?? (certRes.data.data?.certificates || []).length);
      } catch (e) {
        setCertificatesEarned(0);
      }

      // Real denominator for Topic Coverage: total topics across subjects.
      try {
        const subjectsRes = await api.get('/subjects');
        const subjects = subjectsRes.data.data || [];
        const topicLists = await Promise.all(
          subjects.map((s) =>
            api.get(`/subjects/${s._id}/topics`).catch(() => null)
          )
        );
        const total = topicLists.reduce(
          (sum, r) => sum + (r ? r.data.data?.length || 0 : 0),
          0
        );
        setTotalTopicsAvailable(total);
      } catch (e) {
        setTotalTopicsAvailable(0);
      }
    } catch (err) {
      setError(apiErrorMessage(err, {
        fallback: t('dashboard.loadFailedFallback'),
      }));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Refresh when returning to this tab/window (e.g. after submitting a
  // quiz in another tab) so statistics never look stale. No polling.
  useEffect(() => {
    const onFocus = () => fetchData();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [fetchData]);

  const topicCoverage = totalTopicsAvailable > 0
    ? clampPercent((stats.totalTopicsCovered / totalTopicsAvailable) * 100)
    : 0;

  const subjectProgressValue = useMemo(() => {
    const list = progressData.subjectProgress || [];
    if (list.length === 0) return 0;
    const totalAttempts = list.reduce((s, x) => s + (x.attempts || 0), 0);
    if (totalAttempts === 0) return 0;
    const weighted = list.reduce((s, x) => s + (x.averagePercentage || 0) * (x.attempts || 0), 0);
    return clampPercent(weighted / totalAttempts);
  }, [progressData.subjectProgress]);

  const statCards = [
    {
      title: t('dashboard.quizzesCompleted'),
      value: stats.totalQuizzesAttempted ?? stats.totalQuizzes,
      icon: BookOpen,
      color: 'bg-indigo-100 text-indigo-600',
      hint:
        stats.totalQuizzesGenerated !== undefined
          ? t('dashboard.quizzesGeneratedAllTime', { count: stats.totalQuizzesGenerated })
          : t('dashboard.allTime'),
    },
    {
      title: t('dashboard.questionsAttempted'),
      value: stats.totalQuestionsAttempted,
      icon: Activity,
      color: 'bg-blue-100 text-blue-600',
      hint: t('dashboard.acrossAllQuizzes'),
    },
    {
      title: t('dashboard.topicsCovered'),
      value: stats.totalTopicsCovered,
      icon: Target,
      color: 'bg-green-100 text-green-600',
      hint: totalTopicsAvailable > 0 ? t('dashboard.ofTotalTopics', { total: totalTopicsAvailable }) : t('dashboard.topicsPracticed'),
    },
    {
      title: t('dashboard.averageScore'),
      value: `${clampPercent(stats.averagePercentage)}%`,
      icon: BarChart3,
      color: 'bg-purple-100 text-purple-600',
      hint: t('dashboard.meanAcrossAttempts'),
    },
    {
      title: t('dashboard.certificatesEarned'),
      value: `${certificatesEarned}`,
      icon: Award,
      color: 'bg-amber-100 text-amber-700',
      hint: t('dashboard.certificatesHint'),
    },
    {
      title: t('dashboard.qualifiedTitle'),
      value: stats.qualifiedAssessments ?? 0,
      icon: CheckCircle,
      color: 'bg-green-100 text-green-700',
      hint: t('dashboard.finalizedAssessments'),
    },
    {
      title: t('dashboard.notYetQualified'),
      value: stats.failedAssessments ?? 0,
      icon: XCircle,
      color: 'bg-red-100 text-red-600',
      hint: t('dashboard.notQualifiedHint'),
    },
  ];

  const circularItems = [
    {
      title: t('dashboard.topicCoverage'),
      value: topicCoverage,
      color: '#10b981',
      label:
        totalTopicsAvailable > 0
          ? t('dashboard.coveredOfTotalTopics', { covered: stats.totalTopicsCovered, total: totalTopicsAvailable })
          : t('dashboard.topicsCoveredCount', { count: stats.totalTopicsCovered }),
    },
    {
      title: t('dashboard.overallProgress'),
      value: clampPercent(stats.overallProgress),
      color: '#6366f1',
      label:
        stats.trackedTopics > 0
          ? t('dashboard.masteredOfTrackedTopics', { mastered: stats.masteredTopics, tracked: stats.trackedTopics })
          : t('dashboard.completeQuizToStart'),
    },
    {
      title: t('dashboard.subjectProgress'),
      value: subjectProgressValue,
      color: '#f59e0b',
      label:
        progressData.subjectProgress.length > 0
          ? t('dashboard.subjectsCount', { count: progressData.subjectProgress.length })
          : t('dashboard.noSubjectsYet'),
    },
    {
      title: t('dashboard.certificateAchievement'),
      value: certificatesEarned > 0 ? 100 : 0,
      color: '#b45309',
      label: certificatesEarned === 1 ? t('dashboard.certificateEarnedSingular', { count: certificatesEarned }) : t('dashboard.certificatesEarnedPlural', { count: certificatesEarned }),
    },
  ];

  const difficulty = progressData.difficultyDistribution || { easy: 0, medium: 0, hard: 0 };
  const maxDifficulty = Math.max(1, difficulty.easy, difficulty.medium, difficulty.hard);
  const difficultyRows = [
    { label: t('quiz.beginner'), count: difficulty.easy, bar: 'bg-green-500' },
    { label: t('quiz.intermediate'), count: difficulty.medium, bar: 'bg-amber-500' },
    { label: t('quiz.advanced'), count: difficulty.hard, bar: 'bg-red-500' },
  ];

  const quickActions = [
    {
      label: t('quiz.generateQuiz'),
      description: t('dashboard.quickActionGenerateDesc'),
      to: '/quiz',
      icon: Target,
      color: 'bg-primary-50 text-primary-700 ring-primary-100',
    },
    {
      label: t('dashboard.askAiAssistant'),
      description: t('dashboard.quickActionAskAiDesc'),
      to: '/chat',
      icon: MessageCircle,
      color: 'bg-violet-50 text-violet-700 ring-violet-100',
    },
    {
      label: t('nav.learningResources'),
      description: t('dashboard.quickActionResourcesDesc'),
      to: '/learning-resources',
      icon: FileText,
      color: 'bg-cyan-50 text-cyan-700 ring-cyan-100',
    },
    {
      label: t('nav.myCertificates'),
      description: t('dashboard.quickActionCertificatesDesc'),
      to: '/certificates',
      icon: Award,
      color: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
    },
  ];

  if (loading) {
    return (
      <div className="space-y-6" aria-label={t('dashboard.loadingDashboardLabel')}>
        <div className="skeleton h-9 w-56 rounded-lg" />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="card p-5">
              <div className="skeleton mb-3 h-10 w-10 rounded-lg" />
              <div className="skeleton h-8 w-20 rounded" />
              <div className="skeleton mt-2 h-4 w-28 rounded" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="card flex flex-col items-center p-5">
              <div className="skeleton mb-4 h-4 w-28 rounded" />
              <div className="skeleton h-[132px] w-[132px] rounded-full" />
            </div>
          ))}
        </div>
        <p className="text-center text-sm text-gray-500">{t('dashboard.loadingDashboardText')}</p>
      </div>
    );
  }

  const isNewUser = !stats.totalQuizzes;

  return (
    <div className="animate-fade-up space-y-6">
      {/* Welcome panel (personalized with the signed-in learner's name) */}
      <section
        className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 via-navy-800 to-navy-950 p-6 text-white shadow-lift sm:p-8"
        aria-label={t('dashboard.welcomePanelLabel')}
      >
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary-500/30 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-56 w-56 rounded-full bg-secondary-500/25 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-indigo-200">
              {t('dashboard.learnerDashboard')}
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white sm:text-3xl">
              {t('dashboard.welcome', { name: firstName })}!
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-indigo-100 sm:text-[15px]">
              {t('dashboard.welcomeIntro')}
              {stats.learningStreak > 0 && (
                <span className="ml-2 inline-flex translate-y-[-1px] items-center gap-1 rounded-full bg-orange-400/20 px-2.5 py-0.5 text-xs font-semibold text-orange-200 ring-1 ring-orange-300/30">
                  <Flame size={12} /> {t('dashboard.streakDays', { count: stats.learningStreak })}
                </span>
              )}
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
            <Link to="/quiz" className="btn-primary px-6">
              {t('dashboard.startNewQuiz')} <ArrowRight size={17} className="ml-2" />
            </Link>
            <Link
              to="/chat"
              className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur transition-colors hover:bg-white/20"
            >
              <MessageCircle size={17} className="mr-2" /> {t('dashboard.askAiAssistant')}
            </Link>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <AlertCircle size={18} className="shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={fetchData} className="btn-secondary px-3 py-1.5 text-xs">
            {t('common.retryAction')}
          </button>
        </div>
      )}

      {/* New-user onboarding */}
      {isNewUser && !error && (
        <section className="card border-primary-100 bg-primary-50 p-6 sm:p-8" aria-label={t('nav.getStarted')}>
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-white">
              <GraduationCap size={28} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-bold text-gray-900">{t('dashboard.welcomeToArete')}</h3>
              <p className="mt-1 text-sm leading-relaxed text-gray-600">
                {t('dashboard.onboardingBody')}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <Link to="/quiz" className="btn-primary">
                {t('home.startLearning')}
              </Link>
              <Link to="/subjects" className="btn-secondary">
                {t('dashboard.browseSubjects')}
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Quick actions */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={t('dashboard.quickActionsLabel')}>
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.label}
              to={action.to}
              className="card card-hover group flex items-center gap-4 p-5"
            >
              <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ring-1 ${action.color}`}>
                <Icon size={22} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-[15px] font-semibold text-navy">
                  {action.label}
                </span>
                <span className="mt-0.5 block truncate text-xs text-slate-500">{action.description}</span>
              </span>
              <ArrowRight size={17} className="shrink-0 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-primary-600" />
            </Link>
          );
        })}
      </section>

      {/* Top statistics */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7">
        {statCards.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.title} className="card card-hover p-5">
              <div className="mb-3 flex items-center gap-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-black/5 ${stat.color}`}>
                  <Icon size={20} />
                </span>
                <span className="text-sm font-medium text-gray-500">{stat.title}</span>
              </div>
              <div className="font-display text-3xl font-bold text-navy">{stat.value}</div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{stat.hint}</p>
            </div>
          );
        })}
      </div>

      {/* Circular progress */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {circularItems.map((item) => (
          <div key={item.title} className="card p-5">
            <h3 className="mb-4 text-center text-sm font-semibold text-gray-700">{item.title}</h3>
            <div className="flex justify-center">
              <CircularProgress value={item.value} size={132} thickness={12} color={item.color} label={item.label} />
            </div>
          </div>
        ))}
      </div>

      {/* Normal vs document quiz performance (tracked separately) */}
      {sourceTypePerformance && (sourceTypePerformance.normal?.attempts > 0 || sourceTypePerformance.document?.attempts > 0) && (
        <section className="grid grid-cols-1 gap-5 sm:grid-cols-2" aria-label={t('dashboard.sourceTypePerformanceLabel')}>
          <div className="card p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <BookOpen size={17} className="text-primary-600" /> {t('dashboard.normalQuizPerformance')}
            </h3>
            <p className="mt-3 font-display text-3xl font-bold text-navy">
              {clampPercent(sourceTypePerformance.normal?.averagePercentage)}%
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t('dashboard.attemptCount', { count: sourceTypePerformance.normal?.attempts || 0 })}
            </p>
          </div>
          <div className="card p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <FileText size={17} className="text-cyan-600" /> {t('dashboard.documentQuizPerformance')}
            </h3>
            <p className="mt-3 font-display text-3xl font-bold text-navy">
              {clampPercent(sourceTypePerformance.document?.averagePercentage)}%
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t('dashboard.attemptCount', { count: sourceTypePerformance.document?.attempts || 0 })}
            </p>
          </div>
        </section>
      )}

      {/* Weak / strong / recommendations */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="card p-5" aria-label={t('nav.weakTopics')}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900">
              <AlertCircle size={20} className="text-red-500" /> {t('nav.weakTopics')}
            </h3>
            <Link to="/weak-topics" className="shrink-0 text-sm font-medium text-primaryDark hover:underline">
              {t('common.viewAll')}
            </Link>
          </div>
          {stats.weakTopics.length > 0 ? (
            <div className="space-y-3">
              {stats.weakTopics.map((topic) => (
                <div
                  key={topic.topicName || topic.name}
                  className="flex items-center gap-3 rounded-lg border border-red-100 bg-red-50 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <h4 className="truncate text-sm font-medium text-gray-900">{topic.topicName || topic.name}</h4>
                    <p className="text-xs text-red-600">{t('dashboard.percentAverage', { percent: clampPercent(topic.averagePercentage) })}</p>
                  </div>
                  <CircularProgress value={topic.averagePercentage} size={44} thickness={6} color="#ef4444" showLabel={false} />
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-green-100 bg-green-50 py-8 text-center">
              <CheckCircle size={32} className="mx-auto mb-3 text-green-500" />
              <p className="text-sm font-medium text-green-800">{t('dashboard.noWeakTopicsYet')}</p>
              <p className="mt-1 px-4 text-xs text-green-700">
                {isNewUser
                  ? t('dashboard.noWeakTopicsNewUser')
                  : t('dashboard.noWeakTopicsGreatWork')}
              </p>
            </div>
          )}
        </section>

        <section className="card p-5" aria-label={t('nav.strongTopics')}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900">
              <CheckCircle size={20} className="text-green-500" /> {t('nav.strongTopics')}
            </h3>
            <Link to="/strong-topics" className="shrink-0 text-sm font-medium text-primaryDark hover:underline">
              {t('common.viewAll')}
            </Link>
          </div>
          {stats.strongTopics.length > 0 ? (
            <div className="space-y-3">
              {stats.strongTopics.map((topic) => (
                <div
                  key={topic.topicName || topic.name}
                  className="flex items-center gap-3 rounded-lg border border-green-100 bg-green-50 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <h4 className="truncate text-sm font-medium text-gray-900">{topic.topicName || topic.name}</h4>
                    <p className="text-xs text-green-700">{t('dashboard.percentAverage', { percent: clampPercent(topic.averagePercentage) })}</p>
                  </div>
                  <CircularProgress value={topic.averagePercentage} size={44} thickness={6} color="#10b981" showLabel={false} />
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-gray-100 bg-gray-50 py-8 text-center">
              <TrendingUp size={32} className="mx-auto mb-3 text-slate-500 dark:text-slate-400" />
              <p className="px-4 text-sm text-gray-600">
                {t('dashboard.noStrongTopicsYet')}
              </p>
            </div>
          )}
        </section>

        <section className="card p-5" aria-label={t('dashboard.personalizedRecommendationsLabel')}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900">
              <Lightbulb size={20} className="text-yellow-500" /> {t('dashboard.recommendationsTitle')}
            </h3>
            <span className="flex shrink-0 items-center gap-3">
              <Link to="/learning-plan" className="text-sm font-medium text-primaryDark hover:underline">
                {t('nav.learningPlan')}
              </Link>
              <Link to="/learning-resources" className="text-sm font-medium text-primaryDark hover:underline">
                {t('dashboard.resources')}
              </Link>
            </span>
          </div>
          {recommendations.length > 0 ? (
            <div className="space-y-3">
              {recommendations.slice(0, 4).map((rec) => (
                <div key={rec._id} className="rounded-lg border border-yellow-100 bg-yellow-50 p-3">
                  <h4 className="text-sm font-medium text-gray-900">{rec.title}</h4>
                  <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-gray-600">{rec.explanation}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {rec.suggestedQuizDifficulty && (
                      <button
                        type="button"
                        onClick={() => {
                          const params = new URLSearchParams({ difficulty: rec.suggestedQuizDifficulty });
                          if (rec.topicId) params.set('topicId', rec.topicId);
                          else if (rec.subjectId) params.set('subjectId', rec.subjectId);
                          if (rec.topicName) params.set('topics', rec.topicName);
                          else if (rec.subjectName) params.set('subjectName', rec.subjectName);
                          navigate(`/quiz?${params.toString()}`);
                        }}
                        className="rounded bg-yellow-200 px-2 py-0.5 text-xs font-semibold text-yellow-900 hover:bg-yellow-300"
                      >
                        {t('dashboard.practiseLevel', { difficulty: DIFFICULTY_LABELS[rec.suggestedQuizDifficulty] || rec.suggestedQuizDifficulty })}
                      </button>
                    )}
                    <Link to="/learning-plan" className="rounded bg-white px-2 py-0.5 text-xs font-medium text-yellow-800 ring-1 ring-yellow-200 hover:bg-yellow-100">
                      {t('dashboard.viewStudyPlan')}
                    </Link>
                    <Link to="/learning-resources" className="rounded bg-white px-2 py-0.5 text-xs font-medium text-yellow-800 ring-1 ring-yellow-200 hover:bg-yellow-100">
                      {t('dashboard.resources')}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-gray-500">
              {t('dashboard.noRecommendationsYet')}
            </p>
          )}
        </section>
      </div>

      {/* Trend + difficulty */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-2" aria-label={t('dashboard.performanceTrendLabel')}>
          <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-gray-900">
            <TrendingUp size={20} className="text-primaryDark" /> {t('dashboard.performanceTrend')}
          </h3>
          <ScoreTrendChart points={progressData.scoreTrend} />
        </section>

        <section className="card p-5" aria-label={t('dashboard.difficultyPerformanceLabel')}>
          <h3 className="mb-4 text-lg font-bold text-gray-900">{t('dashboard.quizzesByDifficulty')}</h3>
          <div className="space-y-4">
            {difficultyRows.map((row) => (
              <div key={row.label}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="text-gray-700">{row.label}</span>
                  <span className="font-semibold text-gray-900">{row.count}</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-gray-200">
                  <div
                    className={`h-2.5 rounded-full ${row.bar} transition-all duration-500`}
                    style={{ width: `${Math.round((row.count / maxDifficulty) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {t('dashboard.difficultyCountsHint')}
          </p>
        </section>
      </div>

      {/* Subject progress + activity calendar */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="card p-5" aria-label={t('dashboard.subjectWiseProgressLabel')}>
          <h3 className="mb-4 text-lg font-bold text-gray-900">{t('dashboard.subjectProgress')}</h3>
          {progressData.subjectProgress.length > 0 ? (
            <div className="space-y-4">
              {progressData.subjectProgress.map((subj) => (
                <div key={subj.subjectId}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="truncate font-medium text-gray-700">{subj.subjectName}</span>
                    <span className="font-bold text-gray-900">{clampPercent(subj.averagePercentage)}%</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-gray-200">
                    <div
                      className="h-2.5 rounded-full bg-primary transition-all duration-500"
                      style={{ width: `${clampPercent(subj.averagePercentage)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-gray-500">
                    {subj.attempts === 1 ? t('dashboard.attemptSingular', { count: subj.attempts }) : t('dashboard.attemptPlural', { count: subj.attempts })}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-gray-500">
              {t('dashboard.noSubjectDataYet')}
            </p>
          )}
        </section>

        <section className="card p-5" aria-label={t('dashboard.activityCalendarLabel')}>
          <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-gray-900">
            <CalendarDays size={20} className="text-primaryDark" /> {t('dashboard.learningActivity')}
          </h3>
          <ActivityCalendar activities={activities} />
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">{t('dashboard.last12WeeksHint')}</p>
        </section>
      </div>

      {/* Recent attempts */}
      <section className="card p-5" aria-label={t('dashboard.recentQuizAttemptsLabel')}>
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900">
            <Clock size={20} className="text-gray-500" /> {t('dashboard.recentQuizAttempts')}
          </h3>
          <Link to="/quiz-history" className="shrink-0 text-sm font-medium text-primaryDark hover:underline">
            {t('common.viewAll')}
          </Link>
        </div>
        {stats.recentAttempts.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="pb-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('dashboard.topicColumn')}</th>
                  <th className="pb-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('dashboard.quizTypeColumn')}</th>
                  <th className="pb-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('quiz.difficulty')}</th>
                  <th className="pb-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('certificates.score')}</th>
                  <th className="pb-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('dashboard.dateColumn')}</th>
                </tr>
              </thead>
              <tbody>
                {stats.recentAttempts.map((attempt) => (
                  <tr key={attempt._id} className="border-b border-gray-50 transition-colors hover:bg-gray-50">
                    <td className="py-3 text-sm text-gray-700">{attempt.topics?.join(', ') || t('common.general')}</td>
                    <td className="py-3 text-sm">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${attempt.sourceType === 'document' ? 'bg-cyan-100 text-cyan-700' : 'bg-slate-100 text-slate-600'}`}>
                        {attempt.sourceType === 'document' ? t('dashboard.documentType') : t('dashboard.normalType')}
                      </span>
                    </td>
                    <td className="py-3 text-sm">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          attempt.difficulty === 'easy'
                            ? 'bg-green-100 text-green-700'
                            : attempt.difficulty === 'medium'
                              ? 'bg-yellow-100 text-yellow-700'
                              : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {DIFFICULTY_LABELS[attempt.difficulty] || attempt.difficulty}
                      </span>
                    </td>
                    <td className="py-3 text-sm font-semibold text-gray-900">
                      {attempt.score}/{attempt.totalQuestions} ({clampPercent(attempt.percentage)}%)
                    </td>
                    <td className="py-3 text-sm text-gray-500">
                      {formatDate(attempt.completedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-8 text-center">
            <p className="text-sm text-gray-500">{t('dashboard.noQuizAttemptsYet')}</p>
            <Link to="/quiz" className="mt-3 inline-block text-sm font-medium text-primaryDark hover:underline">
              {t('dashboard.takeFirstQuiz')} →
            </Link>
          </div>
        )}
      </section>
    </div>
  );
};

export default Dashboard;
