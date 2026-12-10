-- CroSine initial schema, RLS policies, auth profile trigger, and storage.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  company_name text,
  industry text,
  invoice_volume_range text,
  consent_given boolean not null default false,
  consent_at timestamptz,
  tolerance_dollars numeric(12, 2) not null default 5,
  role text not null default 'customer'
    check (role in ('customer', 'admin')),
  created_at timestamptz not null default now()
);

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'uploading'
    check (status in ('uploading', 'reading', 'checking', 'complete', 'failed')),
  custom_instructions text,
  totals jsonb not null default '{"billed":0,"expected":0,"overbilled":0}'::jsonb
    check (jsonb_typeof(totals) = 'object'),
  flagged_count integer not null default 0 check (flagged_count >= 0),
  needs_review_count integer not null default 0 check (needs_review_count >= 0),
  report_pdf_path text,
  error_message text,
  created_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  doc_type text not null
    check (doc_type in ('contract', 'invoice')),
  file_name text not null,
  storage_path text not null,
  status text not null default 'uploaded'
    check (status in ('uploaded', 'reading', 'read', 'failed')),
  parsed_text text,
  vendor_name text,
  invoice_number text,
  invoice_date date,
  subtotal numeric(14, 2),
  total_billed numeric(14, 2),
  currency text,
  math_check_passed boolean,
  error_message text,
  created_at timestamptz not null default now()
);

create table public.line_items (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  line_number integer not null check (line_number > 0),
  charge_type text,
  description text,
  reference_number text,
  quantity numeric(14, 4),
  unit text,
  unit_price numeric(14, 4),
  line_total numeric(14, 2),
  confidence numeric(5, 4) check (confidence between 0 and 1),
  page_number integer check (page_number > 0),
  created_at timestamptz not null default now()
);

create table public.contract_terms (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  item_key text not null,
  description text,
  unit text,
  unit_price numeric(14, 4),
  effective_from date,
  effective_to date,
  fuel_rule_json jsonb,
  free_detention_hours numeric(10, 2),
  created_at timestamptz not null default now()
);

create table public.audit_results (
  id uuid primary key default gen_random_uuid(),
  line_item_id uuid not null references public.line_items(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null
    check (status in ('match', 'within_tolerance', 'flagged', 'needs_review')),
  reason_code text,
  expected_amount numeric(14, 2),
  billed_amount numeric(14, 2),
  difference numeric(14, 2),
  explanation text,
  reviewer_decision text not null default 'none'
    check (reviewer_decision in ('none', 'confirmed', 'approved', 'resolved')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  company text,
  source text,
  created_at timestamptz not null default now()
);

create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  target_type text,
  target_id uuid,
  details_json jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details_json) = 'object'),
  created_at timestamptz not null default now()
);

create index profiles_role_idx on public.profiles(role);
create index batches_user_id_idx on public.batches(user_id);
create index batches_status_idx on public.batches(status);
create index batches_created_at_idx on public.batches(created_at desc);
create index documents_batch_id_idx on public.documents(batch_id);
create index documents_user_id_idx on public.documents(user_id);
create index documents_status_idx on public.documents(status);
create index line_items_document_id_idx on public.line_items(document_id);
create index line_items_batch_id_idx on public.line_items(batch_id);
create index line_items_user_id_idx on public.line_items(user_id);
create index contract_terms_document_id_idx on public.contract_terms(document_id);
create index contract_terms_batch_id_idx on public.contract_terms(batch_id);
create index contract_terms_user_id_idx on public.contract_terms(user_id);
create index audit_results_line_item_id_idx on public.audit_results(line_item_id);
create index audit_results_batch_id_idx on public.audit_results(batch_id);
create index audit_results_user_id_idx on public.audit_results(user_id);
create index audit_results_status_idx on public.audit_results(status);
create index leads_email_idx on public.leads(email);
create index activity_log_actor_id_idx on public.activity_log(actor_id);
create index activity_log_target_idx on public.activity_log(target_type, target_id);
create index activity_log_created_at_idx on public.activity_log(created_at desc);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.batches enable row level security;
alter table public.documents enable row level security;
alter table public.line_items enable row level security;
alter table public.contract_terms enable row level security;
alter table public.audit_results enable row level security;
alter table public.leads enable row level security;
alter table public.activity_log enable row level security;

create policy "customers can select their profile"
on public.profiles
for select
to authenticated
using (id = auth.uid());

create policy "customers can insert their profile"
on public.profiles
for insert
to authenticated
with check (id = auth.uid());

create policy "customers can update their profile"
on public.profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

create policy "admins can read all profiles"
on public.profiles
for select
to authenticated
using (public.is_admin());

create policy "customers can select their batches"
on public.batches for select to authenticated
using (user_id = auth.uid());

create policy "customers can insert their batches"
on public.batches for insert to authenticated
with check (user_id = auth.uid());

create policy "customers can update their batches"
on public.batches for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "admins can read all batches"
on public.batches for select to authenticated
using (public.is_admin());

create policy "customers can select their documents"
on public.documents for select to authenticated
using (user_id = auth.uid());

create policy "customers can insert their documents"
on public.documents for insert to authenticated
with check (user_id = auth.uid());

create policy "customers can update their documents"
on public.documents for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "admins can read all documents"
on public.documents for select to authenticated
using (public.is_admin());

create policy "customers can select their line items"
on public.line_items for select to authenticated
using (user_id = auth.uid());

create policy "customers can insert their line items"
on public.line_items for insert to authenticated
with check (user_id = auth.uid());

create policy "customers can update their line items"
on public.line_items for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "admins can read all line items"
on public.line_items for select to authenticated
using (public.is_admin());

create policy "customers can select their contract terms"
on public.contract_terms for select to authenticated
using (user_id = auth.uid());

create policy "customers can insert their contract terms"
on public.contract_terms for insert to authenticated
with check (user_id = auth.uid());

create policy "customers can update their contract terms"
on public.contract_terms for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "admins can read all contract terms"
on public.contract_terms for select to authenticated
using (public.is_admin());

create policy "customers can select their audit results"
on public.audit_results for select to authenticated
using (user_id = auth.uid());

create policy "customers can insert their audit results"
on public.audit_results for insert to authenticated
with check (user_id = auth.uid());

create policy "customers can update their audit results"
on public.audit_results for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "admins can read all audit results"
on public.audit_results for select to authenticated
using (public.is_admin());

create policy "admins can read all leads"
on public.leads for select to authenticated
using (public.is_admin());

create policy "customers can select their activity"
on public.activity_log for select to authenticated
using (actor_id = auth.uid());

create policy "customers can insert their activity"
on public.activity_log for insert to authenticated
with check (actor_id = auth.uid());

create policy "customers can update their activity"
on public.activity_log for update to authenticated
using (actor_id = auth.uid())
with check (actor_id = auth.uid());

create policy "admins can read all activity"
on public.activity_log for select to authenticated
using (public.is_admin());

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do update
    set email = excluded.email;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public;
grant execute on function public.handle_new_user() to authenticated;

create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and new.role is distinct from old.role then
    raise exception 'Only service-role SQL can change profile roles';
  end if;

  return new;
end;
$$;

revoke execute on function public.protect_profile_role() from public;

create trigger protect_profile_role
before update of role on public.profiles
for each row
execute function public.protect_profile_role();

insert into storage.buckets (id, name, public)
values ('documents', 'documents', false), ('reports', 'reports', false)
on conflict (id) do update
set name = excluded.name,
    public = false;

create policy "customers can read their documents folder"
on storage.objects for select to authenticated
using (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "customers can upload to their documents folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "customers can update their documents folder"
on storage.objects for update to authenticated
using (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "customers can delete from their documents folder"
on storage.objects for delete to authenticated
using (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "customers can read their reports folder"
on storage.objects for select to authenticated
using (
  bucket_id = 'reports'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "customers can upload to their reports folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'reports'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "customers can update their reports folder"
on storage.objects for update to authenticated
using (
  bucket_id = 'reports'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'reports'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "customers can delete from their reports folder"
on storage.objects for delete to authenticated
using (
  bucket_id = 'reports'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "admins can read all document objects"
on storage.objects for select to authenticated
using (
  bucket_id = 'documents'
  and public.is_admin()
);

create policy "admins can read all report objects"
on storage.objects for select to authenticated
using (
  bucket_id = 'reports'
  and public.is_admin()
);
