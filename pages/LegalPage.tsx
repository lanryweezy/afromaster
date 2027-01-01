import React from 'react';
import { useAppContext } from '../contexts/AppContext';
import { AppPage, LegalSection } from '../types';
import Button from '../components/Button';
import { IconArrowLeft, IconCheckCircle } from '../constants';
import { buildWhatsAppSupportUrl } from '../utils/supportLinks';

const TABS: Array<{ id: LegalSection; label: string }> = [
  { id: 'terms', label: 'Terms of Service' },
  { id: 'privacy', label: 'Privacy Policy' },
  { id: 'refunds', label: 'Refund Policy' },
  { id: 'support', label: 'Support' },
];

const SUPPORT_EMAIL = 'support@afromaster.studio';

const LegalPage: React.FC = () => {
  const { activeLegalSection, openLegal, setCurrentPage } = useAppContext();
  const activeTab: LegalSection = activeLegalSection || 'terms';

  return (
    <div className="bg-canvas text-[#141413]">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 pb-20">
        <div className="mb-6">
          <button
            type="button"
            onClick={() => setCurrentPage(AppPage.LANDING)}
            className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-[#141413] transition-colors cursor-pointer"
          >
            <IconArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex flex-wrap gap-2 pb-6 mb-8 border-b border-hairline">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => openLegal(tab.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#141413] border-[#141413] text-white'
                    : 'bg-white border-hairline text-stone-600 hover:border-[#141413] hover:text-[#141413]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Terms of Service */}
        {activeTab === 'terms' && (
          <article className="studio-panel rounded-2xl p-6 sm:p-9 space-y-6">
            <div>
              <p className="text-xs font-mono text-stone-500 mb-2">Last updated: December 2026</p>
              <h1 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
                Terms of Service
              </h1>
            </div>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">1. You own 100% of your music</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                You keep full copyright, master ownership, and 100% of royalties for every song you upload or download through Afromaster. We do not claim any rights, publishing share, or license over your audio.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">2. Credits and downloads</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                Uploading, mastering, and listening to previews inside Afromaster is free. Downloading a finished song uses 1 credit per track. Once unlocked, you can re-download that mastered track in WAV, MP3, or FLAC during your session without spending extra credits. Purchased credits do not expire.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">3. Acceptable use</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                Only upload audio that you own or have permission to process. You agree not to misuse the platform, attempt to bypass credit controls, or disrupt the service for other artists.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">4. Contact</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                Questions about these terms can be sent to{' '}
                <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary font-medium hover:underline">
                  {SUPPORT_EMAIL}
                </a>
                .
              </p>
            </section>
          </article>
        )}

        {/* Privacy Policy */}
        {activeTab === 'privacy' && (
          <article className="studio-panel rounded-2xl p-6 sm:p-9 space-y-6">
            <div>
              <p className="text-xs font-mono text-stone-500 mb-2">Last updated: December 2026</p>
              <h1 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
                Privacy Policy
              </h1>
            </div>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">1. Your audio files stay private</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                Afromaster processes your audio directly inside your browser. Your unreleased songs are not uploaded to public servers, shared with third parties, or used to train third-party models.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">2. Account information</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                When you sign in with Google or email, we store your name, email address, credit balance, and purchase references securely via Firebase Authentication and Cloud Firestore so your credits stay synced across devices.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">3. Payment security</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                All card, bank transfer, USSD, and Apple Pay transactions are processed securely by Paystack. Afromaster never sees, collects, or stores your full card number or banking PIN.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">4. Data deletion</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                You can request deletion of your account and stored profile data anytime by emailing{' '}
                <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary font-medium hover:underline">
                  {SUPPORT_EMAIL}
                </a>{' '}
                from your registered email address.
              </p>
            </section>
          </article>
        )}

        {/* Refund Policy */}
        {activeTab === 'refunds' && (
          <article className="studio-panel rounded-2xl p-6 sm:p-9 space-y-6">
            <div>
              <p className="text-xs font-mono text-stone-500 mb-2">Last updated: December 2026</p>
              <h1 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
                Refund Policy
              </h1>
            </div>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">1. Listen before you pay</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                Afromaster lets you upload, master, and compare all three finished versions of your track before spending a single credit. Because you can hear your exact master first, credits already spent on downloaded audio files are generally non-refundable.
              </p>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">2. Eligible refunds</h2>
              <ul className="space-y-2 text-sm text-stone-700">
                <li className="flex items-start gap-2">
                  <IconCheckCircle className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>Unused credit packs requested within 7 days of purchase.</span>
                </li>
                <li className="flex items-start gap-2">
                  <IconCheckCircle className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>Duplicate charges or failed downloads where a credit was deducted without delivering your file.</span>
                </li>
              </ul>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-base font-semibold text-[#141413]">3. How to request a refund</h2>
              <p className="text-sm text-stone-700 leading-relaxed">
                Email{' '}
                <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary font-medium hover:underline">
                  {SUPPORT_EMAIL}
                </a>{' '}
                with your payment email and Paystack reference number. Approved refunds are processed back to your original payment method within 3 to 5 business days.
              </p>
            </section>
          </article>
        )}

        {/* Support */}
        {activeTab === 'support' && (
          <div className="space-y-6">
            <div className="studio-panel rounded-2xl p-6 sm:p-9 space-y-5">
              <div>
                <h1 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
                  Support
                </h1>
                <p className="text-sm text-stone-600 mt-1.5">
                  Need help with a payment, missing credits, or a track export? Reach out directly and we will sort it out quickly.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50/75 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-mono uppercase text-emerald-800">WhatsApp Support</p>
                  <p className="text-sm font-semibold text-[#141413] mt-0.5">
                    Fast help with transfers, credits &amp; exports
                  </p>
                  <p className="text-xs text-stone-600 mt-0.5">
                    Send your Paystack reference or track question directly on WhatsApp
                  </p>
                </div>
                <a
                  href={buildWhatsAppSupportUrl('my Afromaster account or payment')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold transition-colors"
                >
                  Chat on WhatsApp
                </a>
              </div>

              <div className="p-4 rounded-xl bg-surface border border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-mono uppercase text-stone-500">Email Support</p>
                  <p className="text-sm font-semibold text-[#141413] mt-0.5">{SUPPORT_EMAIL}</p>
                  <p className="text-xs text-stone-500 mt-0.5">Typical reply time: under 24 hours</p>
                </div>
                <a
                  href={`mailto:${SUPPORT_EMAIL}?subject=Afromaster%20Support%20Request`}
                  className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#141413] hover:bg-[#2a2927] text-white text-xs font-semibold transition-colors"
                >
                  Send Email
                </a>
              </div>
            </div>

            <div className="studio-panel rounded-2xl p-6 sm:p-9 space-y-5">
              <h2 className="text-lg font-heading font-bold text-[#141413]">Common questions</h2>

              <div className="space-y-4 divide-y divide-hairline">
                <div className="pt-1">
                  <h3 className="text-sm font-semibold text-[#141413]">
                    Do my credits expire?
                  </h3>
                  <p className="text-sm text-stone-600 mt-1">
                    No. Credits stay in your account for as long as you need them.
                  </p>
                </div>

                <div className="pt-4">
                  <h3 className="text-sm font-semibold text-[#141413]">
                    Which format should I upload to Spotify and Apple Music?
                  </h3>
                  <p className="text-sm text-stone-600 mt-1">
                    Choose WAV. Afromaster exports 24-bit, 44.1 kHz stereo WAV files ready for DistroKid, TuneCore, CD Baby, and Apple Digital Masters.
                  </p>
                </div>

                <div className="pt-4">
                  <h3 className="text-sm font-semibold text-[#141413]">
                    My payment went through but my credits did not show up
                  </h3>
                  <p className="text-sm text-stone-600 mt-1">
                    Refresh the page while signed into the same account. If the balance still does not update, email your Paystack receipt reference to {SUPPORT_EMAIL} and we will credit your account right away.
                  </p>
                </div>
              </div>

              <div className="pt-3 flex justify-end">
                <Button variant="primary" size="sm" onClick={() => setCurrentPage(AppPage.UPLOAD)}>
                  Open Studio
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default LegalPage;
