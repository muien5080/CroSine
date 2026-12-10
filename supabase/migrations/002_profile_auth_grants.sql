-- Allow authenticated users to use the profiles table through PostgREST.
-- Row-level security policies still restrict each user to their own profile.

grant usage on schema public to authenticated;
grant select, insert, update on table public.profiles to authenticated;
