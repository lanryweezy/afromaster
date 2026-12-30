import React, { createContext, useState, useContext, ReactNode, useEffect, useCallback } from 'react';
import {
  AppPage,
  LegalSection,
  UploadedTrack,
  MasteringSettings,
  MasteredTrackInfo,
  MasteringVariation,
  UserProfile,
  PaymentTransaction,
  Genre,
  PlanTier,
  ProFeatureId,
} from '../types';
import { createBaseMasteringSettings } from '../services/masteringPresets';
import { hasFeatureAccess, PRO_FEATURES, promotePlanTier } from '../services/entitlements';
import {
  FirebaseAuthIdentity,
  isFirebaseConfigured,
  loadUserStateFromFirestore,
  sendPasswordResetFirebase,
  signInWithEmailFirebase,
  signInWithGoogleFirebase,
  signOutFirebase,
  signUpWithEmailFirebase,
  subscribeToFirebaseAuth,
  syncUserStateToFirestore,
} from '../services/firebaseAuthService';

const STORAGE_KEYS = {
  USER: 'afromaster_user_v2',
  PROJECTS: 'afromaster_projects_v2',
  CREDITS: 'afromaster_credits_v2',
  TRANSACTIONS: 'afromaster_txns_v2',
  UNLOCKED_FEATURES: 'afromaster_pro_unlocks_v1',
};

const INITIAL_TRIAL_CREDITS = 0;

interface AppContextType {
  currentPage: AppPage;
  setCurrentPage: (page: AppPage) => void;
  activeBlogSlug: string | null;
  openBlog: (slug?: string) => void;
  activeLegalSection: LegalSection | null;
  openLegal: (section: LegalSection) => void;
  projectTracks: UploadedTrack[];
  setProjectTracks: React.Dispatch<React.SetStateAction<UploadedTrack[]>>;
  leadTrackId: string | null;
  setLeadTrackId: (id: string | null) => void;
  masteringSettings: MasteringSettings;
  setMasteringSettings: React.Dispatch<React.SetStateAction<MasteringSettings>>;
  masteredTrackInfo: MasteredTrackInfo | null;
  setMasteredTrackInfo: (info: MasteredTrackInfo | null) => void;
  userProjects: MasteredTrackInfo[];
  addUserProject: (project: MasteredTrackInfo) => void;
  removeUserProject: (id: string) => void;
  apiKey: string | undefined;
  masteringVariations: MasteringVariation[];
  setMasteringVariations: React.Dispatch<React.SetStateAction<MasteringVariation[]>>;
  activeVariationId: string;
  setActiveVariationId: (id: string) => void;
  isAuthenticated: boolean;
  firebaseConfigured: boolean;
  user: UserProfile | null;
  userTier: PlanTier;
  credits: number;
  transactions: PaymentTransaction[];
  unlockedExportIds: string[];
  unlockedProFeatures: ProFeatureId[];
  signIn: (name: string, email: string) => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmailPassword: (email: string, password: string) => Promise<void>;
  signUpWithEmailPassword: (name: string, email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => void;
  recordPurchase: (
    txn: PaymentTransaction,
    tierOrUpgrade?: boolean | PlanTier,
    billingCycle?: 'one_time' | 'monthly'
  ) => void;
  hasProAccess: (featureId: ProFeatureId) => boolean;
  unlockFeatureWithCredits: (featureId: ProFeatureId) => boolean;
  consumeCreditsForExport: (exportKey: string, trackCount: number) => boolean;
  isExportUnlocked: (exportKey: string) => boolean;
  resetSession: () => void;

  // Derived convenience accessors
  uploadedTrack: UploadedTrack | null;
  originalAudioBuffer: AudioBuffer | null;
  masteredAudioBuffer: AudioBuffer | null;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

function loadStoredUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.USER);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

function loadStoredCredits(storedUser: UserProfile | null): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CREDITS);
    if (raw !== null) {
      const parsed = parseInt(raw, 10);
      if (!isNaN(parsed) && parsed >= 0) return parsed;
    }
  } catch {
    // Ignore
  }
  return storedUser?.credits ?? INITIAL_TRIAL_CREDITS;
}

function loadStoredProjects(): MasteredTrackInfo[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PROJECTS);
    if (!raw) return [];
    return JSON.parse(raw) as MasteredTrackInfo[];
  } catch {
    return [];
  }
}

function loadStoredTransactions(): PaymentTransaction[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.TRANSACTIONS);
    if (!raw) return [];
    return JSON.parse(raw) as PaymentTransaction[];
  } catch {
    return [];
  }
}

function loadStoredProUnlocks(): ProFeatureId[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.UNLOCKED_FEATURES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProFeatureId[]) : [];
  } catch {
    return [];
  }
}

const LEGAL_SECTIONS: LegalSection[] = ['terms', 'privacy', 'refunds', 'support'];

function readHashRoute(): {
  page: AppPage;
  blogSlug: string | null;
  legalSection: LegalSection | null;
} {
  if (typeof window === 'undefined') {
    return { page: AppPage.LANDING, blogSlug: null, legalSection: null };
  }
  const hash = window.location.hash || '';
  if (hash === '#/blog' || hash === '#/blog/') {
    return { page: AppPage.BLOG, blogSlug: null, legalSection: null };
  }
  const blogMatch = hash.match(/^#\/blog\/([a-z0-9-]+)\/?$/i);
  if (blogMatch) {
    return { page: AppPage.BLOG, blogSlug: blogMatch[1], legalSection: null };
  }
  const legalMatch = hash.match(/^#\/(terms|privacy|refunds|support)\/?$/i);
  if (legalMatch) {
    const section = legalMatch[1].toLowerCase() as LegalSection;
    if (LEGAL_SECTIONS.includes(section)) {
      return { page: AppPage.LEGAL, blogSlug: null, legalSection: section };
    }
  }
  return { page: AppPage.LANDING, blogSlug: null, legalSection: null };
}

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const initialRoute = readHashRoute();
  const [currentPage, setCurrentPageState] = useState<AppPage>(initialRoute.page);
  const [activeBlogSlug, setActiveBlogSlug] = useState<string | null>(initialRoute.blogSlug);
  const [activeLegalSection, setActiveLegalSection] = useState<LegalSection | null>(
    initialRoute.legalSection
  );

  const setCurrentPage = useCallback((page: AppPage) => {
    setCurrentPageState(page);
    if (page !== AppPage.BLOG) {
      setActiveBlogSlug(null);
    }
    if (page !== AppPage.LEGAL) {
      setActiveLegalSection(null);
    }
    if (
      typeof window !== 'undefined' &&
      page !== AppPage.BLOG &&
      page !== AppPage.LEGAL &&
      /^#\/(blog|terms|privacy|refunds|support)/i.test(window.location.hash)
    ) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  const openBlog = useCallback((slug?: string) => {
    const cleanSlug = slug || null;
    setActiveBlogSlug(cleanSlug);
    setActiveLegalSection(null);
    setCurrentPageState(AppPage.BLOG);
    if (typeof window !== 'undefined') {
      const targetHash = cleanSlug ? `#/blog/${cleanSlug}` : '#/blog';
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
  }, []);

  const openLegal = useCallback((section: LegalSection) => {
    setActiveLegalSection(section);
    setActiveBlogSlug(null);
    setCurrentPageState(AppPage.LEGAL);
    if (typeof window !== 'undefined') {
      const targetHash = `#/${section}`;
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleHashChange = () => {
      const parsed = readHashRoute();
      if (parsed.page === AppPage.BLOG) {
        setActiveBlogSlug(parsed.blogSlug);
        setActiveLegalSection(null);
        setCurrentPageState(AppPage.BLOG);
      } else if (parsed.page === AppPage.LEGAL) {
        setActiveLegalSection(parsed.legalSection);
        setActiveBlogSlug(null);
        setCurrentPageState(AppPage.LEGAL);
      } else if (window.location.hash === '' || window.location.hash === '#/') {
        setActiveBlogSlug(null);
        setActiveLegalSection(null);
        setCurrentPageState((prev) =>
          prev === AppPage.BLOG || prev === AppPage.LEGAL ? AppPage.LANDING : prev
        );
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const [projectTracks, setProjectTracks] = useState<UploadedTrack[]>([]);
  const [leadTrackId, setLeadTrackId] = useState<string | null>(null);
  const [masteringSettings, setMasteringSettings] = useState<MasteringSettings>(() =>
    createBaseMasteringSettings(Genre.AFROBEATS)
  );
  const [masteredTrackInfo, setMasteredTrackInfo] = useState<MasteredTrackInfo | null>(null);
  const [userProjects, setUserProjects] = useState<MasteredTrackInfo[]>(() => loadStoredProjects());
  const [masteringVariations, setMasteringVariations] = useState<MasteringVariation[]>([]);
  const [activeVariationId, setActiveVariationId] = useState<string>('balanced');

  const initialUser = loadStoredUser();
  const [user, setUser] = useState<UserProfile | null>(initialUser);
  const [credits, setCredits] = useState<number>(() => loadStoredCredits(initialUser));
  const [transactions, setTransactions] = useState<PaymentTransaction[]>(() => loadStoredTransactions());
  const [unlockedExportIds, setUnlockedExportIds] = useState<string[]>([]);
  const [unlockedProFeatures, setUnlockedProFeatures] = useState<ProFeatureId[]>(() =>
    loadStoredProUnlocks()
  );

  const apiKey =
    (typeof process !== 'undefined' && (process.env?.API_KEY || process.env?.GEMINI_API_KEY)) ||
    undefined;

  const firebaseConfigured = isFirebaseConfigured();
  const userTier: PlanTier = user?.plan || 'free';

  const applyFirebaseIdentity = useCallback(
    async (identity: FirebaseAuthIdentity) => {
      const cloud = await loadUserStateFromFirestore(identity.uid);
      setUser((prev) => {
        const mergedPlan = promotePlanTier(prev?.plan || 'free', cloud?.plan || 'free');
        const nextCredits =
          cloud?.credits !== undefined ? Math.max(credits, cloud.credits) : credits;
        return {
          uid: identity.uid,
          name: identity.name,
          email: identity.email,
          avatarUrl: identity.avatarUrl,
          authProvider: identity.provider,
          credits: nextCredits,
          plan: mergedPlan,
          subscriptionBilling: cloud?.subscriptionBilling || prev?.subscriptionBilling,
          subscriptionRenewsAt: cloud?.subscriptionRenewsAt || prev?.subscriptionRenewsAt,
        };
      });

      if (cloud?.credits !== undefined) {
        setCredits((prev) => Math.max(prev, cloud.credits!));
      }
      if (cloud?.unlockedProFeatures && cloud.unlockedProFeatures.length > 0) {
        setUnlockedProFeatures((prev) =>
          Array.from(new Set([...prev, ...cloud.unlockedProFeatures!]))
        );
      }
    },
    [credits]
  );

  // Subscribe to Firebase Auth state (persists Google & Email sign-ins across page reloads)
  useEffect(() => {
    if (!firebaseConfigured) return;
    const unsub = subscribeToFirebaseAuth((identity) => {
      if (identity) {
        applyFirebaseIdentity(identity);
      } else {
        setUser((prev) => (prev?.uid ? null : prev));
      }
    });
    return () => unsub();
  }, [firebaseConfigured]);

  // Best-effort sync of credits, plan, and pro unlocks to Firestore for Firebase-authenticated users
  useEffect(() => {
    if (!firebaseConfigured || !user?.uid) return;
    syncUserStateToFirestore(user.uid, user.email, user.name, {
      credits,
      plan: user.plan,
      subscriptionBilling: user.subscriptionBilling,
      subscriptionRenewsAt: user.subscriptionRenewsAt,
      unlockedProFeatures,
    });
  }, [firebaseConfigured, user?.uid, user?.plan, user?.subscriptionBilling, credits, unlockedProFeatures]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [currentPage, activeBlogSlug, activeLegalSection]);

  // Persist user profile & synced credits
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CREDITS, String(credits));
      if (user) {
        const synced = { ...user, credits };
        localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(synced));
      } else {
        localStorage.removeItem(STORAGE_KEYS.USER);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [user, credits]);

  // Persist unlocked pro features
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.UNLOCKED_FEATURES, JSON.stringify(unlockedProFeatures));
    } catch {
      // Ignore
    }
  }, [unlockedProFeatures]);

  // Persist transaction receipts
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(transactions.slice(0, 50)));
    } catch {
      // Ignore
    }
  }, [transactions]);

  // Persist project metadata (strip raw AudioBuffers before JSON serialization)
  useEffect(() => {
    try {
      const serializable = userProjects.slice(0, 20).map((p) => {
        const { originalBuffer: _o, masteredBuffer: _m, settings, ...rest } = p;
        const { referenceTrackFile: _rf, referenceTrackBuffer: _rb, ...cleanSettings } = settings;
        return { ...rest, settings: cleanSettings };
      });
      localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(serializable));
    } catch {
      // Ignore
    }
  }, [userProjects]);

  const addUserProject = useCallback((project: MasteredTrackInfo) => {
    setUserProjects((prev) => [project, ...prev.filter((p) => p.id !== project.id)]);
  }, []);

  const removeUserProject = useCallback((id: string) => {
    setUserProjects((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const signIn = useCallback(
    (name: string, email: string) => {
      setUser((prev) => ({
        uid: prev?.uid,
        name: name.trim() || email.split('@')[0] || 'Artist',
        email: email.trim(),
        avatarUrl: prev?.avatarUrl,
        authProvider: 'local',
        credits,
        plan: prev?.plan ?? 'free',
        subscriptionBilling: prev?.subscriptionBilling,
        subscriptionRenewsAt: prev?.subscriptionRenewsAt,
      }));
    },
    [credits]
  );

  const signInWithGoogle = useCallback(async () => {
    const identity = await signInWithGoogleFirebase();
    await applyFirebaseIdentity(identity);
  }, [applyFirebaseIdentity]);

  const signInWithEmailPassword = useCallback(
    async (email: string, password: string) => {
      const identity = await signInWithEmailFirebase(email, password);
      await applyFirebaseIdentity(identity);
    },
    [applyFirebaseIdentity]
  );

  const signUpWithEmailPassword = useCallback(
    async (name: string, email: string, password: string) => {
      const identity = await signUpWithEmailFirebase(name, email, password);
      await applyFirebaseIdentity(identity);
    },
    [applyFirebaseIdentity]
  );

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetFirebase(email);
  }, []);

  const signOut = useCallback(() => {
    signOutFirebase().catch(() => {});
    setUser(null);
    setCurrentPage(AppPage.LANDING);
  }, []);

  const recordPurchase = useCallback(
    (
      txn: PaymentTransaction,
      tierOrUpgrade: boolean | PlanTier = false,
      billingCycle: 'one_time' | 'monthly' = 'one_time'
    ) => {
      const incomingTier: PlanTier =
        typeof tierOrUpgrade === 'string'
          ? tierOrUpgrade
          : tierOrUpgrade
          ? 'pro'
          : txn.tierGranted || 'free';

      const nextRenewal =
        billingCycle === 'monthly'
          ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
          : undefined;

      setCredits((prev) => prev + txn.creditsAdded);
      setTransactions((prev) => [{ ...txn, billingCycle, tierGranted: incomingTier }, ...prev]);
      setUser((prev) => {
        const nextPlan = promotePlanTier(prev?.plan || 'free', incomingTier);
        if (prev) {
          return {
            ...prev,
            credits: prev.credits + txn.creditsAdded,
            plan: nextPlan,
            subscriptionBilling:
              billingCycle === 'monthly' ? 'monthly' : prev.subscriptionBilling || 'pack',
            subscriptionRenewsAt: nextRenewal || prev.subscriptionRenewsAt,
          };
        }
        return {
          name: txn.email.split('@')[0] || 'Artist',
          email: txn.email,
          authProvider: 'local',
          credits: INITIAL_TRIAL_CREDITS + txn.creditsAdded,
          plan: nextPlan,
          subscriptionBilling: billingCycle === 'monthly' ? 'monthly' : 'pack',
          subscriptionRenewsAt: nextRenewal,
        };
      });
    },
    []
  );

  const hasProAccess = useCallback(
    (featureId: ProFeatureId): boolean => {
      return hasFeatureAccess(featureId, userTier, unlockedProFeatures);
    },
    [userTier, unlockedProFeatures]
  );

  const unlockFeatureWithCredits = useCallback(
    (featureId: ProFeatureId): boolean => {
      if (hasFeatureAccess(featureId, userTier, unlockedProFeatures)) return true;
      const cost = PRO_FEATURES[featureId]?.creditCost ?? 1;
      if (credits < cost) return false;
      setCredits((prev) => Math.max(0, prev - cost));
      setUnlockedProFeatures((prev) => (prev.includes(featureId) ? prev : [...prev, featureId]));
      return true;
    },
    [credits, userTier, unlockedProFeatures]
  );

  const isExportUnlocked = useCallback(
    (exportKey: string) => unlockedExportIds.includes(exportKey),
    [unlockedExportIds]
  );

  const consumeCreditsForExport = useCallback(
    (exportKey: string, trackCount: number): boolean => {
      if (unlockedExportIds.includes(exportKey)) return true;
      const cost = Math.max(1, trackCount);
      if (credits < cost) return false;
      setCredits((prev) => Math.max(0, prev - cost));
      setUnlockedExportIds((prev) => [...prev, exportKey]);
      return true;
    },
    [credits, unlockedExportIds]
  );

  const resetSession = useCallback(() => {
    setProjectTracks([]);
    setLeadTrackId(null);
    setMasteringVariations([]);
    setActiveVariationId('balanced');
    setMasteredTrackInfo(null);
    setMasteringSettings(createBaseMasteringSettings(Genre.AFROBEATS));
    setCurrentPage(AppPage.UPLOAD);
  }, []);

  const leadTrack = projectTracks.find((t) => t.id === leadTrackId) || projectTracks[0] || null;
  const originalAudioBuffer = leadTrack?.audioBuffer || null;
  const activeVariation = masteringVariations.find((v) => v.id === activeVariationId);
  const masteredAudioBuffer = activeVariation?.audioBuffer || null;

  return (
    <AppContext.Provider
      value={{
        currentPage,
        setCurrentPage,
        activeBlogSlug,
        openBlog,
        activeLegalSection,
        openLegal,
        projectTracks,
        setProjectTracks,
        leadTrackId,
        setLeadTrackId,
        masteringSettings,
        setMasteringSettings,
        masteredTrackInfo,
        setMasteredTrackInfo,
        userProjects,
        addUserProject,
        removeUserProject,
        apiKey,
        masteringVariations,
        setMasteringVariations,
        activeVariationId,
        setActiveVariationId,
        isAuthenticated: Boolean(user),
        firebaseConfigured,
        user: user ? { ...user, credits } : null,
        userTier,
        credits,
        transactions,
        unlockedExportIds,
        unlockedProFeatures,
        signIn,
        signInWithGoogle,
        signInWithEmailPassword,
        signUpWithEmailPassword,
        resetPassword,
        signOut,
        recordPurchase,
        hasProAccess,
        unlockFeatureWithCredits,
        consumeCreditsForExport,
        isExportUnlocked,
        resetSession,
        uploadedTrack: leadTrack,
        originalAudioBuffer,
        masteredAudioBuffer,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useAppContext = (): AppContextType => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useAppContext must be used within an AppProvider');
  }
  return context;
};
