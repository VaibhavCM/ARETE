import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Award, CheckCircle2, AlertCircle, Save } from 'lucide-react';
import api from '../../services/api';

const CertificateSettings = () => {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    easyPassPercent: 80,
    mediumPassPercent: 80,
    hardPassPercent: 80,
    issuerName: 'ARETE Learning Platform',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const response = await api.get('/admin/certificate-settings');
        setForm(response.data.data);
      } catch (err) {
        setError(err.response?.data?.error || t('admin.certSettings.loadFailed'));
      } finally {
        setLoading(false);
      }
    };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    setError('');
    try {
      const response = await api.put('/admin/certificate-settings', {
        easyPassPercent: Number(form.easyPassPercent),
        mediumPassPercent: Number(form.mediumPassPercent),
        hardPassPercent: Number(form.hardPassPercent),
        issuerName: form.issuerName,
      });
      setForm(response.data.data);
      setStatus({ type: 'success', message: t('admin.certSettings.saved') });
    } catch (err) {
      setError(err.response?.data?.error || t('admin.certSettings.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }

  const percentField = (id, label, name) => (
    <div>
      <label htmlFor={id} className="label">{label} (0–100%)</label>
      <input
        id={id}
        name={name}
        type="number"
        min="0"
        max="100"
        step="1"
        className="input"
        value={form[name]}
        onChange={handleChange}
        required
      />
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
          <Award size={24} className="text-primaryDark" /> {t('nav.certificateSettings')}
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          {t('admin.certSettings.subtitle')}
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

      <form onSubmit={handleSubmit} className="card space-y-5 p-6 sm:p-8">
        <div className="grid gap-5 sm:grid-cols-3">
          {percentField('easy-pass', t('admin.certSettings.easyPassMark'), 'easyPassPercent')}
          {percentField('medium-pass', t('admin.certSettings.mediumPassMark'), 'mediumPassPercent')}
          {percentField('hard-pass', t('admin.certSettings.hardPassMark'), 'hardPassPercent')}
        </div>
        <div>
          <label htmlFor="issuer-name" className="label">{t('admin.certSettings.issuerNameLabel')}</label>
          <input
            id="issuer-name"
            name="issuerName"
            type="text"
            className="input"
            value={form.issuerName}
            onChange={handleChange}
            maxLength={80}
            required
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('admin.certSettings.issuerHint')}
          </p>
        </div>
        <button type="submit" className="btn-primary" disabled={saving}>
          <Save size={18} className="mr-2" />
          {saving ? t('common.saving') : t('admin.certSettings.saveSettings')}
        </button>
      </form>
    </div>
  );
};

export default CertificateSettings;
