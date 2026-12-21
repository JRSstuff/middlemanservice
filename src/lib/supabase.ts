import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

const env = import.meta.env ?? {};

const rawUrl = (env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const rawKey = (
  env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

function isPlaceholder(val: string): boolean {
  if (!val) return true;
  const lower = val.toLowerCase();
  return (
    lower.includes('your-project-ref') ||
    lower.includes('your_supabase_') ||
    lower.includes('placeholder') ||
    lower === 'undefined' ||
    lower === 'null'
  );
}

export const isDemoMode: boolean = isPlaceholder(rawUrl) || isPlaceholder(rawKey);

const supabaseUrl = isDemoMode ? 'https://demo.safu.local' : rawUrl;
const supabaseAnonKey = isDemoMode ? 'demo-anon-key-not-configured' : rawKey;

/**
 * SAFU Supabase Client
 * - Reads VITE_* and NEXT_PUBLIC_* publishable/anon keys only
 * - Exposes `isDemoMode` when keys are missing or placeholders
 */
export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: !isDemoMode,
    detectSessionInUrl: !isDemoMode,
    storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

export default supabase;
