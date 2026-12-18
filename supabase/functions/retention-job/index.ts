// Called once a day by the scheduler with the service-role key. POST JSON: { "dryRun": true } is optional.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { runRetention, RetentionDeps } from '../_shared/retention.ts';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (req.headers.get('Authorization') !== `Bearer ${serviceKey}`) return json(401, { error: 'Scheduler only.' });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);
  const body = await req.json().catch(() => ({}));

  const deps: RetentionDeps = {
    async listCandidates(now) {
      const { data, error } = await admin.rpc('videos_retention_candidates', { p_now: now.toISOString() });
      if (error) throw new Error(error.message);
      return (data ?? []).map((r: Record<string, string | null>) => ({
        videoId: r.video_id!, dealId: r.deal_id!, storagePath: r.storage_path!, uploadedAt: new Date(r.uploaded_at!),
        dealStatus: r.deal_status as never, disputeStatus: (r.dispute_status ?? null) as never,
      }));
    },
    async removeObject(path) {
      const { error } = await admin.storage.from('proof-videos').remove([path]);   // an already-missing file is not an error
      if (error) throw new Error(error.message);
    },
    async markDeleted(id, now) {
      const { data, error } = await admin.rpc('mark_video_deleted', { p_video_id: id, p_now: now.toISOString() });
      if (error) throw new Error(error.message);
      return data === true;
    },
    now: () => new Date(),
  };
  return json(200, await runRetention(deps, { dryRun: body.dryRun === true }));
});
