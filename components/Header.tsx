import React, { useState } from 'react';
import { useAppContext } from '../contexts/AppContext';
import { AppPage } from '../types';
import { IconWaveform, IconMenu, IconX, IconLogout } from '../constants';
import Button from './Button';

const WEBSITE_LINKS: Array<{
  label: string;
  targetId?: string;
  isBlog?: boolean;
  isTools?: boolean;
}> = [
  { label: 'Demo', targetId: 'demo' },
  { label: 'Free Tools', isTools: true },
  { label: 'Pricing', targetId: 'pricing' },
  { label: 'Blog', isBlog: true },
];

const Header: React.FC = () => {
  const {
    setCurrentPage,
    openBlog,
    openTool,
    isAuthenticated,
    user,
    userTier,
    credits,
    signOut,
    currentPage,
    projectTracks,
  } = useAppContext();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isWebsiteView =
    currentPage === AppPage.LANDING ||
    currentPage === AppPage.BLOG ||
    currentPage === AppPage.LEGAL ||
    currentPage === AppPage.TOOLS;

  const navigate = (page: AppPage) => {
    setCurrentPage(page);
    setMobileOpen(false);
  };

  const handleWebsiteLink = (item: {
    label: string;
    targetId?: string;
    isBlog?: boolean;
    isTools?: boolean;
  }) => {
    setMobileOpen(false);
    if (item.isBlog) {
      if (openBlog) {
        openBlog();
      } else {
        setCurrentPage(AppPage.BLOG);
      }
      return;
    }
    if (item.isTools) {
      if (openTool) {
        openTool();
      } else {
        setCurrentPage(AppPage.TOOLS);
      }
      return;
    }
    if (!item.targetId) return;
    const scrollCleanly = (id: string) => {
      const el = document.getElementById(id);
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY - 64;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    };
    if (currentPage !== AppPage.LANDING) {
      setCurrentPage(AppPage.LANDING);
      setTimeout(() => scrollCleanly(item.targetId!), 160);
      return;
    }
    scrollCleanly(item.targetId);
  };

  const appNavItems: Array<{ label: string; page: AppPage; activePages: AppPage[] }> = [
    {
      label: 'Studio',
      page: projectTracks.length > 0 ? AppPage.SETTINGS : AppPage.UPLOAD,
      activePages: [AppPage.UPLOAD, AppPage.SETTINGS, AppPage.PROCESSING, AppPage.PREVIEW, AppPage.DOWNLOAD],
    },
    { label: 'Library', page: AppPage.DASHBOARD, activePages: [AppPage.DASHBOARD] },
    { label: 'Credits', page: AppPage.BUY_CREDITS, activePages: [AppPage.BUY_CREDITS] },
  ];

  return (
    <header className="sticky top-0 z-40 bg-canvas/92 backdrop-blur-md border-b border-hairline">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Brand */}
        <button
          onClick={() => navigate(AppPage.LANDING)}
          className="flex items-center gap-2.5 text-left group cursor-pointer focus:outline-none"
          aria-label="Afromaster Home"
        >
          <div className="w-8 h-8 rounded-md bg-[#141413] flex items-center justify-center text-[#f6f4ef]">
            <IconWaveform className="w-5 h-5" />
          </div>
          <span className="font-heading font-bold text-[17px] tracking-tight text-[#141413]">
            Afromaster
          </span>
        </button>

        {/* Desktop Nav: Website links on Landing, Tools & Blog, Studio links inside App */}
        {isWebsiteView ? (
          <nav className="hidden md:flex items-center gap-1" aria-label="Website Navigation">
            {WEBSITE_LINKS.map((item) => {
              const isActive = Boolean(
                (item.isBlog && currentPage === AppPage.BLOG) ||
                  (item.isTools && currentPage === AppPage.TOOLS)
              );
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => handleWebsiteLink(item)}
                  className={`relative px-3.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#141413] bg-surface'
                      : 'text-stone-600 hover:text-[#141413] hover:bg-surface/70'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute left-3.5 right-3.5 -bottom-[13px] h-[2px] bg-[#141413]" />
                  )}
                </button>
              );
            })}
          </nav>
        ) : (
          <nav className="hidden md:flex items-center gap-1" aria-label="Studio Navigation">
            {appNavItems.map((item) => {
              const isActive = item.activePages.includes(currentPage);
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => navigate(item.page)}
                  className={`relative px-3.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#141413] bg-surface'
                      : 'text-stone-600 hover:text-[#141413] hover:bg-surface/60'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute left-3.5 right-3.5 -bottom-[13px] h-[2px] bg-[#141413]" />
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Desktop Actions: Credits only shown when signed in inside Studio */}
        <div className="hidden md:flex items-center gap-2.5">
          {isAuthenticated && user ? (
            <>
              {!isWebsiteView && userTier && userTier !== 'free' && (
                <span className="px-2 py-0.5 rounded bg-surface border border-hairline text-[10px] font-mono uppercase tracking-wider font-semibold text-[#141413]">
                  {userTier === 'label' ? 'LABEL' : userTier === 'pro' ? 'PRO' : 'EP'}
                </span>
              )}
              {!isWebsiteView && (
                <button
                  onClick={() => navigate(AppPage.BUY_CREDITS)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-hairline text-xs font-mono tabular-nums text-[#141413] hover:border-[#141413] transition-colors cursor-pointer flex items-center gap-1.5"
                  title="Available mastering credits"
                >
                  <span>
                    {credits} {credits === 1 ? 'credit' : 'credits'}
                  </span>
                </button>
              )}
              {isWebsiteView && (
                <Button variant="primary" size="sm" onClick={() => navigate(AppPage.UPLOAD)}>
                  Open Studio
                </Button>
              )}
              <div className="flex items-center gap-2 pl-1">
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.name}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full border border-hairline object-cover shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-surface border border-hairline text-[11px] font-mono font-semibold text-[#141413] flex items-center justify-center shrink-0">
                    {(user.name || 'A').charAt(0).toUpperCase()}
                  </div>
                )}
                <span className="text-sm text-[#141413] max-w-[140px] truncate">{user.name}</span>
                <button
                  onClick={signOut}
                  className="p-2 rounded-lg text-stone-500 hover:text-red-600 hover:bg-surface transition-colors cursor-pointer"
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <IconLogout className="w-4 h-4" />
                </button>
              </div>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => navigate(AppPage.AUTH)}>
                Sign In
              </Button>
              <Button variant="primary" size="sm" onClick={() => navigate(AppPage.UPLOAD)}>
                Open Studio
              </Button>
            </>
          )}
        </div>

        {/* Mobile menu trigger */}
        <button
          onClick={() => setMobileOpen((v) => !v)}
          className="md:hidden p-2 rounded-lg text-[#141413] hover:bg-surface cursor-pointer"
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <IconX className="w-5 h-5" /> : <IconMenu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-hairline bg-white px-4 py-4 space-y-1.5 shadow-lg">
          {isWebsiteView
            ? WEBSITE_LINKS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => handleWebsiteLink(item)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium ${
                    (item.isBlog && currentPage === AppPage.BLOG) ||
                    (item.isTools && currentPage === AppPage.TOOLS)
                      ? 'bg-surface text-[#141413]'
                      : 'text-stone-700 hover:text-[#141413] hover:bg-surface'
                  }`}
                >
                  {item.label}
                </button>
              ))
            : appNavItems.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => navigate(item.page)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium ${
                    item.activePages.includes(currentPage)
                      ? 'bg-surface text-[#141413]'
                      : 'text-stone-600 hover:text-[#141413]'
                  }`}
                >
                  {item.label}
                </button>
              ))}

          <div className="pt-3 mt-2 border-t border-hairline flex items-center justify-between gap-2">
            {isAuthenticated && user ? (
              <>
                <span className="text-sm text-[#141413] truncate">{user.name}</span>
                <div className="flex items-center gap-2">
                  {isWebsiteView && (
                    <Button variant="primary" size="sm" onClick={() => navigate(AppPage.UPLOAD)}>
                      Open Studio
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={signOut}>
                    Sign Out
                  </Button>
                </div>
              </>
            ) : (
              <>
                <Button variant="secondary" size="sm" className="flex-1" onClick={() => navigate(AppPage.AUTH)}>
                  Sign In
                </Button>
                <Button variant="primary" size="sm" className="flex-1" onClick={() => navigate(AppPage.UPLOAD)}>
                  Open Studio
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

export default Header;