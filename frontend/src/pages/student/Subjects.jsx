import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../../services/api';
import { Search, BookOpen, Plus, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const Subjects = () => {
  const { t } = useTranslation();
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const navigate = useNavigate();

  const fetchSubjects = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/subjects');
      setSubjects(response.data.data || []);
    } catch (error) {
      console.error('Failed to load subjects:', error);
      setError(error.response?.data?.error || t('quiz.subjectsLoadFailed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubjects();
  }, []);

  const filteredSubjects = subjects.filter((s) =>
    s.name.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" className="font-semibold underline" onClick={fetchSubjects}>
            {t('common.retry')}
          </button>
        </div>
      )}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t('learning.subjects')}</h1>
          <p className="text-gray-600">{t('learning.subjectsSubtitle')}</p>
        </div>
        <Link to="/quiz" className="btn-primary">
          {t('quiz.generateQuiz')}
        </Link>
      </div>

      <div className="card p-5">
        <div className="flex gap-3 mb-5">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-3.5 top-3 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              className="w-full pl-10 pr-4 py-3 rounded-lg border border-gray-200 focus:ring-2 focus:ring-primary focus:border-primary outline-none"
              placeholder={t('quiz.searchSubjects')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {filteredSubjects.length > 0 ? (
            filteredSubjects.map((subject) => (
              <div
                key={subject._id}
                onClick={() => navigate(`/topics/${subject._id}`)}
                className="card p-6 hover:shadow-lg hover:-translate-y-1 cursor-pointer transition-all group"
              >
                <div className="w-12 h-12 bg-primary-100 text-primary-600 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                  <BookOpen size={24} />
                </div>
                <h3 className="text-lg font-bold text-gray-900 mb-1">{subject.name}</h3>
                <p className="text-sm text-gray-500 mb-4">{subject.description || t('learning.noDescriptionAvailable')}</p>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-primaryDark bg-primary-50 px-2 py-1 rounded">
                    {t('home.startLearning')}
                  </span>
                  <ArrowRight size={14} className="text-slate-500 dark:text-slate-400 group-hover:text-primaryDark transition-colors" />
                </div>
              </div>
            ))
          ) : (
            <div className="text-center py-10">
              <p className="text-gray-500">{t('learning.noSubjectsFoundSearch')}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Subjects;
