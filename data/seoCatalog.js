// Shared SEO & OpenGraph catalog used by both server.mjs (SSR meta injection for WhatsApp/X/IG/Google)
// and the React client (dynamic titles, tool hub cards, and sitemap alignment).

export const SITE_BRAND = 'Afromaster';
export const DEFAULT_ORIGIN = 'https://afromaster-studio-la3urceaka-ey.a.run.app';

export const TOOL_SEO_LIST = [
  {
    id: 'loudness-checker',
    path: '/tools/loudness-checker',
    shortTitle: 'Loudness Checker',
    title: 'Free Spotify & Apple Music Loudness Checker (LUFS & True Peak) | Afromaster',
    ogTitle: 'Spotify & Apple Music Loudness Checker',
    description:
      'Check your song LUFS loudness, True Peak (dBTP), and exact Spotify, Apple Music, YouTube, and Audiomack volume penalty right in your browser for free.',
    promise: 'Check LUFS, True Peak, and exact Spotify & Apple Music volume turn-down in seconds.',
    badge: 'FREE AUDIO TOOL',
    ogImage: '/og/tool-loudness-checker.jpg',
    ogImageAlt: 'Afromaster free Spotify and Apple Music LUFS loudness checker preview card',
    ogType: 'website',
    coverAsset: 'studio-monitors-suite.webp',
    category: 'Streaming Prep',
  },
  {
    id: 'mix-check',
    path: '/tools/mix-check',
    shortTitle: 'AI Mix Checker',
    title: 'Is My Song Ready to Master? Free AI Mix Checker | Afromaster',
    ogTitle: 'Is My Song Ready to Master?',
    description:
      'Get an instant readiness score, plain-English mix feedback, chorus drop detection, and automatic pre-master fix recommendations before you release.',
    promise: 'Get an honest readiness score and plain-English mix feedback before you master.',
    badge: 'AI MIX DOCTOR',
    ogImage: '/og/tool-mix-check.jpg',
    ogImageAlt: 'Afromaster AI Mix Checker readiness score preview card',
    ogType: 'website',
    coverAsset: 'hero-console.webp',
    category: 'Mix Diagnosis',
  },
  {
    id: 'bpm-key-finder',
    path: '/tools/bpm-key-finder',
    shortTitle: 'BPM & Key Finder',
    title: 'Free BPM & Musical Key Finder (Camelot & Auto-Tune Ready) | Afromaster',
    ogTitle: 'Free BPM & Musical Key Finder',
    description:
      'Find exact song tempo (BPM), musical key, scale, and Camelot DJ wheel code right in your browser. Zero upload wait, 100% private.',
    promise: 'Detect exact BPM, musical key, scale, and Camelot code in your browser for free.',
    badge: 'FREE PRODUCER TOOL',
    ogImage: '/og/tool-bpm-key-finder.jpg',
    ogImageAlt: 'Afromaster free BPM and musical key finder preview card',
    ogType: 'website',
    coverAsset: 'studio-drums-console.webp',
    category: 'Song Analysis',
  },
  {
    id: 'remove-noise',
    path: '/tools/remove-noise',
    shortTitle: 'Bedroom Noise Remover',
    title: 'Free Bedroom Noise Remover (DeepFilterNet WASM Audio Cleaner) | Afromaster',
    ogTitle: 'Free Bedroom Noise Remover',
    description:
      'Remove AC hum, generator buzz, room noise, and mic hiss from vocals or mixes right in your browser with DeepFilterNet3 WebAssembly before mastering.',
    promise: 'Strip generator hum, fan noise, and mic hiss in your browser before mastering.',
    badge: 'DEEPFILTERNET3 WASM',
    ogImage: '/og/tool-remove-noise.jpg',
    ogImageAlt: 'Afromaster free bedroom vocal and audio noise remover preview card',
    ogType: 'website',
    coverAsset: 'producer-session.webp',
    category: 'Audio Cleanup',
  },
  {
    id: 'release-checklist',
    path: '/tools/release-checklist',
    shortTitle: 'Release Readiness Checklist',
    title: 'Release Readiness Checklist & DistroKid, TuneCore, Audiomack Guide | Afromaster',
    ogTitle: 'Release Readiness Checklist + Distributor Guide',
    description:
      'Exact WAV, LUFS, True Peak, ISRC, and cover art specs for DistroKid, TuneCore, Audiomack, Spotify, and Apple Music, plus a free downloadable release checklist.',
    promise: 'Exact WAV, LUFS, True Peak, and cover art specs for DistroKid, TuneCore & Audiomack.',
    badge: 'FREE RELEASE GUIDE',
    ogImage: '/og/tool-release-checklist.jpg',
    ogImageAlt: 'Afromaster release readiness checklist and distributor guide preview card',
    ogType: 'article',
    coverAsset: 'vinyl-lathe.webp',
    category: 'Release Prep',
  },
];

export const BLOG_SEO_LIST = [
  {
    slug: 'prepare-your-mix-before-mastering',
    path: '/blog/prepare-your-mix-before-mastering',
    title: 'How to prepare your mix before mastering | Afromaster Blog',
    ogTitle: 'How to prepare your mix before mastering',
    description:
      'Five simple checks before you export your beat or full song so your final master sounds loud, clear, and punchy without distortion.',
    promise: 'Five pre-export checks from Dapo Amusun for louder, cleaner masters.',
    badge: 'MIXING GUIDE · DAPO AMUSUN',
    ogImage: '/og/blog-prepare-your-mix-before-mastering.jpg',
    ogImageAlt: 'How to prepare your mix before mastering by Dapo Amusun',
    ogType: 'article',
    coverAsset: 'hero-console.webp',
    publishedDate: '2026-12-18',
    author: 'Dapo Amusun',
  },
  {
    slug: 'why-spotify-turns-down-loud-tracks',
    path: '/blog/why-spotify-turns-down-loud-tracks',
    title: 'Why Spotify and Apple Music turn down overly loud tracks | Afromaster Blog',
    ogTitle: 'Why Spotify & Apple Music turn down overly loud tracks',
    description:
      'Pushing a master to the absolute ceiling often makes it sound smaller on playlists. Here is how streaming loudness works in plain English.',
    promise: 'How -14 LUFS, Apple Sound Check, and -1.0 dBTP keep your songs hitting hard.',
    badge: 'STREAMING GUIDE · DAPO AMUSUN',
    ogImage: '/og/blog-why-spotify-turns-down-loud-tracks.jpg',
    ogImageAlt: 'Why Spotify and Apple Music turn down overly loud tracks',
    ogType: 'article',
    coverAsset: 'studio-monitors-suite.webp',
    publishedDate: '2026-12-10',
    author: 'Dapo Amusun',
  },
  {
    slug: 'afrobeats-kicks-amapiano-log-drums-club',
    path: '/blog/afrobeats-kicks-amapiano-log-drums-club',
    title: 'Keeping Afrobeats kicks and Amapiano log drums clean in the club | Afromaster Blog',
    ogTitle: 'Clean Afrobeats kicks & Amapiano log drums in the club',
    description:
      'Club sound systems reveal every low-end flaw. Learn how to keep your groove heavy, focused, and punchy without burying the vocals.',
    promise: 'Mono sub discipline, 250 Hz clarity, and phone-speaker bass harmonics.',
    badge: 'GENRE GUIDE · DAPO AMUSUN',
    ogImage: '/og/blog-afrobeats-kicks-amapiano-log-drums-club.jpg',
    ogImageAlt: 'Keeping Afrobeats kicks and Amapiano log drums clean in the club',
    ogType: 'article',
    coverAsset: 'studio-drums-console.webp',
    publishedDate: '2026-11-29',
    author: 'Dapo Amusun',
  },
  {
    slug: 'using-reference-tracks-without-losing-vibe',
    path: '/blog/using-reference-tracks-without-losing-vibe',
    title: 'Using a reference track without ruining your own vibe | Afromaster Blog',
    ogTitle: 'Using a reference track without losing your own vibe',
    description:
      'Reference tracks keep your ears honest during late-night studio sessions. Here is how to match tone cleanly without copying blindly.',
    promise: 'Match tonal balance across bass, vocals, and highs without losing originality.',
    badge: 'MASTERING GUIDE · DAPO AMUSUN',
    ogImage: '/og/blog-using-reference-tracks-without-losing-vibe.jpg',
    ogImageAlt: 'Using a reference track without ruining your own vibe',
    ogType: 'article',
    coverAsset: 'analog-tape-reels.webp',
    publishedDate: '2026-11-15',
    author: 'Dapo Amusun',
  },
  {
    slug: 'wav-vs-flac-vs-mp3-distrokid-djs',
    path: '/blog/wav-vs-flac-vs-mp3-distrokid-djs',
    title: 'WAV vs FLAC vs MP3: which file to send to DistroKid, TuneCore, and DJs | Afromaster Blog',
    ogTitle: 'WAV vs FLAC vs MP3 for DistroKid, TuneCore & DJs',
    description:
      'Stop guessing export formats on release week. A quick guide to sample rates, bit depth, metadata tags, and promo files.',
    promise: '24-bit WAV for streaming, 48 kHz for video, and tagged 320 kbps MP3 for DJs.',
    badge: 'RELEASE PREP · DAPO AMUSUN',
    ogImage: '/og/blog-wav-vs-flac-vs-mp3-distrokid-djs.jpg',
    ogImageAlt: 'WAV vs FLAC vs MP3 guide for DistroKid, TuneCore, and DJs',
    ogType: 'article',
    coverAsset: 'vinyl-lathe.webp',
    publishedDate: '2026-11-02',
    author: 'Dapo Amusun',
  },
  {
    slug: 'sequencing-an-ep-smooth-transitions',
    path: '/blog/sequencing-an-ep-smooth-transitions',
    title: 'Sequencing an EP so every song flows like one body of work | Afromaster Blog',
    ogTitle: 'Sequencing an EP so every track flows seamlessly',
    description:
      'Mastering a 5-track EP is about more than making each song sound good alone. Track order, gaps, and loudness cohesion make fans replay the whole project.',
    promise: 'Loudness cohesion, inter-track gaps, and smooth transitions from Track 1 to Track 6.',
    badge: 'EP MASTERING · DAPO AMUSUN',
    ogImage: '/og/blog-sequencing-an-ep-smooth-transitions.jpg',
    ogImageAlt: 'Sequencing an EP so every song flows like one body of work',
    ogType: 'article',
    coverAsset: 'listening-room.webp',
    publishedDate: '2026-10-20',
    author: 'Dapo Amusun',
  },
];

export const CORE_SEO_PAGES = {
  '/': {
    path: '/',
    title: 'Afromaster | Online Audio Mastering',
    ogTitle: 'Afromaster | Make your songs sound ready for release',
    description:
      'Upload your Afrobeats, Amapiano, or Hip Hop track, hear it mastered in seconds, and download release-ready WAV, FLAC, and MP3 files for Spotify, Apple Music, and the club.',
    promise: 'Hear your song mastered in seconds. Free preview, pay-as-you-go credits.',
    badge: 'ONLINE AUDIO MASTERING',
    ogImage: '/og/home.jpg',
    ogImageAlt: 'Afromaster online audio mastering studio console',
    ogType: 'website',
    coverAsset: 'hero-fullbleed.webp',
  },
  '/tools': {
    path: '/tools',
    title: 'Free Audio Tools for Artists & Producers | Afromaster',
    ogTitle: 'Free Audio Tools for Artists & Producers',
    description:
      'Free browser tools for musicians: Spotify & Apple Music Loudness Checker, AI Mix Checker, BPM & Musical Key Finder, Bedroom Noise Remover, and Release Readiness Checklist.',
    promise: 'Loudness checker, AI mix check, BPM & key finder, and noise remover at zero cost.',
    badge: 'FREE STUDIO TOOLS',
    ogImage: '/og/tools-hub.jpg',
    ogImageAlt: 'Afromaster free audio tools hub for musicians and producers',
    ogType: 'website',
    coverAsset: 'studio-monitors-suite.webp',
  },
  '/blog': {
    path: '/blog',
    title: 'Mastering & Release Blog by Dapo Amusun | Afromaster',
    ogTitle: 'Afromaster Studio Blog by Dapo Amusun',
    description:
      'Practical guides on mixing, Afrobeats & Amapiano low end, Spotify loudness, reference tracks, and DistroKid release prep.',
    promise: 'Straightforward mixing, mastering, and release guides for independent artists.',
    badge: 'STUDIO BLOG',
    ogImage: '/og/blog-index.jpg',
    ogImageAlt: 'Afromaster blog by mastering engineer Dapo Amusun',
    ogType: 'website',
    coverAsset: 'analog-tape-reels.webp',
  },
  '/terms': {
    path: '/terms',
    title: 'Terms of Service | Afromaster',
    ogTitle: 'Terms of Service | Afromaster',
    description: 'Afromaster Terms of Service: you retain 100% copyright and ownership of your music.',
    promise: 'You own 100% of your music, masters, and royalties.',
    badge: 'LEGAL',
    ogImage: '/og/home.jpg',
    ogImageAlt: 'Afromaster Terms of Service',
    ogType: 'website',
    coverAsset: 'hero-fullbleed.webp',
  },
  '/privacy': {
    path: '/privacy',
    title: 'Privacy Policy | Afromaster',
    ogTitle: 'Privacy Policy | Afromaster',
    description: 'How Afromaster protects your unreleased songs and account information.',
    promise: 'Your mastering happens locally and your music stays private.',
    badge: 'PRIVACY',
    ogImage: '/og/home.jpg',
    ogImageAlt: 'Afromaster Privacy Policy',
    ogType: 'website',
    coverAsset: 'hero-fullbleed.webp',
  },
  '/refunds': {
    path: '/refunds',
    title: 'Refund Policy | Afromaster',
    ogTitle: 'Refund Policy | Afromaster',
    description: 'Clear credit and billing refund policy for Afromaster Studio.',
    promise: 'Free previews before you pay, plus fast support on billing issues.',
    badge: 'REFUNDS',
    ogImage: '/og/home.jpg',
    ogImageAlt: 'Afromaster Refund Policy',
    ogType: 'website',
    coverAsset: 'hero-fullbleed.webp',
  },
  '/support': {
    path: '/support',
    title: 'Support & WhatsApp Help | Afromaster',
    ogTitle: 'Support & Help | Afromaster',
    description: 'Get fast help with mastering, exports, credits, or Paystack receipts via WhatsApp or email.',
    promise: 'Fast human support on WhatsApp and email for artists and producers.',
    badge: 'SUPPORT',
    ogImage: '/og/home.jpg',
    ogImageAlt: 'Afromaster Support',
    ogType: 'website',
    coverAsset: 'hero-fullbleed.webp',
  },
};

export function normalizeSeoPath(rawPath) {
  if (!rawPath || rawPath === '/') return '/';
  const cleaned = String(rawPath).split('?')[0].split('#')[0].replace(/\/+$/, '');
  return cleaned || '/';
}

export function getSeoMetaForPath(rawPath) {
  const clean = normalizeSeoPath(rawPath);
  if (CORE_SEO_PAGES[clean]) return CORE_SEO_PAGES[clean];

  const toolMatch = TOOL_SEO_LIST.find((t) => t.path === clean);
  if (toolMatch) return toolMatch;

  const blogMatch = BLOG_SEO_LIST.find((b) => b.path === clean);
  if (blogMatch) return blogMatch;

  return CORE_SEO_PAGES['/'];
}

export function getAllOgCardSpecs() {
  return [
    CORE_SEO_PAGES['/'],
    CORE_SEO_PAGES['/tools'],
    CORE_SEO_PAGES['/blog'],
    ...TOOL_SEO_LIST,
    ...BLOG_SEO_LIST,
  ];
}
