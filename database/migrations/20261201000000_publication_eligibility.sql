-- R05 Server-side real-data publication eligibility policy (PostgreSQL / PostGIS RLS).
-- Additive and reversible: preserves authentication, service_role review workflows,
-- existing RLS grants, and stable UUID identifiers.
begin;

-- 1. Prevent synthetic datasets from ever being marked public.
alter table public.datasets
  drop constraint if exists datasets_no_public_synthetic,
  add constraint datasets_no_public_synthetic check (
    access_level <> 'public' or data_kind in ('observed', 'estimated')
  );

-- 2. Tighten public.datasets RLS so anon/authenticated only see approved,
--    non-synthetic, public, published datasets with recorded publication review.
drop policy if exists published_read on public.datasets;
create policy published_read on public.datasets
  for select to anon, authenticated
  using (
    access_level = 'public'
    and sensitivity = 'public'
    and published_at is not null
    and data_kind in ('observed', 'estimated')
    and length(trim(coalesce(publication_review, ''))) > 0
  );

-- 3. Tighten every public-readable geospatial table so unverified/disputed candidates
--    and synthetic records remain restricted to service_role review workflows.
drop policy if exists published_read on public.countries;
create policy published_read on public.countries
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = countries.dataset_id)
  );

drop policy if exists published_read on public.administrative_boundaries;
create policy published_read on public.administrative_boundaries
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = administrative_boundaries.dataset_id)
  );

drop policy if exists published_read on public.venues;
create policy published_read on public.venues
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = venues.dataset_id)
  );

drop policy if exists published_read on public.venue_facilities;
create policy published_read on public.venue_facilities
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = venue_facilities.dataset_id)
  );

drop policy if exists published_read on public.venue_layouts;
create policy published_read on public.venue_layouts
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = venue_layouts.dataset_id)
  );

drop policy if exists published_read on public.events;
create policy published_read on public.events
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = events.dataset_id)
  );

drop policy if exists published_read on public.event_attendance_observations;
create policy published_read on public.event_attendance_observations
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = event_attendance_observations.dataset_id)
  );

drop policy if exists published_read on public.carnival_routes;
create policy published_read on public.carnival_routes
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = carnival_routes.dataset_id)
  );

drop policy if exists published_read on public.carnival_checkpoints;
create policy published_read on public.carnival_checkpoints
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = carnival_checkpoints.dataset_id)
  );

drop policy if exists published_read on public.parking_locations;
create policy published_read on public.parking_locations
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = parking_locations.dataset_id)
  );

drop policy if exists published_read on public.gate_locations;
create policy published_read on public.gate_locations
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = gate_locations.dataset_id)
  );

drop policy if exists published_read on public.transport_networks;
create policy published_read on public.transport_networks
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = transport_networks.dataset_id)
  );

drop policy if exists published_read on public.environmental_hazards;
create policy published_read on public.environmental_hazards
  for select to anon, authenticated
  using (
    data_kind in ('observed', 'estimated')
    and verification_status = 'verified'
    and exists (select 1 from public.datasets d where d.id = environmental_hazards.dataset_id)
  );

commit;
