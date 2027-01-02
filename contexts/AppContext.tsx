import React, { createContext, useState, useContext, ReactNode, useEffect, useCallback } from 'react';
import {
  AppPage,
  AudioAnalysis,
  LegalSection,
  ToolSlug,
  UploadedTrack,
  MasteringSettings,
  MasteredTrackInfo,
  MasteringVariation,
  UserProfile,
  PaymentTransaction,
  Genre,
  PlanTier,
  ProFeatureId,
  ServerEntitlements,
} from '../types';
import { createBaseMasteringSettings } from '../services/masteringPresets';
import { hasFeatureAccess } from '../services/entitlements';
import {
  consumeExportCreditsOnServer,
  fetchServerEntitlements,
  unlockFeatureOnServer,
} from '../services/entitlementsApi';
import {
  FirebaseAuthIdentity,
  getFirebaseIdToken,
  isFirebaseConfigured,
  sendPasswordResetFirebase,
  signInWithEmailFirebase,
  signInWithGoogleFirebase,
  signOutFirebase,
  signUpWithEmailFirebase,
  subscribeToFirebaseAuth,
  syncUserStateToFirestore,
} from '../services/firebaseAuthService';

// Non-entitlement UI history only. Credits, plan, and unlocks are NEVER read from localStorage.
const STORAGE_KEYS = {
  PROJECTS: 'afromaster_projects_v2',
  TRANSACTIONS: 'afromaster_txns_v2',
};

export interface StudioTrackHandoff {
  file?: File;
  name: string;
  buffer: AudioBuffer;
  analysis: AudioAnalysis;
  sizeBytes?: number;
  isDemo?: boolean;
  settingsOverride?: MasteringSettings;
}

interface AppContextType {
  currentPage: AppPage;
  setCurrentPage: (page: AppPage) => void;
  activeBlogSlug: string | null;
  openBlog: (slug?: string) => void;
  activeLegalSection: LegalSection | null;
  openLegal: (section: LegalSection) => void;
  activeToolSlug: ToolSlug | null;
  openTool: (slug?: ToolSlug) => void;
  handoffTrackToStudio: (handoff: StudioTrackHandoff) => void;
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
  refreshEntitlements: () => Promise<void>;
  recordPurchase: (
    txn: PaymentTransaction,
    tierOrUpgrade?: boolean | PlanTier,
    billingCycle?: 'one_time' | 'monthly'
  ) => void;
  hasProAccess: (featureId: ProFeatureId) => boolean;
  unlockFeatureWithCredits: (featureId: ProFeatureId) => Promise<boolean>;
  consumeCreditsForExport: (
    exportKey: string,
    trackCount: number,
    masteringTier?: 'standard' | 'stem-aware'
  ) => Promise<boolean>;
  isExportUnlocked: (exportKey: string) => boolean;
  resetSession: () => void;

  // Derived convenience accessors
  uploadedTrack: UploadedTrack | null;
  originalAudioBuffer: AudioBuffer | null;
  masteredAudioBuffer: AudioBuffer | null;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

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

const LEGAL_SECTIONS: LegalSection[] = ['terms', 'privacy', 'refunds', 'support'];
const TOOL_SLUGS: ToolSlug[] = [
  'loudness-checker',
  'mix-check',
  'bpm-key-finder',
  'remove-noise',
  'release-checklist',
];

function parseRoutePath(rawPath: string): {
  page: AppPage;
  blogSlug: string | null;
  legalSection: LegalSection | null;
  toolSlug: ToolSlug | null;
} {
  const clean = (rawPath || '/').split('?')[0].replace(/\/+$/, '') || '/';

  if (clean === '/tools') {
    return { page: AppPage.TOOLS, blogSlug: null, legalSection: null, toolSlug: null };
  }
  const toolMatch = clean.match(/^\/tools\/([a-z0-9-]+)$/i);
  if (toolMatch) {
    const slug = toolMatch[1].toLowerCase() as ToolSlug;
    if (TOOL_SLUGS.includes(slug)) {
      return { page: AppPage.TOOLS, blogSlug: null, legalSection: null, toolSlug: slug };
    }
    return { page: AppPage.TOOLS, blogSlug: null, legalSection: null, toolSlug: null };
  }

  if (clean === '/blog') {
    return { page: AppPage.BLOG, blogSlug: null, legalSection: null, toolSlug: null };
  }
  const blogMatch = clean.match(/^\/blog\/([a-z0-9-]+)$/i);
  if (blogMatch) {
    return { page: AppPage.BLOG, blogSlug: blogMatch[1], legalSection: null, toolSlug: null };
  }

  const legalMatch = clean.match(/^\/(terms|privacy|refunds|support)$/i);
  if (legalMatch) {
    const section = legalMatch[1].toLowerCase() as LegalSection;
    if (LEGAL_SECTIONS.includes(section)) {
      return { page: AppPage.LEGAL, blogSlug: null, legalSection: section, toolSlug: null };
    }
  }

  return { page: AppPage.LANDING, blogSlug: null, legalSection: null, toolSlug: null };
}

function readLocationRoute(): {
  page: AppPage;
  blogSlug: string | null;
  legalSection: LegalSection | null;
  toolSlug: ToolSlug | null;
} {
  if (typeof window === 'undefined') {
    return { page: AppPage.LANDING, blogSlug: null, legalSection: null, toolSlug: null };
  }
  // Support clean SEO paths first (used by server-side OpenGraph tags, Google, WhatsApp)
  const pathname = window.location.pathname || '/';
  const fromPath = parseRoutePath(pathname);
  if (fromPath.page !== AppPage.LANDING) {
    return fromPath;
  }
  // Backward compatibility for legacy hash routes (#/blog/..., #/tools/..., #/terms)
  const hash = window.location.hash || '';
  if (hash.startsWith('#/')) {
    return parseRoutePath(hash.slice(1));
  }
  return { page: AppPage.LANDING, blogSlug: null, legalSection: null, toolSlug: null };
}

function pushCleanPath(targetPath: string): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    if (window.location.pathname !== normalized || window.location.hash) {
      window.history.pushState(null, '', normalized);
    }
  } catch {
    // Ignore history errors in restricted frames
  }
}

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const initialRoute = readLocationRoute();
  const [currentPage, setCurrentPageState] = useState<AppPage>(initialRoute.page);
  const [activeBlogSlug, setActiveBlogSlug] = useState<string | null>(initialRoute.blogSlug);
  const [activeLegalSection, setActiveLegalSection] = useState<LegalSection | null>(
    initialRoute.legalSection
  );
  const [activeToolSlug, setActiveToolSlug] = useState<ToolSlug | null>(initialRoute.toolSlug);

  const setCurrentPage = useCallback((page: AppPage) => {
    setCurrentPageState(page);
    if (page !== AppPage.BLOG) {
      setActiveBlogSlug(null);
    }
    if (page !== AppPage.LEGAL) {
      setActiveLegalSection(null);
    }
    if (page !== AppPage.TOOLS) {
      setActiveToolSlug(null);
    }
    if (
      typeof window !== 'undefined' &&
      page !== AppPage.BLOG &&
      page !== AppPage.LEGAL &&
      page !== AppPage.TOOLS &&
      (/^\/(blog|tools|terms|privacy|refunds|support)/i.test(window.location.pathname) ||
        /^#\/(blog|tools|terms|privacy|refunds|support)/i.test(window.location.hash))
    ) {
      try {
        window.history.pushState(null, '', '/');
      } catch {
        // Ignore
      }
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const openBlog = useCallback((slug?: string) => {
    const cleanSlug = slug || null;
    setActiveBlogSlug(cleanSlug);
    setActiveLegalSection(null);
    setActiveToolSlug(null);
    setCurrentPageState(AppPage.BLOG);
    pushCleanPath(cleanSlug ? `/blog/${cleanSlug}` : '/blog');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const openLegal = useCallback((section: LegalSection) => {
    setActiveLegalSection(section);
    setActiveBlogSlug(null);
    setActiveToolSlug(null);
    setCurrentPageState(AppPage.LEGAL);
    pushCleanPath(`/${section}`);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const openTool = useCallback((slug?: ToolSlug) => {
    const cleanSlug = slug || null;
    setActiveToolSlug(cleanSlug);
    setActiveBlogSlug(null);
    setActiveLegalSection(null);
    setCurrentPageState(AppPage.TOOLS);
    pushCleanPath(cleanSlug ? `/tools/${cleanSlug}` : '/tools');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromLocation = () => {
      const parsed = readLocationRoute();
      if (parsed.page === AppPage.BLOG) {
        setActiveBlogSlug(parsed.blogSlug);
        setActiveLegalSection(null);
        setActiveToolSlug(null);
        setCurrentPageState(AppPage.BLOG);
      } else if (parsed.page === AppPage.LEGAL) {
        setActiveLegalSection(parsed.legalSection);
        setActiveBlogSlug(null);
        setActiveToolSlug(null);
        setCurrentPageState(AppPage.LEGAL);
      } else if (parsed.page === AppPage.TOOLS) {
        setActiveToolSlug(parsed.toolSlug);
        setActiveBlogSlug(null);
        setActiveLegalSection(null);
        setCurrentPageState(AppPage.TOOLS);
      } else {
        setActiveBlogSlug(null);
        setActiveLegalSection(null);
        setActiveToolSlug(null);
        setCurrentPageState((prev) =>
          prev === AppPage.BLOG || prev === AppPage.LEGAL || prev === AppPage.TOOLS
            ? AppPage.LANDING
            : prev
        );
      }
    };
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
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

  // Authoritative entitlement state starts strictly at zero/free; never hydrated from localStorage
  const [user, setUser] = useState<UserProfile | null>(null);
  const [credits, setCredits] = useState<number>(0);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>(() => loadStoredTransactions());
  const [unlockedExportIds, setUnlockedExportIds] = useState<string[]>([]);
  const [unlockedProFeatures, setUnlockedProFeatures] = useState<ProFeatureId[]>([]);

  const apiKey = undefined;
  const firebaseConfigured = isFirebaseConfigured();
  const userTier: PlanTier = user?.plan || 'free';

  const applyServerEntitlements = useCallback((ent: ServerEntitlements) => {
    setCredits(Math.max(0, Math.floor(ent.credits)));
    setUnlockedProFeatures(Array.isArray(ent.unlockedProFeatures) ? ent.unlockedProFeatures : []);
    setUnlockedExportIds(Array.isArray(ent.unlockedExports) ? ent.unlockedExports : []);
    setUser((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        credits: Math.max(0, Math.floor(ent.credits)),
        plan: ent.plan || 'free',
        subscriptionBilling: ent.subscriptionBilling || 'pack',
        subscriptionRenewsAt: ent.subscriptionRenewsAt,
      };
    });
  }, []);

  const refreshEntitlements = useCallback(async () => {
    const idToken = await getFirebaseIdToken();
    if (!idToken) {
      setCredits(0);
      setUnlockedProFeatures([]);
      setUnlockedExportIds([]);
      return;
    }
    const res = await fetchServerEntitlements(idToken);
    if (res.ok && res.entitlements) {
      applyServerEntitlements(res.entitlements);
    }
  }, [applyServerEntitlements]);

  const applyFirebaseIdentity = useCallback(
    async (identity: FirebaseAuthIdentity) => {
      setUser({
        uid: identity.uid,
        name: identity.name,
        email: identity.email,
        avatarUrl: identity.avatarUrl,
        authProvider: identity.provider,
        credits: 0,
        plan: 'free',
        subscriptionBilling: 'pack',
      });
      setCredits(0);
      setUnlockedProFeatures([]);
      setUnlockedExportIds([]);

      const idToken = await getFirebaseIdToken();
      if (idToken) {
        const res = await fetchServerEntitlements(idToken);
        if (res.ok && res.entitlements) {
          applyServerEntitlements(res.entitlements);
        }
      }

      // Profile display name sync only (never modifies credits, plan, or unlocks)
      syncUserStateToFirestore(identity.uid, identity.email, identity.name, {}).catch(() => {});
    },
    [applyServerEntitlements]
  );

  // Subscribe to Firebase Auth state (persists Google & Email sign-ins across page reloads)
  useEffect(() => {
    if (!firebaseConfigured) return;
    const unsub = subscribeToFirebaseAuth((identity) => {
      if (identity) {
        applyFirebaseIdentity(identity);
      } else {
        setUser(null);
        setCredits(0);
        setUnlockedProFeatures([]);
        setUnlockedExportIds([]);
      }
    });
    return () => unsub();
  }, [firebaseConfigured, applyFirebaseIdentity]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [currentPage, activeBlogSlug, activeLegalSection]);

  // Persist transaction receipt display history only (never used for credits or unlocks)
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

  const signIn = useCallback((name: string, email: string) => {
    // Local profile display only; credits and plan remain strictly 0 / free without server verification
    setUser({
      name: name.trim() || email.split('@')[0] || 'Artist',
      email: email.trim(),
      authProvider: 'local',
      credits: 0,
      plan: 'free',
    });
    setCredits(0);
    setUnlockedProFeatures([]);
    setUnlockedExportIds([]);
  }, []);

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
    setCredits(0);
    setUnlockedProFeatures([]);
    setUnlockedExportIds([]);
    setCurrentPage(AppPage.LANDING);
  }, [setCurrentPage]);

  const recordPurchase = useCallback(
    (
      txn: PaymentTransaction,
      _tierOrUpgrade: boolean | PlanTier = false,
      billingCycle: 'one_time' | 'monthly' = 'one_time'
    ) => {
      // Never grant credits or upgrade plan unless verified by the server
      if (!txn.verifiedByServer) {
        return;
      }

      setTransactions((prev) => [{ ...txn, billingCycle }, ...prev]);

      if (txn.entitlements) {
        applyServerEntitlements(txn.entitlements);
      } else {
        refreshEntitlements().catch(() => {});
      }
    },
    [applyServerEntitlements, refreshEntitlements]
  );

  const hasProAccess = useCallback(
    (featureId: ProFeatureId): boolean => {
      return hasFeatureAccess(featureId, userTier, unlockedProFeatures);
    },
    [userTier, unlockedProFeatures]
  );

  const unlockFeatureWithCredits = useCallback(
    async (featureId: ProFeatureId): Promise<boolean> => {
      if (hasFeatureAccess(featureId, userTier, unlockedProFeatures)) return true;
      const idToken = await getFirebaseIdToken();
      if (!idToken) return false;

      const result = await unlockFeatureOnServer(idToken, featureId);
      if (result.entitlements) {
        applyServerEntitlements(result.entitlements);
      }
      return result.ok;
    },
    [userTier, unlockedProFeatures, applyServerEntitlements]
  );

  const isExportUnlocked = useCallback(
    (exportKey: string) => unlockedExportIds.includes(exportKey),
    [unlockedExportIds]
  );

  const consumeCreditsForExport = useCallback(
    async (
      exportKey: string,
      trackCount: number,
      masteringTier: 'standard' | 'stem-aware' = 'standard'
    ): Promise<boolean> => {
      if (unlockedExportIds.includes(exportKey)) return true;
      const idToken = await getFirebaseIdToken();
      if (!idToken) return false;

      const result = await consumeExportCreditsOnServer(
        idToken,
        exportKey,
        trackCount,
        masteringTier
      );
      if (result.entitlements) {
        applyServerEntitlements(result.entitlements);
      }
      return result.ok;
    },
    [unlockedExportIds, applyServerEntitlements]
  );

  const resetSession = useCallback(() => {
    setProjectTracks([]);
    setLeadTrackId(null);
    setMasteringVariations([]);
    setActiveVariationId('balanced');
    setMasteredTrackInfo(null);
    setMasteringSettings(createBaseMasteringSettings(Genre.AFROBEATS));
    setCurrentPage(AppPage.UPLOAD);
  }, [setCurrentPage]);

  const handoffTrackToStudio = useCallback(
    (handoff: StudioTrackHandoff) => {
      const trackId = `tool_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const uploaded: UploadedTrack = {
        id: trackId,
        file: handoff.file,
        name: handoff.name,
        sizeBytes: handoff.sizeBytes ?? handoff.file?.size,
        duration: handoff.buffer.duration,
        audioBuffer: handoff.buffer,
        analysis: handoff.analysis,
        isDemo: handoff.isDemo,
      };
      setProjectTracks([uploaded]);
      setLeadTrackId(trackId);
      setMasteringVariations([]);
      setActiveVariationId('balanced');
      setMasteredTrackInfo(null);
      if (handoff.settingsOverride) {
        setMasteringSettings(handoff.settingsOverride);
      } else {
        setMasteringSettings(createBaseMasteringSettings(Genre.AFROBEATS));
      }
      setCurrentPage(AppPage.SETTINGS);
    },
    [setCurrentPage]
  );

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
        activeToolSlug,
        openTool,
        handoffTrackToStudio,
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
        refreshEntitlements,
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
