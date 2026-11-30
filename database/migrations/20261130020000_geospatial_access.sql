begin;
-- No default browser access to future tables/functions created by this migration owner.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
revoke create on schema public from public, anon, authenticated;

alter table public.datasets enable row level security;
alter table public.datasets force row level security;
revoke all on public.datasets from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.datasets to service_role;
grant select on public.datasets to anon, authenticated;
create policy published_read on public.datasets for select to anon, authenticated using (access_level = 'public' and sensitivity = 'public' and published_at is not null);

alter table public.dataset_sources enable row level security;
alter table public.dataset_sources force row level security;
revoke all on public.dataset_sources from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.dataset_sources to service_role;

alter table public.countries enable row level security;
alter table public.countries force row level security;
revoke all on public.countries from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.countries to service_role;
grant select on public.countries to anon, authenticated;
create policy published_read on public.countries for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = countries.dataset_id));

alter table public.administrative_boundaries enable row level security;
alter table public.administrative_boundaries force row level security;
revoke all on public.administrative_boundaries from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.administrative_boundaries to service_role;
grant select on public.administrative_boundaries to anon, authenticated;
create policy published_read on public.administrative_boundaries for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = administrative_boundaries.dataset_id));

alter table public.venues enable row level security;
alter table public.venues force row level security;
revoke all on public.venues from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.venues to service_role;
grant select on public.venues to anon, authenticated;
create policy published_read on public.venues for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = venues.dataset_id));

alter table public.venue_facilities enable row level security;
alter table public.venue_facilities force row level security;
revoke all on public.venue_facilities from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.venue_facilities to service_role;
grant select on public.venue_facilities to anon, authenticated;
create policy published_read on public.venue_facilities for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = venue_facilities.dataset_id));

alter table public.venue_layouts enable row level security;
alter table public.venue_layouts force row level security;
revoke all on public.venue_layouts from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.venue_layouts to service_role;
grant select on public.venue_layouts to anon, authenticated;
create policy published_read on public.venue_layouts for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = venue_layouts.dataset_id));

alter table public.events enable row level security;
alter table public.events force row level security;
revoke all on public.events from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.events to service_role;
grant select on public.events to anon, authenticated;
create policy published_read on public.events for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = events.dataset_id));

alter table public.ticket_price_observations enable row level security;
alter table public.ticket_price_observations force row level security;
revoke all on public.ticket_price_observations from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.ticket_price_observations to service_role;

alter table public.event_attendance_observations enable row level security;
alter table public.event_attendance_observations force row level security;
revoke all on public.event_attendance_observations from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.event_attendance_observations to service_role;
grant select on public.event_attendance_observations to anon, authenticated;
create policy published_read on public.event_attendance_observations for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = event_attendance_observations.dataset_id));

alter table public.foot_traffic_observations enable row level security;
alter table public.foot_traffic_observations force row level security;
revoke all on public.foot_traffic_observations from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.foot_traffic_observations to service_role;

alter table public.carnival_routes enable row level security;
alter table public.carnival_routes force row level security;
revoke all on public.carnival_routes from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.carnival_routes to service_role;
grant select on public.carnival_routes to anon, authenticated;
create policy published_read on public.carnival_routes for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = carnival_routes.dataset_id));

alter table public.carnival_checkpoints enable row level security;
alter table public.carnival_checkpoints force row level security;
revoke all on public.carnival_checkpoints from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.carnival_checkpoints to service_role;
grant select on public.carnival_checkpoints to anon, authenticated;
create policy published_read on public.carnival_checkpoints for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = carnival_checkpoints.dataset_id));

alter table public.parking_locations enable row level security;
alter table public.parking_locations force row level security;
revoke all on public.parking_locations from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.parking_locations to service_role;
grant select on public.parking_locations to anon, authenticated;
create policy published_read on public.parking_locations for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = parking_locations.dataset_id));

alter table public.gate_locations enable row level security;
alter table public.gate_locations force row level security;
revoke all on public.gate_locations from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.gate_locations to service_role;
grant select on public.gate_locations to anon, authenticated;
create policy published_read on public.gate_locations for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = gate_locations.dataset_id));

alter table public.gate_traffic_aggregates enable row level security;
alter table public.gate_traffic_aggregates force row level security;
revoke all on public.gate_traffic_aggregates from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.gate_traffic_aggregates to service_role;

alter table public.transport_networks enable row level security;
alter table public.transport_networks force row level security;
revoke all on public.transport_networks from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.transport_networks to service_role;
grant select on public.transport_networks to anon, authenticated;
create policy published_read on public.transport_networks for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = transport_networks.dataset_id));

alter table public.environmental_hazards enable row level security;
alter table public.environmental_hazards force row level security;
revoke all on public.environmental_hazards from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.environmental_hazards to service_role;
grant select on public.environmental_hazards to anon, authenticated;
create policy published_read on public.environmental_hazards for select to anon, authenticated using (exists (select 1 from public.datasets d where d.id = environmental_hazards.dataset_id));

alter table public.data_quality_reports enable row level security;
alter table public.data_quality_reports force row level security;
revoke all on public.data_quality_reports from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.data_quality_reports to service_role;

alter table public.api_clients enable row level security;
alter table public.api_clients force row level security;
revoke all on public.api_clients from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.api_clients to service_role;

-- service_role is Supabase's trusted BYPASSRLS role. Do not use it in browsers
-- or treat this as partner authorization. Anonymous and authenticated users
-- have no write policies, no source/client access, and no restricted-data access.
commit;
