import React from 'react';
import { Outlet } from 'react-router-dom';
import PublicNavbar from './PublicNavbar';
import Footer from './Footer';

/**
 * Layout for public pages (home, features, how-it-works, about, contact,
 * login, register, forgot/reset password). Sticky navbar + footer with
 * normal document flow — no fixed positioning, so nothing can overlap.
 */
const PublicLayout = () => {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <PublicNavbar />
      <main className="w-full flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
};

export default PublicLayout;
