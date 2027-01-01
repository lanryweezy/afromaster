import React, { useState } from 'react';
import { AppPage } from '../../types';
import { useAppContext } from '../../contexts/AppContext';
import Button from '../Button';
import {
  IconArrowRight,
  IconCheckCircle,
  IconDownload,
  IconAlertTriangle,
} from '../../constants';

interface ChecklistGroup {
  title: string;
  items: Array<{ id: string; text: string }>;
}

const CHECKLIST_GROUPS: ChecklistGroup[] = [
  {
    title: '1. Before You Export Your Mix',
    items: [
      { id: 'pre-limiter', text: 'Turn off heavy master-bus limiters or maximizers so drums keep their punch.' },
      { id: 'pre-headroom', text: 'Check loudest chorus peaks sit around -6 dBFS to -3 dBFS (zero red clipping).' },
      { id: 'pre-noise', text: 'Clean up bedroom fan noise, AC hiss, or 50 Hz generator hum on vocal tracks first.' },
      { id: 'pre-mono', text: 'Check low bass and log drums below 120 Hz in mono so club subs hit cleanly.' },
    ],
  },
  {
    title: '2. Mastering & Streaming Compliance',
    items: [
      { id: 'mst-lufs', text: 'Match loudness to your release goal (-14 LUFS balanced streaming, -11 to -9 LUFS club/Afrobeats).' },
      { id: 'mst-tp', text: 'Verify True Peak stays at or below -1.0 dBTP to avoid AAC/Ogg codec distortion.' },
      { id: 'mst-ab', text: 'Compare Original vs. Mastered with volume matched on headphones and phone speakers.' },
      { id: 'mst-tails', text: 'Confirm 0.2s clean start and natural reverb fade-out at the end with zero clicks.' },
    ],
  },
  {
    title: '3. Files, Metadata & Distributor Upload',
    items: [
      { id: 'rel-wav', text: 'Export a 24-bit / 44.1 kHz stereo WAV for DistroKid, TuneCore, and Audiomack.' },
      { id: 'rel-vid', text: 'Export a separate 48 kHz WAV if you are shooting a music video or YouTube visual.' },
      { id: 'rel-mp3', text: 'Keep a tagged 320 kbps MP3 with cover art ready for WhatsApp promos, blogs, and DJs.' },
      { id: 'rel-art', text: 'Prepare square 3000 x 3000 px JPG/PNG cover art (RGB, no blurry screenshots or store logos).' },
      { id: 'rel-lead', text: 'Upload at least 2 to 3 weeks ahead of release date so you can pitch Spotify for Artists.' },
    ],
  },
];

const DISTRIBUTOR_PRESETS = [
  {
    platform: 'DistroKid',
    format: '24-bit WAV (44.1 kHz stereo)',
    loudness: '-14 to -10 LUFS',
    ceiling: '-1.0 dBTP max',
    artwork: '3000 x 3000 px JPG/PNG',
    tip: 'Use "Streaming" or "Loud Streaming" in Afromaster and include clean Title/ISRC metadata.',
  },
  {
    platform: 'TuneCore',
    format: '16-bit or 24-bit WAV (44.1 kHz)',
    loudness: '-14 to -11 LUFS',
    ceiling: '-1.0 dBTP max',
    artwork: '3000 x 3000 px JPG (RGB)',
    tip: 'Avoid 96 kHz uploads unless targeting Apple Digital Masters; 24-bit / 44.1 kHz is universally accepted.',
  },
  {
    platform: 'Audiomack',
    format: '24-bit WAV or 320 kbps MP3',
    loudness: '-11 to -9 LUFS',
    ceiling: '-1.0 dBTP max',
    artwork: '2000+ px square JPG/PNG',
    tip: 'Audiomack does not turn tracks down as aggressively as Spotify, so Afrobeats & Amapiano shine around -10 LUFS.',
  },
  {
    platform: 'Spotify & Apple Music',
    format: 'Delivered via 24-bit WAV',
    loudness: 'Spotify -14 / Apple -16 LUFS',
    ceiling: '-1.0 dBTP (-2.0 if > -10 LUFS)',
    artwork: '3000 x 3000 px clean art',
    tip: 'Keep True Peak strictly <= -1.0 dBTP so Apple AAC and Spotify Ogg transcoding stay silky.',
  },
  {
    platform: 'YouTube & TikTok Videos',
    format: '24-bit WAV (48 kHz stereo)',
    loudness: '-14 to -11 LUFS',
    ceiling: '-1.0 dBTP max',
    artwork: '16:9 thumbnail / 9:16 Reels',
    tip: 'Video editors run at 48 kHz; use 48 kHz audio for music videos to prevent audio-video sync drift.',
  },
];

function buildChecklistDownloadText(artistName: string, distributor: string): string {
  const lines = [
    '====================================================================',
    'AFROMASTER RELEASE READINESS CHECKLIST & DISTRIBUTOR PRESET GUIDE',
    `Prepared for: ${artistName || 'Independent Artist'} | Primary Distributor: ${distributor}`,
    '====================================================================',
    '',
    'DISTRIBUTOR QUICK SPECS:',
    ...DISTRIBUTOR_PRESETS.map(
      (p) =>
        `- ${p.platform}: ${p.format} | Target ${p.loudness} | Ceiling ${p.ceiling} | Art: ${p.artwork}`
    ),
    '',
    'STEP-BY-STEP RELEASE CHECKLIST:',
  ];
  for (const grp of CHECKLIST_GROUPS) {
    lines.push('', grp.title.toUpperCase());
    for (const item of grp.items) {
      lines.push(`  [ ] ${item.text}`);
    }
  }
  lines.push(
    '',
    'FREE TOOLS AT AFROMASTER:',
    '- Loudness Checker: /tools/loudness-checker',
    '- AI Mix Checker: /tools/mix-check',
    '- BPM & Musical Key Finder: /tools/bpm-key-finder',
    '- Bedroom Noise Remover: /tools/remove-noise',
    '- Master Your Song Online: Open Afromaster Studio',
    ''
  );
  return lines.join('\n');
}

const ReleaseChecklistTool: React.FC = () => {
  const { setCurrentPage, openTool, user } = useAppContext();
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [artistName, setArtistName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [distributor, setDistributor] = useState('DistroKid');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);

  const totalItems = CHECKLIST_GROUPS.reduce((sum, g) => sum + g.items.length, 0);
  const progressPct = Math.round((checkedIds.length / totalItems) * 100);

  const toggleItem = (id: string) => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const triggerGuideDownload = () => {
    const content = buildChecklistDownloadText(artistName, distributor);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Afromaster_Release_Readiness_Checklist_${distributor.replace(/\s+/g, '_')}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  };

  const handleSubmitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      setError('Enter a valid email address to download the checklist pack.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: trimmed,
          artistName: artistName.trim(),
          distributor,
          source: 'release-checklist',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Could not save your request. Please check your email.');
        return;
      }
      setUnlocked(true);
      triggerGuideDownload();
    } catch {
      // Allow checklist download even if offline
      setUnlocked(true);
      triggerGuideDownload();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-9">
      {/* Header */}
      <div className="space-y-2.5">
        <span className="inline-flex px-2.5 py-1 rounded bg-surface border border-hairline text-[11px] font-mono uppercase tracking-wider text-stone-700">
          Free Release Guide · DistroKid, TuneCore &amp; Audiomack
        </span>
        <h1 className="text-3xl sm:text-4xl font-heading font-bold text-[#141413] tracking-tight leading-tight">
          Release Readiness Checklist &amp; Distributor Preset Guide
        </h1>
        <p className="text-sm sm:text-base text-stone-600 max-w-2xl leading-relaxed">
          Everything you need to double-check before uploading your single or EP to DistroKid, TuneCore, Audiomack, Spotify, and Apple Music, curated with mastering engineer Dapo Amusun.
        </p>
      </div>

      {/* Email Lead Magnet Capture Box */}
      <div className="studio-panel rounded-2xl p-6 sm:p-8 border-2 border-[#141413]/15">
        {unlocked ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <IconCheckCircle className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-heading font-bold text-[#141413]">
                  Your Release Readiness Pack is unlocked!
                </h2>
                <p className="text-xs sm:text-sm text-stone-600 mt-0.5">
                  Your download started automatically. Need it again or want to check your song right now?
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<IconDownload className="w-4 h-4" />}
                onClick={triggerGuideDownload}
              >
                Download Again
              </Button>
              <Button
                variant="primary"
                size="sm"
                rightIcon={<IconArrowRight className="w-4 h-4" />}
                onClick={() => openTool('loudness-checker')}
              >
                Check My Song
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitLead} className="space-y-4">
            <div>
              <h2 className="text-lg sm:text-xl font-heading font-bold text-[#141413]">
                Download the Printable Release Checklist + Distributor Preset Sheet
              </h2>
              <p className="text-xs sm:text-sm text-stone-600 mt-1">
                Get the exact DistroKid, TuneCore, Audiomack, and Spotify export guide in one clean reference sheet for launch week.
              </p>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="lead-artist-name" className="block text-xs font-medium text-stone-700 mb-1">
                  Artist / Producer Name
                </label>
                <input
                  id="lead-artist-name"
                  type="text"
                  placeholder="e.g. Wizzy Beats"
                  value={artistName}
                  onChange={(e) => setArtistName(e.target.value)}
                  className="w-full studio-control rounded-lg px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-stone-400 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="lead-email" className="block text-xs font-medium text-stone-700 mb-1">
                  Email Address
                </label>
                <input
                  id="lead-email"
                  type="email"
                  required
                  placeholder="you@studio.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full studio-control rounded-lg px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-stone-400 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="lead-distributor" className="block text-xs font-medium text-stone-700 mb-1">
                  Your Distributor
                </label>
                <select
                  id="lead-distributor"
                  value={distributor}
                  onChange={(e) => setDistributor(e.target.value)}
                  className="w-full studio-control rounded-lg px-3.5 py-2.5 text-sm text-[#141413] focus:outline-none bg-white"
                >
                  <option value="DistroKid">DistroKid</option>
                  <option value="TuneCore">TuneCore</option>
                  <option value="Audiomack">Audiomack</option>
                  <option value="UnitedMasters">UnitedMasters</option>
                  <option value="CD Baby">CD Baby</option>
                  <option value="Amuse">Amuse</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            {error && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                <IconAlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-stone-500">
                Free instant download. No spam, unsubscribe anytime.
              </p>
              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={isSubmitting}
                leftIcon={<IconDownload className="w-4 h-4" />}
              >
                Download Free Checklist Pack
              </Button>
            </div>
          </form>
        )}
      </div>

      {/* Distributor Preset Table */}
      <div className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-heading font-bold text-[#141413]">
          DistroKid, TuneCore &amp; Audiomack Export Preset Guide
        </h2>
        <div className="grid gap-3">
          {DISTRIBUTOR_PRESETS.map((row) => (
            <div
              key={row.platform}
              className="bg-white border border-hairline rounded-xl p-5 grid md:grid-cols-12 gap-3 items-start"
            >
              <div className="md:col-span-3">
                <h3 className="text-base font-heading font-bold text-[#141413]">{row.platform}</h3>
                <p className="text-xs font-mono text-primary mt-0.5">{row.loudness}</p>
              </div>
              <div className="md:col-span-5 space-y-1 text-xs text-stone-700">
                <p>
                  <span className="text-stone-500">Audio:</span> <strong>{row.format}</strong>
                </p>
                <p>
                  <span className="text-stone-500">True Peak:</span> <strong>{row.ceiling}</strong>
                </p>
                <p>
                  <span className="text-stone-500">Cover Art:</span> {row.artwork}
                </p>
              </div>
              <div className="md:col-span-4 text-xs text-stone-600 leading-relaxed bg-surface/60 rounded-lg p-3 border border-hairline">
                {row.tip}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Interactive Pre-Release Checklist */}
      <div className="studio-panel rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-hairline">
          <div>
            <h2 className="text-xl font-heading font-bold text-[#141413]">
              Interactive Release Checklist
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Tap items as you finish them ({checkedIds.length} of {totalItems} completed).
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="w-32 h-2 rounded-full bg-surface border border-hairline overflow-hidden">
              <div
                className="h-full bg-[#141413] transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-xs font-mono font-semibold text-[#141413] tabular-nums">
              {progressPct}%
            </span>
          </div>
        </div>

        <div className="space-y-6">
          {CHECKLIST_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2.5">
              <h3 className="text-sm font-semibold text-[#141413]">{group.title}</h3>
              <div className="space-y-2">
                {group.items.map((item) => {
                  const checked = checkedIds.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex items-start gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                        checked
                          ? 'bg-emerald-50/70 border-emerald-200 text-stone-600'
                          : 'bg-white border-hairline text-stone-800 hover:border-stone-400'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleItem(item.id)}
                        className="mt-0.5 w-4 h-4 accent-[#141413] cursor-pointer shrink-0"
                      />
                      <span className={`text-sm leading-relaxed ${checked ? 'line-through' : ''}`}>
                        {item.text}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="pt-4 border-t border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-sm text-stone-700">
            Want to finish your master to these exact DistroKid and Spotify specs right now?
          </p>
          <Button
            variant="primary"
            size="md"
            onClick={() => setCurrentPage(AppPage.UPLOAD)}
            rightIcon={<IconArrowRight className="w-4 h-4" />}
          >
            Open Mastering Studio
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ReleaseChecklistTool;
