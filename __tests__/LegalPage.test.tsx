import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import LegalPage from '../pages/LegalPage';
import { useAppContext } from '../contexts/AppContext';
import { AppPage } from '../types';

jest.mock('../contexts/AppContext');
const mockUseAppContext = useAppContext as jest.Mock;

describe('LegalPage', () => {
  it('renders Terms of Service by default and lets users switch to Privacy, Refunds, and Support', () => {
    const openLegal = jest.fn();
    const setCurrentPage = jest.fn();

    mockUseAppContext.mockReturnValue({
      activeLegalSection: 'terms',
      openLegal,
      setCurrentPage,
    });

    render(<LegalPage />);

    expect(screen.getByRole('heading', { name: /Terms of Service/i })).toBeInTheDocument();
    expect(screen.getByText(/You own 100% of your music/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Privacy Policy/i }));
    expect(openLegal).toHaveBeenCalledWith('privacy');

    fireEvent.click(screen.getByRole('button', { name: /Refund Policy/i }));
    expect(openLegal).toHaveBeenCalledWith('refunds');

    fireEvent.click(screen.getByRole('button', { name: /Support/i }));
    expect(openLegal).toHaveBeenCalledWith('support');

    fireEvent.click(screen.getByRole('button', { name: /Back to Home/i }));
    expect(setCurrentPage).toHaveBeenCalledWith(AppPage.LANDING);
  });

  it('renders Support contact and FAQ when support section is active', () => {
    mockUseAppContext.mockReturnValue({
      activeLegalSection: 'support',
      openLegal: jest.fn(),
      setCurrentPage: jest.fn(),
    });

    render(<LegalPage />);

    expect(screen.getByRole('heading', { name: /^Support$/i })).toBeInTheDocument();
    expect(screen.getByText('support@afromaster.studio')).toBeInTheDocument();
    expect(screen.getByText(/Do my credits expire\?/i)).toBeInTheDocument();
  });
});
