import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DealDetail from './DealDetail';
import { AuthProvider } from '@/hooks/useAuth';

describe('DealDetail Page', () => {
  afterEach(() => localStorage.removeItem('SAFESWAP_DEMO_PERSONA'));
  it('renders without crashing for mock deal 11111111-1111-1111-1111-111111111111', async () => {
    localStorage.setItem('SAFESWAP_DEMO_PERSONA', 'buyer');
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/deals/11111111-1111-1111-1111-111111111111']}>
            <Routes>
              <Route path="/deals/:id" element={<DealDetail />} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    );

    // Should find either loading skeleton or deal title
    expect(await screen.findByText(/Escrow State Timeline|Custom Keyboard/i, {}, { timeout: 3000 })).toBeInTheDocument();
  });
});
