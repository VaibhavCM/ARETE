import React, { Suspense, lazy, useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import useAuthStore from './store/authStore';
import i18n, { applyInterfaceLanguage } from './i18n';
import AppLayout from './components/layout/AppLayout';
import ProtectedRoute from './components/layout/ProtectedRoute';

const PageLoader = () => (
  <div className="flex min-h-[40vh] items-center justify-center">
    <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" />
  </div>
);

const lazyPage = (loader) => lazy(loader);

// Public pages
const Home = lazyPage(() => import('./pages/public/Home'));
const Features = lazyPage(() => import('./pages/public/Features'));
const HowItWorks = lazyPage(() => import('./pages/public/HowItWorks'));
const About = lazyPage(() => import('./pages/public/About'));
const Contact = lazyPage(() => import('./pages/public/Contact'));
const VerifyCertificate = lazyPage(() => import('./pages/public/VerifyCertificate'));
const PrivacyPolicy = lazyPage(() => import('./pages/public/PrivacyPolicy'));
const TermsConditions = lazyPage(() => import('./pages/public/TermsConditions'));
const Login = lazyPage(() => import('./pages/auth/Login'));
const Register = lazyPage(() => import('./pages/auth/Register'));
const ForgotPassword = lazyPage(() => import('./pages/auth/ForgotPassword'));
const ResetPassword = lazyPage(() => import('./pages/auth/ResetPassword'));
const NotFound = lazyPage(() => import('./pages/common/NotFound'));
const Unauthorized = lazyPage(() => import('./pages/common/Unauthorized'));

// Authenticated (student-capable) pages
const Dashboard = lazyPage(() => import('./pages/student/Dashboard'));
const Subjects = lazyPage(() => import('./pages/student/Subjects'));
const Topics = lazyPage(() => import('./pages/student/Topics'));
const Quiz = lazyPage(() => import('./pages/student/Quiz'));
const QuizAttempt = lazyPage(() => import('./pages/student/QuizAttempt'));
const Result = lazyPage(() => import('./pages/student/Result'));
const WeakTopics = lazyPage(() => import('./pages/student/WeakTopics'));
const StrongTopics = lazyPage(() => import('./pages/student/StrongTopics'));
const Analytics = lazyPage(() => import('./pages/student/Analytics'));
const History = lazyPage(() => import('./pages/student/History'));
const Resources = lazyPage(() => import('./pages/student/Resources'));
const Profile = lazyPage(() => import('./pages/student/Profile'));
const Settings = lazyPage(() => import('./pages/student/Settings'));
const Chat = lazyPage(() => import('./pages/student/Chat'));
const Documents = lazyPage(() => import('./pages/student/Documents'));
const AttemptDetail = lazyPage(() => import('./pages/student/AttemptDetail'));
const Certificates = lazyPage(() => import('./pages/student/Certificates'));
const LearningPlan = lazyPage(() => import('./pages/student/LearningPlan'));

// Admin pages
const AdminDashboard = lazyPage(() => import('./pages/admin/AdminDashboard'));
const UserManagement = lazyPage(() => import('./pages/admin/UserManagement'));
const SubjectManagement = lazyPage(() => import('./pages/admin/SubjectManagement'));
const TopicManagement = lazyPage(() => import('./pages/admin/TopicManagement'));
const QuizManagement = lazyPage(() => import('./pages/admin/QuizManagement'));
const AdminAnalytics = lazyPage(() => import('./pages/admin/AdminAnalytics'));
const CertificateSettings = lazyPage(() => import('./pages/admin/CertificateSettings'));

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
      <Suspense fallback={<PageLoader />}>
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
      </Suspense>
    </>
  );
}

export default App;