import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import { formatDate } from '../../utils/format';
import { ArrowLeft, Search, Users, ChevronRight } from 'lucide-react';

const UserManagement = () => {
  const { t } = useTranslation();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const navigate = useNavigate();

  const fetchUsers = async () => {
    try {
      const response = await api.get('/admin/users');
      setUsers(response.data.data || []);
    } catch (error) {
      console.error('Failed to load users:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateRole = async (userId, newRole) => {
    try {
      await api.put(`/admin/users/${userId}/role`, { role: newRole });
      fetchUsers();
    } catch (error) {
      console.error('Failed to update role:', error);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const filteredUsers = users.filter((u) =>
    u.name.toLowerCase().includes(search.toLowerCase()) ||
    u.email.toLowerCase().includes(search.toLowerCase())
  );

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
          onClick={() => navigate('/admin')}
          className="text-sm text-gray-500 hover:text-primaryDark transition-colors flex items-center gap-2"
        >
          <ArrowLeft size={16} /> {t('common.backToAdmin')}
        </button>
      </div>

      <h1 className="text-2xl font-bold text-gray-900">{t('nav.userManagement')}</h1>

      <div className="card p-5">
        <div className="flex gap-3 mb-5">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-3.5 top-3 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              className="w-full pl-10 pr-4 py-3 rounded-lg border border-gray-200 focus:ring-2 focus:ring-primary focus:border-primary outline-none"
              placeholder={t('admin.users.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Link to="/admin" className="btn-outline">
            <Users size={18} className="mr-2" /> {t('common.backToAdmin')}
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-100">
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('common.name')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('common.email')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('common.role')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">{t('common.joined')}</th>
                <th className="pb-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase text-right">{t('common.action')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.length > 0 ? (
                filteredUsers.map((user) => (
                  <tr key={user._id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                    <td className="py-3 text-sm text-gray-700">{user.name}</td>
                    <td className="py-3 text-sm text-gray-700">{user.email}</td>
                    <td className="py-3 text-sm">
                      <select
                        value={user.role}
                        onChange={(e) => updateRole(user._id, e.target.value)}
                        className="text-sm border border-gray-200 rounded-lg px-2 py-1 focus:ring-2 focus:ring-primary"
                      >
                        <option value="student">{t('profile.roleStudent')}</option>
                        <option value="admin">{t('profile.roleAdmin')}</option>
                      </select>
                    </td>
                    <td className="py-3 text-sm text-gray-500">
                      {formatDate(user.createdAt)}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        onClick={() => navigate(`/admin/users/${user._id}`)}
                        className="text-primaryDark font-medium hover:underline flex items-center gap-1 ml-2"
                      >
                        {t('common.view')} <ChevronRight size={14} />
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="5" className="py-8 text-center text-gray-500">
                    {t('common.noUsersFound')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default UserManagement;
