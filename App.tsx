import React, { Suspense, lazy, useEffect } from 'react';
import { AppPage } from './types';
import { useAppContext } from './contexts/AppContext';
import { analyticsService } from './services/analyticsService';

import Header from './components/Header';
import Footer from './components/Footer';
import LandingPage from './pages/LandingPage';
import ErrorBoundary from './components/ErrorBoundary';
import WorkflowProgress from './components/WorkflowProgress';
import AnimatedOpenArchLogo from './components/AnimatedOpenArchLogo';
import { getBlogPostBySlug } from './data/blogPosts';

const UploadAudioPage = lazy(() => import('./pages/UploadAudioPage'));
const MasteringSettingsPage = lazy(() => import('./pages/MasteringSettingsPage'));
const ProcessingAudioPage = lazy(() => import('./pages/ProcessingAudioPage'));
const PreviewAndComparePage = lazy(() => import('./pages/PreviewAndComparePage'));
const DownloadMasterPage = lazy(() => import('./pages/DownloadMasterPage'));
const UserDashboardPage = lazy(() => import('./pages/UserDashboardPage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const BuyCreditsPage = lazy(() => import('./pages/BuyCreditsPage'));
const BlogPage = lazy(() => import('./pages/BlogPage'));
const LegalPage = lazy(() => import('./pages/LegalPage'));

const PAGE_NAMES: Record<AppPage, string> = {
  [AppPage.LANDING]: 'Home',
  [AppPage.UPLOAD]: 'Upload Audio',
  [AppPage.SETTINGS]: 'Choose Your Sound',
  [AppPage.PROCESSING]: 'Mastering Song',
  [AppPage.PREVIEW]: 'Listen & Compare',
  [AppPage.DOWNLOAD]: 'Download Master',
  [AppPage.DASHBOARD]: 'Library',
  [AppPage.AUTH]: 'Sign In',
  [AppPage.BUY_CREDITS]: 'Buy Credits',
  [AppPage.BLOG]: 'Blog',
  [AppPage.LEGAL]: 'Support & Policies',
};

const LEGAL_TITLES: Record<string, string> = {
  terms: 'Terms of Service',
  privacy: 'Privacy Policy',
  refunds: 'Refund Policy',
  support: 'Support',
};

const PageLoader: React.FC = () => (
  <div className="min-h-[40vh] flex items-center justify-center">
    <AnimatedOpenArchLogo variant="bloom" size="sm" label="Loading page" />
  </div>
);

const App: React.FC = () => {
  const { currentPage, activeBlogSlug, activeLegalSection } = useAppContext();

  useEffect(() => {
    const pageName = PAGE_NAMES[currentPage] || 'Afromaster';
    if (currentPage === AppPage.LANDING) {
      document.title = 'Afromaster | Online Audio Mastering';
    } else if (currentPage === AppPage.BLOG) {
      const post = getBlogPostBySlug(activeBlogSlug);
      document.title = post ? `${post.title} | Afromaster Blog` : 'Blog | Afromaster';
    } else if (currentPage === AppPage.LEGAL) {
      const legalTitle = LEGAL_TITLES[activeLegalSection || 'terms'] || 'Support';
      document.title = `${legalTitle} | Afromaster`;
    } else {
      document.title = `${pageName} | Afromaster`;
    }
    analyticsService.trackPageView(pageName);
  }, [currentPage, activeBlogSlug, activeLegalSection]);

  const renderPage = () => {
    switch (currentPage) {
      case AppPage.LANDING:
        return <LandingPage />;
      case AppPage.UPLOAD:
        return <UploadAudioPage />;
      case AppPage.SETTINGS:
        return <MasteringSettingsPage />;
      case AppPage.PROCESSING:
        return <ProcessingAudioPage />;
      case AppPage.PREVIEW:
        return <PreviewAndComparePage />;
      case AppPage.DOWNLOAD:
        return <DownloadMasterPage />;
      case AppPage.DASHBOARD:
        return <UserDashboardPage />;
      case AppPage.AUTH:
        return <AuthPage />;
      case AppPage.BUY_CREDITS:
        return <BuyCreditsPage />;
      case AppPage.BLOG:
        return <BlogPage />;
      case AppPage.LEGAL:
        return <LegalPage />;
      default:
        return <LandingPage />;
    }
  };

  const isWebsiteView =
    currentPage === AppPage.LANDING ||
    currentPage === AppPage.BLOG ||
    currentPage === AppPage.LEGAL;

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-canvas text-ink font-sans overflow-x-clip studio-light-scope">
        <Header />
        <main
          key={`${currentPage}-${activeBlogSlug || ''}-${activeLegalSection || ''}`}
          className={`flex-grow animate-studio-in min-w-0 ${
            isWebsiteView ? '' : 'max-w-6xl w-full mx-auto px-4 sm:px-6 pt-8 pb-16'
          }`}
        >
          {!isWebsiteView && <WorkflowProgress />}
          <Suspense fallback={<PageLoader />}>{renderPage()}</Suspense>
        </main>
        <Footer />
      </div>
    </ErrorBoundary>
  );
};

export default App;