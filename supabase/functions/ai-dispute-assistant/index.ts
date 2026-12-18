// POST JSON: { packet }  Staff only. Returns a RECOMMENDATION. It never changes a deal.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { recommend } from '../_shared/aiDispute.ts';
import { createAnthropicClient } from '../_shared/anthropicClient.ts';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: auth } = await userClient.auth.getUser();
  if (!auth.user) return json(401, { error: 'Sign in first.' });
  const { data: isStaff } = await userClient.rpc('is_staff');
  if (isStaff !== true) return json(403, { error: 'Staff only.' });

  const { data: s, error } = await userClient.from('safu_settings').select('discount_cap_bps, minor_credit_cap_bps').single();
  if (error || !s) return json(500, { error: 'Settings unavailable.' });

  const client = createAnthropicClient({ apiKey: Deno.env.get('AI_API_KEY')!, model: Deno.env.get('AI_MODEL')! });
  const { packet } = await req.json();
  const result = await recommend(client, packet, { discountCapBps: s.discount_cap_bps, minorCreditCapBps: s.minor_credit_cap_bps });
  return json(result.ok ? 200 : 422, result);
});
