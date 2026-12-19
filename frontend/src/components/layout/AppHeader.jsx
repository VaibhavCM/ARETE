import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Menu,
  LogOut,
  ChevronRight,
  ChevronDown,
  User,
  Award,
  Settings,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../../store/authStore';
import api from '../../services/api';
import ThemeToggle from '../ui/ThemeToggle';
import LanguageSelector from '../ui/LanguageSelector';
import UserAvatar from '../ui/UserAvatar';

// Ordered longest-first so e.g. /admin/users wins over /admin.
// Values are i18n keys (nav.*) resolved with t() at render time.
const TITLES = [
  ['/admin/analytics', 'nav.platformAnalytics'],
  ['/admin/subjects', 'nav.subjectManagement'],
  ['/admin/topics', 'nav.topicManagement'],
  ['/admin/quizzes', 'nav.quizManagement'],
  ['/admin/users', 'nav.userManagement'],
  ['/admin/settings', 'nav.adminSettings'],
  ['/admin/certificate-settings', 'nav.certificateSettings'],
  ['/admin', 'nav.adminDashboard'],
  ['/quiz/attempt', 'nav.quizAttempt'],
  ['/quiz/result', 'nav.quizResult'],
  ['/history', 'nav.myQuizzes'],
  ['/quiz-history', 'nav.myQuizzes'],
  ['/dashboard', 'nav.dashboard'],
  ['/subjects', 'nav.myLearning'],
  ['/topics', 'nav.subjectTopics'],
  ['/weak-topics', 'nav.weakTopics'],
  ['/strong-topics', 'nav.strongTopics'],
  ['/documents', 'nav.documentLearning'],
  ['/learning-resources', 'nav.learningResources'],
  ['/learning-plan', 'nav.learningPlan'],
  ['/recommendations', 'nav.learningPlan'],
  ['/resources', 'nav.learningResources'],
  ['/performance', 'nav.performanceAnalytics'],
  ['/analytics', 'nav.performanceAnalytics'],
  ['/chat', 'nav.aiAssistant'],
  ['/certificates', 'nav.myCertificates'],
  ['/profile', 'nav.myProfile'],
  ['/settings', 'nav.settings'],
  ['/quizzes', 'nav.generateQuiz'],
  ['/quiz', 'nav.generateQuiz'],
];

const titleKeyForPath = (pathname) => {
  const [pattern, key] =
    TITLES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`)) || [];
  return key || null;
};

/**
 * Authenticated application header: sticky glass bar with the mobile menu
 * toggle, desktop sidebar-collapse toggle, page title/breadcrumb, and a
 * profile chip whose dropdown links to Profile, Certificates and Settings.
 * No search/notification chrome is shown because the backend exposes no
 * such feature — every control here performs a real action.
 */
const AppHeader = ({ onMenuClick, sidebarCollapsed = false, onToggleSidebar }) => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const [profileOpen, setProfileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const profileRef = useRef(null);
  const titleKey = titleKeyForPath(location.pathname);
  const title = titleKey ? t(titleKey) : 'ARETE';

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setProfileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profileOpen) return undefined;
    const onClick = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) setProfileOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setProfileOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [profileOpen]);

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (e) {
      // Best effort: clear local auth state regardless of server response.
    }
    logout();
    setProfileOpen(false);
    navigate('/login');
  };

  const menuItemClass =
    'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-primary-50 hover:text-primary-700';

  return (
    <header
      className={`sticky top-0 z-20 flex h-16 shrink-0 items-center gap-2 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-xl transition-shadow duration-300 sm:px-6 lg:px-8 ${
        scrolled ? 'shadow-[0_8px_28px_-14px_rgba(15,23,42,0.25)]' : ''
      }`}
    >
      <button
        className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-primary-50 hover:text-primary-700 lg:hidden"
        onClick={onMenuClick}
        aria-label="Open navigation"
      >
        <Menu size={22} />
      </button>

      {onToggleSidebar && (
        <button
          className="hidden rounded-lg p-2 text-slate-500 transition-colors hover:bg-primary-50 hover:text-primary-700 lg:inline-flex"
          onClick={onToggleSidebar}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {sidebarCollapsed ? <ChevronsRight size={20} /> : <ChevronsLeft size={20} />}
        </button>
      )}

      <div className="min-w-0">
        <nav className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400" aria-label="Breadcrumb">
          <span className="hidden sm:inline">ARETE</span>
          <ChevronRight size={12} className="hidden sm:inline" />
          <span className="truncate">{user?.role === 'admin' ? t('nav.administration') : t('nav.student')}</span>
          <ChevronRight size={12} />
          <span className="truncate text-primary-600">{title}</span>
        </nav>
        <h1 className="truncate font-display text-base font-bold text-navy sm:text-lg">{title}</h1>
      </div>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <LanguageSelector className="hidden md:block" />
        <ThemeToggle />
        {user && (
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setProfileOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              className="flex items-center gap-2 rounded-full p-1 transition-colors hover:bg-primary-50"
            >
              <UserAvatar user={user} className="h-9 w-9 text-sm shadow-glow" />
              <span className="hidden text-left leading-tight xl:block">
                <span className="block max-w-[150px] truncate text-sm font-semibold text-navy">{user.name}</span>
                <span className="block text-xs capitalize text-slate-500">{user.role || 'student'}</span>
              </span>
              <ChevronDown
                size={15}
                className={`hidden text-slate-500 dark:text-slate-400 transition-transform sm:block ${profileOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {profileOpen && (
              <div
                role="menu"
                className="animate-fade-up absolute right-0 top-[calc(100%+10px)] w-60 rounded-2xl border border-slate-100 bg-white p-2 shadow-lift"
              >
                <div className="border-b border-slate-100 px-3 py-2.5">
                  <p className="truncate text-sm font-semibold text-navy">{user.name}</p>
                  <p className="truncate text-xs text-slate-500">{user.email}</p>
                  <span className="badge badge-primary mt-1.5 capitalize">{user.role || 'student'}</span>
                </div>
                <Link to="/profile" className={menuItemClass} onClick={() => setProfileOpen(false)}>
                  <User size={16} /> {t('nav.myProfile')}
                </Link>
                <Link to="/certificates" className={menuItemClass} onClick={() => setProfileOpen(false)}>
                  <Award size={16} /> {t('nav.myCertificates')}
                </Link>
                <Link to="/settings" className={menuItemClass} onClick={() => setProfileOpen(false)}>
                  <Settings size={16} /> {t('nav.settings')}
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
                >
                  <LogOut size={16} /> {t('common.logout')}
                </button>
              </div>
            )}
          </div>
        )}
        <button
          onClick={handleLogout}
          className="btn-secondary px-3 py-2 text-sm"
          aria-label={t('common.logout')}
        >
          <LogOut size={16} className="sm:mr-1" />
          <span className="hidden sm:inline">{t('common.logout')}</span>
        </button>
      </div>
    </header>
  );
};

export default AppHeader;
