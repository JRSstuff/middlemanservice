import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DealDetail from './DealDetail';
import { AuthProvider } from '@/hooks/useAuth';

describe('DealDetail Page', () => {
  afterEach(() => localStorage.removeItem('SAFESWAP_DEMO_PERSONA'));

  it('shows inspection windows and only the seller can record shipment', async () => {
    localStorage.setItem('SAFESWAP_DEMO_PERSONA', 'seller');
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider><MemoryRouter initialEntries={['/deals/11111111-1111-1111-1111-111111111111']}>
          <Routes>
            <Route path="/deals/:id" element={<DealDetail />} />
          </Routes>
        </MemoryRouter></AuthProvider>
      </QueryClientProvider>
    );

    expect(await screen.findByRole('heading', { name: 'Escrow State Timeline' })).toBeInTheDocument();
    expect(screen.getByText('7-day hardware warranty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record shipment' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm Receipt' })).not.toBeInTheDocument();
  });
});
