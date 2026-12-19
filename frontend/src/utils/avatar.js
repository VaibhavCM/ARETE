import { API_ORIGIN } from '../services/api';
import i18n from '../i18n';

/**
 * Absolute URL for a user's uploaded profile photo, or null when the user
 * has none (components then render the initials avatar). Stored values are
 * backend-relative paths like `/uploads/avatars/<file>`; absolute URLs are
 * passed through untouched.
 */
export function resolveAvatarUrl(user) {
  const avatar = user?.avatar;
  if (!avatar) return null;
  if (/^https?:\/\//i.test(avatar) || avatar.startsWith('data:')) return avatar;
  return `${API_ORIGIN}${avatar.startsWith('/') ? '' : '/'}${avatar}`;
}

export const AVATAR_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024; // 5MB — mirrors the backend limit

/**
 * Returns a user-facing (translated) error string, or null when the file
 * is acceptable. English values equal the original messages, so callers
 * matching legacy English strings keep working.
 */
export function validateAvatarFile(file) {
  if (!file) return i18n.t('profile.photoChooseFirst');
  if (!AVATAR_ACCEPTED_TYPES.includes(file.type)) {
    return i18n.t('profile.photoInvalidType');
  }
  if (file.size > AVATAR_MAX_BYTES) {
    return i18n.t('profile.photoTooLarge');
  }
  return null;
}
