create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

create type public.vehicle_type as enum ('bike', 'auto', 'cab');
create type public.ride_state as enum (
  'scheduled',
  'searching',
  'offered',
  'accepted',
  'arrived',
  'in_progress',
  'completed',
  'cancelled',
  'no_drivers'
);

create table public.cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  country_code text not null default 'IN' check (country_code = 'IN'),
  currency_code text not null default 'INR' check (currency_code = 'INR'),
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);

insert into public.cities (slug, name) values
  ('delhi', 'Delhi'),
  ('noida', 'Noida'),
  ('gurugram', 'Gurugram'),
  ('faridabad', 'Faridabad');

create table public.service_areas (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities(id) on delete cascade,
  name text not null,
  boundary extensions.geography(MultiPolygon, 4326) not null,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (city_id, name)
);

create index service_areas_boundary_gix on public.service_areas using gist (boundary);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 120),
  phone text,
  role text not null default 'rider' check (role in ('rider', 'driver', 'ops')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function public.create_rider_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, phone, role)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'VeloRide user'),
    nullif(trim(new.raw_user_meta_data ->> 'phone'), ''),
    'rider'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.create_rider_profile();

create table public.driver_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  city_id uuid not null references public.cities(id),
  vehicle_type public.vehicle_type not null,
  vehicle_model text not null check (length(trim(vehicle_model)) between 1 and 120),
  registration_number text not null check (length(trim(registration_number)) between 1 and 32),
  license_document_path text not null,
  vehicle_document_path text not null,
  permit_document_path text,
  status text not null default 'pending_review'
    check (status in ('pending_review', 'approved', 'rejected')),
  review_note text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id)
);

create table public.driver_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  application_id uuid not null unique references public.driver_applications(id),
  city_id uuid not null references public.cities(id),
  vehicle_type public.vehicle_type not null,
  vehicle_model text not null,
  registration_number text not null,
  approved_at timestamptz not null,
  online boolean not null default false,
  location extensions.geography(Point, 4326),
  location_updated_at timestamptz,
  created_at timestamptz not null default now(),
  check ((location is null) = (location_updated_at is null))
);

create index driver_profiles_location_gix on public.driver_profiles using gist (location);
create index driver_profiles_dispatch_idx on public.driver_profiles (city_id, vehicle_type, online);

create table public.fare_rules (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities(id) on delete cascade,
  vehicle_type public.vehicle_type not null,
  base_fare_paise integer not null check (base_fare_paise >= 0),
  per_km_paise integer not null check (per_km_paise >= 0),
  per_minute_paise integer not null check (per_minute_paise >= 0),
  commission_basis_points integer not null check (commission_basis_points between 0 and 10000),
  currency_code text not null default 'INR' check (currency_code = 'INR'),
  version integer not null check (version > 0),
  enabled boolean not null default false,
  effective_from timestamptz not null,
  effective_until timestamptz,
  created_at timestamptz not null default now(),
  unique (city_id, vehicle_type, version),
  check (effective_until is null or effective_until > effective_from)
);

create table public.rides (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.profiles(id),
  driver_id uuid references public.driver_profiles(id),
  city_id uuid not null references public.cities(id),
  state public.ride_state not null,
  vehicle_type public.vehicle_type not null,
  pickup_label text not null,
  pickup_location extensions.geography(Point, 4326) not null,
  dropoff_label text not null,
  dropoff_location extensions.geography(Point, 4326) not null,
  fare_rule_id uuid not null references public.fare_rules(id),
  quoted_fare_paise integer not null check (quoted_fare_paise >= 0),
  final_fare_paise integer check (final_fare_paise >= 0),
  currency_code text not null default 'INR' check (currency_code = 'INR'),
  idempotency_key text not null check (length(idempotency_key) between 1 and 128),
  scheduled_for timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (rider_id, idempotency_key)
);

create index rides_rider_created_idx on public.rides (rider_id, created_at desc);
create index rides_driver_state_idx on public.rides (driver_id, state);
create index rides_city_state_created_idx on public.rides (city_id, state, created_at);

create table public.ride_offers (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  driver_id uuid not null references public.driver_profiles(id),
  status text not null default 'offered'
    check (status in ('offered', 'accepted', 'declined', 'expired', 'cancelled')),
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  unique (ride_id, driver_id),
  check (expires_at > offered_at)
);

create unique index ride_offers_one_open_per_ride
  on public.ride_offers (ride_id) where status = 'offered';
create unique index ride_offers_one_open_per_driver
  on public.ride_offers (driver_id) where status = 'offered';

create table public.driver_locations (
  driver_id uuid primary key references public.driver_profiles(id) on delete cascade,
  location extensions.geography(Point, 4326) not null,
  heading numeric(5, 2) not null default 0 check (heading >= 0 and heading < 360),
  recorded_at timestamptz not null
);

create index driver_locations_location_gix on public.driver_locations using gist (location);

create table public.ride_events (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides(id) on delete cascade,
  actor_id uuid references public.profiles(id),
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index ride_events_ride_created_idx on public.ride_events (ride_id, created_at);

create table public.event_outbox (
  id bigint generated always as identity primary key,
  aggregate_type text not null,
  aggregate_id uuid not null,
  event_type text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0)
);

create index event_outbox_unpublished_idx on public.event_outbox (created_at)
  where published_at is null;

alter table public.cities enable row level security;
alter table public.service_areas enable row level security;
alter table public.profiles enable row level security;
alter table public.driver_applications enable row level security;
alter table public.driver_profiles enable row level security;
alter table public.fare_rules enable row level security;
alter table public.rides enable row level security;
alter table public.ride_offers enable row level security;
alter table public.driver_locations enable row level security;
alter table public.ride_events enable row level security;
alter table public.event_outbox enable row level security;

create policy "enabled cities are readable"
  on public.cities for select to anon, authenticated using (enabled);

create policy "enabled service areas are readable"
  on public.service_areas for select to anon, authenticated
  using (enabled and exists (
    select 1 from public.cities c where c.id = city_id and c.enabled
  ));

create policy "users can read their own profile"
  on public.profiles for select to authenticated using (id = (select auth.uid()));

create policy "users can update their own contact profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

revoke update on public.profiles from authenticated;
grant update (display_name, phone) on public.profiles to authenticated;

create policy "users can read their own driver application"
  on public.driver_applications for select to authenticated
  using (user_id = (select auth.uid()));

create policy "users can submit their own driver application"
  on public.driver_applications for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending_review'
    and review_note is null
    and reviewed_by is null
    and reviewed_at is null
    and exists (
      select 1 from public.cities c where c.id = city_id and c.enabled
    )
  );

create policy "drivers can read their own driver profile"
  on public.driver_profiles for select to authenticated
  using (user_id = (select auth.uid()));

create policy "riders and assigned drivers can read a ride"
  on public.rides for select to authenticated
  using (
    rider_id = (select auth.uid()) or exists (
      select 1 from public.driver_profiles dp
      where dp.id = driver_id and dp.user_id = (select auth.uid())
    )
  );

create policy "ride participants can read ride offers"
  on public.ride_offers for select to authenticated
  using (
    exists (
      select 1 from public.rides r
      where r.id = ride_id and (
        r.rider_id = (select auth.uid()) or exists (
          select 1 from public.driver_profiles dp
          where dp.id = driver_id and dp.user_id = (select auth.uid())
        )
      )
    )
  );

create policy "drivers can read their own locations"
  on public.driver_locations for select to authenticated
  using (exists (
    select 1 from public.driver_profiles dp
    where dp.id = driver_id and dp.user_id = (select auth.uid())
  ));

create policy "ride participants can read ride events"
  on public.ride_events for select to authenticated
  using (exists (
    select 1 from public.rides r
    where r.id = ride_id and (
      r.rider_id = (select auth.uid()) or exists (
        select 1 from public.driver_profiles dp
        where dp.id = r.driver_id and dp.user_id = (select auth.uid())
      )
    )
  ));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'driver-verification',
  'driver-verification',
  false,
  20971520,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
set public = false,
    file_size_limit = 20971520,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];

create policy "drivers can upload verification documents to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'driver-verification'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "drivers can read their own verification documents"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'driver-verification'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
