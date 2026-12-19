import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardList, Trash2, CheckCircle2, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import api from '../../services/api';
import { formatDate, formatNumber } from '../../utils/format';

const difficultyBadge = (difficulty) => {
  if (difficulty === 'easy') return 'bg-green-100 text-green-700';
  if (difficulty === 'medium') return 'bg-yellow-100 text-yellow-700';
  return 'bg-red-100 text-red-700';
};

const QuizManagement = () => {
  const { t } = useTranslation();
  const [quizzes, setQuizzes] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  const loadQuizzes = async (targetPage) => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get(`/admin/quizzes?page=${targetPage}&limit=10`);
      setQuizzes(response.data.data || []);
      setTotal(response.data.total || 0);
      setPages(response.data.pages || 1);
      setPage(response.data.page || targetPage);
    } catch (err) {
      setError(err.response?.data?.error || t('admin.quizzes.loadFailed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQuizzes(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDelete = async (quiz) => {
    const label = quiz.subjectId?.name || t('admin.quizzes.thisQuiz');
    if (!window.confirm(t('admin.quizzes.deleteConfirm', { label }))) return;
    setError('');
    setStatus(null);
    try {
      await api.delete(`/admin/quizzes/${quiz._id}`);
      setStatus({ type: 'success', message: t('admin.quizzes.deleted') });
      await loadQuizzes(page);
    } catch (err) {
      setError(err.response?.data?.error || t('admin.quizzes.deleteFailed'));
    }
  };

  const difficultyLabel = (difficulty) => {
    if (difficulty === 'easy') return t('admin.quizzes.difficultyEasy');
    if (difficulty === 'medium') return t('admin.quizzes.difficultyMedium');
    if (difficulty === 'hard') return t('admin.quizzes.difficultyHard');
    return difficulty;
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
          <ClipboardList size={24} className="text-primaryDark" /> {t('nav.quizManagement')}
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          {t('admin.quizzes.subtitle', { total: formatNumber(total) })}
        </p>
      </div>

      {status && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
          <span>{status.message}</span>
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <section className="card overflow-hidden" aria-label={t('admin.quizzes.ariaLabel')}>
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" />
          </div>
        ) : quizzes.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-500">{t('admin.quizzes.empty')}</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('common.subject')}</th>
                    <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('common.topics')}</th>
                    <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('admin.quizzes.difficulty')}</th>
                    <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('admin.quizzes.questions')}</th>
                    <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('admin.quizzes.createdBy')}</th>
                    <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('admin.quizzes.created')}</th>
                    <th className="px-5 py-3 text-right text-xs font-semibold uppercase text-gray-500">{t('common.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {quizzes.map((quiz) => (
                    <tr key={quiz._id} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="px-5 py-3 text-sm font-medium text-gray-900">
                        {quiz.subjectId?.name || '—'}
                      </td>
                      <td className="px-5 py-3 text-sm text-gray-600">
                        {(quiz.topicNames || []).join(', ') || t('common.general')}
                      </td>
                      <td className="px-5 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${difficultyBadge(quiz.difficulty)}`}>
                          {difficultyLabel(quiz.difficulty)}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-sm text-gray-600">{formatNumber(quiz.numberOfQuestions)}</td>
                      <td className="px-5 py-3 text-sm text-gray-600">
                        {quiz.userId?.name || '—'}
                        {quiz.userId?.email && (
                          <span className="block text-xs text-slate-500 dark:text-slate-400">{quiz.userId.email}</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-sm text-gray-500">
                        {formatDate(quiz.createdAt)}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end">
                          <button
                            className="btn-secondary px-3 py-1.5 text-xs text-red-600 hover:border-red-300 hover:bg-red-50"
                            onClick={() => handleDelete(quiz)}
                          >
                            <Trash2 size={14} className="mr-1" /> {t('common.delete')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-gray-100 px-5 py-4">
              <p className="text-sm text-gray-500">
                {t('admin.quizzes.pageOf', { page: formatNumber(page), pages: formatNumber(pages) })}
              </p>
              <div className="flex gap-2">
                <button
                  className="btn-secondary px-3 py-1.5 text-xs"
                  disabled={page <= 1}
                  onClick={() => loadQuizzes(page - 1)}
                >
                  <ChevronLeft size={14} className="mr-1" /> {t('admin.quizzes.previous')}
                </button>
                <button
                  className="btn-secondary px-3 py-1.5 text-xs"
                  disabled={page >= pages}
                  onClick={() => loadQuizzes(page + 1)}
                >
                  {t('admin.quizzes.next')} <ChevronRight size={14} className="ml-1" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};

export default QuizManagement;
