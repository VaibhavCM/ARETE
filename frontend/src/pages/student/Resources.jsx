import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api, { apiErrorMessage, API_TIMEOUTS } from '../../services/api';
import {
  ArrowLeft,
  FileText,
  Lightbulb,
  ChevronRight,
  ExternalLink,
  Clock,
  Loader2,
  AlertCircle,
  ListChecks,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../utils/format';

const Resources = () => {
  const { t } = useTranslation();
  const difficultyLabels = { easy: t('quiz.beginner'), medium: t('quiz.intermediate'), hard: t('quiz.advanced') };
  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState('');
  const navigate = useNavigate();

  const fetchResources = async () => {
    try {
      const response = await api.get('/resources');
      setResources(response.data.data || []);
    } catch (error) {
      console.error('Failed to load resources:', error);
    } finally {
      setLoading(false);
    }
  };

  // Real generation, in priority order:
  // 1) Regenerate the personalized analysis for the latest attempt
  //    (idempotent server-side; persists level-matched search-guide
  //    resources for weak/moderate topics, including custom topics).
  // 2) For catalog weak topics, use the existing AI resource generator.
  // 3) Otherwise send the learner to take a quiz first.
  const generateResources = async () => {
    setGenerating(true);
    setGenerateError('');
    try {
      const latestRes = await api.get('/recommendations/latest-analysis');
      const latest = latestRes.data.data;
      if (latest?.quizAttemptId) {
        await api.post(`/performance/analysis/${latest.quizAttemptId}/generate`, {}, { timeout: API_TIMEOUTS.ai });
        await fetchResources();
        return;
      }

      const weakRes = await api.get('/performance/weak-topics');
      const weak = (weakRes.data.data || []).find((t) => t.subjectId && t.topicId);
      if (weak) {
        await api.post('/resources/generate', {
          subjectId: weak.subjectId,
          topicId: weak.topicId,
          weakConcepts: weak.weakConcepts || [],
          difficulty: weak.currentLevel || 'easy',
        }, { timeout: API_TIMEOUTS.ai });
        await fetchResources();
        return;
      }

      navigate('/quiz');
    } catch (error) {
      setGenerateError(apiErrorMessage(error, { fallback: t('learning.generateResourcesError') }));
    } finally {
      setGenerating(false);
    }
  };

  useEffect(() => {
    fetchResources();
  }, []);

  const resourceTypeLabels = {
    explanation: t('learning.resourceTypeExplanation'),
    summary: t('learning.resourceTypeSummary'),
    'solved-example': t('learning.resourceTypeSolvedExample'),
    'practice-question': t('learning.resourceTypePracticeQuestion'),
    formula: t('learning.resourceTypeFormula'),
    'revision-note': t('learning.resourceTypeRevisionNote'),
    'related-concept': t('learning.resourceTypeRelatedConcept'),
    exercise: t('learning.resourceTypeExercise'),
    'search-guide': t('learning.resourceTypeSearchGuide'),
    tutorial: t('learning.resourceTypeTutorial'),
    article: t('learning.resourceTypeArticle'),
    video: t('learning.resourceTypeVideo'),
    documentation: t('learning.resourceTypeDocumentation'),
  };

  const resourceTypeColors = {
    explanation: 'bg-blue-100 text-blue-600',
    'solved-example': 'bg-green-100 text-green-600',
    'practice-question': 'bg-purple-100 text-purple-600',
    formula: 'bg-orange-100 text-orange-600',
    'revision-note': 'bg-indigo-100 text-indigo-600',
    exercise: 'bg-pink-100 text-pink-600',
    summary: 'bg-gray-100 text-gray-600',
    'related-concept': 'bg-yellow-100 text-yellow-600',
    'search-guide': 'bg-cyan-100 text-cyan-700',
    tutorial: 'bg-teal-100 text-teal-700',
    article: 'bg-sky-100 text-sky-700',
    video: 'bg-red-100 text-red-600',
    documentation: 'bg-violet-100 text-violet-700',
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-96">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
      </div>
    );
  }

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

      <div className="card p-5 sm:p-6">
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-navy">{t('nav.learningResources')}</h1>
            <p className="mt-1 text-slate-600">
              {t('learning.resourcesSubtitle')}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link to="/learning-plan" className="btn-outline">
              <ListChecks size={18} className="mr-2" /> {t('nav.learningPlan')}
            </Link>
            <button
              onClick={generateResources}
              disabled={generating}
              className="btn-primary disabled:opacity-60"
            >
              {generating ? <><Loader2 size={18} className="mr-2 animate-spin" /> {t('learning.generating')}</> : <><Lightbulb size={18} className="mr-2" /> {t('learning.generateResources')}</>}
            </button>
          </div>
        </div>

        {generateError && (
          <p role="alert" className="mb-4 flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            <AlertCircle size={15} /> {generateError}
          </p>
        )}

        {resources.length > 0 ? (
          <div className="space-y-4">
            {resources.map((resource) => (
              <div key={resource._id} className="card card-hover p-5 sm:p-6">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${resourceTypeColors[resource.resourceType] || 'bg-gray-100 text-gray-600'}`}>
                      {resourceTypeLabels[resource.resourceType] || resource.resourceType}
                    </span>
                    {resource.aiGenerated && (
                      <span className="text-xs font-medium px-2 py-0.5 bg-primary-100 text-primary-700 rounded">
                        {t('learning.aiGenerated')}
                      </span>
                    )}
                    {resource.verificationStatus === 'search-suggestion' && (
                      <span className="text-xs font-medium px-2 py-0.5 bg-gray-100 text-gray-600 rounded" title={t('learning.searchGuideTitle')}>
                        {t('learning.searchGuide')}
                      </span>
                    )}
                    {resource.verificationStatus === 'verified' && (
                      <span className="text-xs font-medium px-2 py-0.5 bg-green-100 text-green-700 rounded">{t('learning.verified')}</span>
                    )}
                  </div>
                  {resource.topicName && <span className="text-xs text-gray-500">{resource.topicName}</span>}
                </div>
                <h3 className="text-lg font-bold text-gray-900 mb-2">{resource.title}</h3>
                <div className="prose-sm text-gray-600 mb-4">
                  {(resource.description || resource.content || '').substring(0, 300)}{(resource.description || resource.content || '').length > 300 ? '...' : ''}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap gap-x-3 text-xs text-gray-500">
                    <span>{t('learning.difficultyWithValue', { level: difficultyLabels[resource.difficulty] || resource.difficulty })}</span>
                    {resource.source && <span>{t('learning.sourceWithValue', { source: resource.source })}</span>}
                    {resource.durationMinutes ? <span className="inline-flex items-center gap-1"><Clock size={12} /> {t('learning.minutesApprox', { count: formatNumber(resource.durationMinutes) })}</span> : null}
                  </span>
                  {resource.url ? (
                    <a href={resource.url} target="_blank" rel="noreferrer" className="text-sm text-primaryDark hover:underline flex items-center gap-1">
                      {t('learning.openResource')} <ExternalLink size={14} />
                    </a>
                  ) : (
                    <Link to="/weak-topics" className="text-sm text-primaryDark hover:underline flex items-center gap-1">
                      {t('learning.viewFull')} <ChevronRight size={14} />
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-12">
            <div className="w-16 h-16 bg-gray-100 text-gray-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <FileText size={32} />
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-2">{t('learning.noResourcesYetTitle')}</h3>
            <p className="text-gray-600 mb-6">
              {t('learning.noResourcesYetBody')}
            </p>
            <div className="flex gap-3 justify-center">
              <button onClick={generateResources} disabled={generating} className="btn-primary disabled:opacity-60">
                {generating ? <><Loader2 size={16} className="mr-2 animate-spin" /> {t('learning.generating')}</> : t('learning.generateResources')}
              </button>
              <Link to="/quiz" className="btn-outline">
                {t('learning.takeAQuiz')}
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Resources;
