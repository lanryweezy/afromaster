import React, { useMemo, useState } from 'react';
import { useAppContext } from '../contexts/AppContext';
import { AppPage } from '../types';
import {
  BLOG_CATEGORIES,
  BLOG_POSTS,
  BlogCategory,
  BlogPost,
  getBlogPostBySlug,
} from '../data/blogPosts';
import Button from '../components/Button';
import { IconArrowLeft, IconArrowRight, IconCheckCircle } from '../constants';

const BlogPage: React.FC = () => {
  const { activeBlogSlug, openBlog, setCurrentPage } = useAppContext();
  const [selectedCategory, setSelectedCategory] = useState<'All' | BlogCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const activePost: BlogPost | undefined = useMemo(
    () => getBlogPostBySlug(activeBlogSlug),
    [activeBlogSlug]
  );

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return BLOG_POSTS.filter((post) => {
      const catOk = selectedCategory === 'All' || post.category === selectedCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        post.title.toLowerCase().includes(q) ||
        post.excerpt.toLowerCase().includes(q) ||
        post.category.toLowerCase().includes(q) ||
        post.author.toLowerCase().includes(q)
      );
    });
  }, [selectedCategory, searchQuery]);

  const handleCopyLink = async (slug: string) => {
    try {
      const shareUrl = `${window.location.origin}/blog/${slug}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug(null), 2200);
    } catch {
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug(null), 2200);
    }
  };

  // Full Article Reader View
  if (activePost) {
    const relatedPosts = BLOG_POSTS.filter((p) => p.slug !== activePost.slug)
      .sort((a, b) => {
        const aSame = a.category === activePost.category ? 1 : 0;
        const bSame = b.category === activePost.category ? 1 : 0;
        return bSame - aSame;
      })
      .slice(0, 3);

    const shareOrigin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://afromaster-studio-la3urceaka-ey.a.run.app';
    const whatsappBlogShare = `https://wa.me/?text=${encodeURIComponent(
      `${activePost.title} (Afromaster Studio Blog): ${shareOrigin}/blog/${activePost.slug}`
    )}`;

    return (
      <div className="bg-canvas text-[#141413]">
        <article className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 pb-16">
          {/* Top Back Link & Share */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
            <button
              type="button"
              onClick={() => openBlog()}
              className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-[#141413] transition-colors cursor-pointer"
            >
              <IconArrowLeft className="w-4 h-4" />
              <span>All articles</span>
            </button>

            <div className="flex items-center gap-2">
              <a
                href={whatsappBlogShare}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 hover:border-emerald-400 text-xs font-medium text-emerald-900 transition-colors"
              >
                Share on WhatsApp
              </a>
              <button
                type="button"
                onClick={() => handleCopyLink(activePost.slug)}
                className="px-3 py-1.5 rounded-lg bg-white border border-hairline hover:border-[#141413] text-xs font-mono text-stone-700 transition-colors cursor-pointer"
              >
                {copiedSlug === activePost.slug ? 'Link copied' : 'Copy link'}
              </button>
            </div>
          </div>

          {/* Article Header */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono text-stone-500 mb-4">
            <span className="px-2.5 py-0.5 rounded bg-surface border border-hairline text-[#141413] font-medium">
              {activePost.category}
            </span>
            <span>{activePost.publishedDate}</span>
            <span>·</span>
            <span>{activePost.readTime}</span>
          </div>

          <h1 className="text-3xl sm:text-4xl md:text-[42px] font-heading font-bold tracking-tight text-[#141413] leading-[1.12] mb-4">
            {activePost.title}
          </h1>

          <p className="text-base sm:text-lg text-stone-600 leading-relaxed mb-6">
            {activePost.excerpt}
          </p>

          {/* Author Byline */}
          <div className="flex items-center gap-3 pb-7 mb-8 border-b border-hairline">
            <div className="w-9 h-9 rounded-full bg-[#141413] text-[#f6f4ef] text-xs font-mono font-semibold flex items-center justify-center shrink-0">
              {activePost.author
                .split(' ')
                .map((n) => n[0])
                .join('')
                .slice(0, 2)}
            </div>
            <div>
              <p className="text-sm font-semibold text-[#141413]">{activePost.author}</p>
              <p className="text-xs text-stone-500">{activePost.authorRole}</p>
            </div>
          </div>

          {/* Editorial Cover Image */}
          <div className="studio-photo-frame rounded-xl mb-9">
            <img
              src={activePost.coverImage}
              alt={activePost.coverAlt}
              className="w-full h-[240px] sm:h-[360px] object-cover object-center block"
            />
          </div>

          {/* Key Takeaways */}
          <div className="bg-white border border-hairline rounded-xl p-5 sm:p-6 mb-10">
            <p className="text-xs font-mono uppercase tracking-wider text-stone-500 mb-3">
              Key takeaways
            </p>
            <ul className="space-y-2.5">
              {activePost.keyTakeaways.map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-sm text-stone-800 leading-relaxed">
                  <IconCheckCircle className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Long-Form Sections */}
          <div className="space-y-9">
            {activePost.sections.map((section) => (
              <section key={section.heading} className="space-y-4">
                <h2 className="text-xl sm:text-2xl font-heading font-bold text-[#141413] leading-snug">
                  {section.heading}
                </h2>
                {section.paragraphs.map((p, idx) => (
                  <p key={idx} className="text-[15px] sm:text-base text-stone-700 leading-7">
                    {p}
                  </p>
                ))}
                {section.tip && (
                  <div className="bg-surface border-l-2 border-primary rounded-r-lg px-4 py-3.5 text-sm text-[#141413] leading-relaxed">
                    <span className="font-semibold">Studio tip: </span>
                    {section.tip}
                  </div>
                )}
              </section>
            ))}
          </div>

          {/* Bottom Studio CTA */}
          <div className="mt-12 p-6 sm:p-8 rounded-xl bg-[#141413] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div>
              <h3 className="text-lg sm:text-xl font-heading font-bold !text-white mb-1">
                Ready to hear your song mastered?
              </h3>
              <p className="text-sm text-stone-300">
                Upload a track and listen to three mastered versions for free.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCurrentPage(AppPage.UPLOAD)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-white hover:bg-[#f6f4ef] text-[#141413] text-sm font-semibold transition-colors cursor-pointer shrink-0"
            >
              <span>Open Studio</span>
              <IconArrowRight className="w-4 h-4" />
            </button>
          </div>
        </article>

        {/* Related Articles */}
        <section className="border-t border-hairline bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14">
            <div className="flex items-center justify-between gap-4 mb-7">
              <h2 className="text-xl sm:text-2xl font-heading font-bold text-[#141413]">
                More from the blog
              </h2>
              <button
                type="button"
                onClick={() => openBlog()}
                className="text-sm font-medium text-stone-600 hover:text-[#141413] cursor-pointer"
              >
                View all
              </button>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {relatedPosts.map((post) => (
                <button
                  key={post.slug}
                  type="button"
                  onClick={() => openBlog(post.slug)}
                  className="bg-canvas border border-hairline rounded-xl overflow-hidden text-left flex flex-col justify-between hover:border-[#141413] transition-colors cursor-pointer group"
                >
                  <div>
                    <div className="h-40 overflow-hidden bg-surface">
                      <img
                        src={post.coverImage}
                        alt={post.coverAlt}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                    </div>
                    <div className="p-5">
                      <p className="text-xs font-mono text-stone-500 mb-2">
                        {post.category} · {post.readTime}
                      </p>
                      <h3 className="text-base font-semibold text-[#141413] leading-snug mb-2">
                        {post.title}
                      </h3>
                      <p className="text-xs text-stone-600 leading-relaxed line-clamp-2">
                        {post.excerpt}
                      </p>
                    </div>
                  </div>
                  <div className="px-5 pb-5">
                    <span className="text-xs font-semibold text-[#141413] inline-flex items-center gap-1.5 group-hover:text-primary transition-colors">
                      Read article
                      <IconArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    );
  }

  // Blog Index View
  const showFeatured =
    selectedCategory === 'All' && searchQuery.trim() === '' && filteredPosts.length > 0;
  const featuredPost = showFeatured
    ? filteredPosts.find((p) => p.featured) || filteredPosts[0]
    : null;
  const gridPosts = featuredPost
    ? filteredPosts.filter((p) => p.slug !== featuredPost.slug)
    : filteredPosts;

  return (
    <div className="bg-canvas text-[#141413]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-20">
        {/* Blog Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 mb-8 border-b border-hairline">
          <div className="max-w-xl">
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-heading font-bold tracking-tight text-[#141413] mb-3">
              Blog
            </h1>
            <p className="text-base text-stone-600 leading-relaxed">
              Practical guides on mixing, mastering, and releasing music that holds up on streaming and in the club.
            </p>
          </div>

          <div className="w-full md:w-72">
            <label htmlFor="blog-search" className="sr-only">
              Search blog articles
            </label>
            <input
              id="blog-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search articles..."
              className="w-full studio-control rounded-lg px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-stone-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Category Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 mb-10">
          {BLOG_CATEGORIES.map((category) => {
            const active = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#141413] border-[#141413] text-white'
                    : 'bg-white border-hairline text-stone-600 hover:border-[#141413] hover:text-[#141413]'
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>

        {/* Featured Lead Story */}
        {featuredPost && (
          <button
            type="button"
            onClick={() => openBlog(featuredPost.slug)}
            className="w-full studio-panel rounded-xl overflow-hidden grid lg:grid-cols-12 text-left mb-10 hover:border-[#141413] transition-colors cursor-pointer group"
          >
            <div className="lg:col-span-6 h-60 sm:h-72 lg:h-auto overflow-hidden bg-surface">
              <img
                src={featuredPost.coverImage}
                alt={featuredPost.coverAlt}
                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
              />
            </div>
            <div className="lg:col-span-6 p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-stone-500 mb-3">
                  <span className="px-2 py-0.5 rounded bg-surface text-[#141413] font-medium">
                    {featuredPost.category}
                  </span>
                  <span>{featuredPost.publishedDate}</span>
                  <span>·</span>
                  <span>{featuredPost.readTime}</span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413] leading-tight mb-3">
                  {featuredPost.title}
                </h2>
                <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
                  {featuredPost.excerpt}
                </p>
              </div>

              <div className="flex items-center justify-between gap-4 pt-4 border-t border-hairline">
                <div className="text-xs text-stone-600">
                  <span className="font-semibold text-[#141413]">{featuredPost.author}</span>
                  <span className="text-stone-400"> · {featuredPost.authorRole}</span>
                </div>
                <span className="text-xs font-semibold text-[#141413] inline-flex items-center gap-1.5 group-hover:text-primary transition-colors shrink-0">
                  Read article
                  <IconArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
          </button>
        )}

        {/* Article Grid */}
        {gridPosts.length > 0 ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {gridPosts.map((post) => (
              <button
                key={post.slug}
                type="button"
                onClick={() => openBlog(post.slug)}
                className="studio-panel rounded-xl overflow-hidden text-left flex flex-col justify-between hover:border-[#141413] transition-colors cursor-pointer group"
              >
                <div>
                  <div className="h-44 overflow-hidden bg-surface">
                    <img
                      src={post.coverImage}
                      alt={post.coverAlt}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                  </div>
                  <div className="p-6">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-stone-500 mb-2.5">
                      <span>{post.category}</span>
                      <span>·</span>
                      <span>{post.readTime}</span>
                    </div>
                    <h3 className="text-lg font-heading font-semibold text-[#141413] leading-snug mb-2">
                      {post.title}
                    </h3>
                    <p className="text-sm text-stone-600 leading-relaxed">{post.excerpt}</p>
                  </div>
                </div>

                <div className="px-6 pb-6 pt-3 flex items-center justify-between gap-3 border-t border-hairline/70 mx-0">
                  <span className="text-xs text-stone-500">{post.publishedDate}</span>
                  <span className="text-xs font-semibold text-[#141413] inline-flex items-center gap-1.5 group-hover:text-primary transition-colors">
                    Read
                    <IconArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          !featuredPost && (
            <div className="studio-panel rounded-xl p-10 text-center">
              <p className="text-base font-semibold text-[#141413] mb-1">
                No matching articles found
              </p>
              <p className="text-sm text-stone-500 mb-5">
                Try another search term or view all categories.
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchQuery('');
                }}
              >
                Clear filters
              </Button>
            </div>
          )
        )}
      </div>
    </div>
  );
};

export default BlogPage;
