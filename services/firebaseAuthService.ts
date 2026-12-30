import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  User as FirebaseUser,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  updateProfile,
} from 'firebase/auth';
import {
  Firestore,
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseAppletConfig from '../firebase-applet-config.json';
import { PlanTier, ProFeatureId } from '../types';

export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId: string;
  firestoreDatabaseId?: string;
}

export interface FirebaseAuthIdentity {
  uid: string;
  name: string;
  email: string;
  avatarUrl?: string;
  provider: 'google' | 'email';
}

export interface CloudUserState {
  credits?: number;
  plan?: PlanTier;
  subscriptionBilling?: 'monthly' | 'pack';
  subscriptionRenewsAt?: string;
  unlockedProFeatures?: ProFeatureId[];
  unlockedExports?: string[];
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

function readEnv(key: string): string {
  return ((typeof process !== 'undefined' && process.env?.[key]) || '').trim();
}

export function getFirebaseConfig(): FirebaseConfig {
  const applet = (firebaseAppletConfig || {}) as Partial<FirebaseConfig>;
  return {
    apiKey: readEnv('VITE_FIREBASE_API_KEY') || applet.apiKey || '',
    authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN') || applet.authDomain || '',
    projectId: readEnv('VITE_FIREBASE_PROJECT_ID') || applet.projectId || '',
    storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET') || applet.storageBucket || '',
    messagingSenderId: readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') || applet.messagingSenderId || '',
    appId: readEnv('VITE_FIREBASE_APP_ID') || applet.appId || '',
    measurementId: readEnv('VITE_FIREBASE_MEASUREMENT_ID') || applet.measurementId || '',
    firestoreDatabaseId: readEnv('VITE_FIREBASE_DATABASE_ID') || applet.firestoreDatabaseId || undefined,
  };
}

export function isFirebaseConfigured(): boolean {
  const cfg = getFirebaseConfig();
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function ensureFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore } | null {
  if (!isFirebaseConfigured()) return null;
  const cfg = getFirebaseConfig();
  if (!cachedApp) {
    const existing = getApps();
    cachedApp = existing.length > 0 ? existing[0] : initializeApp(cfg);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }
  if (!cachedDb) {
    cachedDb = cfg.firestoreDatabaseId
      ? getFirestore(cachedApp, cfg.firestoreDatabaseId)
      : getFirestore(cachedApp);
  }
  return { app: cachedApp, auth: cachedAuth, db: cachedDb };
}

function logFirestoreError(
  auth: Auth,
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const u = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid,
      email: u?.email,
      emailVerified: u?.emailVerified,
      isAnonymous: u?.isAnonymous,
      tenantId: u?.tenantId,
      providerInfo:
        u?.providerData?.map((p) => ({ providerId: p.providerId, email: p.email })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

function mapFirebaseUser(fbUser: FirebaseUser): FirebaseAuthIdentity {
  const isGoogle = fbUser.providerData.some((p) => p.providerId === 'google.com');
  const email = fbUser.email || '';
  return {
    uid: fbUser.uid,
    name: fbUser.displayName || email.split('@')[0] || 'Studio Artist',
    email,
    avatarUrl: fbUser.photoURL || undefined,
    provider: isGoogle ? 'google' : 'email',
  };
}

function friendlyFirebaseError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow popups or open Afromaster in a full browser tab to sign in with Google.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before finishing. Please try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in popup is already open.';
    case 'auth/unauthorized-domain':
      return 'This preview domain is not authorized for Google Sign-In. Open the live Cloud Run URL in a browser tab to sign in.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials or continue with Google.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/network-request-failed':
      return 'Network error reaching Firebase Auth. Check your internet connection and retry.';
    default:
      return err instanceof Error ? err.message : 'Firebase authentication failed.';
  }
}

/**
 * Signs in with Google via Firebase Auth using signInWithPopup only
 * (normalizing 127.0.0.1 -> localhost because Firebase pre-authorizes localhost).
 */
export async function signInWithGoogleFirebase(): Promise<FirebaseAuthIdentity> {
  const fb = ensureFirebase();
  if (!fb) {
    throw new Error(
      'Firebase Auth is not configured in this environment yet. Check firebase-applet-config.json or VITE_FIREBASE_* environment variables.'
    );
  }

  if (typeof window !== 'undefined' && window.location?.hostname === '127.0.0.1') {
    const standaloneUrl = new URL(window.location.href);
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    throw new Error('Switching to localhost for Google Sign-In...');
  }

  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await signInWithPopup(fb.auth, provider);
    return mapFirebaseUser(result.user);
  } catch (err) {
    throw new Error(friendlyFirebaseError(err));
  }
}

export async function signInWithEmailFirebase(
  email: string,
  password: string
): Promise<FirebaseAuthIdentity> {
  const fb = ensureFirebase();
  if (!fb) {
    throw new Error('Firebase Auth is not configured yet.');
  }
  try {
    const result = await signInWithEmailAndPassword(fb.auth, email.trim(), password);
    return mapFirebaseUser(result.user);
  } catch (err) {
    throw new Error(friendlyFirebaseError(err));
  }
}

export async function signUpWithEmailFirebase(
  name: string,
  email: string,
  password: string
): Promise<FirebaseAuthIdentity> {
  const fb = ensureFirebase();
  if (!fb) {
    throw new Error('Firebase Auth is not configured yet.');
  }
  try {
    const result = await createUserWithEmailAndPassword(fb.auth, email.trim(), password);
    if (name.trim()) {
      await updateProfile(result.user, { displayName: name.trim() }).catch(() => {});
    }
    return {
      ...mapFirebaseUser(result.user),
      name: name.trim() || result.user.displayName || email.split('@')[0] || 'Studio Artist',
    };
  } catch (err) {
    throw new Error(friendlyFirebaseError(err));
  }
}

export async function sendPasswordResetFirebase(email: string): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) {
    throw new Error('Password reset requires cloud authentication to be enabled.');
  }
  try {
    await sendPasswordResetEmail(fb.auth, email.trim());
  } catch (err) {
    throw new Error(friendlyFirebaseError(err));
  }
}

export async function signOutFirebase(): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  try {
    await firebaseSignOut(fb.auth);
  } catch {
    // Ignore sign-out errors
  }
}

export function subscribeToFirebaseAuth(
  callback: (identity: FirebaseAuthIdentity | null) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};

  return onAuthStateChanged(fb.auth, (fbUser) => {
    callback(fbUser ? mapFirebaseUser(fbUser) : null);
  });
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const fb = ensureFirebase();
  if (!fb || !fb.auth.currentUser) return null;
  try {
    return await fb.auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function loadUserStateFromFirestore(uid: string): Promise<CloudUserState | null> {
  const fb = ensureFirebase();
  if (!fb || !uid) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(fb.db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as CloudUserState;
  } catch (err) {
    logFirestoreError(fb.auth, err, OperationType.GET, path);
    return null;
  }
}

export async function syncUserStateToFirestore(
  uid: string,
  _email: string,
  name: string,
  _state: CloudUserState
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb || !uid) return;
  const authUser = fb.auth.currentUser;
  if (!authUser || authUser.uid !== uid || !authUser.emailVerified || !authUser.email) {
    return;
  }

  const path = `users/${uid}`;
  const docRef = doc(fb.db, 'users', uid);
  const cleanName = (name || authUser.displayName || authUser.email.split('@')[0] || 'Studio Artist')
    .trim()
    .slice(0, 100);

  try {
    const existing = await getDoc(docRef);
    if (!existing.exists()) {
      // Initial profile creation uses safe zero-entitlement defaults (all paid grants & deductions happen server-side)
      await setDoc(docRef, {
        uid,
        email: authUser.email,
        name: cleanName || 'Studio Artist',
        credits: 0,
        plan: 'free',
        subscriptionBilling: 'pack',
        subscriptionRenewsAt: null,
        unlockedProFeatures: [],
        unlockedExports: [],
        updatedAt: serverTimestamp(),
      });
      return;
    }

    // Never allow client writes to credits, plan, or unlocks; only update display name
    const serverData = existing.data() as { name?: string };
    if (cleanName && cleanName !== serverData.name) {
      await setDoc(
        docRef,
        {
          name: cleanName,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (err) {
    logFirestoreError(fb.auth, err, OperationType.WRITE, path);
  }
}
