import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, formatNumber, formatPercent } from '../../utils/format';

const AttemptDetail = () => {
  const { t } = useTranslation();
  const difficultyLabel = (level) => {
    if (level === 'easy') return t('quiz.beginner');
    if (level === 'medium') return t('quiz.intermediate');
    if (level === 'hard') return t('quiz.advanced');
    return level;
  };
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);

  const fetchDetail = async () => {
    try {
      const response = await api.get(`/learning/history/${attemptId}`);
      setData(response.data.data);
    } catch (error) {
      console.error('Failed to load attempt detail:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetail();
  }, [attemptId]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-96">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!data) return null;

  const { attempt, questions, userAnswers } = data;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 mb-6">
        <button
          onClick={() => navigate('/history')}
          className="text-sm text-gray-500 hover:text-primaryDark transition-colors flex items-center gap-2"
        >
          <ArrowLeft size={16} /> {t('learning.backToHistory')}
        </button>
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-xl font-bold text-gray-900">{t('quiz.results')}</h2>
            <p className="text-gray-600">
              {t('learning.attemptMeta', { date: formatDate(attempt.completedAt), difficulty: difficultyLabel(attempt.difficulty) })}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-6">
          <div className="p-4 bg-primary-50 rounded-xl border border-primary-100">
            <div className="text-2xl font-bold text-primary-700">{formatNumber(attempt.score)}</div>
            <div className="text-xs text-primary-600 uppercase">{t('certificates.score')}</div>
          </div>
          <div className="p-4 bg-blue-50 rounded-xl border border-blue-100">
            <div className="text-2xl font-bold text-blue-700">{formatPercent(attempt.percentage / 100)}</div>
            <div className="text-xs text-blue-600 uppercase">{t('learning.percentageLabel')}</div>
          </div>
          <div className="p-4 bg-green-50 rounded-xl border border-green-100">
            <div className="text-2xl font-bold text-green-700">{formatNumber(attempt.correctAnswers)}</div>
            <div className="text-xs text-green-600 uppercase">{t('quiz.correct')}</div>
          </div>
          <div className="p-4 bg-red-50 rounded-xl border border-red-100">
            <div className="text-2xl font-bold text-red-700">{formatNumber(attempt.incorrectAnswers)}</div>
            <div className="text-xs text-red-600 uppercase">{t('quiz.incorrect')}</div>
          </div>
        </div>

        <h3 className="text-lg font-bold text-gray-900 mb-4">{t('learning.questionReview')}</h3>
        <div className="space-y-3">
          {questions.map((q, index) => {
            const userAnswer = userAnswers.find((a) => a.questionId === q._id);
            const isCorrect = userAnswer?.isCorrect;
            return (
              <div key={q._id} className="p-3 rounded-lg border border-gray-100 bg-gray-50">
                <div className="flex items-start justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-gray-700">{index + 1}.</span>
                    <span className="text-sm">{q.question}</span>
                  </div>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded ${isCorrect ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                    {isCorrect ? t('quiz.correct') : t('quiz.incorrect')}
                  </span>
                </div>
                {!isCorrect && (
                  <div className="space-y-2">
                    <div className="text-sm text-red-600">
                      {t('learning.yourAnswer')} <span className="font-medium">{userAnswer?.selectedAnswer || t('learning.notAnswered')}</span>
                    </div>
                    <div className="text-sm text-green-600">
                      {t('learning.correctAnswerLabel')} <span className="font-medium">{q.correctAnswer}</span>
                    </div>
                    <div className="text-sm text-gray-700 bg-white p-2 rounded border border-gray-100">
                      {q.explanation}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="text-center">
        <Link to="/history" className="text-primaryDark font-medium hover:underline flex items-center gap-1">
          <ChevronRight size={16} className="-ml-1 mr-1" /> {t('learning.backToHistory')}
        </Link>
      </div>
    </div>
  );
};

export default AttemptDetail;
