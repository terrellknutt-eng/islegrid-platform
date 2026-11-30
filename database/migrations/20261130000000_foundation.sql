-- Metadata only. No personal locations, restricted data, or production fixtures.
create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

create type public.data_kind as enum ('observed', 'estimated', 'synthetic');

create table public.datasets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  data_kind public.data_kind not null,
  source text not null check (length(trim(source)) > 0),
  license text not null check (length(trim(license)) > 0),
  method text,
  observed_at timestamptz,
  crs text not null default 'EPSG:4326',
  created_at timestamptz not null default now(),
  check (data_kind = 'observed' or (method is not null and length(trim(method)) > 0)),
  check (data_kind <> 'observed' or observed_at is not null)
);

comment on table public.datasets is 'One provenance class per dataset; derived estimates never become observations.';
alter table public.datasets enable row level security;
-- Deny access until product-specific authorization policies are reviewed.
revoke all on public.datasets from anon, authenticated;
grant select, insert, update, delete on public.datasets to service_role;

-- Any future feature table must reference a dataset and declare its geometry SRID.
