import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/supabase', () => ({
  isDemoMode: true,
  supabase: {
    from: vi.fn(),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
    },
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
      })),
    },
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  },
}));

import { AuthProvider } from '@/hooks/useAuth';
import { resetDemoStore } from '@/lib/safu-store';
import DealDetail from './DealDetail';

describe('DealDetail Page', () => {
  beforeEach(() => {
    resetDemoStore();
  });

  it('renders SAFU seed deal 1 (MacBook Pro M3 Max) without crashing or network timeout', async () => {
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
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: /MacBook Pro M3 Max/i }, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Escrow State Timeline/i)).toBeInTheDocument();
  });
});
