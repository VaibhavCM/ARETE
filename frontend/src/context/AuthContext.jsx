import React, { createContext, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import api from '../services/api';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const { t } = useTranslation();
  const { user, token, isAuthenticated, isLoading, setUser, setLoading } = useAuthStore();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        const stored = localStorage.getItem('arete-auth-storage');
        if (stored) {
          const parsed = JSON.parse(stored);
          const t = parsed.state?.token;
          const u = parsed.state?.user;
          if (t && u) {
            // Verify with backend
            const response = await api.get('/auth/me');
            setUser(response.data.data, t);
          } else {
            setUser(null, null);
          }
        } else {
          setUser(null, null);
        }
      } catch (error) {
        setUser(null, null);
      } finally {
        setLoading(false);
        setChecked(true);
      }
    };

    checkAuth();
  }, []);

  if (isLoading && !checked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gray-50">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-primary" />
        <p className="text-sm text-gray-500">{t('common.loadingApp')}</p>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, token, isAuthenticated, setUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
