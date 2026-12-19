import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import {
  ArrowLeft,
  Target,
  Play,
  BookOpen,
  Lightbulb,
  ChevronRight,
  AlertCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, formatNumber, formatPercent } from '../../utils/format';

const WeakTopics = () => {
  const { t } = useTranslation();
  const difficultyLabel = (level) => {
    if (level === 'easy') return t('quiz.beginner');
    if (level === 'medium') return t('quiz.intermediate');
    if (level === 'hard') return t('quiz.advanced');
    return level;
  };
  const [weakTopics, setWeakTopics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const fetchWeakTopics = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/performance/weak-topics');
      setWeakTopics(response.data.data || []);
    } catch (error) {
      console.error('Failed to load weak topics:', error);
      setError(error.response?.data?.error || t('dashboard.loadFailedFallback'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWeakTopics();
  }, []);

  // "Practice This Topic": pre-fill the generator with this exact topic.
  // Catalog topics travel by id; custom topics travel by name.
  const generateQuizForTopic = (topic, difficulty = 'easy') => {
    const params = new URLSearchParams({ difficulty });
    if (topic.subjectId) params.set('subjectId', topic.subjectId);
    else if (topic.subjectName) params.set('subjectName', topic.subjectName);
    if (topic.topicId) params.set('topicId', topic.topicId);
    else if (topic.topicName) params.set('topics', topic.topicName);
    navigate(`/quiz?${params.toString()}`);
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

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" className="font-semibold underline" onClick={fetchWeakTopics}>
            {t('common.retry')}
          </button>
        </div>
      )}

      <div className="card p-5">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{t('nav.weakTopics')}</h1>
            <p className="text-gray-600">
              {t('learning.weakTopicsSubtitle')}
            </p>
          </div>
          <Link to="/quiz" className="btn-primary">
            <Play size={18} className="mr-2" /> {t('learning.generatePracticeQuiz')}
          </Link>
        </div>

        {weakTopics.length > 0 ? (
          <div className="space-y-4">
            {weakTopics.map((topic) => (
              <div
                key={topic.topicId || topic.topicName}
                className="card p-5 hover:shadow-md transition-shadow"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-red-100 text-red-600 flex items-center justify-center">
                      <AlertCircle size={20} />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-gray-900">
                        {topic.topicName || t('learning.unknownTopic')}
                      </h3>
                      <p className="text-sm text-gray-500">{t('learning.needsImprovement')}</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold px-2 py-1 bg-red-100 text-red-700 rounded">
                    {t('learning.weakBadge')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-5">
                  <div className="text-center p-3 bg-gray-50 rounded-lg">
                    <div className="text-2xl font-bold text-gray-900">{formatPercent(topic.averagePercentage / 100)}</div>
                    <div className="text-xs text-gray-500">{t('dashboard.averageScore')}</div>
                  </div>
                  <div className="text-center p-3 bg-gray-50 rounded-lg">
                    <div className="text-2xl font-bold text-gray-900">{formatNumber(topic.totalAttempts)}</div>
                    <div className="text-xs text-gray-500">{t('learning.attemptsLabel')}</div>
                  </div>
                  <div className="text-center p-3 bg-gray-50 rounded-lg">
                    <div className="text-2xl font-bold text-gray-900">
                      {difficultyLabel(topic.currentLevel)}
                    </div>
                    <div className="text-xs text-gray-500">{t('learning.levelLabel')}</div>
                  </div>
                  <div className="text-center p-3 bg-gray-50 rounded-lg">
                    <div className="text-2xl font-bold text-gray-900">
                      {topic.lastPracticedAt ? formatDate(topic.lastPracticedAt) : t('learning.neverPracticed')}
                    </div>
                    <div className="text-xs text-gray-500">{t('learning.lastPracticedLabel')}</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <button
                    onClick={() => generateQuizForTopic(topic, 'easy')}
                    className="btn-outline py-2.5 text-sm flex items-center justify-center gap-2"
                  >
                    <Play size={16} /> {t('learning.easyQuiz')}
                  </button>
                  <button
                    onClick={() => generateQuizForTopic(topic, 'medium')}
                    className="btn-outline py-2.5 text-sm flex items-center justify-center gap-2"
                  >
                    <Play size={16} /> {t('learning.mediumQuiz')}
                  </button>
                  <Link
                    to="/learning-resources"
                    className="btn-outline py-2.5 text-sm flex items-center justify-center gap-2"
                  >
                    <BookOpen size={16} /> {t('learning.studyResources')}
                  </Link>
                  <Link
                    to={`/history`}
                    className="btn-outline py-2.5 text-sm flex items-center justify-center gap-2"
                  >
                    <BookOpen size={16} /> {t('learning.reviewMistakes')}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-12">
            <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4">
              <Target size={32} />
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-2">{t('learning.noWeakTopicsTitle')}</h3>
            <p className="text-gray-600 mb-6">
              {t('learning.noWeakTopicsBody')}
            </p>
            <Link to="/quiz" className="btn-primary">
              <Play size={18} className="mr-2" /> {t('learning.takeAQuiz')}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default WeakTopics;
