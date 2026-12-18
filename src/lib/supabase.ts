import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
export const isDemoMode = !supabaseUrl || !supabaseAnonKey
  || supabaseUrl === 'https://your-project.supabase.co'
  || supabaseAnonKey.startsWith('your-');

/**
 * SafeSwap Supabase Client
 * 
 * Strict configuration:
 * - Uses ONLY the anon / publishable key in the frontend
 * - Persists session in localStorage
 * - Auto-refreshes auth token
 */
export const supabase = createClient<Database>(
  isDemoMode ? 'http://localhost:54321' : supabaseUrl,
  isDemoMode ? 'local-demo' : supabaseAnonKey,
  {
    // The local prototype uses fixtures and must never send requests to a backend.
    global: isDemoMode ? {
      fetch: async () => new Response(JSON.stringify({ message: 'Local demo: database unavailable' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }),
    } : undefined,
    auth: {
      persistSession: !isDemoMode,
      autoRefreshToken: !isDemoMode,
      detectSessionInUrl: !isDemoMode,
      storage: typeof window !== 'undefined' ? window.localStorage : undefined,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  },
);

export default supabase;
