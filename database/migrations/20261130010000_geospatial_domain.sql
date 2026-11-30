-- Additive domain schema. The applied foundation migration remains unchanged.
begin;
set local search_path = public, extensions;

create type public.dataset_access as enum ('internal', 'restricted_partner', 'public');
create type public.data_sensitivity as enum ('public', 'partner_confidential', 'personal_movement', 'raw_ticketing');
create type public.verification_state as enum ('unverified', 'verified', 'disputed');

alter table public.datasets
  add column access_level public.dataset_access not null default 'internal',
  add column sensitivity public.data_sensitivity not null default 'partner_confidential',
  add column published_at timestamptz,
  add column publication_review text,
  add constraint datasets_publication_check check (
    access_level <> 'public' or
    (sensitivity = 'public' and published_at is not null and length(trim(publication_review)) > 0)
  ),
  add constraint datasets_publication_review_required check (access_level <> 'public' or publication_review is not null),
  add constraint datasets_id_kind_key unique (id, data_kind);
create index datasets_publication_idx on public.datasets (access_level, sensitivity);

create table public.dataset_sources (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  data_kind public.data_kind not null,
  name text not null check (length(trim(name)) > 0),
  source_uri text,
  upstream_dataset_id uuid references public.datasets(id) on delete restrict,
  check (upstream_dataset_id is null or upstream_dataset_id <> dataset_id),
  license text not null check (length(trim(license)) > 0),
  retrieved_at timestamptz not null,
  method text not null check (length(trim(method)) > 0),
  created_at timestamptz not null default now(),
  unique (id, dataset_id, data_kind),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict
);
create index dataset_sources_upstream_idx on public.dataset_sources(upstream_dataset_id);
create index dataset_sources_dataset_idx on public.dataset_sources(dataset_id, data_kind);
comment on column public.dataset_sources.source_uri is 'Server-only provenance URI. Never include tokens, signed URLs or credentials.';

create table public.countries (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  code text not null check (code ~ '^[A-Z]{2}$'),
  name text not null check (length(trim(name)) > 0),
  geom extensions.geometry(MultiPolygon,4326) not null,
  unique(dataset_id, code),
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index countries_provenance_idx on public.countries(source_id, dataset_id, data_kind);
create index countries_dataset_time_idx on public.countries(dataset_id, observed_at);
create index countries_geom_idx on public.countries using gist (geom);
create index countries_geography_idx on public.countries using gist ((geom::extensions.geography));

create table public.administrative_boundaries (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  country_id uuid not null,
  parent_id uuid,
  name text not null,
  admin_level smallint not null check (admin_level between 0 and 12),
  boundary_code text not null,
  geom extensions.geometry(MultiPolygon,4326) not null,
  foreign key (country_id, dataset_id) references public.countries(id, dataset_id) on delete restrict,
  foreign key (parent_id, dataset_id) references public.administrative_boundaries(id, dataset_id) on delete restrict,
  unique(dataset_id, country_id, boundary_code),
  check (parent_id is null or parent_id <> id),
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index administrative_boundaries_provenance_idx on public.administrative_boundaries(source_id, dataset_id, data_kind);
create index administrative_boundaries_dataset_time_idx on public.administrative_boundaries(dataset_id, observed_at);
create index administrative_boundaries_country_id_idx on public.administrative_boundaries(country_id, dataset_id);
create index administrative_boundaries_parent_id_idx on public.administrative_boundaries(parent_id, dataset_id);
create index administrative_boundaries_geom_idx on public.administrative_boundaries using gist (geom);
create index administrative_boundaries_geography_idx on public.administrative_boundaries using gist ((geom::extensions.geography));

create table public.venues (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  country_id uuid not null,
  administrative_boundary_id uuid,
  name text not null check (length(trim(name)) > 0),
  venue_type text not null,
  capacity bigint check (capacity >= 0),
  geom extensions.geometry(Point,4326) not null,
  foreign key (country_id, dataset_id) references public.countries(id, dataset_id) on delete restrict,
  foreign key (administrative_boundary_id, dataset_id) references public.administrative_boundaries(id, dataset_id) on delete restrict,
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index venues_provenance_idx on public.venues(source_id, dataset_id, data_kind);
create index venues_dataset_time_idx on public.venues(dataset_id, observed_at);
create index venues_country_id_idx on public.venues(country_id, dataset_id);
create index venues_administrative_boundary_id_idx on public.venues(administrative_boundary_id, dataset_id);
create index venues_geom_idx on public.venues using gist (geom);
create index venues_geography_idx on public.venues using gist ((geom::extensions.geography));

create table public.venue_facilities (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  venue_id uuid not null,
  facility_type text not null,
  quantity integer not null check (quantity >= 0),
  accessible boolean,
  foreign key (venue_id, dataset_id) references public.venues(id, dataset_id) on delete restrict,
  unique(dataset_id, venue_id, facility_type)
);
create index venue_facilities_provenance_idx on public.venue_facilities(source_id, dataset_id, data_kind);
create index venue_facilities_dataset_time_idx on public.venue_facilities(dataset_id, observed_at);
create index venue_facilities_venue_id_idx on public.venue_facilities(venue_id, dataset_id);

create table public.venue_layouts (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  venue_id uuid not null,
  name text not null,
  layout_version integer not null check (layout_version > 0),
  valid_from timestamptz not null,
  valid_until timestamptz,
  geom extensions.geometry(MultiPolygon,4326) not null,
  foreign key (venue_id, dataset_id) references public.venues(id, dataset_id) on delete restrict,
  unique(dataset_id, venue_id, layout_version),
  check (valid_until is null or valid_until > valid_from),
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index venue_layouts_provenance_idx on public.venue_layouts(source_id, dataset_id, data_kind);
create index venue_layouts_dataset_time_idx on public.venue_layouts(dataset_id, observed_at);
create index venue_layouts_venue_id_idx on public.venue_layouts(venue_id, dataset_id);
create index venue_layouts_geom_idx on public.venue_layouts using gist (geom);
create index venue_layouts_geography_idx on public.venue_layouts using gist ((geom::extensions.geography));

create table public.events (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  country_id uuid not null,
  venue_id uuid,
  name text not null check (length(trim(name)) > 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  time_zone text not null,
  foreign key (country_id, dataset_id) references public.countries(id, dataset_id) on delete restrict,
  foreign key (venue_id, dataset_id) references public.venues(id, dataset_id) on delete restrict,
  check (ends_at > starts_at)
);
create index events_provenance_idx on public.events(source_id, dataset_id, data_kind);
create index events_dataset_time_idx on public.events(dataset_id, observed_at);
create index events_country_id_idx on public.events(country_id, dataset_id);
create index events_venue_id_idx on public.events(venue_id, dataset_id);
create index events_time_idx on public.events(starts_at, ends_at);

create table public.ticket_price_observations (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  event_id uuid not null,
  ticket_category text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  price numeric(14,2) not null check (price >= 0),
  fees_included boolean not null,
  foreign key (event_id, dataset_id) references public.events(id, dataset_id) on delete restrict
);
create index ticket_price_observations_provenance_idx on public.ticket_price_observations(source_id, dataset_id, data_kind);
create index ticket_price_observations_dataset_time_idx on public.ticket_price_observations(dataset_id, observed_at);
create index ticket_price_observations_event_id_idx on public.ticket_price_observations(event_id, dataset_id);
create index ticket_price_observations_observed_idx on public.ticket_price_observations(observed_at);

create table public.event_attendance_observations (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  event_id uuid not null,
  window_start timestamptz not null,
  window_end timestamptz not null,
  attendance_count bigint not null check (attendance_count >= 0),
  counting_basis text not null,
  foreign key (event_id, dataset_id) references public.events(id, dataset_id) on delete restrict,
  check (window_end > window_start)
);
create index event_attendance_observations_provenance_idx on public.event_attendance_observations(source_id, dataset_id, data_kind);
create index event_attendance_observations_dataset_time_idx on public.event_attendance_observations(dataset_id, observed_at);
create index event_attendance_observations_event_id_idx on public.event_attendance_observations(event_id, dataset_id);
create index event_attendance_observations_observed_idx on public.event_attendance_observations(observed_at);

create table public.foot_traffic_observations (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  venue_id uuid,
  window_start timestamptz not null,
  window_end timestamptz not null,
  passage_count bigint not null check (passage_count >= 0),
  counting_basis text not null,
  geom extensions.geometry(MultiPolygon,4326) not null,
  foreign key (venue_id, dataset_id) references public.venues(id, dataset_id) on delete restrict,
  check (window_end > window_start),
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index foot_traffic_observations_provenance_idx on public.foot_traffic_observations(source_id, dataset_id, data_kind);
create index foot_traffic_observations_dataset_time_idx on public.foot_traffic_observations(dataset_id, observed_at);
create index foot_traffic_observations_venue_id_idx on public.foot_traffic_observations(venue_id, dataset_id);
create index foot_traffic_observations_geom_idx on public.foot_traffic_observations using gist (geom);
create index foot_traffic_observations_geography_idx on public.foot_traffic_observations using gist ((geom::extensions.geography));
create index foot_traffic_observations_observed_idx on public.foot_traffic_observations(observed_at);

create table public.carnival_routes (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  event_id uuid not null,
  name text not null,
  route_version integer not null check (route_version > 0),
  geom extensions.geometry(MultiLineString,4326) not null,
  foreign key (event_id, dataset_id) references public.events(id, dataset_id) on delete restrict,
  unique(dataset_id, event_id, route_version),
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index carnival_routes_provenance_idx on public.carnival_routes(source_id, dataset_id, data_kind);
create index carnival_routes_dataset_time_idx on public.carnival_routes(dataset_id, observed_at);
create index carnival_routes_event_id_idx on public.carnival_routes(event_id, dataset_id);
create index carnival_routes_geom_idx on public.carnival_routes using gist (geom);
create index carnival_routes_geography_idx on public.carnival_routes using gist ((geom::extensions.geography));

create table public.carnival_checkpoints (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  route_id uuid not null,
  name text not null,
  sequence_number integer not null check (sequence_number >= 0),
  geom extensions.geometry(Point,4326) not null,
  foreign key (route_id, dataset_id) references public.carnival_routes(id, dataset_id) on delete restrict,
  unique(dataset_id, route_id, sequence_number),
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index carnival_checkpoints_provenance_idx on public.carnival_checkpoints(source_id, dataset_id, data_kind);
create index carnival_checkpoints_dataset_time_idx on public.carnival_checkpoints(dataset_id, observed_at);
create index carnival_checkpoints_route_id_idx on public.carnival_checkpoints(route_id, dataset_id);
create index carnival_checkpoints_geom_idx on public.carnival_checkpoints using gist (geom);
create index carnival_checkpoints_geography_idx on public.carnival_checkpoints using gist ((geom::extensions.geography));

create table public.parking_locations (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  venue_id uuid,
  name text not null,
  space_capacity integer check (space_capacity >= 0),
  accessible_spaces integer check (accessible_spaces >= 0),
  geom extensions.geometry(MultiPolygon,4326) not null,
  foreign key (venue_id, dataset_id) references public.venues(id, dataset_id) on delete restrict,
  check (accessible_spaces is null or (space_capacity is not null and accessible_spaces <= space_capacity)),
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index parking_locations_provenance_idx on public.parking_locations(source_id, dataset_id, data_kind);
create index parking_locations_dataset_time_idx on public.parking_locations(dataset_id, observed_at);
create index parking_locations_venue_id_idx on public.parking_locations(venue_id, dataset_id);
create index parking_locations_geom_idx on public.parking_locations using gist (geom);
create index parking_locations_geography_idx on public.parking_locations using gist ((geom::extensions.geography));

create table public.gate_locations (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  venue_id uuid not null,
  layout_id uuid,
  name text not null,
  gate_type text not null,
  geom extensions.geometry(Point,4326) not null,
  foreign key (venue_id, dataset_id) references public.venues(id, dataset_id) on delete restrict,
  foreign key (layout_id, dataset_id) references public.venue_layouts(id, dataset_id) on delete restrict,
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index gate_locations_provenance_idx on public.gate_locations(source_id, dataset_id, data_kind);
create index gate_locations_dataset_time_idx on public.gate_locations(dataset_id, observed_at);
create index gate_locations_venue_id_idx on public.gate_locations(venue_id, dataset_id);
create index gate_locations_layout_id_idx on public.gate_locations(layout_id, dataset_id);
create index gate_locations_geom_idx on public.gate_locations using gist (geom);
create index gate_locations_geography_idx on public.gate_locations using gist ((geom::extensions.geography));

create table public.gate_traffic_aggregates (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  gate_id uuid not null,
  event_id uuid not null,
  window_start timestamptz not null,
  window_end timestamptz not null,
  entries bigint not null check (entries >= 0),
  exits bigint not null check (exits >= 0),
  counting_basis text not null,
  foreign key (gate_id, dataset_id) references public.gate_locations(id, dataset_id) on delete restrict,
  foreign key (event_id, dataset_id) references public.events(id, dataset_id) on delete restrict,
  check (window_end > window_start)
);
create index gate_traffic_aggregates_provenance_idx on public.gate_traffic_aggregates(source_id, dataset_id, data_kind);
create index gate_traffic_aggregates_dataset_time_idx on public.gate_traffic_aggregates(dataset_id, observed_at);
create index gate_traffic_aggregates_gate_id_idx on public.gate_traffic_aggregates(gate_id, dataset_id);
create index gate_traffic_aggregates_event_id_idx on public.gate_traffic_aggregates(event_id, dataset_id);
create index gate_traffic_aggregates_observed_idx on public.gate_traffic_aggregates(observed_at);

create table public.transport_networks (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  country_id uuid not null,
  name text not null,
  transport_mode text not null,
  network_version text not null,
  geom extensions.geometry(MultiLineString,4326) not null,
  foreign key (country_id, dataset_id) references public.countries(id, dataset_id) on delete restrict,
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index transport_networks_provenance_idx on public.transport_networks(source_id, dataset_id, data_kind);
create index transport_networks_dataset_time_idx on public.transport_networks(dataset_id, observed_at);
create index transport_networks_country_id_idx on public.transport_networks(country_id, dataset_id);
create index transport_networks_geom_idx on public.transport_networks using gist (geom);
create index transport_networks_geography_idx on public.transport_networks using gist ((geom::extensions.geography));

create table public.environmental_hazards (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  country_id uuid not null,
  hazard_type text not null,
  severity text not null,
  valid_from timestamptz not null,
  valid_until timestamptz,
  geom extensions.geometry(MultiPolygon,4326) not null,
  foreign key (country_id, dataset_id) references public.countries(id, dataset_id) on delete restrict,
  check (valid_until is null or valid_until > valid_from),
  check (not extensions.st_isempty(geom) and extensions.st_isvalid(geom)),
  check (extensions.st_coveredby(geom, extensions.st_makeenvelope(-180,-90,180,90,4326)))
);
create index environmental_hazards_provenance_idx on public.environmental_hazards(source_id, dataset_id, data_kind);
create index environmental_hazards_dataset_time_idx on public.environmental_hazards(dataset_id, observed_at);
create index environmental_hazards_country_id_idx on public.environmental_hazards(country_id, dataset_id);
create index environmental_hazards_geom_idx on public.environmental_hazards using gist (geom);
create index environmental_hazards_geography_idx on public.environmental_hazards using gist ((geom::extensions.geography));

create table public.data_quality_reports (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null,
  source_id uuid not null,
  data_kind public.data_kind not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  verification_status public.verification_state not null default 'unverified',
  verified_at timestamptz,
  verification_method text,
  method text not null check (length(trim(method)) > 0),
  unique (id, dataset_id),
  foreign key (dataset_id, data_kind) references public.datasets(id, data_kind) on delete restrict,
  foreign key (source_id, dataset_id, data_kind) references public.dataset_sources(id, dataset_id, data_kind) on delete restrict,
  check (verification_status <> 'verified' or
    (verified_at is not null and verification_method is not null and length(trim(verification_method)) > 0)),
  checked_at timestamptz not null,
  check_name text not null,
  passed boolean not null,
  issue_count bigint not null check (issue_count >= 0),
  summary text not null
);
create index data_quality_reports_provenance_idx on public.data_quality_reports(source_id, dataset_id, data_kind);
create index data_quality_reports_dataset_time_idx on public.data_quality_reports(dataset_id, observed_at);

-- Keep optional parent references consistent with their country/venue context.
alter table public.administrative_boundaries add unique (id, country_id, dataset_id);
alter table public.administrative_boundaries add foreign key (parent_id, country_id, dataset_id)
  references public.administrative_boundaries(id, country_id, dataset_id) on delete restrict;
alter table public.venues add foreign key (administrative_boundary_id, country_id, dataset_id)
  references public.administrative_boundaries(id, country_id, dataset_id) on delete restrict;
alter table public.venues add unique (id, country_id, dataset_id);
alter table public.events add foreign key (venue_id, country_id, dataset_id)
  references public.venues(id, country_id, dataset_id) on delete restrict;
alter table public.venue_layouts add unique (id, venue_id, dataset_id);
alter table public.gate_locations add foreign key (layout_id, venue_id, dataset_id)
  references public.venue_layouts(id, venue_id, dataset_id) on delete restrict;

create table public.api_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  partner_reference uuid,
  token_digest bytea unique check (octet_length(token_digest) = 32),
  scopes text[] not null default '{}',
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  check (expires_at is null or expires_at > created_at),
  check (not enabled or (token_digest is not null and expires_at is not null and revoked_at is null))
);
comment on table public.api_clients is 'Server-only registry; SHA-256 digests of high-entropy tokens, never plaintext keys. No auth flow is implemented by this schema.';
comment on table public.ticket_price_observations is 'Price observations only; no purchaser, payment, barcode or transaction payload. Server-only.';
comment on table public.foot_traffic_observations is 'Area/time aggregates only. No device IDs, individual traces or personal movement payloads. Server-only.';
comment on table public.gate_traffic_aggregates is 'Time-bucket counts only; never individual ticket scans. Server-only.';

alter table public.dataset_sources enable row level security;
revoke all on public.dataset_sources from public, anon, authenticated;
alter table public.countries enable row level security;
revoke all on public.countries from public, anon, authenticated;
alter table public.administrative_boundaries enable row level security;
revoke all on public.administrative_boundaries from public, anon, authenticated;
alter table public.venues enable row level security;
revoke all on public.venues from public, anon, authenticated;
alter table public.venue_facilities enable row level security;
revoke all on public.venue_facilities from public, anon, authenticated;
alter table public.venue_layouts enable row level security;
revoke all on public.venue_layouts from public, anon, authenticated;
alter table public.events enable row level security;
revoke all on public.events from public, anon, authenticated;
alter table public.ticket_price_observations enable row level security;
revoke all on public.ticket_price_observations from public, anon, authenticated;
alter table public.event_attendance_observations enable row level security;
revoke all on public.event_attendance_observations from public, anon, authenticated;
alter table public.foot_traffic_observations enable row level security;
revoke all on public.foot_traffic_observations from public, anon, authenticated;
alter table public.carnival_routes enable row level security;
revoke all on public.carnival_routes from public, anon, authenticated;
alter table public.carnival_checkpoints enable row level security;
revoke all on public.carnival_checkpoints from public, anon, authenticated;
alter table public.parking_locations enable row level security;
revoke all on public.parking_locations from public, anon, authenticated;
alter table public.gate_locations enable row level security;
revoke all on public.gate_locations from public, anon, authenticated;
alter table public.gate_traffic_aggregates enable row level security;
revoke all on public.gate_traffic_aggregates from public, anon, authenticated;
alter table public.transport_networks enable row level security;
revoke all on public.transport_networks from public, anon, authenticated;
alter table public.environmental_hazards enable row level security;
revoke all on public.environmental_hazards from public, anon, authenticated;
alter table public.data_quality_reports enable row level security;
revoke all on public.data_quality_reports from public, anon, authenticated;
alter table public.api_clients enable row level security;
revoke all on public.api_clients from public, anon, authenticated;
commit;
