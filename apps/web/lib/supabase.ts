import { createClient } from '@supabase/supabase-js';

// Lazily initialized: the foundation page can build without external services.
export function createBrowserSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('Supabase public configuration is missing');
  return createClient(url, key);
}
