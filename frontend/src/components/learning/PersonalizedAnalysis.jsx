import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3, LineChart as LineChartIcon, Sparkles, Play, ExternalLink,
  Clock, CheckCircle2, AlertCircle, BookOpen, Youtube, ListChecks,
  TrendingUp, TrendingDown, Loader2, Target,
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, Cell,
} from 'recharts';
import api, { apiErrorMessage, API_TIMEOUTS } from '../../services/api';
import { useTheme } from '../../context/ThemeContext';
import { useTranslation } from 'react-i18next';
import { formatDate, formatNumber, formatPercent } from '../../utils/format';

const CLASS_COLORS = {
  strong: '#16a34a',
  moderate: '#eab308',
  weak: '#dc2626',
  'insufficient-data': '#9ca3af',
};

const CLASS_BADGE = {
  strong: 'bg-green-100 text-green-700',
  moderate: 'bg-yellow-100 text-yellow-800',
  weak: 'bg-red-100 text-red-700',
  'insufficient-data': 'bg-gray-100 text-gray-600',
};

const shortDate = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : formatDate(v, { month: 'short', day: 'numeric' });
};

const ChartEmpty = ({ message }) => (
  <div className="flex h-full min-h-[160px] flex-col items-center justify-center text-slate-500 dark:text-slate-400">
    <BarChart3 size={28} className="mb-2" />
    <p className="px-4 text-center text-sm">{message}</p>
  </div>
);

const planProgress = (plan) => {
  let total = 0; let done = 0;
  (plan?.days || []).forEach((d) => (d.tasks || []).forEach((t) => { total += 1; if (t.completed) done += 1; }));
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
};

/**
 * Shared personalized-analysis view used by both the quiz Result page and
 * the dedicated Learning Plan page. Data is the backend LearningAnalysis
 * document (server-computed from stored answers — never client scores).
 * Task completion is persisted via PUT /recommendations/learning-plan/...
 * and "Practice Weak Topics" generates a fresh quiz server-side.
 */
const PersonalizedAnalysis = ({ analysis, showPractice = true }) => {
  const { t } = useTranslation();
  const classLabel = {
    strong: t('learning.classStrong'),
    moderate: t('learning.classModerate'),
    weak: t('learning.classWeakTopic'),
    'insufficient-data': t('learning.classInsufficientData'),
  };
  const difficultyLabelFor = (value) => {
    const normalized = typeof value === 'string' ? value.toLowerCase() : value;
    if (normalized === 'easy' || normalized === 'beginner') return t('quiz.beginner');
    if (normalized === 'medium' || normalized === 'intermediate') return t('quiz.intermediate');
    if (normalized === 'hard' || normalized === 'advanced') return t('quiz.advanced');
    return value;
  };
  const trendLabelFor = (value) => {
    if (value === 'improving') return t('learning.trendImproving');
    if (value === 'declining') return t('learning.trendDeclining');
    if (value === 'stable') return t('learning.trendStable');
    return value;
  };
  const { isDark } = useTheme();
  const chart = isDark ? { grid: '#2c3d63', tick: '#cbd5e1', tooltipStyle: { backgroundColor: '#16223c', border: '1px solid #2c3d63', borderRadius: 12, color: '#e2e8f0' } } : { grid: '#e2e8f0', tick: '#64748b', tooltipStyle: { backgroundColor: '#ffffff', border: '1px solid #dbe3f0', borderRadius: 12, color: '#0f172a' } };
  const navigate = useNavigate();
  const [localAnalysis, setLocalAnalysis] = useState(analysis || null);
  const [togglingTaskId, setTogglingTaskId] = useState(null);
  const [taskError, setTaskError] = useState('');
  const [practicing, setPracticing] = useState(false);
  const [practiceError, setPracticeError] = useState('');

  useEffect(() => { setLocalAnalysis(analysis || null); }, [analysis]);

  if (!localAnalysis) return null;

  const a = localAnalysis;
  const topics = a.topicWisePerformance || [];
  const difficulties = a.difficultyWisePerformance || [];
  const trendPoints = (a.historyContext?.scoreTrend || []).map((p, i) => ({
    label: p.completedAt ? shortDate(p.completedAt) : `#${i + 1}`,
    percentage: p.percentage,
  }));
  const focusTopics = (a.recommendations || topics.filter((t) => (t.recommendedResources || []).length > 0))
    .map((r) => topics.find((t) => t.topic === r.topic) || r);
  const hasFocus = focusTopics.length > 0;
  const progress = planProgress(a.generatedStudyPlan);

  const toggleTask = async (task, completed) => {
    if (!a._id || togglingTaskId) return;
    setTogglingTaskId(task.taskId);
    setTaskError('');
    const apply = (value) => setLocalAnalysis((prev) => ({
      ...prev,
      generatedStudyPlan: {
        ...prev.generatedStudyPlan,
        days: (prev.generatedStudyPlan?.days || []).map((d) => ({
          ...d,
          tasks: (d.tasks || []).map((t) => (t.taskId === task.taskId
            ? { ...t, completed: value, completedAt: value ? new Date().toISOString() : null }
            : t)),
        })),
      },
    }));
    apply(completed);
    try {
      const res = await api.put(`/recommendations/learning-plan/${a._id}/tasks/${task.taskId}`, { completed });
      if (res.data?.data?.studyPlan) {
        setLocalAnalysis((prev) => ({ ...prev, generatedStudyPlan: res.data.data.studyPlan }));
      }
    } catch (err) {
      apply(!completed);
      setTaskError(apiErrorMessage(err, { fallback: t('learning.taskSaveError') }));
    } finally {
      setTogglingTaskId(null);
    }
  };

  const practiceWeakTopics = async () => {
    setPracticing(true);
    setPracticeError('');
    try {
      const res = await api.post(
        '/quizzes/practice-weak-topics',
        { difficulty: a.difficulty || 'easy' },
        { timeout: API_TIMEOUTS.generation }
      );
      const quizId = res.data?.data?.quizId;
      if (quizId) navigate(`/quiz/attempt/${quizId}`);
      else setPracticeError(t('learning.practiceQuizNoIdError'));
    } catch (err) {
      setPracticeError(apiErrorMessage(err, { fallback: t('learning.practiceQuizError') }));
    } finally {
      setPracticing(false);
    }
  };

  const scrollToPlan = () => {
    document.getElementById('personalized-study-plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-6">
      {/* Summary + actions */}
      <section className="card border border-primary-100 bg-primary-50 p-5" aria-label={t('learning.ariaAnalysisSummary')}>
        <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900">
          <Sparkles size={20} className="text-primary-600" /> {t('learning.analysisTitle')}
        </h3>
        {a.performanceSummary && <p className="mt-2 text-sm leading-relaxed text-gray-700">{a.performanceSummary}</p>}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
          {a.overallPerformance && (
            <span>
              {t('learning.analysisCounts', {
                correct: formatNumber(a.overallPerformance.correctAnswers ?? 0),
                incorrect: formatNumber(a.overallPerformance.incorrectAnswers ?? 0),
                unanswered: formatNumber(a.overallPerformance.unansweredAnswers ?? 0),
              })}
              {(a.overallPerformance.pendingAnswers || 0) > 0 && <> · {t('learning.pendingEvaluation', { count: formatNumber(a.overallPerformance.pendingAnswers) })}</>}
            </span>
          )}
          {a.historyContext?.trendDirection && a.historyContext.trendDirection !== 'insufficient-data' && (
            <span className="inline-flex items-center gap-1">
              {a.historyContext.trendDirection === 'declining'
                ? <TrendingDown size={13} className="text-red-500" />
                : <TrendingUp size={13} className="text-green-600" />}
              {t('learning.overallTrend', { direction: trendLabelFor(a.historyContext.trendDirection) })}
              {a.historyContext.trendDeltaPercent !== null && a.historyContext.trendDeltaPercent !== undefined
                ? ` ${t('learning.trendDelta', { value: `${a.historyContext.trendDeltaPercent > 0 ? '+' : ''}${formatNumber(a.historyContext.trendDeltaPercent)}` })}` : ''}
            </span>
          )}
        </div>
        {a.clusterInfo?.note && (
          <p className="mt-3 rounded-lg border border-primary-100 bg-white/70 px-3 py-2 text-xs leading-relaxed text-gray-600">
            <strong>{t('learning.learningPatternLabel')}</strong>{' '}
            {a.clusterInfo.status === 'assigned' && a.clusterInfo.clusterLabel
              ? `${a.clusterInfo.clusterLabel} — `
              : ''}
            {a.clusterInfo.note}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={scrollToPlan} className="btn-primary px-4 py-2 text-sm">
            <BookOpen size={16} className="mr-2" /> {t('home.startLearning')}
          </button>
          {showPractice && hasFocus && (
            <button
              type="button"
              onClick={practiceWeakTopics}
              disabled={practicing}
              className="btn-secondary px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
            >
              {practicing
                ? <><Loader2 size={16} className="mr-2 animate-spin" /> {t('learning.generatingPracticeQuiz')}</>
                : <><Play size={16} className="mr-2" /> {t('learning.practiceWeakTopics')}</>}
            </button>
          )}
        </div>
        {practiceError && (
          <p role="alert" className="mt-3 flex items-center gap-1.5 text-sm text-red-600">
            <AlertCircle size={15} /> {practiceError}
          </p>
        )}
      </section>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="card p-5" aria-label={t('learning.ariaAccuracyByTopic')}>
          <h3 className="mb-1 flex items-center gap-2 font-bold text-gray-900"><BarChart3 size={18} className="text-primaryDark" /> {t('learning.accuracyByTopic')}</h3>
          <p className="mb-3 text-xs text-gray-500">{t('learning.accuracyByTopicLegend')}</p>
          {topics.length > 0 ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topics} margin={{ top: 8, right: 8, left: -18, bottom: 24 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="topic" tick={{ fontSize: 11, fill: chart.tick }} interval={0} angle={-18} textAnchor="end" height={52} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: chart.tick }} />
                  <Tooltip contentStyle={chart.tooltipStyle} labelStyle={{ color: chart.tick }} itemStyle={{ color: chart.tick }} formatter={(value, name, item) => [`${formatPercent(value / 100)} (${classLabel[item?.payload?.classification] || ''})`, t('learning.accuracyLabel')]} />
                  <Bar dataKey="accuracy" radius={[6, 6, 0, 0]}>
                    {topics.map((t) => <Cell key={t.topic} fill={CLASS_COLORS[t.classification] || CLASS_COLORS['insufficient-data']} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <ChartEmpty message={t('learning.noTopicDataEmpty')} />}
        </section>

        <section className="card p-5" aria-label={t('learning.ariaAccuracyByDifficulty')}>
          <h3 className="mb-1 flex items-center gap-2 font-bold capitalize text-gray-900"><Target size={18} className="text-primaryDark" /> {t('learning.accuracyByDifficulty')}</h3>
          <p className="mb-3 text-xs text-gray-500">{t('learning.accuracyByDifficultyBody')}</p>
          {difficulties.length > 0 ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={difficulties} margin={{ top: 8, right: 8, left: -18, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="difficulty" tick={{ fontSize: 12, fill: chart.tick }} tickFormatter={difficultyLabelFor} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: chart.tick }} />
                  <Tooltip contentStyle={chart.tooltipStyle} labelStyle={{ color: chart.tick }} itemStyle={{ color: chart.tick }} formatter={(value) => [formatPercent(value / 100), t('learning.accuracyLabel')]} />
                  <Bar dataKey="accuracy" radius={[6, 6, 0, 0]} fill="#6366f1" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <ChartEmpty message={t('learning.noDifficultyBreakdownEmpty')} />}
        </section>

        <section className="card p-5" aria-label={t('learning.ariaScoreTrendChart')}>
          <h3 className="mb-1 flex items-center gap-2 font-bold text-gray-900"><LineChartIcon size={18} className="text-primaryDark" /> {t('learning.scoreTrendTitle')}</h3>
          <p className="mb-3 text-xs text-gray-500">{t('learning.scoreTrendBody')}</p>
          {trendPoints.length >= 2 ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendPoints} margin={{ top: 8, right: 8, left: -18, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chart.grid} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: chart.tick }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: chart.tick }} />
                  <Tooltip contentStyle={chart.tooltipStyle} labelStyle={{ color: chart.tick }} itemStyle={{ color: chart.tick }} formatter={(value) => [formatPercent(value / 100), t('certificates.score')]} />
                  <Line type="monotone" dataKey="percentage" stroke="#6366f1" strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <ChartEmpty message={t('learning.scoreTrendEmptyPersonalized')} />}
        </section>
      </div>

      {/* Classification summary */}
      <section className="card p-5" aria-label={t('learning.ariaStrongWeakTopics')}>
        <h3 className="mb-4 font-bold text-gray-900">{t('learning.topicClassification')}</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[
            [t('learning.strongTopicsPlural'), a.strongTopics, 'bg-green-100 text-green-700'],
            [t('learning.moderateTopicsPlural'), a.moderateTopics, 'bg-yellow-100 text-yellow-800'],
            [t('learning.weakTopicsPlural'), a.weakTopics, 'bg-red-100 text-red-700'],
            [t('learning.needsMoreEvidence'), a.insufficientDataTopics, 'bg-gray-100 text-gray-600'],
          ].map(([label, list, cls]) => (
            <div key={label} className="rounded-lg border border-gray-100 bg-gray-50 p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{label} ({formatNumber((list || []).length)})</p>
              {(list || []).length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {list.map((topicName) => <span key={topicName} className={`rounded-md px-2 py-0.5 text-xs font-medium ${cls}`}>{topicName}</span>)}
                </div>
              ) : <p className="text-sm text-slate-500 dark:text-slate-400">{t('learning.noneInThisQuiz')}</p>}
            </div>
          ))}
        </div>
        <div className="mt-4 space-y-2">
          {topics.map((topicRow) => (
            <div key={topicRow.topic} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-100 px-3 py-2 text-sm">
              <span className="font-medium text-gray-900">{topicRow.topic}</span>
              <span className={`rounded px-2 py-0.5 text-xs font-semibold ${CLASS_BADGE[topicRow.classification] || CLASS_BADGE['insufficient-data']}`}>
                {classLabel[topicRow.classification] || topicRow.classification}
              </span>
              <span className="text-gray-600">{t('learning.topicAccuracyLine', { accuracy: formatPercent(topicRow.accuracy / 100), correct: formatNumber(topicRow.correctAnswers), total: formatNumber(topicRow.totalQuestions), evaluated: formatNumber(topicRow.evaluatedQuestions) })}</span>
              {topicRow.previousAccuracy !== null && topicRow.previousAccuracy !== undefined && (
                <span className={topicRow.accuracyDelta >= 0 ? 'text-green-600' : 'text-red-600'}>
                  {t('learning.deltaVsPrevious', { arrow: topicRow.accuracyDelta >= 0 ? '▲' : '▼', delta: `${topicRow.accuracyDelta >= 0 ? '+' : ''}${formatNumber(topicRow.accuracyDelta)}`, previous: formatPercent(topicRow.previousAccuracy / 100) })}
                </span>
              )}
              {topicRow.classification === 'insufficient-data' && (
                <span className="text-xs text-gray-500">{t('learning.tooFewEvaluated')}</span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Patterns */}
      {(a.identifiedPatterns || []).length > 0 && (
        <section className="card p-5" aria-label={t('learning.ariaDetectedPatterns')}>
          <h3 className="mb-3 flex items-center gap-2 font-bold text-gray-900"><AlertCircle size={18} className="text-amber-500" /> {t('learning.patternsDetected')}</h3>
          <ul className="space-y-2">
            {a.identifiedPatterns.map((p, i) => (
              <li key={`${p.type}-${i}`} className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <Sparkles size={15} className="mt-0.5 shrink-0" /> <span>{p.message}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* Recommendations per focus topic */}
      {focusTopics.length > 0 && (
        <section className="space-y-4" aria-label={t('learning.ariaRecommendedResources')}>
          <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900">
            <BookOpen size={20} className="text-primaryDark" /> {t('learning.recommendedResourcesVideos')}
          </h3>
          {focusTopics.map((focusTopic) => (
            <article key={focusTopic.topic} className="card space-y-4 p-5">
              <div>
                <h4 className="flex flex-wrap items-center gap-2 font-bold text-gray-900">
                  {focusTopic.topic}
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${CLASS_BADGE[focusTopic.classification] || CLASS_BADGE.weak}`}>
                    {classLabel[focusTopic.classification] || focusTopic.classification}
                  </span>
                  <span className="text-sm font-medium text-gray-500">{t('learning.topicAccuracyPercent', { accuracy: formatPercent(focusTopic.accuracy / 100) })}</span>
                </h4>
                {focusTopic.whyImprovementNeeded && <p className="mt-1 text-sm leading-relaxed text-gray-600">{focusTopic.whyImprovementNeeded}</p>}
                {(focusTopic.conceptsToRevise || []).length > 0 && (
                  <p className="mt-1 text-xs text-gray-500">
                    {t('learning.conceptsToReviseLabel')} {focusTopic.conceptsToRevise.join(', ')}
                  </p>
                )}
                {(focusTopic.learningSequence || []).length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('learning.suggestedLearningSequence')}</p>
                    <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-sm text-gray-600">
                      {focusTopic.learningSequence.map((step) => <li key={step}>{step}</li>)}
                    </ol>
                  </div>
                )}
                {focusTopic.practiceActivity && <p className="mt-2 text-sm text-gray-600"><strong>{t('learning.practiceLabel')}</strong> {focusTopic.practiceActivity}</p>}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {(focusTopic.recommendedResources || []).map((r) => (
                  <div key={r.url} className="rounded-lg border border-gray-100 bg-gray-50 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <h5 className="text-sm font-semibold text-gray-900">{r.title}</h5>
                      {r.verificationStatus === 'search-suggestion' && (
                        <span className="shrink-0 rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600">{t('learning.searchGuide')}</span>
                      )}
                    </div>
                    {r.description && <p className="mt-1 text-xs leading-relaxed text-gray-600">{r.description}</p>}
                    {r.reason && <p className="mt-1 text-xs text-gray-500"><em>{r.reason}</em></p>}
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500">
                      {r.source && <span>{t('learning.sourceWithValue', { source: r.source })}</span>}
                      <span className="capitalize">{t('learning.levelWithValue', { level: difficultyLabelFor(r.difficultyLabel || r.difficulty) || t('quiz.beginner') })}</span>
                      {r.durationMinutes ? <span className="inline-flex items-center gap-1"><Clock size={12} /> {t('learning.minutesApprox', { count: formatNumber(r.durationMinutes) })}</span> : null}
                    </div>
                    <a href={r.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primaryDark hover:underline">
                      {t('learning.openResourceLower')} <ExternalLink size={14} />
                    </a>
                  </div>
                ))}
              </div>

              {(focusTopic.recommendedVideos || []).length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    {t('learning.videosForTopic', { topic: focusTopic.topic })}
                    {(focusTopic.videoSource === 'search-suggestions' || (focusTopic.recommendedVideos || [])[0]?.kind === 'search-suggestion') && (
                      <span className="ml-2 normal-case text-slate-500 dark:text-slate-400">{t('learning.youtubeSearchSuggestionsNote')}</span>
                    )}
                  </p>
                  {focusTopic.videoNotice && <p className="mt-1 text-xs text-gray-500">{focusTopic.videoNotice}</p>}
                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {(focusTopic.recommendedVideos || []).map((v) => (
                      <a key={v.url} href={v.url} target="_blank" rel="noreferrer" className="group overflow-hidden rounded-lg border border-gray-100 bg-gray-50 hover:shadow-md">
                        {v.thumbnail ? (
                          <img src={v.thumbnail} alt="" className="h-28 w-full object-cover" loading="lazy" />
                        ) : (
                          <div className="flex h-28 items-center justify-center bg-red-50 text-red-500"><Youtube size={36} /></div>
                        )}
                        <div className="p-3">
                          <p className="line-clamp-2 text-sm font-semibold text-gray-900 group-hover:underline">{v.title}</p>
                          <p className="mt-1 text-xs text-gray-500">
                            {v.channelName}{v.durationMinutes ? ` · ${t('learning.minutesCount', { count: formatNumber(v.durationMinutes) })}` : ''}
                            {v.kind === 'search-suggestion' ? ` · ${t('learning.youtubeSearchSuffix')}` : ''}
                          </p>
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ))}
        </section>
      )}

      {/* Study plan */}
      <section id="personalized-study-plan" className="card p-5" aria-label={t('learning.ariaStudyPlan')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900">
            <ListChecks size={20} className="text-primaryDark" /> {t('learning.studyPlanTitle')}
          </h3>
          <span className="text-sm text-gray-500">
            {t('learning.tasksDone', { done: formatNumber(progress.done), total: formatNumber(progress.total), percent: formatPercent(progress.percent / 100) })}
          </span>
        </div>
        <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-valuenow={progress.percent} aria-valuemin="0" aria-valuemax="100">
          <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${progress.percent}%` }} />
        </div>
        {taskError && <p role="alert" className="mt-2 text-sm text-red-600">{taskError}</p>}
        <div className="mt-4 space-y-4">
          {((a.generatedStudyPlan?.days) || []).map((day) => (
            <div key={day.day} className="rounded-lg border border-gray-100 bg-gray-50 p-4">
              <h4 className="flex flex-wrap items-center gap-2 text-sm font-bold text-gray-900">
                {t('learning.dayLabel', { day: formatNumber(day.day) })} {day.title}
                <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-500"><Clock size={12} /> {t('learning.minutesCount', { count: formatNumber(day.estimatedMinutes) })}</span>
              </h4>
              <ul className="mt-3 space-y-2">
                {(day.tasks || []).map((task) => (
                  <li key={task.taskId} className="flex items-start gap-3 rounded-md bg-white px-3 py-2 shadow-sm">
                    <input
                      type="checkbox"
                      checked={Boolean(task.completed)}
                      disabled={togglingTaskId === task.taskId}
                      onChange={(e) => toggleTask(task, e.target.checked)}
                      aria-label={task.completed ? t('learning.markTaskIncompleteAria', { title: task.title }) : t('learning.markTaskCompleteAria', { title: task.title })}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-green-600"
                    />
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm ${task.completed ? 'text-slate-500 dark:text-slate-400 line-through' : 'font-medium text-gray-900'}`}>
                        {task.title}
                        {task.completed && <CheckCircle2 size={14} className="ml-1.5 inline text-green-600" />}
                      </p>
                      {task.description && <p className="text-xs text-gray-500">{task.description}</p>}
                      <p className="mt-0.5 text-xs capitalize text-slate-500 dark:text-slate-400">
                        {task.type}{task.estimatedMinutes ? ` · ${t('learning.minutesApprox', { count: formatNumber(task.estimatedMinutes) })}` : ''}
                        {task.url ? (
                          <> · <a href={task.url} target="_blank" rel="noreferrer" className="font-medium text-primaryDark hover:underline">{t('learning.openLink')}</a></>
                        ) : null}
                      </p>
                    </div>
                    {togglingTaskId === task.taskId && <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin text-slate-500 dark:text-slate-400" />}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {((a.generatedStudyPlan?.days) || []).length === 0 && (
            <p className="text-sm text-gray-500">{t('learning.noStudyPlanTasks')}</p>
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={scrollToPlan} className="btn-outline px-4 py-2 text-sm">
            <BookOpen size={15} className="mr-2" /> {t('learning.continueInStudyPlan')}
          </button>
          {showPractice && hasFocus && (
            <button type="button" onClick={practiceWeakTopics} disabled={practicing} className="btn-primary px-4 py-2 text-sm disabled:opacity-60">
              {practicing ? <><Loader2 size={15} className="mr-2 animate-spin" /> {t('learning.generating')}</> : <><Play size={15} className="mr-2" /> {t('learning.practiceWeakTopics')}</>}
            </button>
          )}
        </div>
      </section>
    </div>
  );
};

export default PersonalizedAnalysis;
