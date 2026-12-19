import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BarChart3,
  Users,
  ShieldAlert,
  ClipboardList,
  FileText,
  BookOpen,
  Layers,
  AlertCircle,
} from 'lucide-react';
import api from '../../services/api';
import { formatDate, formatNumber } from '../../utils/format';
import UserAvatar from '../../components/ui/UserAvatar';

const AdminAnalytics = () => {
  const { t } = useTranslation();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadStats = async () => {
      try {
        const response = await api.get('/admin/stats');
        setStats(response.data.data);
      } catch (err) {
        setError(err.response?.data?.error || t('admin.analytics.loadFailed'));
      } finally {
        setLoading(false);
      }
    };
    loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div role="alert" className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        <AlertCircle size={18} className="mt-0.5 shrink-0" />
        <span>{error || t('admin.analytics.noData')}</span>
      </div>
    );
  }

  const cards = [
    { title: t('admin.analytics.students'), value: stats.totalStudents, icon: Users, color: 'bg-indigo-100 text-indigo-600' },
    { title: t('admin.analytics.administrators'), value: stats.totalAdmins, icon: ShieldAlert, color: 'bg-purple-100 text-purple-600' },
    { title: t('admin.analytics.quizAttempts'), value: stats.totalQuizzes, icon: ClipboardList, color: 'bg-blue-100 text-blue-600' },
    { title: t('admin.analytics.documentsUploaded'), value: stats.totalDocuments, icon: FileText, color: 'bg-green-100 text-green-600' },
    { title: t('admin.analytics.subjects'), value: stats.totalSubjects, icon: BookOpen, color: 'bg-orange-100 text-orange-600' },
    { title: t('admin.analytics.topics'), value: stats.totalTopics, icon: Layers, color: 'bg-cyan-100 text-cyan-600' },
  ];

  const maxCount = Math.max(1, ...(stats.subjectStats || []).map((s) => s.count));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
          <BarChart3 size={24} className="text-primaryDark" /> {t('nav.platformAnalytics')}
        </h2>
        <p className="mt-1 text-sm text-gray-600">{t('admin.analytics.subtitle')}</p>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="card p-5">
              <div className="mb-3 flex items-center gap-3">
                <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${card.color}`}>
                  <Icon size={20} />
                </span>
                <span className="text-sm font-medium text-gray-500">{card.title}</span>
              </div>
              <div className="text-3xl font-bold text-gray-900">{formatNumber(card.value)}</div>
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-6" aria-label={t('admin.analytics.mostAttemptedSubjectsAria')}>
          <h3 className="text-base font-semibold text-gray-900">{t('admin.analytics.mostAttemptedSubjects')}</h3>
          {(stats.subjectStats || []).length > 0 ? (
            <div className="mt-5 space-y-4">
              {stats.subjectStats.map((item) => (
                <div key={item.subject}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="text-gray-700">{item.subject}</span>
                    <span className="font-semibold text-gray-900">{formatNumber(item.count)}</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-gray-200">
                    <div
                      className="h-2.5 rounded-full bg-primary transition-all duration-500"
                      style={{ width: `${Math.round((item.count / maxCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-gray-500">
              {t('admin.analytics.noQuizAttemptsEmpty')}
            </p>
          )}
        </section>

        <section className="card p-6" aria-label={t('admin.analytics.recentUsersAria')}>
          <h3 className="text-base font-semibold text-gray-900">{t('admin.analytics.recentlyRegisteredStudents')}</h3>
          {(stats.recentUsers || []).length > 0 ? (
            <ul className="mt-5 space-y-3">
              {stats.recentUsers.map((user) => (
                <li key={user._id} className="flex items-center gap-3">
                  <UserAvatar user={user} className="h-9 w-9 text-sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-900">{user.name}</p>
                    <p className="truncate text-xs text-gray-500">
                      {user.email}
                      {user.createdAt ? ` · ${formatDate(user.createdAt)}` : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-gray-500">{t('admin.analytics.noStudentsEmpty')}</p>
          )}
        </section>
      </div>
    </div>
  );
};

export default AdminAnalytics;
