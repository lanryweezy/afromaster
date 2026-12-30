import React, { useState } from 'react';
import Button from '../components/Button';
import { useAppContext } from '../contexts/AppContext';
import { AppPage } from '../types';
import { IconWaveform, IconArrowRight, IconAlertTriangle, IconCheckCircle } from '../constants';
import heroConsoleImg from '../src/assets/images/hero-console.webp';

const GoogleMark: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

const AuthPage: React.FC = () => {
  const {
    setCurrentPage,
    signIn,
    signInWithGoogle,
    signInWithEmailPassword,
    signUpWithEmailPassword,
    resetPassword,
    firebaseConfigured,
  } = useAppContext();

  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [isResetMode, setIsResetMode] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoadingGoogle, setIsLoadingGoogle] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setResetSuccess(null);
    setIsLoadingGoogle(true);
    try {
      await signInWithGoogle();
      setCurrentPage(AppPage.UPLOAD);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setIsLoadingGoogle(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetSuccess(null);
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    if (isResetMode) {
      setError(null);
      setIsSubmitting(true);
      try {
        await resetPassword(email.trim());
        setResetSuccess('Password reset link sent. Check your inbox and spam folder.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (firebaseConfigured) {
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      setError(null);
      setIsSubmitting(true);
      try {
        if (authTab === 'signup') {
          await signUpWithEmailPassword(name.trim(), email.trim(), password);
        } else {
          await signInWithEmailPassword(email.trim(), password);
        }
        setCurrentPage(AppPage.UPLOAD);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Authentication failed.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    setError(null);
    signIn(name.trim() || email.split('@')[0], email.trim());
    setCurrentPage(AppPage.UPLOAD);
  };

  return (
    <div className="max-w-4xl mx-auto mt-2">
      <div className="studio-panel rounded-xl overflow-hidden grid md:grid-cols-12">
        {/* Left Studio Photo Panel (desktop) */}
        <div className="hidden md:block md:col-span-5 relative bg-[#141413]">
          <img
            src={heroConsoleImg}
            alt="Analog mastering console"
            className="absolute inset-0 w-full h-full object-cover"
          />
        </div>

        {/* Right Sign-In Form */}
        <div className="md:col-span-7 p-6 sm:p-8 bg-white">
          <div className="flex items-center gap-2 mb-5">
            <div className="w-7 h-7 rounded-md bg-[#141413] flex items-center justify-center text-[#f6f4ef] shrink-0">
              <IconWaveform className="w-4 h-4" />
            </div>
            <span className="font-heading font-bold text-[#141413] whitespace-nowrap">Afromaster</span>
          </div>

          <h1 className="text-2xl font-heading font-bold text-[#141413] mb-1">
            {isResetMode ? 'Reset password' : 'Sign in'}
          </h1>
          <p className="text-sm text-stone-500 mb-6">
            {isResetMode
              ? 'Enter your email and we will send you a password reset link.'
              : 'Save your credits and mastered tracks across devices.'}
          </p>

          {!isResetMode && (
            <>
              {/* Primary Google Sign-In Button */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isLoadingGoogle || isSubmitting}
                className="w-full py-2.5 px-4 rounded-lg bg-white hover:bg-surface border border-[#d7d2c7] text-[#141413] font-medium text-sm flex items-center justify-center gap-2.5 transition-colors active:translate-y-px cursor-pointer disabled:opacity-60"
              >
                {isLoadingGoogle ? (
                  <span className="w-4 h-4 border-2 border-[#141413] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <GoogleMark className="w-4 h-4 shrink-0" />
                )}
                <span>Continue with Google</span>
              </button>

              {typeof window !== 'undefined' &&
                (window.self !== window.top ||
                  (error && /popup|domain|browser/i.test(error))) && (
                  <div className="mt-2.5 text-center">
                    <a
                      href={(() => {
                        const u = new URL(window.location.href);
                        if (u.hostname === '127.0.0.1') u.hostname = 'localhost';
                        return u.toString();
                      })()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-mono text-primary hover:underline underline-offset-4"
                    >
                      Open in Browser to Sign In
                    </a>
                  </div>
                )}

              {/* Divider */}
              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-hairline" />
                </div>
                <div className="relative flex justify-center text-[11px] font-mono uppercase">
                  <span className="bg-white px-3 text-stone-400">or continue with email</span>
                </div>
              </div>

              {firebaseConfigured && (
                <div className="inline-flex w-full rounded-lg bg-surface border border-hairline p-1 mb-4">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('signin');
                      setError(null);
                    }}
                    className={`flex-1 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      authTab === 'signin' ? 'bg-[#141413] text-white' : 'text-stone-600 hover:text-[#141413]'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('signup');
                      setError(null);
                    }}
                    className={`flex-1 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      authTab === 'signup' ? 'bg-[#141413] text-white' : 'text-stone-600 hover:text-[#141413]'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              )}
            </>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {!isResetMode && (!firebaseConfigured || authTab === 'signup') && (
              <div>
                <label
                  htmlFor="artist-name"
                  className="block text-xs font-medium text-stone-600 mb-1.5"
                >
                  Artist or Studio Name <span className="text-stone-400">(optional)</span>
                </label>
                <input
                  id="artist-name"
                  type="text"
                  placeholder="e.g. Lagos Sound Lab"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full studio-control rounded-lg px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-stone-400 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="artist-email"
                className="block text-xs font-medium text-stone-600 mb-1.5"
              >
                Email Address
              </label>
              <input
                id="artist-email"
                type="email"
                required
                placeholder="artist@studio.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                className="w-full studio-control rounded-lg px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-stone-400 focus:outline-none"
              />
            </div>

            {!isResetMode && firebaseConfigured && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="artist-password"
                    className="block text-xs font-medium text-stone-600"
                  >
                    Password
                  </label>
                  {authTab === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsResetMode(true);
                        setError(null);
                        setResetSuccess(null);
                      }}
                      className="text-xs text-stone-500 hover:text-primary transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  id="artist-password"
                  type="password"
                  required
                  placeholder="Min. 6 characters"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  className="w-full studio-control rounded-lg px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-stone-400 focus:outline-none"
                />
              </div>
            )}

            {resetSuccess && (
              <div
                role="status"
                className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2"
              >
                <IconCheckCircle className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                <span>{resetSuccess}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
              >
                <IconAlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <Button
              type="submit"
              size="lg"
              variant="primary"
              className="w-full"
              isLoading={isSubmitting}
              rightIcon={<IconArrowRight className="w-4 h-4" />}
            >
              {isResetMode
                ? 'Send Reset Link'
                : firebaseConfigured
                ? authTab === 'signup'
                  ? 'Create Studio Account'
                  : 'Sign In with Email'
                : 'Continue to Studio'}
            </Button>

            {isResetMode && (
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsResetMode(false);
                    setError(null);
                    setResetSuccess(null);
                  }}
                  className="text-xs font-medium text-stone-600 hover:text-[#141413] cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            )}
          </form>

          <div className="mt-6 pt-5 border-t border-hairline text-center">
            <button
              type="button"
              onClick={() => setCurrentPage(AppPage.UPLOAD)}
              className="text-xs text-stone-500 hover:text-[#141413] transition-colors cursor-pointer"
            >
              Skip sign-in and master immediately
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthPage;