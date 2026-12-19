import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { formatNumber } from '../../utils/format';
import {
  ArrowLeft,
  Users,
  Users as UsersIcon,
  BookOpen,
  ShieldAlert,
  Activity,
  BarChart3,
  FileText,
  User,
} from 'lucide-react';

const AdminDashboard = () => {
  const { t } = useTranslation();
  const [stats, setStats] = useState({
    totalStudents: 0,
    totalAdmins: 0,
    totalQuizzes: 0,
    totalDocuments: 0,
    totalSubjects: 0,
    totalTopics: 0,
    recentUsers: [],
    subjectStats: [],
  });
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const fetchStats = async () => {
    try {
      const response = await api.get('/admin/stats');
      setStats(response.data.data || {});
    } catch (error) {
      console.error('Failed to load admin stats:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  const roleLabel = (role) =>
    role === 'admin'
      ? t('profile.roleAdmin')
      : role === 'student'
        ? t('profile.roleStudent')
        : role;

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

      <h1 className="text-2xl font-bold text-gray-900">{t('nav.adminDashboard')}</h1>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        <div className="card p-5 bg-blue-50">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-blue-700">{t('admin.dashboard.totalStudents')}</h3>
              <div className="text-3xl font-bold text-gray-900">{formatNumber(stats.totalStudents)}</div>
            </div>
            <div className="w-12 h-12 bg-blue-200 rounded-lg flex items-center justify-center text-blue-600">
              <UsersIcon size={24} />
            </div>
          </div>
        </div>
        <div className="card p-5 bg-purple-50">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-purple-700">{t('admin.dashboard.totalQuizzes')}</h3>
              <div className="text-3xl font-bold text-gray-900">{formatNumber(stats.totalQuizzes)}</div>
            </div>
            <div className="w-12 h-12 bg-purple-200 rounded-lg flex items-center justify-center text-purple-600">
              <Activity size={24} />
            </div>
          </div>
        </div>
        <div className="card p-5 bg-green-50">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-green-700">{t('admin.dashboard.documentsUploaded')}</h3>
              <div className="text-3xl font-bold text-gray-900">{formatNumber(stats.totalDocuments)}</div>
            </div>
            <div className="w-12 h-12 bg-green-200 rounded-lg flex items-center justify-center text-green-600">
              <FileText size={24} />
            </div>
          </div>
        </div>
        <div className="card p-5 bg-orange-50">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-orange-700">{t('admin.dashboard.subjects')}</h3>
              <div className="text-3xl font-bold text-gray-900">{formatNumber(stats.totalSubjects)}</div>
            </div>
            <div className="w-12 h-12 bg-orange-200 rounded-lg flex items-center justify-center text-orange-600">
              <BookOpen size={24} />
            </div>
          </div>
        </div>
        <div className="card p-5 bg-red-50">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium text-red-700">{t('admin.dashboard.topics')}</h3>
              <div className="text-3xl font-bold text-gray-900">{formatNumber(stats.totalTopics)}</div>
            </div>
            <div className="w-12 h-12 bg-red-200 rounded-lg flex items-center justify-center text-red-600">
              <ShieldAlert size={24} />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card p-5">
          <h3 className="text-lg font-bold text-gray-900 mb-4">{t('admin.dashboard.recentUsers')}</h3>
          {stats.recentUsers.length > 0 ? (
            <div className="space-y-3">
              {stats.recentUsers.map((u) => (
                <div key={u._id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-600 flex items-center justify-center">
                      <User size={16} />
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-900">{u.name}</h4>
                      <p className="text-xs text-gray-500">{u.email}</p>
                    </div>
                  </div>
                  <span className={`text-xs font-medium px-2 py-1 rounded ${
                    u.role === 'admin' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'
                  }`}>
                    {roleLabel(u.role)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-500 text-center py-4">{t('common.noUsersFound')}</p>
          )}
        </div>

        <div className="card p-5">
          <h3 className="text-lg font-bold text-gray-900 mb-4">{t('admin.dashboard.subjectActivity')}</h3>
          {stats.subjectStats.length > 0 ? (
            <div className="space-y-3">
              {stats.subjectStats.map((s, index) => (
                <div key={s.subject} className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-medium text-gray-700">{s.subject}</span>
                    <span className="text-xs font-bold">{t('admin.dashboard.quizzesCount', { count: formatNumber(s.count) })}</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.min(100, (s.count / Math.max(1, Math.max(...stats.subjectStats.map(x => x.count)))) * 100)}%` }}
                    ></div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-500 text-center py-4">{t('admin.dashboard.noActivityData')}</p>
          )}
        </div>
      </div>

      <div className="card p-5">
        <h3 className="text-lg font-bold text-gray-900 mb-4">{t('admin.dashboard.quickActions')}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Link to="/admin/users" className="btn-outline py-3 text-center flex items-center justify-center gap-2">
            <Users size={18} /> {t('admin.dashboard.manageUsers')}
          </Link>
          <Link to="/admin/subjects" className="btn-outline py-3 text-center flex items-center justify-center gap-2">
            <BookOpen size={18} /> {t('admin.dashboard.manageSubjects')}
          </Link>
          <Link to="/admin/topics" className="btn-outline py-3 text-center flex items-center justify-center gap-2">
            <ShieldAlert size={18} /> {t('admin.dashboard.manageTopics')}
          </Link>
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;
