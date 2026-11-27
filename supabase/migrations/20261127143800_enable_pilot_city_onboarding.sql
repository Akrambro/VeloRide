update public.cities
set enabled = true
where slug in ('delhi', 'noida', 'gurugram', 'faridabad');

do $$
begin
  if (
    select count(*)
    from public.cities
    where slug in ('delhi', 'noida', 'gurugram', 'faridabad')
      and enabled
  ) <> 4 then
    raise exception 'Expected all four Delhi NCR pilot cities to be enabled for onboarding tests.';
  end if;
end;
$$;
