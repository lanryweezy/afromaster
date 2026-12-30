import React from 'react';
import { useAppContext } from '../contexts/AppContext';
import { AppPage } from '../types';
import { IconWaveform } from '../constants';

const Footer: React.FC = () => {
  const { setCurrentPage, openBlog, openLegal, currentPage } = useAppContext();
  const isWebsiteView =
    currentPage === AppPage.LANDING ||
    currentPage === AppPage.BLOG ||
    currentPage === AppPage.LEGAL;

  const scrollOrGo = (sectionId: string, fallbackPage: AppPage) => {
    const scrollCleanly = () => {
      const el = document.getElementById(sectionId);
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY - 64;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    };
    if (currentPage === AppPage.LANDING) {
      scrollCleanly();
      return;
    }
    setCurrentPage(fallbackPage);
    if (fallbackPage === AppPage.LANDING) {
      setTimeout(scrollCleanly, 160);
    }
  };

  return (
    <footer className="border-t border-hairline bg-canvas mt-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setCurrentPage(AppPage.LANDING)}
          className="flex items-center gap-2.5 cursor-pointer"
        >
          <div className="w-7 h-7 rounded-md bg-[#141413] flex items-center justify-center text-[#f6f4ef]">
            <IconWaveform className="w-4 h-4" />
          </div>
          <span className="font-heading font-bold text-sm tracking-tight text-[#141413]">
            Afromaster
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-stone-600">
          {isWebsiteView ? (
            <>
              <button onClick={() => scrollOrGo('demo', AppPage.LANDING)} className="hover:text-[#141413] transition-colors cursor-pointer">
                Demo
              </button>
              <button onClick={() => scrollOrGo('pricing', AppPage.LANDING)} className="hover:text-[#141413] transition-colors cursor-pointer">
                Pricing
              </button>
              <button onClick={() => openBlog()} className="hover:text-[#141413] transition-colors cursor-pointer">
                Blog
              </button>
              <button onClick={() => setCurrentPage(AppPage.UPLOAD)} className="hover:text-[#141413] transition-colors cursor-pointer">
                Open Studio
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setCurrentPage(AppPage.UPLOAD)} className="hover:text-[#141413] transition-colors cursor-pointer">
                Studio
              </button>
              <button onClick={() => setCurrentPage(AppPage.DASHBOARD)} className="hover:text-[#141413] transition-colors cursor-pointer">
                Library
              </button>
              <button onClick={() => setCurrentPage(AppPage.BUY_CREDITS)} className="hover:text-[#141413] transition-colors cursor-pointer">
                Credits
              </button>
              <button onClick={() => openBlog()} className="hover:text-[#141413] transition-colors cursor-pointer">
                Blog
              </button>
            </>
          )}
          <span className="text-hairline hidden sm:inline">|</span>
          <button onClick={() => openLegal('terms')} className="hover:text-[#141413] transition-colors cursor-pointer">
            Terms
          </button>
          <button onClick={() => openLegal('privacy')} className="hover:text-[#141413] transition-colors cursor-pointer">
            Privacy
          </button>
          <button onClick={() => openLegal('refunds')} className="hover:text-[#141413] transition-colors cursor-pointer">
            Refunds
          </button>
          <button onClick={() => openLegal('support')} className="hover:text-[#141413] transition-colors cursor-pointer">
            Support
          </button>
          <span className="text-stone-400">&copy; {new Date().getFullYear()} Afromaster</span>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
