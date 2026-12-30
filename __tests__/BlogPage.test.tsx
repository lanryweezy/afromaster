import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import BlogPage from '../pages/BlogPage';
import { useAppContext } from '../contexts/AppContext';
import { AppPage } from '../types';
import { BLOG_POSTS } from '../data/blogPosts';

jest.mock('../contexts/AppContext');
const mockUseAppContext = useAppContext as jest.Mock;

describe('BlogPage', () => {
  it('renders the Blog index with categories, search, and all articles', () => {
    const openBlog = jest.fn();
    mockUseAppContext.mockReturnValue({
      activeBlogSlug: null,
      openBlog,
      setCurrentPage: jest.fn(),
    });

    render(<BlogPage />);
    expect(screen.getByRole('heading', { name: 'Blog' })).toBeInTheDocument();
    expect(screen.getByText(BLOG_POSTS[0].title)).toBeInTheDocument();

    // Filter by Streaming category
    fireEvent.click(screen.getByRole('button', { name: 'Streaming' }));
    expect(
      screen.getByText('Why Spotify and Apple Music turn down overly loud tracks')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('How to prepare your mix before mastering')
    ).not.toBeInTheDocument();

    // Click article card to navigate to full post
    fireEvent.click(
      screen.getByText('Why Spotify and Apple Music turn down overly loud tracks')
    );
    expect(openBlog).toHaveBeenCalledWith('why-spotify-turns-down-loud-tracks');
  });

  it('renders a full article page with takeaways, sections, back navigation, and Studio CTA', () => {
    const openBlog = jest.fn();
    const setCurrentPage = jest.fn();
    mockUseAppContext.mockReturnValue({
      activeBlogSlug: 'prepare-your-mix-before-mastering',
      openBlog,
      setCurrentPage,
    });

    render(<BlogPage />);
    expect(
      screen.getByRole('heading', { name: 'How to prepare your mix before mastering' })
    ).toBeInTheDocument();
    expect(screen.getByText('Key takeaways')).toBeInTheDocument();
    expect(screen.getByText('Leave breathing room on the master channel')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /All articles/i }));
    expect(openBlog).toHaveBeenCalledWith();

    fireEvent.click(screen.getByRole('button', { name: /Open Studio/i }));
    expect(setCurrentPage).toHaveBeenCalledWith(AppPage.UPLOAD);
  });
});
