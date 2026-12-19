import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Layers, Pencil, Trash2, Plus, CheckCircle2, AlertCircle } from 'lucide-react';
import api from '../../services/api';

const EMPTY_FORM = { subjectId: '', name: '', description: '' };

const TopicManagement = () => {
  const { t } = useTranslation();
  const [subjects, setSubjects] = useState([]);
  const [topics, setTopics] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [subjectsRes, topicsRes] = await Promise.all([
        api.get('/admin/subjects'),
        api.get('/admin/topics'),
      ]);
      const subjectList = subjectsRes.data.data || [];
      setSubjects(subjectList);
      setTopics(topicsRes.data.data || []);
      setForm((prev) => ({ ...prev, subjectId: prev.subjectId || subjectList[0]?._id || '' }));
    } catch (err) {
      setError(err.response?.data?.error || t('admin.topics.loadFailed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleChange = (e) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const resetForm = () => {
    setForm((prev) => ({ subjectId: prev.subjectId, name: '', description: '' }));
    setEditingId(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus(null);
    setError('');
    try {
      if (editingId) {
        await api.put(`/topics/${editingId}`, form);
        setStatus({ type: 'success', message: t('admin.topics.updated') });
      } else {
        await api.post('/topics', form);
        setStatus({ type: 'success', message: t('admin.topics.created') });
      }
      resetForm();
      await loadData();
    } catch (err) {
      setError(err.response?.data?.error || t('admin.topics.saveFailed'));
    }
  };

  const startEdit = (topic) => {
    setEditingId(topic._id);
    setForm({
      subjectId: topic.subjectId?._id || topic.subjectId || '',
      name: topic.name || '',
      description: topic.description || '',
    });
    setStatus(null);
    setError('');
  };

  const handleDelete = async (topic) => {
    if (!window.confirm(t('admin.topics.deleteConfirm', { name: topic.name }))) return;
    setError('');
    setStatus(null);
    try {
      await api.delete(`/topics/${topic._id}`);
      setStatus({ type: 'success', message: t('admin.topics.deleted', { name: topic.name }) });
      if (editingId === topic._id) resetForm();
      await loadData();
    } catch (err) {
      setError(err.response?.data?.error || t('admin.topics.deleteFailed'));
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
          <Layers size={24} className="text-primaryDark" /> {t('nav.topicManagement')}
        </h2>
        <p className="mt-1 text-sm text-gray-600">{t('admin.topics.subtitle')}</p>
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

      <form onSubmit={handleSubmit} className="card p-6">
        <h3 className="text-base font-semibold text-gray-900">{editingId ? t('admin.topics.editTitle') : t('admin.topics.createTitle')}</h3>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="topic-subject" className="label">{t('common.subject')} *</label>
            <select
              id="topic-subject"
              name="subjectId"
              className="input"
              value={form.subjectId}
              onChange={handleChange}
              required
            >
              {subjects.length === 0 && <option value="">{t('admin.topics.noSubjectsAvailable')}</option>}
              {subjects.map((subject) => (
                <option key={subject._id} value={subject._id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="topic-name" className="label">{t('admin.topics.nameLabel')}</label>
            <input
              id="topic-name"
              name="name"
              className="input"
              placeholder={t('admin.topics.namePlaceholder')}
              value={form.name}
              onChange={handleChange}
              required
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="topic-description" className="label">{t('common.description')}</label>
            <textarea
              id="topic-description"
              name="description"
              rows={2}
              className="input resize-y"
              value={form.description}
              onChange={handleChange}
            />
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="submit" className="btn-primary" disabled={subjects.length === 0}>
            {editingId ? t('common.saveChanges') : <><Plus size={18} className="mr-1" /> {t('admin.topics.createTitle')}</>}
          </button>
          {editingId && (
            <button type="button" className="btn-secondary" onClick={resetForm}>
              {t('common.cancelEdit')}
            </button>
          )}
        </div>
      </form>

      <section className="card overflow-hidden" aria-label={t('common.topics')}>
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" />
          </div>
        ) : topics.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-500">
            {t('admin.topics.empty')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('admin.topics.topicColumn')}</th>
                  <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('common.subject')}</th>
                  <th className="px-5 py-3 text-xs font-semibold uppercase text-gray-500">{t('common.status')}</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold uppercase text-gray-500">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {topics.map((topic) => (
                  <tr key={topic._id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="px-5 py-3">
                      <span className="text-sm font-medium text-gray-900">{topic.name}</span>
                      {topic.description && (
                        <span className="block text-xs text-gray-500">{topic.description}</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-sm text-gray-600">
                      {topic.subjectId?.name || '—'}
                    </td>
                    <td className="px-5 py-3">
                      <span className={`badge ${topic.status === 'inactive' ? 'badge-danger' : 'badge-success'}`}>
                        {statusLabel(topic.status)}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-2">
                        <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => startEdit(topic)}>
                          <Pencil size={14} className="mr-1" /> {t('common.edit')}
                        </button>
                        <button
                          className="btn-secondary px-3 py-1.5 text-xs text-red-600 hover:border-red-300 hover:bg-red-50"
                          onClick={() => handleDelete(topic)}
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

export default TopicManagement;
