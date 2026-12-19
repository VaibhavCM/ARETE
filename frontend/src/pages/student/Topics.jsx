import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import api from '../../services/api';
import { BookOpen, ArrowRight, ChevronRight } from 'lucide-react';
import SearchInput from '../../components/ui/SearchInput';
import { useTranslation } from 'react-i18next';

const Topics = () => {
  const { t } = useTranslation();
  const [subject, setSubject] = useState(null);
  const [topics, setTopics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const { id: subjectId } = useParams();
  const navigate = useNavigate();

  const fetchSubjectAndTopics = async () => {
    try {
      const [subjRes, topicRes] = await Promise.all([
        api.get(`/subjects/${subjectId}`),
        api.get(`/subjects/${subjectId}/topics`),
      ]);
      setSubject(subjRes.data.data);
      setTopics(topicRes.data.data || []);
    } catch (error) {
      console.error('Failed to load topics:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (subjectId) fetchSubjectAndTopics();
  }, [subjectId]);

  const filteredTopics = topics.filter((t) =>
    t.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {loading ? (
        <div className="flex flex-col items-center justify-center h-64">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 mb-2">
            <ChevronRight size={16} className="text-slate-500 dark:text-slate-400" />
            <Link to="/subjects" className="text-sm text-primaryDark hover:underline">{t('learning.subjects')}</Link>
          </div>
          <h1 className="text-2xl font-bold text-gray-900">{subject?.name || t('learning.topics')}</h1>
          {subject?.description && <p className="text-gray-600 mb-6">{subject.description}</p>}

          <div className="card p-5">
            <SearchInput
              id="topic-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('quiz.searchTopics')}
              className="mb-5"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {filteredTopics.length > 0 ? (
                filteredTopics.map((topic) => (
                  <div
                    key={topic._id}
                    onClick={() => navigate(`/quiz?subjectId=${subjectId}&topicId=${topic._id}&topicName=${encodeURIComponent(topic.name)}`)}
                    className="card p-6 hover:shadow-lg hover:-translate-y-1 cursor-pointer transition-all group"
                  >
                    <div className="w-12 h-12 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                      <BookOpen size={24} />
                    </div>
                    <h3 className="text-lg font-bold text-gray-900 mb-1">{topic.name}</h3>
                    <p className="text-sm text-gray-500 mb-4">{topic.description || t('learning.practiceQuestionsForTopic')}</p>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-primaryDark bg-primary-50 px-2 py-1 rounded">
                        {t('quiz.generateQuiz')}
                      </span>
                      <ArrowRight size={14} className="text-slate-500 dark:text-slate-400 group-hover:text-primaryDark transition-colors" />
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-10">
                  <p className="text-gray-500">{t('learning.noTopicsFound')}</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default Topics;
