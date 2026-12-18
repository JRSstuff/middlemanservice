import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { User, Session } from '@supabase/supabase-js';
import { isDemoMode, supabase } from '@/lib/supabase';
import type { Database, UserRole } from '@/types/database';

type Profile = Database['public']['Tables']['profiles']['Row'];

export interface AuthState {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  isLoading: boolean;
  error: string | null;
}

export const DEMO_USERS: Record<'buyer' | 'seller' | 'staff', { user: User; profile: Profile }> = {
  buyer: {
    user: {
      id: '00000000-0000-0000-0000-000000000001',
      email: 'buyer@safeswap.dev',
      user_metadata: { display_name: 'Buyer Alex', role: 'buyer' },
      app_metadata: { role: 'buyer' },
      aud: 'authenticated',
      created_at: '2026-01-01T00:00:00.000Z',
    } as unknown as User,
    profile: {
      id: '00000000-0000-0000-0000-000000000001',
      email: 'buyer@safeswap.dev',
      display_name: 'Buyer Alex',
      avatar_url: null,
      phone: null,
      role: 'buyer' as UserRole,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
  },
  seller: {
    user: {
      id: '00000000-0000-0000-0000-000000000002',
      email: 'seller@safeswap.dev',
      user_metadata: { display_name: 'Seller Maria', role: 'seller' },
      app_metadata: { role: 'seller' },
      aud: 'authenticated',
      created_at: '2026-01-01T00:00:00.000Z',
    } as unknown as User,
    profile: {
      id: '00000000-0000-0000-0000-000000000002',
      email: 'seller@safeswap.dev',
      display_name: 'Seller Maria',
      avatar_url: null,
      phone: null,
      role: 'seller' as UserRole,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
  },
  staff: {
    user: {
      id: '00000000-0000-0000-0000-000000000003',
      email: 'staff@safeswap.dev',
      user_metadata: { display_name: 'Staff Verification Specialist', role: 'staff' },
      app_metadata: { role: 'staff' },
      aud: 'authenticated',
      created_at: '2026-01-01T00:00:00.000Z',
    } as unknown as User,
    profile: {
      id: '00000000-0000-0000-0000-000000000003',
      email: 'staff@safeswap.dev',
      display_name: 'Staff Verification Specialist',
      avatar_url: null,
      phone: null,
      role: 'staff' as UserRole,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
  },
};

const DEMO_SESSION_KEY = 'SAFESWAP_DEMO_PERSONA';
type DemoPersona = keyof typeof DEMO_USERS;
const initialState: AuthState = { user: null, session: null, profile: null, isLoading: true, error: null };

async function fetchProfile(userId: string) {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

function useAuthState() {
  const [state, setState] = useState(() => {
    if (!isDemoMode) return initialState;
    const persona = localStorage.getItem(DEMO_SESSION_KEY) as DemoPersona | null;
    const demo = persona && Object.hasOwn(DEMO_USERS, persona) ? DEMO_USERS[persona] : null;
    return { ...initialState, ...demo, isLoading: false };
  });

  const queryClient = useQueryClient();
  const accountId = useRef(state.user?.id ?? null);

  useEffect(() => {
    if (isDemoMode) return;
    let mounted = true;
    let revision = 0;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const current = ++revision;
      const nextAccountId = session?.user.id ?? null;
      if (accountId.current !== nextAccountId) {
        queryClient.clear();
        accountId.current = nextAccountId;
      }
      if (!session) {
        setState({ ...initialState, isLoading: false });
        return;
      }
      setState((previous) => previous.user?.id === session.user.id
        ? { ...previous, session }
        : { ...initialState, session, user: session.user });
      // Leave the Supabase auth callback before making a database request.
      setTimeout(async () => {
        if (!mounted || current !== revision) return;
        try {
          const profile = await fetchProfile(session.user.id);
          if (mounted && current === revision) {
            setState({ user: session.user, session, profile, isLoading: false, error: null });
          }
        } catch {
          if (mounted && current === revision) {
            setState({
              user: session.user,
              session,
              profile: null,
              isLoading: false,
              error: 'Could not load the account profile.',
            });
          }
        }
      }, 0);
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, [queryClient]);

  function signInAsDemo(persona: DemoPersona) {
    if (!isDemoMode) throw new Error('Demo personas are available in local demo mode.');
    const demo = DEMO_USERS[persona];
    localStorage.setItem(DEMO_SESSION_KEY, persona);
    if (accountId.current !== demo.user.id) queryClient.clear();
    accountId.current = demo.user.id;
    setState({ ...initialState, ...demo, isLoading: false });
    return demo;
  }

  async function signInWithPassword(email: string, password: string) {
    if (isDemoMode) throw new Error('Choose a local demo persona.');
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  }

  async function signUp(email: string, password: string, displayName: string) {
    if (isDemoMode) throw new Error('Choose a local demo persona.');
    const { data, error } = await supabase.auth.signUp({
      email, password, options: { data: { display_name: displayName } },
    });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    if (isDemoMode) {
      localStorage.removeItem(DEMO_SESSION_KEY);
      queryClient.clear();
      accountId.current = null;
    } else {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    setState({ ...initialState, isLoading: false });
  }

  return { ...state, isDemoMode, signInAsDemo, signInWithPassword, signUp, signOut };
}

const AuthContext = createContext<ReturnType<typeof useAuthState> | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  return createElement(AuthContext.Provider, { value: useAuthState() }, children);
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthProvider is required');
  return auth;
}
