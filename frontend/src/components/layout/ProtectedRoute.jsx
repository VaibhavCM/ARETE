import React from 'react';
import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../../store/authStore';

/**
 * Route guard. Wrap a layout/element:
 *   <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>} />
 *   <Route element={<ProtectedRoute allowedRoles={['admin']}><AppLayout /></ProtectedRoute>} />
 *
 * - Auth still resolving  -> loading indicator (never a blank screen)
 * - Not authenticated     -> redirect to /login
 * - Wrong role            -> redirect to /unauthorized
 */
const ProtectedRoute = ({ children, allowedRoles = [] }) => {
  const { t } = useTranslation();
  const { user, isAuthenticated, isLoading } = useAuthStore();

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gray-50">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
        <p className="text-sm text-gray-500">{t('common.loadingSession')}</p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return children;
};

export default ProtectedRoute;
