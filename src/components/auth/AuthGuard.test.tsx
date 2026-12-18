import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { AuthProvider, DEMO_USERS, useAuth } from '@/hooks/useAuth';
import { AuthGuard } from './AuthGuard';

type AuthListener = (event: AuthChangeEvent, session: Session | null) => void;

const backend = vi.hoisted(() => ({
  demo: true,
  listener: undefined as AuthListener | undefined,
  profile: vi.fn(),
  password: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  get isDemoMode() { return backend.demo; },
  supabase: {
    auth: {
      onAuthStateChange(listener: AuthListener) {
        backend.listener = listener;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      signInWithPassword: backend.password,
    },
    from() {
      return { select: () => ({ eq: () => ({ maybeSingle: backend.profile }) }) };
    },
  },
}));

function Login() {
  const location = useLocation();
  return <h1>Sign in {location.state?.from?.pathname}</h1>;
}

function Account() {
  const { user, profile } = useAuth();
  return (
    <p>{user?.email} ({profile?.role ?? 'no role'})</p>
  );
}

function renderRoutes(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <Account />
          <Routes>
            <Route path="/auth" element={<Login />} />
            <Route element={<AuthGuard />}>
              <Route path="/" element={<h1>Dashboard</h1>} />
            </Route>
            <Route element={<AuthGuard staffOnly />}>
              <Route path="/staff" element={<h1>Staff console</h1>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  backend.demo = true;
  backend.listener = undefined;
  vi.resetAllMocks();
});

describe('Auth guard', () => {
  it('sends signed-out users to sign-in and keeps the requested route', async () => {
    renderRoutes('/staff');
    expect(await screen.findByRole('heading', { name: 'Sign in /staff' })).toBeInTheDocument();
  });

  it.each(['buyer', 'seller'])('redirects the %s demo persona away from staff', async (persona) => {
    localStorage.setItem('SAFESWAP_DEMO_PERSONA', persona);
    renderRoutes('/staff');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Staff console' })).toBeNull();
  });

  it('shares the selected staff demo persona with all auth consumers', async () => {
    localStorage.setItem('SAFESWAP_DEMO_PERSONA', 'staff');
    renderRoutes('/staff');
    expect(await screen.findByRole('heading', { name: 'Staff console' })).toBeInTheDocument();
    expect(screen.getByText('staff@safeswap.dev (staff)')).toBeInTheDocument();
  });

  it('ignores stored demo staff when Supabase auth reports no session', async () => {
    backend.demo = false;
    localStorage.setItem('SAFESWAP_DEMO_PERSONA', 'staff');
    renderRoutes('/staff');
    act(() => backend.listener?.('INITIAL_SESSION', null));
    expect(await screen.findByRole('heading', { name: 'Sign in /staff' })).toBeInTheDocument();
  });

  it('waits for the server profile and drops staff access on sign-out', async () => {
    backend.demo = false;
    renderRoutes('/staff');
    const demo = DEMO_USERS.staff;
    let finishProfile!: (profile: { data: typeof demo.profile }) => void;
    backend.profile.mockReturnValue(new Promise((resolve) => { finishProfile = resolve; }));
    act(() => backend.listener?.('INITIAL_SESSION', { user: demo.user } as Session));
    await waitFor(() => expect(backend.profile).toHaveBeenCalledOnce());
    expect(screen.queryByRole('heading', { name: 'Staff console' })).toBeNull();

    finishProfile({ data: demo.profile });
    expect(await screen.findByRole('heading', { name: 'Staff console' })).toBeInTheDocument();

    act(() => backend.listener?.('SIGNED_OUT', null));
    expect(await screen.findByRole('heading', { name: 'Sign in /staff' })).toBeInTheDocument();
    expect(screen.queryByText(demo.user.email!, { exact: false })).toBeNull();
  });
});
