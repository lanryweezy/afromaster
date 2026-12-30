import heroConsoleImg from '../src/assets/images/hero-console.webp';
import studioMonitorsImg from '../src/assets/images/studio-monitors-suite.webp';
import studioDrumsImg from '../src/assets/images/studio-drums-console.webp';
import analogTapeImg from '../src/assets/images/analog-tape-reels.webp';
import vinylLatheImg from '../src/assets/images/vinyl-lathe.webp';
import listeningRoomImg from '../src/assets/images/listening-room.webp';

export type BlogCategory =
  | 'Mixing'
  | 'Mastering'
  | 'Streaming'
  | 'Genre Guides'
  | 'Release Prep';

export interface BlogSection {
  heading: string;
  paragraphs: string[];
  tip?: string;
}

export interface BlogPost {
  slug: string;
  title: string;
  excerpt: string;
  category: BlogCategory;
  author: string;
  authorRole: string;
  publishedDate: string;
  readTime: string;
  coverImage: string;
  coverAlt: string;
  featured?: boolean;
  keyTakeaways: string[];
  sections: BlogSection[];
}

export const BLOG_CATEGORIES: Array<'All' | BlogCategory> = [
  'All',
  'Mixing',
  'Mastering',
  'Streaming',
  'Genre Guides',
  'Release Prep',
];

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: 'prepare-your-mix-before-mastering',
    title: 'How to prepare your mix before mastering',
    excerpt:
      'Five simple checks before you export your beat or full song so your final master sounds loud, clear, and punchy without distortion.',
    category: 'Mixing',
    author: 'Dapo Amusun',
    authorRole: 'Mastering Engineer',
    publishedDate: 'December 18, 2026',
    readTime: '5 min read',
    coverImage: heroConsoleImg,
    coverAlt: 'Analog mastering console inside a warm studio room',
    featured: true,
    keyTakeaways: [
      'Bypass heavy limiters and maximizers on your master channel before exporting.',
      'Aim for loudest chorus peaks around -6 dB to -3 dB so drums keep their snap.',
      'Export a 24-bit WAV file at your project sample rate instead of an MP3.',
      'Check your vocal level at quiet speaker volume before bouncing your final mix.',
    ],
    sections: [
      {
        heading: 'Leave breathing room on the master channel',
        paragraphs: [
          'The most common mistake artists make before mastering is leaving a brick-wall limiter turned all the way up on the master bus. It feels louder while you are working in FL Studio or Logic, but once you export a squashed file, the kick loses its punch and the vocal starts pumping every time the bass hits.',
          'Before you bounce your track, turn off any loudness maximizer on the master channel. If you have gentle glue compression doing 1 to 2 dB of movement and you love how it feels, you can keep that on. Just pull your master fader down if the meter touches red.',
        ],
        tip: 'Aim for peaks between -6 dBFS and -3 dBFS during the loudest chorus. Quiet exports are easy to bring up cleanly; clipped exports cannot be fixed later.',
      },
      {
        heading: 'Check the vocal balance at low volume',
        paragraphs: [
          'Mastering shapes the whole track together, not individual vocal lines on their own. Turn your speakers or headphones down until the music is barely above a whisper. If the lead vocal still sits clearly above the kick, snare, and melody at low volume, your balance is in a great spot.',
          'Pay attention to sharp "S" and "T" sounds as well. Taming harsh sibilance during mixing lets the mastering stage add open air and shine to the top end without hurting listeners on earphones.',
        ],
      },
      {
        heading: 'Clean up invisible low-end rumble',
        paragraphs: [
          'Sub-30 Hz rumble from vocal mics, guitar amps, or muddy synth patches eats up headroom that belongs to your kick and bass. A clean high-pass filter on non-bass instruments clears up space immediately and helps your final master feel noticeably louder at the same meter reading.',
          'Also check how your bass sounds in mono. Wide stereo effects on low sub notes can cancel out on club sound systems and phone speakers.',
        ],
      },
      {
        heading: 'Export the right file format',
        paragraphs: [
          'Always export an uncompressed 24-bit WAV or AIFF file at the same sample rate you recorded in (usually 44.1 kHz or 48 kHz). Avoid bouncing to MP3 before mastering because lossy compression throws away upper frequencies that get magnified once limiting is applied.',
          'Leave half a second of silence at the start and let reverb tails ring out naturally at the end so nothing gets clipped off abruptly.',
        ],
      },
    ],
  },
  {
    slug: 'why-spotify-turns-down-loud-tracks',
    title: 'Why Spotify and Apple Music turn down overly loud tracks',
    excerpt:
      'Pushing a master to the absolute ceiling often makes it sound smaller on playlists. Here is how streaming loudness works in plain English.',
    category: 'Streaming',
    author: 'Dapo Amusun',
    authorRole: 'Mastering Engineer',
    publishedDate: 'December 10, 2026',
    readTime: '4 min read',
    coverImage: studioMonitorsImg,
    coverAlt: 'Minimalist mastering suite with nearfield reference monitors and oak acoustic walls',
    keyTakeaways: [
      'Spotify normalizes playback around -14 LUFS and Apple Music Sound Check targets around -16 LUFS.',
      'Over-compressed masters get turned down and lose transient punch compared to balanced tracks.',
      'Keep True Peak at or below -1.0 dBTP to prevent harsh distortion after AAC and Ogg encoding.',
    ],
    sections: [
      {
        heading: 'What loudness normalization actually does',
        paragraphs: [
          'Every major streaming platform wants listeners to move from song to song without reaching for the volume button. Spotify, YouTube, Tidal, and Apple Music measure how loud your track feels on average (in LUFS) and turn louder tracks down automatically.',
          'That means a hyper-squashed master sitting at -6 LUFS gets turned down by roughly 8 dB on Spotify. Meanwhile, a punchy, well-balanced master sitting around -10 to -12 LUFS gets turned down far less, so its kick drums and percussion still jump out of the speakers.',
        ],
      },
      {
        heading: 'Why loudness matching matters when you audition',
        paragraphs: [
          'Human ears always think louder sounds better, even when the louder version is distorted. When you compare your original mix to your mastered version, always listen with volume matching turned on at least once.',
          'With volume matched, you can immediately hear whether the master actually improved clarity, bass tightness, and stereo depth, or if it simply made everything louder.',
        ],
        tip: 'In Afromaster, switch between Spotify, Apple Music, YouTube, and Club previews before downloading so you hear exactly how platforms adjust your song.',
      },
      {
        heading: 'Protecting your true peaks for lossy streams',
        paragraphs: [
          'Streaming services convert your WAV upload into compressed formats like AAC and Ogg Vorbis. If your peaks sit right at 0.0 dB, that conversion can push tiny inter-sample peaks into clipping, creating audible crunch on bright hats and vocals.',
          'Setting a True Peak ceiling of -1.0 dBTP gives streaming encoders clean room to work while keeping your record full and glossy.',
        ],
      },
    ],
  },
  {
    slug: 'afrobeats-kicks-amapiano-log-drums-club',
    title: 'Keeping Afrobeats kicks and Amapiano log drums clean in the club',
    excerpt:
      'Club sound systems reveal every low-end flaw. Learn how to keep your groove heavy, focused, and punchy without burying the vocals.',
    category: 'Genre Guides',
    author: 'Dapo Amusun',
    authorRole: 'Mastering Engineer',
    publishedDate: 'November 29, 2026',
    readTime: '5 min read',
    coverImage: studioDrumsImg,
    coverAlt: 'Hardware drum sampler, studio headphones, and analog outboard meters on a walnut studio desk',
    keyTakeaways: [
      'Keep everything below 120 Hz centered in mono so big club subwoofers hit with full power.',
      'Clear muddy energy between 200 Hz and 350 Hz so kicks and log drums feel tight instead of boomy.',
      'Use subtle upper harmonics on deep log drums so listeners on phone speakers still feel the groove.',
    ],
    sections: [
      {
        heading: 'Why mono bass wins on big systems',
        paragraphs: [
          'Most club sound systems sum low frequencies to mono before sending them to the subwoofers. If your 808 or Amapiano log drum has wide chorus or stereo delay on the sub notes, the left and right waves fight each other and vanish on the dancefloor.',
          'Locking frequencies below 120 Hz straight down the center ensures your bass feels solid in a Lagos lounge, a London club, and a pair of earbuds.',
        ],
      },
      {
        heading: 'Clearing the boxy pocket around 250 to 400 Hz',
        paragraphs: [
          'Afrobeats percussion, shakers, Rhodes chords, and vocal chest tones all stack up in the low midrange. When too many instruments pile into 250 to 400 Hz, the groove feels thick and tiring instead of bouncy.',
          'Gentle dynamic control in that pocket keeps the warmth when the track is sparse, and pulls back just enough when the full chorus drops so the vocal stays effortless and clear.',
        ],
        tip: 'Compare your track in Mono during auditioning. If the vocal or shaker disappears, widen less and check your midrange balance.',
      },
      {
        heading: 'Helping deep log drums translate on small phones',
        paragraphs: [
          'Small smartphone speakers cannot physically reproduce 45 Hz sub bass. If a log drum only lives down at 50 Hz, half your audience on TikTok and WhatsApp will barely hear the bounce.',
          'Adding gentle saturation creates musical overtones around 100 to 250 Hz. Your brain fills in the deep fundamental automatically, so the track knocks on both a phone speaker and a massive PA.',
        ],
      },
    ],
  },
  {
    slug: 'using-reference-tracks-without-losing-vibe',
    title: 'Using a reference track without ruining your own vibe',
    excerpt:
      'Reference tracks keep your ears honest during late-night studio sessions. Here is how to match tone cleanly without copying blindly.',
    category: 'Mastering',
    author: 'Dapo Amusun',
    authorRole: 'Mastering Engineer',
    publishedDate: 'November 15, 2026',
    readTime: '4 min read',
    coverImage: analogTapeImg,
    coverAlt: 'Brushed aluminum analog reel-to-reel mastering tape machine in sunlit studio',
    keyTakeaways: [
      'Pick a reference track with similar tempo, instrumentation, and vocal energy.',
      'Focus on tonal balance (bass weight vs vocal brightness), not copying every exact meter number.',
      'Give your ears a 10-minute break before signing off on your final download.',
    ],
    sections: [
      {
        heading: 'Choose a realistic match',
        paragraphs: [
          'Your ears adapt to whatever you have been listening to for the last hour. A mix that feels bright at midnight can sound dull the next morning. A great reference track resets your ear in two seconds.',
          'Make sure the reference lives in the same musical world as your song. Matching a minimal acoustic Afro-soul ballad against an aggressive club dancehall anthem will push your master in the wrong direction.',
        ],
      },
      {
        heading: 'Listen for balance across three zones',
        paragraphs: [
          'Instead of obsessing over microscopic frequency graphs, listen to three simple zones: how heavy the bass sits compared to the kick, how forward the lead vocal feels in the middle, and how smooth or crisp the hi-hats and shakers sound on top.',
          'Once those three zones sit in the same neighborhood as your reference, your song will slide smoothly into playlists alongside major releases while keeping its own identity.',
        ],
      },
    ],
  },
  {
    slug: 'wav-vs-flac-vs-mp3-distrokid-djs',
    title: 'WAV vs FLAC vs MP3: which file to send to DistroKid, TuneCore, and DJs',
    excerpt:
      'Stop guessing export formats on release week. A quick guide to sample rates, bit depth, metadata tags, and promo files.',
    category: 'Release Prep',
    author: 'Dapo Amusun',
    authorRole: 'Mastering Engineer',
    publishedDate: 'November 2, 2026',
    readTime: '4 min read',
    coverImage: vinylLatheImg,
    coverAlt: 'Close-up of a precision vinyl mastering cutting lathe',
    keyTakeaways: [
      'Upload 24-bit / 44.1 kHz WAV to DistroKid, TuneCore, Apple Music, and Spotify.',
      'Use 48 kHz WAV for music videos, YouTube uploads, TikTok visuals, and sync licensing.',
      'Send tagged 320 kbps MP3 files with cover art for WhatsApp previews, radio plugs, and DJ drops.',
    ],
    sections: [
      {
        heading: 'Streaming distributors: 24-bit WAV at 44.1 kHz',
        paragraphs: [
          'Every major distributor accepts 16-bit or 24-bit stereo WAV at 44.1 kHz. Choosing 24-bit gives streaming platforms the cleanest possible source before they generate lossless streams for Apple Music and Tidal.',
          'Keep your filename simple and fill in your Title, Artist, Producer, and ISRC code before exporting so your studio files stay organized across releases.',
        ],
      },
      {
        heading: 'Music videos and sync: 48 kHz WAV',
        paragraphs: [
          'Video editing software like Premiere Pro, DaVinci Resolve, and Final Cut runs at 48 kHz by default. Exporting a dedicated 48 kHz WAV for your video director prevents awkward sample-rate drift and keeps audio synced frame-accurately.',
        ],
      },
      {
        heading: 'WhatsApp, bloggers, and DJs: 320 kbps MP3 with cover art',
        paragraphs: [
          'Nobody wants to download a 65 MB WAV file on mobile data just to preview a promo track. Export a 320 kbps MP3 with your cover artwork and artist name embedded so it looks polished inside WhatsApp, Apple Files, and DJ crates.',
        ],
        tip: 'Once you unlock a mastered song in Afromaster, you can download WAV, FLAC, and 320 kbps MP3 versions of that song without spending extra credits.',
      },
    ],
  },
  {
    slug: 'sequencing-an-ep-smooth-transitions',
    title: 'Sequencing an EP so every song flows like one body of work',
    excerpt:
      'Mastering a 5-track EP is about more than making each song sound good alone. Track order, gaps, and loudness cohesion make fans replay the whole project.',
    category: 'Release Prep',
    author: 'Dapo Amusun',
    authorRole: 'Mastering Engineer',
    publishedDate: 'October 20, 2026',
    readTime: '5 min read',
    coverImage: listeningRoomImg,
    coverAlt: 'Studio listening room built for full album playback checks',
    keyTakeaways: [
      'Keep loudness consistent within 1 to 1.5 LUFS across tracks of similar energy.',
      'Use 1 to 2 seconds of silence between upbeat songs, or short crossfades for seamless intros.',
      'Listen to the last 15 seconds of each track straight into the first 15 seconds of the next.',
    ],
    sections: [
      {
        heading: 'Match loudness across the whole project',
        paragraphs: [
          'If Track 1 hits at -9 LUFS and Track 2 drops suddenly to -13 LUFS, the energy falls off a cliff. Even quiet interludes should feel intentionally placed rather than accidentally quieter.',
          'Mastering all tracks of your EP in Album Mode lets you compare the whole sequence side by side and keep tonal color and loudness moving smoothly from start to finish.',
        ],
      },
      {
        heading: 'Dial in the pause between songs',
        paragraphs: [
          'The silence between two tracks sets the emotional pace of an album. An energetic club track rolling into another anthem often feels best with a tight 0.8 to 1.2 second gap, while an emotional closer deserves 2 to 3 seconds to breathe.',
          'Before finalizing, listen only to the transitions: play the last 15 seconds of Track 1 straight into the first 15 seconds of Track 2. You will hear immediately whether the gap feels rushed or natural.',
        ],
      },
    ],
  },
];

export function getBlogPostBySlug(slug: string | null | undefined): BlogPost | undefined {
  if (!slug) return undefined;
  return BLOG_POSTS.find((p) => p.slug === slug);
}
