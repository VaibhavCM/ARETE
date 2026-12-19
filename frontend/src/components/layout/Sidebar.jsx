import React, { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  BookOpen,
  Target,
  Lightbulb,
  FileText,
  MessageCircle,
  Upload,
  GraduationCap,
  User,
  Settings,
  LogOut,
  X,
  ShieldAlert,
  Users,
  Layers,
  ClipboardList,
  ListChecks,
  BarChart3,
  Award,
  BadgeCheck,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../../store/authStore';
import UserAvatar from '../ui/UserAvatar';
import api from '../../services/api';

// Primary student navigation, in the order learners expect. Every entry
// points at an existing route; aliases keep legacy URLs highlighted.
const STUDENT_PRIMARY = [
  { key: 'nav.dashboard', icon: LayoutDashboard, path: '/dashboard' },
  { key: 'nav.myLearning', icon: BookOpen, path: '/subjects' },
  { key: 'nav.aiAssistant', icon: MessageCircle, path: '/chat' },
  { key: 'nav.generateQuiz', icon: Target, path: '/quiz', aliases: ['/quizzes'] },
  { key: 'nav.myQuizzes', icon: ClipboardList, path: '/quiz-history', aliases: ['/history'] },
  { key: 'nav.myCertificates', icon: Award, path: '/certificates' },
  { key: 'nav.learningResources', icon: FileText, path: '/learning-resources', aliases: ['/resources'] },
  { key: 'nav.performanceAnalytics', icon: BarChart3, path: '/performance', aliases: ['/analytics'] },
];

const STUDENT_TOOLS = [
  { key: 'nav.documentLearning', icon: Upload, path: '/documents' },
  { key: 'nav.learningPlan', icon: ListChecks, path: '/learning-plan', aliases: ['/recommendations'] },
  { key: 'nav.weakTopics', icon: Target, path: '/weak-topics' },
  { key: 'nav.strongTopics', icon: Lightbulb, path: '/strong-topics' },
];

// Admin navigation (rendered only when the authenticated user's role is
// actually 'admin' — never rendered for students).
const ADMIN_ITEMS = [
  { key: 'nav.adminDashboard', icon: ShieldAlert, path: '/admin' },
  { key: 'nav.userManagement', icon: Users, path: '/admin/users' },
  { key: 'nav.subjectManagement', icon: BookOpen, path: '/admin/subjects' },
  { key: 'nav.topicManagement', icon: Layers, path: '/admin/topics' },
  { key: 'nav.quizManagement', icon: ClipboardList, path: '/admin/quizzes' },
  { key: 'nav.platformAnalytics', icon: BarChart3, path: '/admin/analytics' },
  { key: 'nav.certificateSettings', icon: BadgeCheck, path: '/admin/certificate-settings' },
  { key: 'nav.settings', icon: Settings, path: '/admin/settings' },
];

const NavLinks = ({ items, location, onNavigate, collapsed = false }) => {
  const { t } = useTranslation();
  const isActive = (item) => {
    const paths = [item.path, ...(item.aliases || [])];
    return paths.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`));
  };

  return (
    <>
      {items.map((item) => {
        const active = isActive(item);
        const Icon = item.icon;
        return (
          <Link
            key={item.path}
            to={item.path}
            onClick={onNavigate}
            title={collapsed ? t(item.key) : undefined}
            aria-label={collapsed ? t(item.key) : undefined}
            className={`sidebar-link ${collapsed ? 'justify-center px-0' : ''} ${active ? 'sidebar-link-active' : ''}`}
            aria-current={active ? 'page' : undefined}
          >
            <Icon size={19} className="shrink-0" />
            {!collapsed && <span className="ml-3 truncate">{t(item.key)}</span>}
          </Link>
        );
      })}
    </>
  );
};

const SectionHeading = ({ collapsed, children }) =>
  collapsed ? (
    <div className="mx-3 my-3 border-t border-white/10" aria-hidden="true" />
  ) : (
    <h3 className="px-3 pb-2 pt-1 text-[11px] font-bold uppercase tracking-[0.14em] text-indigo-200">
      {children}
    </h3>
  );

/**
 * Authenticated sidebar on a deep-navy surface.
 * Desktop: sticky in-flow column that can collapse to an icon rail.
 * Mobile/tablet: slide-in drawer toggled from the app header, closable via
 * the overlay, the X button, navigation, or the Escape key.
 * Content is rendered from the authenticated user's actual role.
 */
const Sidebar = ({ mobileOpen = false, onClose, collapsed = false, onToggleCollapse }) => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileOpen, onClose]);

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (e) {
      // Best effort: clear local auth state regardless of server response.
    }
    logout();
    if (onClose) onClose();
    navigate('/login');
  };

  const accountItems = isAdmin
    ? [
        { key: 'nav.myProfile', icon: User, path: '/profile' },
        { key: 'nav.myDashboard', icon: LayoutDashboard, path: '/dashboard' },
      ]
    : [
        { key: 'nav.myProfile', icon: User, path: '/profile' },
        { key: 'nav.settings', icon: Settings, path: '/settings' },
      ];

  const navContent = (effectiveCollapsed, onNavigate, showClose) => (
    <div className="flex h-full flex-col bg-gradient-to-b from-navy-800 via-navy to-navy-950 text-white">
      {/* Brand */}
      <div
        className={`flex items-center border-b border-white/10 py-4 ${
          effectiveCollapsed ? 'justify-center px-2' : 'gap-2.5 px-5'
        }`}
      >
        <Link
          to={isAdmin ? '/admin' : '/dashboard'}
          onClick={onNavigate}
          className="flex shrink-0 items-center gap-2.5"
          aria-label={t('nav.areteHome')}
          title={effectiveCollapsed ? 'ARETE' : undefined}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary-500 to-secondary-500 text-white shadow-glow">
            <GraduationCap size={19} />
          </span>
          {!effectiveCollapsed && (
            <span className="leading-none">
              <span className="block font-display text-lg font-bold tracking-tight text-white">ARETE</span>
              <span className="mt-1 block text-[9px] font-semibold uppercase tracking-[0.2em] text-indigo-200">
                {t('nav.tagline')}
              </span>
            </span>
          )}
        </Link>
        {showClose ? (
          <button
            className="ml-auto rounded-lg p-1.5 text-indigo-200 transition-colors hover:bg-white/10 hover:text-white"
            onClick={onClose}
            aria-label={t('nav.closeNavigation')}
          >
            <X size={20} />
          </button>
        ) : (
          !effectiveCollapsed &&
          onToggleCollapse && (
            <button
              className="ml-auto hidden rounded-lg p-1.5 text-indigo-200 transition-colors hover:bg-white/10 hover:text-white lg:inline-flex"
              onClick={onToggleCollapse}
              aria-label={t('nav.collapseSidebar')}
              title={t('nav.collapseSidebar')}
            >
              <ChevronsLeft size={18} />
            </button>
          )
        )}
        {effectiveCollapsed && !showClose && onToggleCollapse && (
          <button
            className="absolute start-full top-[74px] hidden h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full border border-white/15 bg-navy-800 text-indigo-200 shadow-lift transition-colors hover:text-white lg:flex"
            onClick={onToggleCollapse}
            aria-label={t('nav.expandSidebar')}
            title={t('nav.expandSidebar')}
          >
            <ChevronsRight size={15} />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav
        className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
        aria-label={t('nav.application')}
      >
        {isAdmin ? (
          <>
            <SectionHeading collapsed={effectiveCollapsed}>{t('nav.administration')}</SectionHeading>
            <NavLinks items={ADMIN_ITEMS} location={location} onNavigate={onNavigate} collapsed={effectiveCollapsed} />
          </>
        ) : (
          <>
            <NavLinks items={STUDENT_PRIMARY} location={location} onNavigate={onNavigate} collapsed={effectiveCollapsed} />
            <div className="pt-5">
              <SectionHeading collapsed={effectiveCollapsed}>{t('nav.studyTools')}</SectionHeading>
              <NavLinks items={STUDENT_TOOLS} location={location} onNavigate={onNavigate} collapsed={effectiveCollapsed} />
            </div>
          </>
        )}

        <div className="pt-5">
          <SectionHeading collapsed={effectiveCollapsed}>{t('nav.account')}</SectionHeading>
          <NavLinks items={accountItems} location={location} onNavigate={onNavigate} collapsed={effectiveCollapsed} />
          <button
            onClick={handleLogout}
            title={effectiveCollapsed ? t('common.logout') : undefined}
            aria-label={effectiveCollapsed ? t('common.logout') : undefined}
            className={`sidebar-link w-full text-left text-rose-200 hover:bg-rose-500/15 hover:text-white ${
              effectiveCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut size={19} className="shrink-0 text-rose-300" />
            {!effectiveCollapsed && <span className="ml-3">{t('common.logout')}</span>}
          </button>
        </div>
      </nav>

      {/* Current user */}
      {user && (
        <div className="border-t border-white/10 px-4 py-4">
          <div className={`flex items-center ${effectiveCollapsed ? 'justify-center' : 'gap-3'}`}>
            <UserAvatar
              user={user}
              className="h-10 w-10 text-sm ring-2 ring-white/20"
              title={effectiveCollapsed ? user.name : undefined}
            />
            {!effectiveCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">{user.name}</p>
                <p className="truncate text-xs text-indigo-200">{user.role === 'admin' ? t('nav.admin') : t('nav.student')}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop / tablet-large: in-flow sticky sidebar (collapsible rail) */}
      <aside
        className={`sticky top-0 z-30 hidden h-screen shrink-0 border-r border-white/10 shadow-[12px_0_32px_-16px_rgba(7,13,29,0.45)] transition-[width] duration-300 lg:block ${
          collapsed ? 'w-[88px]' : 'w-[280px]'
        }`}
      >
        {navContent(collapsed, undefined, false)}
      </aside>

      {/* Mobile / tablet drawer */}
      {mobileOpen && (
        <>
          <button
            aria-label={t('nav.closeNavigation')}
            className="animate-fade-in fixed inset-0 z-40 bg-navy-950/55 backdrop-blur-[2px] lg:hidden"
            onClick={onClose}
          />
          <aside className="animate-drawer-in fixed inset-y-0 start-0 z-50 w-[280px] max-w-[85vw] shadow-lift lg:hidden">
            {navContent(false, onClose, true)}
          </aside>
        </>
      )}
    </>
  );
};

export default Sidebar;
