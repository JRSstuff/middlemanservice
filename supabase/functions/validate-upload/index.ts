// POST multipart/form-data: dealId, kind, source, file, [challengeCode], [recordingStartedAt]
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleUpload, UploadDeps } from '../_shared/uploadService.ts';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (e: { message: string; code?: string } | null) => { if (e) throw Object.assign(new Error(e.message), { code: e.code }); };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: auth, error: authErr } = await userClient.auth.getUser();
  if (authErr || !auth.user) return json(401, { error: 'Sign in first.' });

  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return json(400, { code: 'EMPTY_FILE', message: 'No file was sent.' });
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const date = (v: string | null) => (v ? new Date(v) : null);

  const deps: UploadDeps = {
    async loadDeal(id) {
      const { data, error } = await admin.from('deals').select('id,buyer_id,seller_id,status,ship_by_at,unbox_by_at').eq('id', id).maybeSingle();
      fail(error); if (!data) return null;
      return { id: data.id, buyerId: data.buyer_id, sellerId: data.seller_id, status: data.status, shipByAt: date(data.ship_by_at), unboxByAt: date(data.unbox_by_at) };
    },
    async loadLatestChallenge(dealId) {
      const { data, error } = await admin.from('video_challenges').select('id,code,issued_at,consumed_at').eq('deal_id', dealId)
        .is('superseded_at', null).order('issued_at', { ascending: false }).limit(1).maybeSingle();
      fail(error); if (!data) return null;
      return { id: data.id, code: data.code, issuedAt: new Date(data.issued_at), consumedAt: date(data.consumed_at) };
    },
    async fingerprintExists(fp) {
      const { count, error } = await admin.from('videos').select('id', { count: 'exact', head: true }).eq('fingerprint_sha256', fp);
      fail(error); return (count ?? 0) > 0;
    },
    async claimChallenge(id, at) {
      const { data, error } = await admin.from('video_challenges').update({ consumed_at: at.toISOString() })
        .eq('id', id).is('consumed_at', null).is('superseded_at', null).select('id');
      fail(error); return (data?.length ?? 0) === 1;
    },
    async storeObject(path, bytes, mime) {
      const { error } = await admin.storage.from('proof-videos').upload(path, bytes, { contentType: mime, upsert: false });
      fail(error);
    },
    async removeObject(path) { await admin.storage.from('proof-videos').remove([path]); },
    async insertVideoRow(r) {
      const { error } = await admin.from('videos').insert({
        id: r.id, deal_id: r.dealId, uploader_id: r.uploaderId, kind: r.kind, storage_path: r.storagePath, mime_type: r.mimeType,
        size_bytes: r.sizeBytes, fingerprint_sha256: r.fingerprintSha256, challenge_code: r.challengeCode,
        code_issued_at: r.codeIssuedAt?.toISOString() ?? null, uploaded_at: r.uploadedAt.toISOString(),
      });
      fail(error);
    },
    newId: () => crypto.randomUUID(),
    now: () => new Date(),
  };

  const result = await handleUpload(deps, {
    uploaderId: auth.user.id, dealId: String(form.get('dealId') ?? ''),
    request: {
      kind: String(form.get('kind') ?? '') as never, source: String(form.get('source') ?? ''),
      declaredMimeType: file.type, bytes: new Uint8Array(await file.arrayBuffer()),
      challengeCode: (form.get('challengeCode') as string | null) ?? undefined,
      recordingStartedAt: (form.get('recordingStartedAt') as string | null) ?? undefined,
    },
  });
  return json(result.ok ? 200 : 422, result);
});
