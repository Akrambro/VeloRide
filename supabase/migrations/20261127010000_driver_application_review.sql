create function public.ops_list_driver_applications()
returns table (
  application_id uuid,
  applicant_id uuid,
  applicant_name text,
  applicant_phone text,
  city_name text,
  vehicle_type public.vehicle_type,
  vehicle_model text,
  registration_number text,
  license_document_path text,
  vehicle_document_path text,
  permit_document_path text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    application.id,
    application.user_id,
    profile.display_name,
    profile.phone,
    city.name,
    application.vehicle_type,
    application.vehicle_model,
    application.registration_number,
    application.license_document_path,
    application.vehicle_document_path,
    application.permit_document_path,
    application.created_at
  from public.driver_applications as application
  join public.profiles as profile on profile.id = application.user_id
  join public.cities as city on city.id = application.city_id
  where application.status = 'pending_review'
    and application.user_id <> (select auth.uid())
    and exists (
      select 1
      from public.profiles as reviewer
      where reviewer.id = (select auth.uid())
        and reviewer.role = 'ops'
    )
  order by application.created_at asc
$$;

revoke all on function public.ops_list_driver_applications() from public, anon;
grant execute on function public.ops_list_driver_applications() to authenticated;

create function public.review_driver_application(
  p_application_id uuid,
  p_decision text,
  p_review_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  application public.driver_applications%rowtype;
  clean_note text := nullif(trim(coalesce(p_review_note, '')), '');
begin
  if not exists (
    select 1
    from public.profiles as reviewer
    where reviewer.id = (select auth.uid())
      and reviewer.role = 'ops'
  ) then
    raise exception 'Operations role required.' using errcode = '42501';
  end if;

  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.' using errcode = '22023';
  end if;

  if p_decision = 'rejected' and clean_note is null then
    raise exception 'A review note is required when rejecting an application.' using errcode = '22023';
  end if;

  if clean_note is not null and length(clean_note) > 1000 then
    raise exception 'Review notes must not exceed 1000 characters.' using errcode = '22023';
  end if;

  select *
  into application
  from public.driver_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'Driver application not found.' using errcode = 'P0002';
  end if;

  if application.status <> 'pending_review' then
    raise exception 'Driver application has already been reviewed.' using errcode = '40001';
  end if;

  if application.user_id = (select auth.uid()) then
    raise exception 'Reviewers cannot review their own application.' using errcode = '42501';
  end if;

  update public.driver_applications
  set
    status = p_decision,
    review_note = clean_note,
    reviewed_by = (select auth.uid()),
    reviewed_at = now()
  where id = p_application_id
  returning * into application;

  if p_decision = 'approved' then
    update public.profiles
    set role = 'driver', updated_at = now()
    where id = application.user_id and role = 'rider';

    if not found then
      raise exception 'Applicant profile is not eligible for driver activation.' using errcode = '23514';
    end if;

    insert into public.driver_profiles (
      user_id,
      application_id,
      city_id,
      vehicle_type,
      vehicle_model,
      registration_number,
      approved_at
    )
    values (
      application.user_id,
      application.id,
      application.city_id,
      application.vehicle_type,
      application.vehicle_model,
      application.registration_number,
      now()
    );
  end if;

  return jsonb_build_object(
    'application_id', application.id,
    'status', application.status,
    'review_note', application.review_note,
    'reviewed_at', application.reviewed_at
  );
end;
$$;

revoke all on function public.review_driver_application(uuid, text, text) from public, anon;
grant execute on function public.review_driver_application(uuid, text, text) to authenticated;
