// POST JSON: { dealId }. Seller only. Returns the 4-character code and when it expires.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { issueChallenge, ChallengeDeps } from '../_shared/challenge.ts';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: auth, error: authErr } = await userClient.auth.getUser();
  if (authErr || !auth.user) return json(401, { error: 'Sign in first.' });
  const { dealId } = await req.json();
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const deps: ChallengeDeps = {
    async loadDeal(id) {
      const { data, error } = await admin.from('deals').select('id,seller_id,status,ship_by_at').eq('id', id).maybeSingle();
      fail(error); if (!data) return null;
      return { id: data.id, sellerId: data.seller_id, status: data.status, shipByAt: data.ship_by_at ? new Date(data.ship_by_at) : null };
    },
    async supersedeLiveCodes(dealId, at) {
      const { error } = await admin.from('video_challenges').update({ superseded_at: at.toISOString() })
        .eq('deal_id', dealId).is('consumed_at', null).is('superseded_at', null);
      fail(error);
    },
    async insertChallenge(r) {
      const { error } = await admin.from('video_challenges').insert({ id: r.id, deal_id: r.dealId, seller_id: r.sellerId, code: r.code, issued_at: r.issuedAt.toISOString() });
      fail(error);
    },
    newId: () => crypto.randomUUID(),
    now: () => new Date(),
  };
  const result = await issueChallenge(deps, { dealId: String(dealId ?? ''), sellerId: auth.user.id });
  return json(result.ok ? 200 : 422, result);
});
