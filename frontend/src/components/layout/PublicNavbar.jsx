import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Menu,
  X,
  GraduationCap,
  LogOut,
  ChevronDown,
  User,
  Settings,
  Award,
  LayoutDashboard,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../../store/authStore';
import api from '../../services/api';
import ThemeToggle from '../ui/ThemeToggle';
import LanguageSelector from '../ui/LanguageSelector';
import UserAvatar from '../ui/UserAvatar';

/**
 * Public website navigation bar. Sticky (in normal document flow), so it
 * can never overlap page content. Adapts to authentication state: guests
 * get Login / Get Started; signed-in learners get app shortcuts and a
 * profile dropdown. Used only by the public layout.
 */
const PublicNavbar = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const profileRef = useRef(null);
  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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
    setMobileOpen(false);
    setProfileOpen(false);
    navigate('/login');
  };

  const PUBLIC_LINKS = [
    { key: 'nav.home', path: '/' },
    { key: 'nav.exploreLearning', path: user ? '/subjects' : '/features' },
    { key: 'nav.aiAssistant', path: '/chat' },
    { key: 'nav.quizzes', path: '/quiz' },
    { key: 'nav.aboutUs', path: '/about' },
    { key: 'nav.contact', path: '/contact' },
  ];

  const linkClass = ({ isActive }) =>
    `rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
      isActive
        ? 'bg-primary-50 text-primary-700 shadow-[inset_0_0_0_1px_rgba(99,102,241,0.18)]'
        : 'text-slate-600 hover:bg-slate-50 hover:text-primary-700'
    }`;

  const mobileLinkClass = ({ isActive }) =>
    `block rounded-xl px-4 py-3 text-sm font-medium transition-colors ${
      isActive ? 'bg-primary-50 text-primary-700' : 'text-slate-700 hover:bg-slate-50'
    }`;

  const menuItemClass =
    'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-primary-50 hover:text-primary-700';

  return (
    <header
      className={`sticky top-0 z-50 border-b border-slate-100/80 bg-white/85 backdrop-blur-xl transition-shadow duration-300 ${
        scrolled ? 'shadow-[0_8px_30px_-12px_rgba(15,23,42,0.18)]' : ''
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-[68px] items-center justify-between gap-3">
          {/* Logo */}
          <Link to="/" className="flex shrink-0 items-center gap-2.5" onClick={() => setMobileOpen(false)}>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary-600 to-secondary-600 text-white shadow-glow">
              <GraduationCap size={20} />
            </span>
            <span className="leading-none">
              <span className="block font-display text-xl font-bold tracking-tight text-navy">ARETE</span>
              <span className="mt-0.5 hidden text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400 sm:block">
                {t('nav.tagline')}
              </span>
            </span>
          </Link>

          {/* Desktop navigation */}
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Public">
            {PUBLIC_LINKS.map((link) => (
              <NavLink key={link.key} to={link.path} end={link.path === '/'} className={linkClass}>
                {t(link.key)}
              </NavLink>
            ))}
            <LanguageSelector className="ml-1 hidden xl:block" />
            <ThemeToggle className="ml-2" />

            {user ? (
              <div className="ml-2 flex items-center gap-3">
                <Link
                  to={isAdmin ? '/admin' : '/dashboard'}
                  className="btn-primary px-4 py-2 text-sm"
                >
                  <LayoutDashboard size={16} className="mr-1.5" />
                  {isAdmin ? t('nav.admin') : t('nav.dashboard')}
                </Link>
                <div className="relative" ref={profileRef}>
                  <button
                    type="button"
                    onClick={() => setProfileOpen((open) => !open)}
                    aria-haspopup="menu"
                    aria-expanded={profileOpen}
                    className="flex items-center gap-1.5 rounded-full p-1 transition-colors hover:bg-slate-100"
                  >
                    <UserAvatar user={user} className="h-9 w-9 text-sm" />
                    <ChevronDown
                      size={15}
                      className={`text-slate-500 transition-transform ${profileOpen ? 'rotate-180' : ''}`}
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
                      <button type="button" onClick={handleLogout} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50">
                        <LogOut size={16} /> {t('common.logout')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="ml-2 flex items-center gap-2">
                <NavLink to="/login" className={linkClass}>
                  {t('common.login')}
                </NavLink>
                <Link to="/register" className="btn-primary px-4 py-2 text-sm">
                  {t('nav.getStarted')}
                </Link>
              </div>
            )}
          </nav>

          {/* Mobile: language + theme toggle + menu button */}
          <div className="flex items-center gap-2 lg:hidden">
            <LanguageSelector />
            <ThemeToggle />
          <button
            className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-navy dark:text-slate-200 dark:hover:bg-slate-800 lg:hidden"
            onClick={() => setMobileOpen((open) => !open)}
            aria-label="Toggle menu"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={24} /> : <Menu size={24} />}
          </button>
          </div>
        </div>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <nav className="border-t border-slate-100 bg-white lg:hidden" aria-label="Public mobile">
          <div className="space-y-1 px-4 py-4">
            {PUBLIC_LINKS.map((link) => (
              <NavLink
                key={link.key}
                to={link.path}
                end={link.path === '/'}
                className={mobileLinkClass}
                onClick={() => setMobileOpen(false)}
              >
                {t(link.key)}
              </NavLink>
            ))}
            {user ? (
              <>
                <NavLink
                  to={isAdmin ? '/admin' : '/dashboard'}
                  className={mobileLinkClass}
                  onClick={() => setMobileOpen(false)}
                >
                  {isAdmin ? t('nav.adminDashboard') : t('nav.dashboard')}
                </NavLink>
                <NavLink to="/profile" className={mobileLinkClass} onClick={() => setMobileOpen(false)}>
                  {t('nav.myProfile')}
                </NavLink>
                <NavLink to="/certificates" className={mobileLinkClass} onClick={() => setMobileOpen(false)}>
                  {t('nav.myCertificates')}
                </NavLink>
                <button
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2 rounded-xl px-4 py-3 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
                >
                  <LogOut size={16} /> {t('common.logout')}
                </button>
              </>
            ) : (
              <>
                <NavLink to="/login" className={mobileLinkClass} onClick={() => setMobileOpen(false)}>
                  {t('common.login')}
                </NavLink>
                <Link
                  to="/register"
                  className="btn-primary mt-2 w-full text-center"
                  onClick={() => setMobileOpen(false)}
                >
                  {t('nav.getStarted')}
                </Link>
              </>
            )}
          </div>
        </nav>
      )}
    </header>
  );
};

export default PublicNavbar;
