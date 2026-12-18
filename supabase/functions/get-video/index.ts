// POST application/json
//   { "videoId": "<uuid>" }  -> { ok, url, expiresInSeconds, kind, mimeType }   (a 5-minute link)
//   { "dealId":  "<uuid>" }  -> { ok, videos: [ { id, kind, mimeType, sizeBytes, uploadedAt } ] }
// Everything here runs with the CALLER'S login (no service key), so the database decides who may see what.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { getVideo, listDealVideos, VideoAccessDeps, VideoRecord } from '../_shared/videoAccess.ts';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const COLUMNS = 'id,deal_id,kind,storage_path,mime_type,size_bytes,uploaded_at,deleted_at';
// deno-lint-ignore no-explicit-any
const toRecord = (r: any): VideoRecord => ({
  id: r.id, dealId: r.deal_id, kind: r.kind, storagePath: r.storage_path, mimeType: r.mime_type,
  sizeBytes: Number(r.size_bytes), uploadedAt: new Date(r.uploaded_at), deletedAt: r.deleted_at ? new Date(r.deleted_at) : null,
});

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const authHeader = req.headers.get('Authorization') ?? '';
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
  const { data: auth, error: authErr } = await userClient.auth.getUser();
  if (authErr || !auth.user) return json(401, { error: 'Sign in first.' });

  let body: { videoId?: unknown; dealId?: unknown };
  try { body = await req.json(); } catch { return json(400, { ok: false, code: 'BAD_REQUEST', message: 'Send JSON.' }); }

  const deps: VideoAccessDeps = {
    async loadVideo(videoId) {
      const { data, error } = await userClient.from('videos').select(COLUMNS).eq('id', videoId).maybeSingle();
      if (error) throw error;
      return data ? toRecord(data) : null;
    },
    async loadDealVideos(dealId) {
      const { data, error } = await userClient.from('videos').select(COLUMNS).eq('deal_id', dealId);
      if (error) throw error;
      return (data ?? []).map(toRecord);
    },
    async signUrl(path, seconds) {
      const { data, error } = await userClient.storage.from('proof-videos').createSignedUrl(path, seconds);
      return error || !data ? null : data.signedUrl;
    },
  };

  try {
    const result = body.videoId !== undefined ? await getVideo(deps, { videoId: body.videoId }) : await listDealVideos(deps, { dealId: body.dealId });
    const status = result.ok ? 200 : result.code === 'BAD_REQUEST' ? 400 : result.code === 'VIDEO_DELETED' ? 410 : 404;
    return json(status, result);
  } catch {
    return json(500, { ok: false, code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
  }
});
