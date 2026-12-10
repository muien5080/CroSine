alter table public.documents
  add column taxes_and_fees numeric(14, 2),
  add column extraction_retry_required boolean not null default false,
  add column extraction_completed_at timestamptz;

create index documents_extraction_retry_required_idx
  on public.documents(extraction_retry_required);
