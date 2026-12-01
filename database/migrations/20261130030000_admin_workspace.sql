begin;
create schema if not exists islegrid_private;
revoke all on schema islegrid_private from public, anon, authenticated;
-- Private editorial staging is separate from reviewed public datasets.
-- No user trajectories, ticket scans or factual seed records belong here.
create table islegrid_private.admin_venues (
  id text primary key,
  record jsonb not null,
  geom extensions.geometry(Point,4326) not null,
  updated_at timestamptz not null default now(),
  check (record->>'id' = id),
  check (record->>'data_kind' in ('observed','estimated','synthetic')),
  check (coalesce(length(trim(record->>'source_url')),0) > 0),
  check (coalesce(length(trim(record->>'last_updated')),0) > 0),
  check (record->>'verification_status' in ('pending','approved','rejected','duplicate')),
  check (extensions.st_x(geom) between -180 and 180 and extensions.st_y(geom) between -90 and 90),
  check (extensions.st_x(geom) = (record->'coordinates'->>0)::double precision
     and extensions.st_y(geom) = (record->'coordinates'->>1)::double precision)
);
create index admin_venues_geom_idx on islegrid_private.admin_venues using gist(geom);
create index admin_venues_geography_idx on islegrid_private.admin_venues using gist((geom::extensions.geography));
create index admin_venues_country_idx on islegrid_private.admin_venues((record->>'country_id'));
create table islegrid_private.admin_datasets (
  id text primary key,
  record jsonb not null,
  check(record->>'id' = id),
  check(record->>'data_kind' in ('observed','estimated','synthetic'))
);
create table islegrid_private.admin_releases (
  country_id text not null,
  version text not null,
  record jsonb not null,
  snapshot jsonb not null,
  primary key(country_id, version),
  check(record->>'country_id' = country_id and record->>'version' = version),
  check(jsonb_typeof(snapshot) = 'array')
);
create table islegrid_private.admin_audit (
  id bigint generated always as identity primary key,
  entity_type text not null,
  entity_id text not null,
  changed_at timestamptz not null default now(),
  previous_record jsonb,
  next_record jsonb not null
);
-- A provisioned server login may inherit this role. No browser membership.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='islegrid_admin_backend') then
   create role islegrid_admin_backend nologin;
 end if;
end $$;
grant usage on schema islegrid_private to islegrid_admin_backend;
grant select, insert, update on islegrid_private.admin_venues, islegrid_private.admin_datasets to islegrid_admin_backend;
grant select, insert on islegrid_private.admin_releases, islegrid_private.admin_audit to islegrid_admin_backend;
grant usage on all sequences in schema islegrid_private to islegrid_admin_backend;
do $$ declare t text; begin
 foreach t in array array['admin_venues','admin_datasets','admin_releases','admin_audit'] loop
  execute format('alter table islegrid_private.%I enable row level security',t);
  execute format('alter table islegrid_private.%I force row level security',t);
  execute format('revoke all on islegrid_private.%I from public, anon, authenticated',t);
  execute format('create policy backend_only on islegrid_private.%I to islegrid_admin_backend using (true) with check (true)',t);
 end loop;
end $$;
commit;
