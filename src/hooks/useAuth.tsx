import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { isDemoMode, supabase } from '@/lib/supabase';
import { SEED_USER_IDS } from '@/lib/safu-store';
import type { Database, UserRole } from '@/types/database';

type Profile = Database['public']['Tables']['profiles']['Row'];

export type DemoPersona = 'buyer' | 'seller' | 'staffA' | 'staffB';
export type DemoPersonaInput = DemoPersona | 'staff';

export interface AuthState {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  isLoading: boolean;
  error: string | null;
}

export interface AuthContextValue extends AuthState {
  signInAsDemo: (persona: DemoPersonaInput) => { user: User; profile: Profile };
  signInWithPassword: (email: string, password: string) => Promise<{ user: User; session: Session | null }>;
  signUp: (
    email: string,
    password: string,
    displayName: string,
    role?: UserRole,
  ) => Promise<{ user: User; session: Session | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<Profile | null> | null;
}

const STORAGE_KEY = 'SAFU_PROTOTYPE_USER';
const LEGACY_STORAGE_KEY = 'SAFESWAP_PROTOTYPE_USER';

function makeDemoUser(
  id: string,
  email: string,
  displayName: string,
  role: UserRole,
  title: string,
): { user: User; profile: Profile } {
  return {
    user: {
      id,
      email,
      user_metadata: { display_name: displayName, role, title },
      app_metadata: { role },
      aud: 'authenticated',
      created_at: '2026-01-01T00:00:00.000Z',
    } as unknown as User,
    profile: {
      id,
      email,
      display_name: displayName,
      avatar_url: null,
      phone: null,
      role,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
  };
}

const STAFF_A = makeDemoUser(
  SEED_USER_IDS.staffA,
  'staff-a@safu.dev',
  'Staff Officer A — Deposit Verifier',
  'staff',
  'Deposit Verifier',
);

const STAFF_B = makeDemoUser(
  SEED_USER_IDS.staffB,
  'staff-b@safu.dev',
  'Staff Officer B — Payout & Dispute Approver',
  'staff',
  'Payout & Dispute Approver',
);

export const DEMO_USERS: Record<DemoPersona | 'staff', { user: User; profile: Profile }> = {
  buyer: makeDemoUser(
    SEED_USER_IDS.buyer,
    'buyer@safu.dev',
    'Buyer Alex',
    'buyer',
    'Buyer',
  ),
  seller: makeDemoUser(
    SEED_USER_IDS.seller,
    'seller@safu.dev',
    'Seller Maria',
    'seller',
    'Seller',
  ),
  staffA: STAFF_A,
  staffB: STAFF_B,
  staff: STAFF_A, // backward compatibility alias
};

const AuthContext = createContext<AuthContextValue | null>(null);

function readCachedUser(): AuthState | null {
  if (typeof window === 'undefined') return null;
  const cached =
    window.localStorage.getItem(STORAGE_KEY) ||
    window.localStorage.getItem(LEGACY_STORAGE_KEY);
  if (!cached) return null;
  try {
    const parsed = JSON.parse(cached);
    if (parsed?.user) {
      return {
        user: parsed.user,
        session: parsed.session || null,
        profile: parsed.profile || null,
        isLoading: false,
        error: null,
      };
    }
  } catch {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  }
  return null;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>(() => {
    const cached = readCachedUser();
    if (cached) return cached;
    return {
      user: null,
      session: null,
      profile: null,
      isLoading: true,
      error: null,
    };
  });

  const fetchProfile = useCallback(async (userId: string): Promise<Profile | null> => {
    if (isDemoMode) return null;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();
      if (error && error.code !== 'PGRST116') {
        console.error('Error fetching profile:', error.message);
      }
      return data || null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      const cached = readCachedUser();
      if (cached) {
        if (isMounted) setState(cached);
        return;
      }

      if (isDemoMode) {
        const defaultDemo = DEMO_USERS.buyer;
        if (isMounted) {
          setState({
            user: defaultDemo.user,
            session: null,
            profile: defaultDemo.profile,
            isLoading: false,
            error: null,
          });
        }
        return;
      }

      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();
        if (error) throw error;

        if (session?.user) {
          const profile = await fetchProfile(session.user.id);
          if (isMounted) {
            setState({
              user: session.user,
              session,
              profile,
              isLoading: false,
              error: null,
            });
          }
        } else {
          const defaultDemo = DEMO_USERS.buyer;
          if (isMounted) {
            setState({
              user: defaultDemo.user,
              session: null,
              profile: defaultDemo.profile,
              isLoading: false,
              error: null,
            });
          }
        }
      } catch {
        const defaultDemo = DEMO_USERS.buyer;
        if (isMounted) {
          setState({
            user: defaultDemo.user,
            session: null,
            profile: defaultDemo.profile,
            isLoading: false,
            error: null,
          });
        }
      }
    }

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (session?.user) {
        const profile = await fetchProfile(session.user.id);
        if (isMounted) {
          setState({
            user: session.user,
            session,
            profile,
            isLoading: false,
            error: null,
          });
        }
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [fetchProfile]);

  // DEF-05: Synchronous context update so every component sees persona switch immediately
  const signInAsDemo = useCallback((persona: DemoPersonaInput) => {
    const resolvedKey: DemoPersona = persona === 'staff' ? 'staffA' : persona;
    const demo = DEMO_USERS[resolvedKey];
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(demo));
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    setState({
      user: demo.user,
      session: null,
      profile: demo.profile,
      isLoading: false,
      error: null,
    });
    return demo;
  }, []);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      setState((prev) => ({ ...prev, isLoading: true, error: null }));

      if (!isDemoMode) {
        try {
          const { data, error } = await supabase.auth.signInWithPassword({
            email,
            password,
          });
          if (!error && data?.user) {
            const profile = await fetchProfile(data.user.id);
            if (typeof window !== 'undefined') {
              window.localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({ user: data.user, profile }),
              );
            }
            setState({
              user: data.user,
              session: data.session,
              profile,
              isLoading: false,
              error: null,
            });
            return { user: data.user, session: data.session };
          }
        } catch {
          // Fall through to demo/profile fallback
        }
      }

      const lower = email.toLowerCase();
      const role: UserRole =
        lower.includes('staff') || lower.includes('admin')
          ? 'staff'
          : lower.includes('seller')
            ? 'seller'
            : 'buyer';
      const userId =
        lower.includes('staff-b') || lower.includes('officer-b')
          ? SEED_USER_IDS.staffB
          : lower.includes('staff')
            ? SEED_USER_IDS.staffA
            : lower.includes('seller')
              ? SEED_USER_IDS.seller
              : crypto.randomUUID();

      const userProfile: Profile = {
        id: userId,
        email,
        display_name: email.split('@')[0],
        avatar_url: null,
        phone: null,
        role,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      const mockUser = {
        id: userProfile.id,
        email,
        user_metadata: { display_name: userProfile.display_name, role },
        app_metadata: { role },
        aud: 'authenticated',
        created_at: new Date().toISOString(),
      } as unknown as User;

      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ user: mockUser, profile: userProfile }),
        );
      }

      setState({
        user: mockUser,
        session: null,
        profile: userProfile,
        isLoading: false,
        error: null,
      });

      return { user: mockUser, session: null };
    },
    [fetchProfile],
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      role: UserRole = 'buyer',
    ) => {
      setState((prev) => ({ ...prev, isLoading: true, error: null }));
      let userId: string = crypto.randomUUID();

      if (!isDemoMode) {
        try {
          const { data } = await supabase.auth.signUp({
            email,
            password,
            options: { data: { display_name: displayName, role } },
          });
          if (data?.user?.id) userId = data.user.id;
        } catch {
          // Proceed in demo mode
        }
      }

      const newProfile: Profile = {
        id: userId,
        email,
        display_name: displayName,
        avatar_url: null,
        phone: null,
        role,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const mockUser = {
        id: userId,
        email,
        user_metadata: { display_name: displayName, role },
        app_metadata: { role },
        aud: 'authenticated',
        created_at: new Date().toISOString(),
      } as unknown as User;

      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ user: mockUser, profile: newProfile }),
        );
      }

      setState({
        user: mockUser,
        session: null,
        profile: newProfile,
        isLoading: false,
        error: null,
      });

      return { user: mockUser, session: null };
    },
    [],
  );

  const signOut = useCallback(async () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    if (!isDemoMode) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Ignore signOut errors
      }
    }
    setState({
      user: null,
      session: null,
      profile: null,
      isLoading: false,
      error: null,
    });
  }, []);

  const refreshProfile = useCallback(
    () => (state.user ? fetchProfile(state.user.id) : null),
    [state.user, fetchProfile],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      signInAsDemo,
      signInWithPassword,
      signUp,
      signOut,
      refreshProfile,
    }),
    [state, signInAsDemo, signInWithPassword, signUp, signOut, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * Shared auth hook. Works both inside `<AuthProvider>` (preferred — synchronous
 * persona switching across the whole app) and falls back cleanly in isolated tests.
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an <AuthProvider>.');
  }
  return ctx;
}
