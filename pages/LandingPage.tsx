import React, { useState } from 'react';
import { useAppContext } from '../contexts/AppContext';
import { AppPage, PaymentTransaction } from '../types';
import Button from '../components/Button';
import DemoAudioPlayer from '../components/DemoAudioPlayer';
import PaystackCheckoutModal from '../components/PaystackCheckoutModal';
import {
  CREDIT_PLANS,
  CreditPlan,
  SupportedCurrency,
  formatPlanPrice,
  formatPerTrackPrice,
} from '../services/paymentService';
import { BLOG_POSTS } from '../data/blogPosts';
import { IconArrowRight, IconUpload, IconPlay, IconCheckCircle } from '../constants';
import heroFullbleedImg from '../src/assets/images/hero-fullbleed.webp';
import producerSessionImg from '../src/assets/images/producer-session.webp';
import studioMonitorsImg from '../src/assets/images/studio-monitors-suite.webp';
import pricingBackdropImg from '../src/assets/images/pricing-studio-backdrop.webp';
import listeningRoomImg from '../src/assets/images/listening-room.webp';

const SOUND_STYLES = [
  { name: 'Afrobeats', desc: 'Clear vocals and punchy drums' },
  { name: 'Amapiano', desc: 'Deep log drums and wide shakers' },
  { name: 'Afroswing', desc: 'Tight bass and crisp highs' },
  { name: 'Hip Hop & Trap', desc: 'Heavy low end that hits everywhere' },
  { name: 'R&B & Soul', desc: 'Warm, open, and natural' },
];

const CAPABILITIES = [
  {
    title: 'Cleans up rough mixes',
    detail: 'Balances muddy bass, sharp vocals, and uneven volume automatically.',
  },
  {
    title: 'Matches a song you love',
    detail: 'Pick a sound preset or drop a reference track to guide your master.',
  },
  {
    title: 'Balance vocals, drums, and bass',
    detail: 'Split a stereo song into four parts and adjust each one separately.',
  },
  {
    title: 'Hear how it sounds everywhere',
    detail: 'Preview on phone speakers, car audio, headphones, and club sound systems.',
  },
  {
    title: 'Ready for streaming platforms',
    detail: 'Download clean WAV, FLAC, or MP3 files with your cover art and song info.',
  },
];

const STEPS = [
  { title: 'Upload your song', desc: 'Drop a WAV, FLAC, or MP3 from your computer or phone.' },
  { title: 'Pick your vibe', desc: 'Choose a style, add a reference track, or tweak live while it plays.' },
  { title: 'Download and release', desc: 'Compare three finished versions for free, then use a credit to download.' },
];

const LandingPage: React.FC = () => {
  const { setCurrentPage, openBlog, recordPurchase, user } = useAppContext();
  const [currency, setCurrency] = useState<SupportedCurrency>('NGN');
  const [activePlan, setActivePlan] = useState<CreditPlan | null>(null);

  const handlePaymentComplete = (txn: PaymentTransaction, plan: CreditPlan) => {
    recordPurchase(txn, plan.tierGrant, plan.billingCycle);
    setActivePlan(null);
    setCurrentPage(AppPage.UPLOAD);
  };

  return (
    <div className="bg-canvas text-[#141413]">
      {/* Full-Bleed Hero */}
      <section className="relative w-full overflow-hidden bg-[#141413] min-h-[540px] sm:min-h-[600px] lg:min-h-[650px] flex items-center">
        <img
          src={heroFullbleedImg}
          alt="Mastering engineer working at an analog studio console"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-cover object-[70%_center] sm:object-[64%_center] lg:object-center"
        />
        {/* Subtle directional dark veil on the left for effortless headline readability while keeping the right studio room clear */}
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#141413]/92 via-[#141413]/65 to-[#141413]/15"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-[#141413]/48 sm:hidden"
          aria-hidden="true"
        />

        <div className="relative z-10 max-w-6xl w-full mx-auto px-4 sm:px-6 py-20 md:py-28">
          <div className="max-w-xl">
            <h1 className="text-4xl sm:text-5xl xl:text-[58px] font-heading font-extrabold text-[#f6f4ef] leading-[1.05] tracking-[-0.035em] mb-5">
              Make your songs sound ready for release.
            </h1>

            <p className="text-base sm:text-lg text-stone-200/90 leading-relaxed max-w-md mb-8">
              Upload your Afrobeats, Amapiano, or Hip Hop track, hear it mastered in seconds, and download it ready for Spotify, Apple Music, and the club.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setCurrentPage(AppPage.UPLOAD)}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-lg bg-[#f6f4ef] hover:bg-white text-[#141413] font-semibold text-sm sm:text-base transition-all active:translate-y-px cursor-pointer shadow-sm"
              >
                <IconUpload className="w-4 h-4" />
                <span>Master a Song</span>
                <IconArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById('demo');
                  el?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-lg bg-[#141413]/55 hover:bg-[#141413]/80 border border-white/25 text-[#f6f4ef] font-medium text-sm sm:text-base backdrop-blur-sm transition-colors cursor-pointer"
              >
                <IconPlay className="w-3.5 h-3.5 text-[#f6f4ef]" />
                <span>Hear Before &amp; After</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Live Before & After Demo */}
      <section id="demo" className="max-w-6xl mx-auto px-4 sm:px-6 py-16 md:py-20 scroll-mt-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-6">
          <h2 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
            Hear the difference
          </h2>
          <p className="text-sm text-stone-500">Switch between Before and After while it plays.</p>
        </div>
        <DemoAudioPlayer />
      </section>

      {/* Built for Your Sound */}
      <section className="border-y border-hairline bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 md:py-22">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-5">
              <div className="studio-photo-frame rounded-xl">
                <div className="relative aspect-[4/3]">
                  <img
                    src={producerSessionImg}
                    alt="Musician listening closely on studio headphones"
                    className="w-full h-full object-cover object-center"
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <h2 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413] mb-6">
                Built for rhythm, never flat
              </h2>

              <div className="border-t border-hairline divide-y divide-hairline">
                {SOUND_STYLES.map((item) => (
                  <div
                    key={item.name}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4"
                  >
                    <h3 className="text-sm font-semibold text-[#141413]">{item.name}</h3>
                    <span className="text-sm text-stone-500">{item.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities + Vinyl Photo */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 md:py-22">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-7">
            <h2 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413] mb-6">
              Everything you need to finish a song
            </h2>

            <div className="border-t border-hairline divide-y divide-hairline">
              {CAPABILITIES.map((item) => (
                <div key={item.title} className="py-4">
                  <h3 className="text-sm font-semibold text-[#141413]">{item.title}</h3>
                  <p className="text-sm text-stone-600 mt-0.5">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="studio-photo-frame rounded-xl">
              <div className="relative aspect-[4/3]">
                <img
                  src={studioMonitorsImg}
                  alt="Minimalist mastering room with studio reference monitors and warm oak acoustic walls"
                  className="w-full h-full object-cover object-center"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="border-y border-hairline bg-white scroll-mt-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 md:py-20">
          <h2 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413] mb-8">
            How it works
          </h2>
          <div className="grid md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-hairline border-y border-hairline">
            {STEPS.map((item) => (
              <div key={item.title} className="py-6 md:py-8 md:px-7 first:md:pl-0 last:md:pr-0">
                <h3 className="text-base font-semibold text-[#141413] mb-1.5">{item.title}</h3>
                <p className="text-sm text-stone-600 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Inline Credits-Only Pricing Section with Softly Blurred Studio Backdrop */}
      <section id="pricing" className="relative overflow-hidden border-b border-hairline scroll-mt-20">
        <img
          src={pricingBackdropImg}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover object-center scale-105 blur-md"
        />
        <div className="absolute inset-0 bg-[#141413]/52" />

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-16 md:py-24">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div>
              <h2 className="text-2xl sm:text-3xl font-heading font-bold !text-white">
                Buy credits, use them anytime
              </h2>
              <p className="text-sm !text-stone-200 mt-1.5">
                No monthly subscriptions. Preview your mastered song for free, pay only when you download.
              </p>
            </div>

            <div className="inline-flex rounded-lg bg-white/95 backdrop-blur-md border border-white/60 p-1 self-start md:self-auto">
              {(['NGN', 'USD'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCurrency(c)}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                    currency === c ? 'bg-[#141413] text-white' : 'text-stone-600 hover:text-[#141413]'
                  }`}
                >
                  {c === 'NGN' ? '₦ NGN' : '$ USD'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {CREDIT_PLANS.map((plan) => (
              <div
                key={plan.id}
                className={`bg-white/95 backdrop-blur-md border rounded-xl p-6 flex flex-col justify-between shadow-lg ${
                  plan.recommended ? 'border-[#141413] ring-2 ring-white/80' : 'border-white/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <h3 className="text-base font-semibold text-[#141413]">{plan.name}</h3>
                    {plan.recommended && (
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-primary-muted text-primary font-semibold">
                        Popular
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-stone-500 mb-4">
                    {formatPerTrackPrice(plan, currency)}
                  </p>

                  <div className="flex items-baseline gap-1.5 mb-5 pb-4 border-b border-hairline">
                    <span className="text-3xl font-heading font-bold text-[#141413] tabular-nums">
                      {formatPlanPrice(plan, currency)}
                    </span>
                    <span className="text-xs font-mono text-stone-500">
                      / {plan.credits} songs
                    </span>
                  </div>

                  <ul className="space-y-2.5 mb-6">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2 text-xs text-stone-700">
                        <IconCheckCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  variant={plan.recommended ? 'primary' : 'secondary'}
                  className="w-full"
                  onClick={() => setActivePlan(plan)}
                >
                  Buy {plan.credits} Credits
                </Button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Blog */}
      <section id="blog" className="border-t border-hairline bg-white scroll-mt-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 md:py-20">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
                Blog
              </h2>
              <p className="text-sm text-stone-600 mt-1">
                Practical guides on mixing, mastering, and releasing music.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openBlog()}
              className="text-sm font-semibold text-[#141413] hover:text-primary inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>All articles</span>
              <IconArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {BLOG_POSTS.slice(0, 3).map((post) => (
              <button
                key={post.slug}
                type="button"
                onClick={() => openBlog(post.slug)}
                className="bg-canvas border border-hairline rounded-xl overflow-hidden text-left flex flex-col justify-between hover:border-[#141413] transition-colors cursor-pointer group"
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
                    <p className="text-xs font-mono text-stone-500 mb-2">
                      {post.category} · {post.readTime}
                    </p>
                    <h3 className="text-base font-semibold text-[#141413] mb-2 leading-snug">
                      {post.title}
                    </h3>
                    <p className="text-sm text-stone-600 leading-relaxed">{post.excerpt}</p>
                  </div>
                </div>
                <div className="px-6 pb-6">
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

      {/* Closing Banner */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 md:py-22">
        <div className="studio-photo-frame rounded-xl relative min-h-[290px] sm:min-h-[330px] flex items-end">
          <img
            src={listeningRoomImg}
            alt="Minimalist concrete and walnut listening room with custom speaker wall"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#141413]/90 via-[#141413]/65 to-[#141413]/20" />

          <div className="relative z-10 p-7 sm:p-10 max-w-xl">
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-heading font-bold !text-white leading-tight mb-5">
              Ready to hear your next release?
            </h2>
            <button
              type="button"
              onClick={() => setCurrentPage(AppPage.UPLOAD)}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-white hover:bg-[#f6f4ef] text-[#141413] text-sm font-semibold transition-colors cursor-pointer"
            >
              <span>Open Studio</span>
              <IconArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Inline Paystack Checkout Modal */}
      <PaystackCheckoutModal
        isOpen={Boolean(activePlan)}
        onClose={() => setActivePlan(null)}
        plan={activePlan}
        currency={currency}
        onCurrencyChange={setCurrency}
        defaultEmail={user?.email || ''}
        customerName={user?.name || ''}
        userUid={user?.uid}
        onPaymentComplete={handlePaymentComplete}
      />
    </div>
  );
};

export default LandingPage;