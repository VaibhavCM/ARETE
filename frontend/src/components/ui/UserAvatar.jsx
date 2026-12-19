import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveAvatarUrl } from '../../utils/avatar';

/**
 * User avatar: shows the uploaded profile photo when one exists (with a
 * graceful fallback to the gradient initials circle if it fails to load),
 * otherwise the initials circle. `className` controls size/ring/shadow;
 * font sizing defaults to text-sm.
 */
const UserAvatar = ({ user, className = '', title }) => {
  const { t } = useTranslation();
  const src = resolveAvatarUrl(user);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const base =
    'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-primary-600 to-secondary-600 font-bold text-white';

  if (src && !failed) {
    return (
      <span className={`${base} ${className}`} title={title} aria-hidden={title ? undefined : 'true'}>
        <img
          src={src}
          alt={title ? t('common.profilePhotoOf', { name: user?.name || 'user' }) : ''}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  return (
    <span className={`${base} ${className}`} title={title} aria-hidden={title ? undefined : 'true'}>
      {(user?.name || 'U').charAt(0).toUpperCase()}
    </span>
  );
};

export default UserAvatar;
