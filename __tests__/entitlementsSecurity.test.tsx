import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AppProvider, useAppContext } from '../contexts/AppContext';

jest.mock('../services/firebaseAuthService', () => ({
  isFirebaseConfigured: () => false,
  subscribeToFirebaseAuth: () => () => {},
  getFirebaseIdToken: jest.fn().mockResolvedValue('valid-firebase-token'),
  signInWithGoogleFirebase: jest.fn(),
  signInWithEmailFirebase: jest.fn(),
  signUpWithEmailFirebase: jest.fn(),
  sendPasswordResetFirebase: jest.fn(),
  signOutFirebase: jest.fn().mockResolvedValue(undefined),
  syncUserStateToFirestore: jest.fn().mockResolvedValue(undefined),
}));

const Probe: React.FC = () => {
  const {
    credits,
    userTier,
    unlockedProFeatures,
    hasProAccess,
    recordPurchase,
    consumeCreditsForExport,
    unlockFeatureWithCredits,
  } = useAppContext();

  const [lastExportResult, setLastExportResult] = React.useState('none');
  const [lastUnlockResult, setLastUnlockResult] = React.useState('none');

  return (
    <div>
      <span data-testid="credits">{credits}</span>
      <span data-testid="tier">{userTier}</span>
      <span data-testid="unlocks">{unlockedProFeatures.join(',')}</span>
      <span data-testid="has-stems">{String(hasProAccess('ai_stem_separation'))}</span>
      <span data-testid="export-result">{lastExportResult}</span>
      <span data-testid="unlock-result">{lastUnlockResult}</span>

      <button
        type="button"
        onClick={() =>
          recordPurchase({
            id: 'fake-1',
            reference: 'FAKE-REF',
            planId: 'label-desk',
            planName: 'Label Pack',
            creditsAdded: 60,
            amountFormatted: '₦75,000',
            currency: 'NGN',
            email: 'spoof@example.com',
            date: new Date().toISOString(),
            verifiedByServer: false,
            tierGranted: 'label',
          })
        }
      >
        Unverified Purchase
      </button>

      <button
        type="button"
        onClick={async () => {
          const ok = await consumeCreditsForExport('song_1', 1);
          setLastExportResult(String(ok));
        }}
      >
        Consume Export
      </button>

      <button
        type="button"
        onClick={async () => {
          const ok = await unlockFeatureWithCredits('ai_stem_separation');
          setLastUnlockResult(String(ok));
        }}
      >
        Unlock Stems
      </button>
    </div>
  );
};

describe('Requirement 2: Client never trusts localStorage and enforces server entitlements', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    localStorage.clear();
    window.scrollTo = jest.fn();
    global.fetch = jest.fn() as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('ignores tampered localStorage credits, plan, and unlocks on mount', () => {
    localStorage.setItem('afromaster_credits_v2', '99999');
    localStorage.setItem(
      'afromaster_user_v2',
      JSON.stringify({ name: 'Hacker', email: 'h@x.com', credits: 99999, plan: 'label' })
    );
    localStorage.setItem(
      'afromaster_pro_unlocks_v1',
      JSON.stringify(['ai_stem_separation', 'album_sequencer'])
    );

    render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );

    expect(screen.getByTestId('credits')).toHaveTextContent('0');
    expect(screen.getByTestId('tier')).toHaveTextContent('free');
    expect(screen.getByTestId('unlocks')).toHaveTextContent('');
    expect(screen.getByTestId('has-stems')).toHaveTextContent('false');
  });

  it('rejects unverified purchases and enforces server rejection on export and feature unlock', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 402,
      json: async () => ({
        ok: false,
        message: 'Insufficient credits',
        entitlements: {
          uid: 'u1',
          credits: 0,
          plan: 'free',
          unlockedProFeatures: [],
          unlockedExports: [],
        },
      }),
    });

    render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );

    // Unverified local purchase must not grant credits or upgrade plan
    fireEvent.click(screen.getByText('Unverified Purchase'));
    expect(screen.getByTestId('credits')).toHaveTextContent('0');
    expect(screen.getByTestId('tier')).toHaveTextContent('free');

    // Server returns 402 -> export and feature unlock both denied
    fireEvent.click(screen.getByText('Consume Export'));
    await waitFor(() => expect(screen.getByTestId('export-result')).toHaveTextContent('false'));

    fireEvent.click(screen.getByText('Unlock Stems'));
    await waitFor(() => expect(screen.getByTestId('unlock-result')).toHaveTextContent('false'));
    expect(screen.getByTestId('has-stems')).toHaveTextContent('false');
  });
});
