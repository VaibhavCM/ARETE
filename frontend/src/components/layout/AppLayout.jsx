import React, { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import AppHeader from './AppHeader';

/**
 * Authenticated application layout.
 *
 * Structure (no fixed positioning over content, no negative margins):
 *   <div flex>
 *     <Sidebar/>            sticky navy column on desktop (collapsible),
 *                           slide-in drawer on mobile
 *     <div flex-1 min-w-0>  header (sticky) + <main> with container padding
 *
 * The main area therefore always occupies exactly the remaining width —
 * the sidebar can never cover or clip page content at any breakpoint.
 * Page content fades/rises in on navigation. The daily-inspiration
 * feature is deliberately NOT part of this layout: it exists only on the
 * public home page.
 */
const AppLayout = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const location = useLocation();

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen w-full bg-[#f5f7fc]">
      <Sidebar
        mobileOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader
          onMenuClick={() => setMobileOpen(true)}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((value) => !value)}
        />
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div key={location.pathname} className="animate-page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};

export default AppLayout;
