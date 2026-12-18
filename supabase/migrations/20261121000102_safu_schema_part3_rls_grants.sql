-- ---------- Row-Level Security ----------
alter table public.profiles            enable row level security;
alter table public.safu_settings       enable row level security;
alter table public.listings            enable row level security;
alter table public.serials             enable row level security;
alter table public.disclosures         enable row level security;
alter table public.blacklisted_serials enable row level security;
alter table public.deals               enable row level security;
alter table public.videos              enable row level security;
alter table public.disputes            enable row level security;
alter table public.dispute_reviews     enable row level security;
alter table public.deal_events         enable row level security;

-- profiles: own row, the other party of a shared deal, or staff.
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_deal_with(id) or public.is_staff());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));   -- column grant limits this to display_name

create policy safu_settings_select on public.safu_settings for select to authenticated
  using (true);

-- listings: active ones are public to signed-in users. Sellers can never set 'active' themselves:
-- the risk engine does that (service role) after its checks pass.
create policy listings_select on public.listings for select to authenticated
  using (public.can_read_listing(id));
create policy listings_insert on public.listings for insert to authenticated
  with check (seller_id = (select auth.uid())
              and public.safu_role() = 'seller'
              and public.is_age_verified()
              and status in ('draft', 'pending_review'));
create policy listings_update on public.listings for update to authenticated
  using (seller_id = (select auth.uid()) and status in ('draft', 'pending_review', 'active'))
  with check (seller_id = (select auth.uid()) and status in ('draft', 'pending_review', 'withdrawn'));

-- serials and disclosures follow the listing.
create policy serials_select on public.serials for select to authenticated
  using (public.can_read_listing(listing_id));
create policy serials_insert on public.serials for insert to authenticated
  with check (public.owns_editable_listing(listing_id));
create policy serials_update on public.serials for update to authenticated
  using (public.owns_editable_listing(listing_id))
  with check (public.owns_editable_listing(listing_id));
create policy serials_delete on public.serials for delete to authenticated
  using (public.owns_editable_listing(listing_id));

create policy disclosures_select on public.disclosures for select to authenticated
  using (public.can_read_listing(listing_id));
create policy disclosures_insert on public.disclosures for insert to authenticated
  with check (public.owns_editable_listing(listing_id));
create policy disclosures_update on public.disclosures for update to authenticated
  using (public.owns_editable_listing(listing_id))
  with check (public.owns_editable_listing(listing_id));
create policy disclosures_delete on public.disclosures for delete to authenticated
  using (public.owns_editable_listing(listing_id));

-- blacklist: staff only.
create policy blacklisted_serials_select on public.blacklisted_serials for select to authenticated
  using (public.is_staff());
create policy blacklisted_serials_insert on public.blacklisted_serials for insert to authenticated
  with check (public.is_staff() and added_by = (select auth.uid()));

-- deals, videos, disputes, events: read-only for clients, and only for the parties
-- (staff only when a dispute exists). There are NO insert, update or delete policies.
create policy deals_select on public.deals for select to authenticated
  using ((select auth.uid()) in (buyer_id, seller_id) or public.staff_can_access_deal(id));

create policy videos_select on public.videos for select to authenticated
  using (public.is_deal_party(deal_id) or public.staff_can_access_deal(deal_id));

create policy disputes_select on public.disputes for select to authenticated
  using (public.is_deal_party(deal_id) or public.is_staff());

create policy dispute_reviews_select on public.dispute_reviews for select to authenticated
  using (public.is_staff());

create policy deal_events_select on public.deal_events for select to authenticated
  using (public.is_deal_party(deal_id) or public.staff_can_access_deal(deal_id));

-- ---------- Privileges (defense in depth on top of RLS) ----------
revoke all on public.profiles, public.safu_settings, public.listings, public.serials,
              public.disclosures, public.blacklisted_serials, public.deals, public.videos,
              public.disputes, public.dispute_reviews, public.deal_events, public.staff_case_queue
  from anon, authenticated;

grant select on public.profiles, public.safu_settings, public.listings, public.serials,
                public.disclosures, public.blacklisted_serials, public.deals, public.videos,
                public.disputes, public.dispute_reviews, public.deal_events, public.staff_case_queue
  to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert, update on public.listings to authenticated;
grant insert, update, delete on public.serials, public.disclosures to authenticated;
grant insert on public.blacklisted_serials to authenticated;

-- Functions: signed-in users only (never anon).
revoke execute on function public.safu_role()                  from public, anon;
revoke execute on function public.is_staff()                   from public, anon;
revoke execute on function public.is_age_verified()            from public, anon;
revoke execute on function public.is_deal_party(uuid)          from public, anon;
revoke execute on function public.shares_deal_with(uuid)       from public, anon;
revoke execute on function public.staff_can_access_deal(uuid)  from public, anon;
revoke execute on function public.can_read_listing(uuid)       from public, anon;
revoke execute on function public.owns_editable_listing(uuid)  from public, anon;
revoke execute on function public.propose_review(uuid, text, integer, boolean, text) from public, anon;
revoke execute on function public.approve_review(uuid, boolean, text)                from public, anon;

grant execute on function public.safu_role()                  to authenticated;
grant execute on function public.is_staff()                   to authenticated;
grant execute on function public.is_age_verified()            to authenticated;
grant execute on function public.is_deal_party(uuid)          to authenticated;
grant execute on function public.shares_deal_with(uuid)       to authenticated;
grant execute on function public.staff_can_access_deal(uuid)  to authenticated;
grant execute on function public.can_read_listing(uuid)       to authenticated;
grant execute on function public.owns_editable_listing(uuid)  to authenticated;
grant execute on function public.propose_review(uuid, text, integer, boolean, text) to authenticated;
grant execute on function public.approve_review(uuid, boolean, text)                to authenticated;
