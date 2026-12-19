import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api, { apiErrorMessage } from '../../services/api';
import useAuthStore from '../../store/authStore';
import UserAvatar from '../../components/ui/UserAvatar';
import ProfilePhotoModal from '../../components/profile/ProfilePhotoModal';
import { resolveAvatarUrl, validateAvatarFile } from '../../utils/avatar';
import {
  ArrowLeft,
  Mail,
  Lock,
  Globe,
  Save,
  LogOut,
  Camera,
  Trash2,
  Loader2,
  Video,
  Pencil,
} from 'lucide-react';

const Profile = () => {
  const { t } = useTranslation();
  const [user, setUser] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    preferredLanguage: 'en',
    learningPreferences: {
      preferredDifficulty: 'easy',
      notificationsEnabled: true,
    },
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [avatarStatus, setAvatarStatus] = useState(null);
  const [removingAvatar, setRemovingAvatar] = useState(false);
  const [photoModal, setPhotoModal] = useState({ open: false, view: 'editor', src: null, source: null });
  const fileInputRef = useRef(null);
  const updateAuthUser = useAuthStore((state) => state.updateUser);
  const navigate = useNavigate();

  const fetchProfile = async () => {
    try {
      const response = await api.get('/auth/me');
      setUser(response.data.data);
      setFormData({
        name: response.data.data.name || '',
        email: response.data.data.email || '',
        preferredLanguage: response.data.data.preferredLanguage || 'en',
        learningPreferences: response.data.data.learningPreferences || {
          preferredDifficulty: 'easy',
          notificationsEnabled: true,
        },
      });
    } catch (error) {
      console.error('Failed to load profile:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      const response = await api.put('/auth/profile', formData);
      if (response.status === 200) {
        applyUpdatedUser(response.data.data);
        setMessage(t('profile.profileUpdated'));
      }
    } catch (error) {
      setMessage(t('profile.profileUpdateFailed'));
    } finally {
      setSaving(false);
    }
  };

  const applyUpdatedUser = (updated) => {
    if (!updated) return;
    setUser((prev) => ({ ...(prev || {}), ...updated }));
    updateAuthUser(updated);
  };

  const handleAvatarFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file later
    if (!file) return;

    const validationError = validateAvatarFile(file);
    if (validationError) {
      // validateAvatarFile (out of scope) returns fixed English strings;
      // map the known ones to translated copy, keep any other as-is.
      const validationMessage =
        validationError === 'Please choose an image file first.'
          ? t('profile.photoChooseFirst')
          : validationError === 'Profile photo must be a JPEG, PNG or WebP image.'
            ? t('profile.photoInvalidType')
            : validationError === 'Profile photo must be 5MB or smaller.'
              ? t('profile.photoTooLarge')
              : validationError;
      setAvatarStatus({ type: 'error', message: validationMessage });
      return;
    }

    // Open the editor first — nothing is uploaded until the learner
    // confirms with "Save Photo" inside the editor.
    setAvatarStatus(null);
    setPhotoModal({
      open: true,
      view: 'editor',
      src: URL.createObjectURL(file),
      source: 'upload',
    });
  };

  const closePhotoModal = () => {
    setPhotoModal((prev) => {
      if (prev.source === 'upload' && prev.src && prev.src.startsWith('blob:')) {
        URL.revokeObjectURL(prev.src);
      }
      return { open: false, view: 'editor', src: null, source: null };
    });
  };

  const handlePhotoSaved = (updatedUser) => {
    applyUpdatedUser(updatedUser);
    setAvatarStatus({ type: 'success', message: t('profile.photoSaved') });
    closePhotoModal();
  };

  const handleUploadInstead = () => {
    closePhotoModal();
    // Let the modal unmount before opening the OS file picker.
    setTimeout(() => fileInputRef.current?.click(), 50);
  };

  const handleRemoveAvatar = async () => {
    setRemovingAvatar(true);
    setAvatarStatus(null);
    try {
      const response = await api.delete('/auth/me/avatar');
      applyUpdatedUser(response.data.data);
      setAvatarStatus({ type: 'success', message: t('profile.photoRemoved') });
    } catch (error) {
      setAvatarStatus({
        type: 'error',
        message: apiErrorMessage(error, { fallback: t('profile.photoRemoveFailed') }),
      });
    } finally {
      setRemovingAvatar(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (e) {
      // ignore
    }
    localStorage.removeItem('arete-auth-storage');
    navigate('/login');
  };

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
          <ArrowLeft size={16} /> {t('profile.backToDashboard')}
        </button>
      </div>

      <div className="card p-6">
        <h1 className="mb-6 font-display text-2xl font-bold text-navy">{t('profile.title')}</h1>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Profile Info */}
          <div className="lg:col-span-2 space-y-6">
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="label">{t('profile.fullName')}</label>
                <input
                  type="text"
                  className="input"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                />
              </div>

              <div>
                <label className="label">{t('profile.emailAddress')}</label>
                <input
                  type="email"
                  className="input"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  readOnly
                />
              </div>

              <div>
                <label className="label">{t('profile.preferredLanguage')}</label>
                <select
                  value={formData.preferredLanguage}
                  onChange={(e) => setFormData({ ...formData, preferredLanguage: e.target.value })}
                  className="input"
                >
                  <option value="en">English</option>
                  <option value="es">Spanish</option>
                  <option value="fr">French</option>
                  <option value="de">German</option>
                  <option value="hi">Hindi</option>
                </select>
                <p className="mt-1 text-xs text-gray-500">{t('profile.contentLanguageHint')}</p>
              </div>

              <div>
                <label className="label">{t('profile.preferredDifficulty')}</label>
                <select
                  value={formData.learningPreferences.preferredDifficulty}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      learningPreferences: {
                        ...formData.learningPreferences,
                        preferredDifficulty: e.target.value,
                      },
                    })
                  }
                  className="input"
                >
                  <option value="easy">{t('quiz.beginner')}</option>
                  <option value="medium">{t('quiz.intermediate')}</option>
                  <option value="hard">{t('quiz.advanced')}</option>
                </select>
              </div>

              <div className="flex items-center gap-3">
                <input
                  id="notifications"
                  type="checkbox"
                  className="w-4 h-4 rounded border-gray-200 text-primary focus:ring-primary"
                  checked={formData.learningPreferences.notificationsEnabled}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      learningPreferences: {
                        ...formData.learningPreferences,
                        notificationsEnabled: e.target.checked,
                      },
                    })
                  }
                />
                <label htmlFor="notifications" className="text-sm text-gray-600">
                  {t('profile.enableNotifications')}
                </label>
              </div>

              {message && (
                <div className="p-3 bg-green-50 border border-green-100 rounded-lg text-sm text-green-700">
                  {message}
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="btn-primary w-auto py-3"
              >
                {saving ? t('profile.saving') : <><Save size={18} className="mr-2" /> {t('profile.saveChanges')}</>}
              </button>
            </form>
          </div>

          {/* Profile Sidebar */}
          <div className="space-y-6">
            <div className="card p-5">
              <div className="flex flex-col items-center text-center">
                <div className="relative mb-4 inline-flex">
                  <UserAvatar
                    user={user}
                    className="h-24 w-24 font-display text-4xl shadow-glow ring-4 ring-primary-50"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotoModal({ open: true, view: 'camera', src: null, source: 'camera' })}
                    aria-label={t('profile.takePhotoWithCamera')}
                    title={t('profile.takePhotoWithCamera')}
                    className="absolute bottom-1 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-primary-600 text-white shadow transition-colors hover:bg-primary-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
                  >
                    <Camera size={15} aria-hidden="true" />
                  </button>
                </div>
                <h3 className="font-display text-lg font-bold text-navy">{user?.name || t('profile.userFallback')}</h3>
                <p className="text-sm text-gray-500">{user?.email || ''}</p>
                <span className={`text-xs font-medium px-2 py-1 rounded ${
                  user?.role === 'admin' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'
                }`}>
                  {user?.role === 'admin'
                    ? t('profile.roleAdmin')
                    : user?.role === 'student'
                      ? t('profile.roleStudent')
                      : user?.role
                        ? user.role.charAt(0).toUpperCase() + user.role.slice(1)
                        : ''}
                </span>

                <div className="mt-4 w-full max-w-xs space-y-2">
                  {/* Upload + Take Photo share the top row (camera sits up
                      beside Upload instead of wrapping down below it). */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={removingAvatar}
                      className="btn-primary flex items-center justify-center px-3 py-2 text-xs whitespace-nowrap disabled:opacity-60"
                    >
                      <Camera size={14} className="mr-1.5 shrink-0" aria-hidden="true" /> {user?.avatar ? t('profile.changePhoto') : t('profile.uploadPhoto')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotoModal({ open: true, view: 'camera', src: null, source: 'camera' })}
                      disabled={removingAvatar}
                      className="btn-secondary flex items-center justify-center px-3 py-2 text-xs whitespace-nowrap disabled:opacity-60"
                    >
                      <Video size={14} className="mr-1.5 shrink-0" aria-hidden="true" /> {t('profile.takePhoto')}
                    </button>
                  </div>
                  {user?.avatar && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPhotoModal({ open: true, view: 'editor', src: resolveAvatarUrl(user), source: 'existing' })
                        }
                        disabled={removingAvatar}
                        className="btn-secondary flex items-center justify-center px-3 py-2 text-xs whitespace-nowrap disabled:opacity-60"
                      >
                        <Pencil size={14} className="mr-1.5 shrink-0" aria-hidden="true" /> {t('profile.editPhoto')}
                      </button>
                      <button
                        type="button"
                        onClick={handleRemoveAvatar}
                        disabled={removingAvatar}
                        className="btn-secondary flex items-center justify-center px-3 py-2 text-xs whitespace-nowrap text-red-600 disabled:opacity-60"
                      >
                        {removingAvatar ? (
                          <><Loader2 size={14} className="mr-1.5 animate-spin" aria-hidden="true" /> {t('profile.removing')}</>
                        ) : (
                          <><Trash2 size={14} className="mr-1.5 shrink-0" aria-hidden="true" /> {t('profile.removePhoto')}</>
                        )}
                      </button>
                    </div>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleAvatarFile}
                  aria-label={t('profile.uploadProfilePhoto')}
                />
                <p className="mt-2 text-[11px] text-slate-500">{t('profile.photoHint')}</p>
                {avatarStatus && (
                  <p
                    role="status"
                    className={`mt-3 w-full rounded-lg border p-2.5 text-left text-xs ${
                      avatarStatus.type === 'success'
                        ? 'border-green-100 bg-green-50 text-green-700'
                        : 'border-red-100 bg-red-50 text-red-600'
                    }`}
                  >
                    {avatarStatus.message}
                  </p>
                )}
              </div>
            </div>

            <div className="card p-5">
              <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                <Mail size={16} /> {t('profile.account')}
              </h3>
              <div className="space-y-3">
                <button
                  onClick={() => navigate('/forgot-password')}
                  className="w-full text-left p-3 rounded-lg border border-gray-200 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                >
                  <Lock size={16} className="text-slate-500 dark:text-slate-400" />
                  {t('profile.changePassword')}
                </button>
                <button
                  onClick={handleLogout}
                  className="w-full text-left p-3 rounded-lg border border-gray-200 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
                >
                  <LogOut size={16} className="text-red-500" />
                  {t('profile.signOut')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ProfilePhotoModal
        open={photoModal.open}
        view={photoModal.view}
        src={photoModal.src}
        source={photoModal.source}
        onClose={closePhotoModal}
        onSaved={handlePhotoSaved}
        onUploadInstead={handleUploadInstead}
      />
    </div>
  );
};

export default Profile;
