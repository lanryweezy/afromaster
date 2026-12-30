import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import AuthPage from '../pages/AuthPage';
import { useAppContext } from '../contexts/AppContext';
import { AppPage } from '../types';

jest.mock('../contexts/AppContext');
const mockUseAppContext = useAppContext as jest.Mock;

describe('AuthPage', () => {
  const buildContext = (overrides: Record<string, unknown> = {}) => ({
    signIn: jest.fn(),
    signInWithGoogle: jest.fn().mockResolvedValue(undefined),
    signInWithEmailPassword: jest.fn().mockResolvedValue(undefined),
    signUpWithEmailPassword: jest.fn().mockResolvedValue(undefined),
    resetPassword: jest.fn().mockResolvedValue(undefined),
    firebaseConfigured: false,
    setCurrentPage: jest.fn(),
    ...overrides,
  });

  it('calls signInWithGoogle and navigates to upload on Continue with Google', async () => {
    const ctx = buildContext({ firebaseConfigured: true });
    mockUseAppContext.mockReturnValue(ctx);

    render(<AuthPage />);
    expect(screen.queryByText(/Firebase Connected/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/i }));

    await waitFor(() => {
      expect(ctx.signInWithGoogle).toHaveBeenCalledTimes(1);
      expect(ctx.setCurrentPage).toHaveBeenCalledWith(AppPage.UPLOAD);
    });
  });

  it('displays an error alert if Google Sign-In fails', async () => {
    const ctx = buildContext({
      firebaseConfigured: false,
      signInWithGoogle: jest
        .fn()
        .mockRejectedValue(new Error('Firebase is not configured yet. Add VITE_FIREBASE_* keys.')),
    });
    mockUseAppContext.mockReturnValue(ctx);

    render(<AuthPage />);
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/VITE_FIREBASE_\*/i);
    });
    expect(ctx.setCurrentPage).not.toHaveBeenCalled();
  });

  it('supports Firebase Email/Password sign-in and account creation when Firebase is connected', async () => {
    const ctx = buildContext({ firebaseConfigured: true });
    mockUseAppContext.mockReturnValue(ctx);

    render(<AuthPage />);

    // Sign In tab
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'producer@lagos.audio' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'supersecret123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Sign In with Email/i }));

    await waitFor(() => {
      expect(ctx.signInWithEmailPassword).toHaveBeenCalledWith(
        'producer@lagos.audio',
        'supersecret123'
      );
      expect(ctx.setCurrentPage).toHaveBeenCalledWith(AppPage.UPLOAD);
    });

    // Switch to Create Account tab
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));
    fireEvent.change(screen.getByLabelText(/Artist or Studio Name/i), {
      target: { value: 'AfroLab' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Studio Account/i }));

    await waitFor(() => {
      expect(ctx.signUpWithEmailPassword).toHaveBeenCalledWith(
        'AfroLab',
        'producer@lagos.audio',
        'supersecret123'
      );
    });
  });

  it('signs in locally with artist name and email when Firebase is not configured', () => {
    const ctx = buildContext({ firebaseConfigured: false });
    mockUseAppContext.mockReturnValue(ctx);

    render(<AuthPage />);

    fireEvent.change(screen.getByLabelText(/Artist or Studio Name/i), {
      target: { value: 'Burna Lab' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'studio@burnalab.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continue to Studio/i }));

    expect(ctx.signIn).toHaveBeenCalledWith('Burna Lab', 'studio@burnalab.com');
    expect(ctx.setCurrentPage).toHaveBeenCalledWith(AppPage.UPLOAD);
  });

  it('allows resetting password via Forgot password flow when Firebase is connected', async () => {
    const ctx = buildContext({ firebaseConfigured: true });
    mockUseAppContext.mockReturnValue(ctx);

    render(<AuthPage />);

    fireEvent.click(screen.getByRole('button', { name: /Forgot password\?/i }));
    expect(screen.getByRole('heading', { name: /Reset password/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'artist@lagos.audio' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Reset Link/i }));

    await waitFor(() => {
      expect(ctx.resetPassword).toHaveBeenCalledWith('artist@lagos.audio');
      expect(screen.getByRole('status')).toHaveTextContent(/Password reset link sent/i);
    });

    fireEvent.click(screen.getByRole('button', { name: /Back to Sign In/i }));
    expect(screen.getByRole('heading', { name: /Sign in/i })).toBeInTheDocument();
  });

  it('allows skipping sign-in directly to the studio', () => {
    const ctx = buildContext();
    mockUseAppContext.mockReturnValue(ctx);

    render(<AuthPage />);
    fireEvent.click(screen.getByText(/Skip sign-in and master immediately/i));
    expect(ctx.setCurrentPage).toHaveBeenCalledWith(AppPage.UPLOAD);
  });
});

