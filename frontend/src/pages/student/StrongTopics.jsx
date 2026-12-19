import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import {
  ArrowLeft,
  Lightbulb,
  Play,
  BookOpen,
  ChevronRight,
  CheckCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber, formatPercent } from '../../utils/format';

const StrongTopics = () => {
  const { t } = useTranslation();
  const difficultyLabel = (level) => {
    if (level === 'easy') return t('quiz.beginner');
    if (level === 'medium') return t('quiz.intermediate');
    if (level === 'hard') return t('quiz.advanced');
    return level;
  };
  const [strongTopics, setStrongTopics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const fetchStrongTopics = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/performance/strong-topics');
      setStrongTopics(response.data.data || []);
    } catch (error) {
      console.error('Failed to load strong topics:', error);
      setError(error.response?.data?.error || t('dashboard.loadFailedFallback'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStrongTopics();
  }, []);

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
          <button type="button" className="font-semibold underline" onClick={fetchStrongTopics}>
            {t('common.retry')}
          </button>
        </div>
      )}

      <div className="card p-5">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{t('nav.strongTopics')}</h1>
            <p className="text-gray-600">
              {t('learning.strongTopicsSubtitle')}
            </p>
          </div>
          <Link to="/quiz" className="btn-primary">
            <Play size={18} className="mr-2" /> {t('quiz.generateQuiz')}
          </Link>
        </div>

        {strongTopics.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            {strongTopics.map((topic) => (
              <div key={topic.topicId || topic.topicName} className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-green-100 text-green-600 flex items-center justify-center">
                      <CheckCircle size={20} />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-gray-900">
                        {topic.topicName || t('learning.unknownTopic')}
                      </h3>
                      <p className="text-sm text-gray-500">{t('learning.strongUnderstanding')}</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold px-2 py-1 bg-green-100 text-green-700 rounded">
                    {t('learning.strongBadge')}
                  </span>
                </div>

                <div className="space-y-3 mb-5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-gray-600">{t('dashboard.averageScore')}</span>
                    <span className="text-sm font-bold text-gray-900">{formatPercent(topic.averagePercentage / 100)}</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-green-500 h-2 rounded-full"
                      style={{ width: `${Math.min(100, topic.averagePercentage)}%` }}
                    ></div>
                  </div>
                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <span>{t('learning.attemptsCount', { count: formatNumber(topic.totalAttempts) })}</span>
                    <span>{t('learning.levelLine', { level: difficultyLabel(topic.currentLevel) })}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => navigate(`/quiz?difficulty=medium`)}
                    className="btn-outline py-2.5 text-sm flex items-center justify-center gap-2"
                  >
                    <Play size={16} /> {t('learning.mediumQuiz')}
                  </button>
                  <button
                    onClick={() => navigate(`/quiz?difficulty=hard`)}
                    className="btn-outline py-2.5 text-sm flex items-center justify-center gap-2"
                  >
                    <Play size={16} /> {t('learning.hardQuiz')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-12">
            <div className="w-16 h-16 bg-gray-100 text-gray-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <Lightbulb size={32} />
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-2">{t('learning.noStrongTopicsTitle')}</h3>
            <p className="text-gray-600 mb-6">
              {t('learning.noStrongTopicsBody')}
            </p>
            <Link to="/quiz" className="btn-primary">
              <Play size={18} className="mr-2" /> {t('home.startLearning')}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default StrongTopics;
