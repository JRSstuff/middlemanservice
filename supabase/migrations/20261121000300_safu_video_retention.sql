-- =====================================================================
-- SAFU 90-day video retention
-- Owner: Makkin | Tracker task #40
-- Concept Paper 4.2: "Inspection videos are kept for 90 days, or until any open dispute closes."
-- A video becomes deletable only when BOTH are true:
--   (1) 90 days have passed since upload, and
--   (2) its deal has no open dispute.
-- The retention job (Edge Function) decides with isDueForDeletion() in src/retention.ts,
-- deletes the file through the Storage API, then calls mark_video_deleted().
-- mark_video_deleted() re-checks both rules, so a bug in the job cannot delete disputed evidence.
-- Assumption (OQ-9): the 90 days count from the upload time of each video.
-- =====================================================================

-- Videos old enough to be considered. Open-dispute status is returned so the job can decide.
create or replace function public.videos_retention_candidates(p_now timestamptz default now())
returns table (
  video_id      uuid,
  deal_id       uuid,
  storage_path  text,
  uploaded_at   timestamptz,
  deal_status   public.deal_status,
  dispute_status public.dispute_status
)
language sql stable security definer set search_path = ''
as $$
  select v.id, v.deal_id, v.storage_path, v.uploaded_at, d.status, dsp.status
    from public.videos v
    join public.deals d on d.id = v.deal_id
    left join public.disputes dsp on dsp.deal_id = v.deal_id
   where v.deleted_at is null
     and v.uploaded_at + interval '90 days' <= p_now
   order by v.uploaded_at, v.id;
$$;

-- Marks one video as deleted (after the file is removed). Refuses if the rules are not met.
create or replace function public.mark_video_deleted(p_video_id uuid, p_now timestamptz default now())
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_deal     uuid;
  v_uploaded timestamptz;
  v_status   public.deal_status;
  v_open     boolean;
begin
  select v.deal_id, v.uploaded_at into v_deal, v_uploaded
    from public.videos v
   where v.id = p_video_id and v.deleted_at is null
     for update;
  if not found then
    return false;   -- unknown id or already deleted: nothing to do
  end if;

  if v_uploaded + interval '90 days' > p_now then
    raise exception 'Video is younger than 90 days' using errcode = 'SF020';
  end if;

  select d.status into v_status from public.deals d where d.id = v_deal;
  select exists (select 1 from public.disputes x where x.deal_id = v_deal and x.status <> 'resolved')
         or v_status in ('NEGOTIATION', 'STAFF_ARBITRATION', 'RETURN_IN_TRANSIT', 'RETURN_INSPECTION')
    into v_open;
  if v_open then
    raise exception 'Video belongs to a deal with an open dispute' using errcode = 'SF020';
  end if;

  update public.videos set deleted_at = p_now where id = p_video_id;
  insert into public.deal_events (deal_id, actor_id, event_type, detail)
  values (v_deal, null, 'video_deleted',
          jsonb_build_object('video_id', p_video_id, 'reason', 'retention_90_days'));
  return true;
end;
$$;

-- Service role only. Never callable from the browser.
revoke execute on function public.videos_retention_candidates(timestamptz) from public, anon, authenticated;
revoke execute on function public.mark_video_deleted(uuid, timestamptz)    from public, anon, authenticated;
grant  execute on function public.videos_retention_candidates(timestamptz) to service_role;
grant  execute on function public.mark_video_deleted(uuid, timestamptz)    to service_role;
