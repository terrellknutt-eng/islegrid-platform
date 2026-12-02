-- Revision 03 (2026-12-02): Automated evidence-based verification support (PostgreSQL / PostGIS).
-- Additive and reversible: preserves existing auth, RLS, service_role review workflows,
-- and stable UUID identifiers.
begin;

-- 1. Extend verification_state enum for automated source-backed verification and conflict routing.
alter type public.verification_state add value if not exists 'auto_verified';
alter type public.verification_state add value if not exists 'needs_human_review';

-- 2. Add optional automated verification metadata columns to public.venues (unknown stays NULL).
alter table public.venues
  add column if not exists verification_confidence numeric(5,4)
    check (verification_confidence is null or verification_confidence between 0 and 1),
  add column if not exists verification_label text;

comment on column public.venues.verification_confidence is
  'Automated evidence score (0..1); >= 0.7 required for auto_verified. NULL when not scored.';
comment on column public.venues.verification_label is
  'Human-readable verification label (e.g. "automatically verified (source-backed)"). Never call auto_verified "human-approved".';

-- 3. Allow anon/authenticated reads of both human-verified and auto_verified real venues
--    belonging to published non-synthetic public datasets. Conflicts (needs_human_review),
--    unverified candidates, and disputed records remain restricted to service_role.
drop policy if exists published_read on public.venues;
create policy published_read on public.venues
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status in ('verified', 'auto_verified')
    and exists (select 1 from public.datasets d where d.id = venues.dataset_id)
  );

commit;
