import React, { useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import useAuthStore from './store/authStore';
import i18n, { applyInterfaceLanguage } from './i18n';
import PublicLayout from './components/layout/PublicLayout';
import AppLayout from './components/layout/AppLayout';
import ProtectedRoute from './components/layout/ProtectedRoute';
import NotFound from './pages/common/NotFound';
import Unauthorized from './pages/common/Unauthorized';

// Public pages
import Home from './pages/public/Home';
import Features from './pages/public/Features';
import HowItWorks from './pages/public/HowItWorks';
import About from './pages/public/About';
import Contact from './pages/public/Contact';
import VerifyCertificate from './pages/public/VerifyCertificate';
import PrivacyPolicy from './pages/public/PrivacyPolicy';
import TermsConditions from './pages/public/TermsConditions';
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import ForgotPassword from './pages/auth/ForgotPassword';
import ResetPassword from './pages/auth/ResetPassword';

// Authenticated (student-capable) pages
import Dashboard from './pages/student/Dashboard';
import Subjects from './pages/student/Subjects';
import Topics from './pages/student/Topics';
import Quiz from './pages/student/Quiz';
import QuizAttempt from './pages/student/QuizAttempt';
import Result from './pages/student/Result';
import WeakTopics from './pages/student/WeakTopics';
import StrongTopics from './pages/student/StrongTopics';
import Analytics from './pages/student/Analytics';
import History from './pages/student/History';
import Resources from './pages/student/Resources';
import Profile from './pages/student/Profile';
import Settings from './pages/student/Settings';
import Chat from './pages/student/Chat';
import Documents from './pages/student/Documents';
import AttemptDetail from './pages/student/AttemptDetail';
import Certificates from './pages/student/Certificates';
import LearningPlan from './pages/student/LearningPlan';

// Admin pages
import AdminDashboard from './pages/admin/AdminDashboard';
import UserManagement from './pages/admin/UserManagement';
import SubjectManagement from './pages/admin/SubjectManagement';
import TopicManagement from './pages/admin/TopicManagement';
import QuizManagement from './pages/admin/QuizManagement';
import AdminAnalytics from './pages/admin/AdminAnalytics';
import CertificateSettings from './pages/admin/CertificateSettings';

// ---- Public routes (navbar will be added to Home page) ----
const publicRoutes = [
  { path: '/', element: <Home /> },
  { path: '/features', element: <Features /> },
  { path: '/how-it-works', element: <HowItWorks /> },
  { path: '/about', element: <About /> },
  { path: '/contact', element: <Contact /> },
  { path: '/login', element: <Login /> },
  { path: '/register', element: <Register /> },
  { path: '/forgot-password', element: <ForgotPassword /> },
  { path: '/reset-password/:token', element: <ResetPassword /> },
  { path: '/verify-certificate', element: <VerifyCertificate /> },
  { path: '/verify-certificate/:certificateId', element: <VerifyCertificate /> },
  { path: '/privacy-policy', element: <PrivacyPolicy /> },
  { path: '/terms-and-conditions', element: <TermsConditions /> },
  { path: '/unauthorized', element: <Unauthorized /> },
  { path: '*', element: <NotFound /> },
];

// ---- Student protected routes ----
// Paths are full URLs (with leading slash) at the root level.
// These match the sidebar navigation exactly: /dashboard, /subjects, /chat, etc.
const studentRoutes = [
  { path: '/dashboard', element: <Dashboard /> },
  { path: '/subjects', element: <Subjects /> },
  { path: '/topics/:id', element: <Topics /> },
  { path: '/quiz', element: <Quiz /> },
  { path: '/quizzes', element: <Quiz /> },
  { path: '/quiz/attempt/:id', element: <QuizAttempt /> },
  { path: '/quiz/result/:id', element: <Result /> },
  { path: '/weak-topics', element: <WeakTopics /> },
  { path: '/strong-topics', element: <StrongTopics /> },
  { path: '/analytics', element: <Analytics /> },
  { path: '/performance', element: <Analytics /> },
  { path: '/history', element: <History /> },
  { path: '/quiz-history', element: <History /> },
  { path: '/history/:attemptId', element: <AttemptDetail /> },
  { path: '/resources', element: <Resources /> },
  { path: '/learning-resources', element: <Resources /> },
  { path: '/documents', element: <Documents /> },
  { path: '/chat', element: <Chat /> },
  { path: '/profile', element: <Profile /> },
  { path: '/certificates', element: <Certificates /> },
  { path: '/learning-plan', element: <LearningPlan /> },
  { path: '/recommendations', element: <LearningPlan /> },
  { path: '/settings', element: <Settings /> },
];

// ---- Admin protected routes ----
// Paths are full URLs (with leading slash) at the root level.
const adminRoutes = [
  { path: '/admin', element: <AdminDashboard /> },
  { path: '/admin/users', element: <UserManagement /> },
  { path: '/admin/subjects', element: <SubjectManagement /> },
  { path: '/admin/topics', element: <TopicManagement /> },
  { path: '/admin/quizzes', element: <QuizManagement /> },
  { path: '/admin/analytics', element: <AdminAnalytics /> },
  { path: '/admin/certificate-settings', element: <CertificateSettings /> },
  { path: '/admin/settings', element: <Settings /> },
];

function LanguageSync() {
  const interfaceLanguage = useAuthStore((state) => state.user?.interfaceLanguage);
  useEffect(() => {
    if (interfaceLanguage && interfaceLanguage !== i18n.language) {
      applyInterfaceLanguage(interfaceLanguage).catch(() => {});
    }
  }, [interfaceLanguage]);
  return null;
}

function App() {
  return (
    <>
      <LanguageSync />
      <Routes>
        {/* Public routes */}
        {publicRoutes.map(({ path, element }) => (
          <Route key={path} path={path} element={element} />
        ))}

        {/* Authenticated app routes (student + admin) share AppLayout/Outlet */}
        <Route
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          {studentRoutes.map(({ path, element }) => (
            <Route key={path} path={path} element={element} />
          ))}
          {adminRoutes.map(({ path, element }) => (
            <Route
              key={path}
              path={path}
              element={<ProtectedRoute allowedRoles={['admin']}>{element}</ProtectedRoute>}
            />
          ))}
        </Route>
      </Routes>
    </>
  );
}

export default App;