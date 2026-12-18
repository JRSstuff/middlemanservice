-- =====================================================================
-- SAFU: let the server-side role (service_role) use the SAFU tables.
-- Owner: Makkin | Tracker task #40 | Apply AFTER 0100, 0200, 0300.
--
-- Why: Edge Functions (validate-upload, issue-challenge, retention-job) use the service_role key
-- to read deals and write videos. On a new Supabase project, tables made with SQL do not
-- automatically give service_role access, so the function failed with
-- "permission denied for table deals". Browsers (anon, authenticated) are NOT given anything here:
-- the revokes in 0100 and 0200 still apply.
-- Safe to run more than once.
-- =====================================================================
grant usage on schema public to service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
