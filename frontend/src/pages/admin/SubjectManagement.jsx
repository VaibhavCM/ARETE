import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, Pencil, Trash2, Plus, CheckCircle2, AlertCircle } from 'lucide-react';
import api from '../../services/api';

const EMPTY_FORM = { name: '', description: '', category: 'General', icon: '', color: '#6366f1' };

const SubjectManagement = () => {
  const { t } = useTranslation();
  const [subjects, setSubjects] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  const loadSubjects = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/admin/subjects');
      setSubjects(response.data.data || []);
    } catch (err) {
      setError(err.response?.data?.error || t('admin.subjects.loadFailed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSubjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleChange = (e) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus(null);
    setError('');
    const payload = { ...form };
    if (!payload.icon) delete payload.icon;
    try {
      if (editingId) {
        await api.put(`/subjects/${editingId}`, payload);
        setStatus({ type: 'success', message: t('admin.subjects.updated') });
      } else {
        await api.post('/subjects', payload);
        setStatus({ type: 'success', message: t('admin.subjects.created') });
      }
      resetForm();
      await loadSubjects();
    } catch (err) {
      setError(err.response?.data?.error || t('admin.subjects.saveFailed'));
    }
  };

  const startEdit = (subject) => {
    setEditingId(subject._id);
    setForm({
      name: subject.name || '',
      description: subject.description || '',
      category: subject.category || 'General',
      icon: subject.icon || '',
      color: subject.color || '#6366f1',
    });
    setStatus(null);
    setError('');
  };

  const handleDelete = async (subject) => {
    if (!window.confirm(t('admin.subjects.deleteConfirm', { name: subject.name }))) return;
    setError('');
    setStatus(null);
    try {
      await api.delete(`/subjects/${subject._id}`);
      setStatus({ type: 'success', message: t('admin.subjects.deleted', { name: subject.name }) });
      if (editingId === subject._id) resetForm();
      await loadSubjects();
    } catch (err) {
      setError(err.response?.data?.error || t('admin.subjects.deleteFailed'));
    }
  };

  const statusLabel = (status) =>
    status === 'inactive'
      ? t('common.statusInactive')
      : status === 'active' || !status
        ? t('common.statusActive')
        : status;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
          <BookOpen size={24} className="text-primaryDark" /> {t('nav.subjectManagement')}
        </h2>
        <p className="mt-1 text-sm text-gray-600">{t('admin.subjects.subtitle')}</p>
      </div>

      {status && (
        <div
          role="alert"
          className={`flex items-start gap-3 rounded-lg border p-4 text-sm ${
            status.type === 'success'
              ? 'border-green-200 bg-green-50 text-green-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {status.type === 'success' ? (
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
          ) : (
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
          )}
          <span>{status.message}</span>
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="card p-6">
        <h3 className="text-base font-semibold text-gray-900">
          {editingId ? t('admin.subjects.editTitle') : t('admin.subjects.createTitle')}
        </h3>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="subject-name" className="label">{t('common.name')} *</label>
            <input
              id="subject-name"
              name="name"
              className="input"
              placeholder={t('admin.subjects.namePlaceholder')}
              value={form.name}
              onChange={handleChange}
              required
            />
          </div>
          <div>
            <label htmlFor="subject-category" className="label">{t('common.category')}</label>
            <input
              id="subject-category"
              name="category"
              className="input"
              value={form.category}
              onChange={handleChange}
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="subject-description" className="label">{t('common.description')}</label>
            <textarea
              id="subject-description"
              name="description"
              rows={2}
              className="input resize-y"
              value={form.description}
              onChange={handleChange}
            />
          </div>
          <div>
            <label htmlFor="subject-icon" className="label">{t('admin.subjects.iconLabel')}</label>
            <input
              id="subject-icon"
              name="icon"
              className="input"
              placeholder="📚"
              value={form.icon}
              onChange={handleChange}
            />
          </div>
          <div>
            <label htmlFor="subject-color" className="label">{t('admin.subjects.color')}</label>
            <input
              id="subject-color"
              name="color"
              type="color"
              className="input h-[46px] p-1"
              value={form.color}
              onChange={handleChange}
            />
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="submit" className="btn-primary">
            {editingId ? t('common.saveChanges') : <><Plus size={18} className="mr-1" /> {t('admin.subjects.createTitle')}</>}
          </button>
          {editingId && (
            <button type="button" className="btn-secondary" onClick={resetForm}>
              {t('common.cancelEdit')}
            </button>
          )}
        </div>
      </form>

      <section className="card overflow-hidden" aria-label={t('admin.subjects.ariaLabel')}>
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" />
          </div>
        ) : subjects.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-500">
            {t('admin.subjects.empty')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('common.subject')}</th>
                  <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('common.category')}</th>
                  <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('common.status')}</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold uppercase text-gray-500">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((subject) => (
                  <tr key={subject._id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="px-5 py-3">
                      <span className="mr-2" aria-hidden="true">{subject.icon || '📚'}</span>
                      <span className="text-sm font-medium text-gray-900">{subject.name}</span>
                      {subject.description && (
                        <span className="block text-xs text-gray-500">{subject.description}</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-sm text-gray-600">{subject.category || t('common.general')}</td>
                    <td className="px-5 py-3">
                      <span className={`badge ${subject.status === 'inactive' ? 'badge-danger' : 'badge-success'}`}>
                        {statusLabel(subject.status)}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-2">
                        <button
                          className="btn-secondary px-3 py-1.5 text-xs"
                          onClick={() => startEdit(subject)}
                        >
                          <Pencil size={14} className="mr-1" /> {t('common.edit')}
                        </button>
                        <button
                          className="btn-secondary px-3 py-1.5 text-xs text-red-600 hover:border-red-300 hover:bg-red-50"
                          onClick={() => handleDelete(subject)}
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
        )}
      </section>
    </div>
  );
};

export default SubjectManagement;
