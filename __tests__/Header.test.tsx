import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import Header from '../components/Header';
import { useAppContext } from '../contexts/AppContext';
import { AppPage } from '../types';

jest.mock('../contexts/AppContext');
const mockUseAppContext = useAppContext as jest.Mock;

describe('Header', () => {
  it('renders only website navigation, Sign In, and Open Studio on the landing page without credits when signed out', () => {
    const setCurrentPage = jest.fn();
    const openBlog = jest.fn();
    mockUseAppContext.mockReturnValue({
      isAuthenticated: false,
      user: null,
      credits: 0,
      currentPage: AppPage.LANDING,
      projectTracks: [],
      setCurrentPage,
      openBlog,
      signOut: jest.fn(),
    });

    render(<Header />);
    expect(screen.queryByText(/credit/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Library')).not.toBeInTheDocument();
    expect(screen.getByText('Pricing')).toBeInTheDocument();
    expect(screen.getByText('Blog')).toBeInTheDocument();
    expect(screen.queryByText('Journal')).not.toBeInTheDocument();
    expect(screen.getByText('Sign In')).toBeInTheDocument();
    expect(screen.getByText('Open Studio')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Blog'));
    expect(openBlog).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('Open Studio'));
    expect(setCurrentPage).toHaveBeenCalledWith(AppPage.UPLOAD);
  });

  it('renders artist name, credit balance, studio nav, and sign-out button inside the studio when authenticated', () => {
    const signOut = jest.fn();
    mockUseAppContext.mockReturnValue({
      isAuthenticated: true,
      user: { name: 'Lagos Lab', email: 'lab@afromaster.studio', credits: 12, plan: 'pro' },
      credits: 12,
      currentPage: AppPage.UPLOAD,
      projectTracks: [],
      setCurrentPage: jest.fn(),
      signOut,
    });

    render(<Header />);
    expect(screen.getByText('Studio')).toBeInTheDocument();
    expect(screen.getByText('Library')).toBeInTheDocument();
    expect(screen.getByText('Lagos Lab')).toBeInTheDocument();
    expect(screen.getByText('12 credits')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Sign out'));
    expect(signOut).toHaveBeenCalled();
  });

  it('renders Google profile photo when avatarUrl is provided', () => {
    mockUseAppContext.mockReturnValue({
      isAuthenticated: true,
      user: {
        name: 'Tems Studio',
        email: 'tems@afromaster.studio',
        avatarUrl: 'https://lh3.googleusercontent.com/a/example-photo',
        authProvider: 'google',
        credits: 5,
        plan: 'pro',
      },
      credits: 5,
      currentPage: AppPage.UPLOAD,
      projectTracks: [],
      setCurrentPage: jest.fn(),
      signOut: jest.fn(),
    });

    render(<Header />);
    const avatar = screen.getByAltText('Tems Studio') as HTMLImageElement;
    expect(avatar).toBeInTheDocument();
    expect(avatar.src).toBe('https://lh3.googleusercontent.com/a/example-photo');
  });
});
