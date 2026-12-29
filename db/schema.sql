-- Supplier Intelligence Hub schema. Idempotent: safe to run on every start.
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text not null check (length(name) between 1 and 120),
  password_hash text not null,
  role text not null check (role in ('admin','manager','researcher','viewer','user')),
  active boolean not null default true,
  must_change_password boolean not null default false,
  mentions_seen_at timestamptz not null default now(),
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists users_email_key on users (lower(email));

create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists rate_limits (
  key text primary key,
  count integer not null,
  reset_at timestamptz not null
);

create table if not exists suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 200),
  website text,
  domain text,
  country text,
  supplier_type text not null default 'Other' check (supplier_type in ('Distributor','Wholesaler','Manufacturer','Importer','Brand Owner','Other')),
  contact_email text,
  contact_person text,
  notes text,
  decision text not null default 'PENDING' check (decision in ('PENDING','APPROVED','REJECTED')),
  decision_reason text,
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  needs_review boolean not null default false,
  assigned_to uuid references users(id) on delete set null,
  created_by uuid references users(id) on delete set null,
  updated_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists suppliers_country_idx on suppliers(country);
create index if not exists suppliers_assigned_idx on suppliers(assigned_to);
create index if not exists suppliers_created_idx on suppliers(created_at desc);

-- Durable queue state for screenings and validations.
create table if not exists research_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('screening','validation')),
  supplier_id uuid not null references suppliers(id) on delete cascade,
  status text not null default 'QUEUED' check (status in ('QUEUED','RUNNING','COMPLETED','FAILED','CANCELLED')),
  tasks jsonb not null default '[]',
  state jsonb not null default '{}',
  limitations jsonb not null default '[]',
  error text,
  run_after timestamptz not null default now(),
  lease_until timestamptz,
  lease_token uuid,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create unique index if not exists research_jobs_one_active on research_jobs(supplier_id, kind) where status in ('QUEUED','RUNNING');
create index if not exists research_jobs_claim_idx on research_jobs(status, run_after);

create table if not exists supplier_screenings (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id) on delete cascade,
  job_id uuid unique references research_jobs(id) on delete set null,
  overall_score numeric(5,1) check (overall_score between 0 and 100),
  credibility_score numeric(3,1) check (credibility_score between 0 and 10),
  credibility jsonb not null default '[]',
  verdict text check (verdict in ('GO','CONDITIONAL','NO-GO')),
  original_verdict text,
  override_reason text,
  profile jsonb not null default '{}',
  report jsonb not null default '{}',
  limitations jsonb not null default '[]',
  is_current boolean not null default true,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists screenings_one_current on supplier_screenings(supplier_id) where is_current;
create index if not exists screenings_supplier_idx on supplier_screenings(supplier_id, created_at desc);

create table if not exists supplier_brands (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id) on delete cascade,
  name text not null check (length(name) between 1 and 160),
  normalized text not null,
  category text,
  origin text not null check (origin in ('website','catalogue','manual')),
  source_url text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (supplier_id, normalized)
);
create index if not exists supplier_brands_norm_idx on supplier_brands(normalized);

create table if not exists brand_evaluations (
  id uuid primary key default gen_random_uuid(),
  screening_id uuid not null references supplier_screenings(id) on delete cascade,
  supplier_brand_id uuid not null references supplier_brands(id) on delete cascade,
  score numeric(5,1) not null check (score between 0 and 100),
  portfolio numeric(4,1) not null check (portfolio between 0 and 30),
  geographic numeric(4,1) not null check (geographic between 0 and 20),
  technical numeric(4,1) not null check (technical between 0 and 20),
  amazon numeric(4,1) not null check (amazon between 0 and 20),
  risk numeric(4,1) not null check (risk between 0 and 10),
  verdict text not null check (verdict in ('GO','CONDITIONAL','NO-GO')),
  details jsonb not null default '{}',
  facts jsonb not null default '{}',
  overridden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (screening_id, supplier_brand_id)
);
create index if not exists brand_eval_brand_idx on brand_evaluations(supplier_brand_id);

create table if not exists wanted_brands (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 160),
  normalized text not null,
  aliases text[] not null default '{}',
  category text,
  subcategory text,
  website text,
  priority text not null default 'Medium' check (priority in ('High','Medium','Low')),
  marketplace text not null default 'Amazon US',
  notes text,
  status text not null default 'Active' check (status in ('Active','Sourced','Paused')),
  created_by uuid references users(id) on delete set null,
  updated_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists wanted_category_idx on wanted_brands(category);
create index if not exists wanted_priority_idx on wanted_brands(priority);

create table if not exists brand_matches (
  id uuid primary key default gen_random_uuid(),
  wanted_brand_id uuid not null references wanted_brands(id) on delete cascade,
  supplier_brand_id uuid not null references supplier_brands(id) on delete cascade,
  match_type text not null check (match_type in ('EXACT','SPELLING_VARIATION','ALTERNATIVE_NAME','POSSIBLE_FALSE_MATCH')),
  confidence integer not null check (confidence between 0 and 100),
  status text not null check (status in ('CONFIRMED','NEEDS_REVIEW','REJECTED')),
  reviewed_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (wanted_brand_id, supplier_brand_id)
);
create index if not exists matches_supplier_brand_idx on brand_matches(supplier_brand_id);
create index if not exists matches_status_idx on brand_matches(status, created_at);

create table if not exists supplier_validations (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id) on delete cascade,
  job_id uuid unique references research_jobs(id) on delete set null,
  requested_brands text[] not null default '{}',
  verdict text not null check (verdict in ('GO','PROCEED WITH CAUTION','NO-GO')),
  summary jsonb not null default '{}',
  limitations jsonb not null default '[]',
  is_current boolean not null default true,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists validations_one_current on supplier_validations(supplier_id) where is_current;

create table if not exists validation_checks (
  id uuid primary key default gen_random_uuid(),
  validation_id uuid not null references supplier_validations(id) on delete cascade,
  number integer not null check (number between 1 and 17),
  status text not null check (status in ('VERIFIED','LIKELY','UNVERIFIED','WARNING','FAILED','NOT APPLICABLE')),
  original_status text not null,
  evidence jsonb not null default '[]',
  explanation text not null,
  confidence text not null check (confidence in ('High','Medium','Low')),
  recommended_action text not null,
  overridden_by uuid references users(id) on delete set null,
  override_reason text,
  updated_at timestamptz not null default now(),
  unique (validation_id, number)
);

create table if not exists research_sources (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id) on delete cascade,
  job_id uuid references research_jobs(id) on delete set null,
  url text not null,
  title text,
  source_type text not null check (source_type in ('supplier_site','search_result','registry','domain_registry','upload','manual')),
  query text,
  content text not null default '',
  meta jsonb not null default '{}',
  retrieved_at timestamptz not null default now()
);
create index if not exists sources_supplier_idx on research_sources(supplier_id, retrieved_at desc);
create index if not exists sources_job_idx on research_sources(job_id);

create table if not exists supplier_notes (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  kind text not null default 'comment' check (kind in ('comment','review','research')),
  body text not null check (length(body) between 1 and 5000),
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists notes_supplier_idx on supplier_notes(supplier_id, created_at desc);
create index if not exists notes_mentions_idx on supplier_notes using gin(mentions);

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete set null,
  user_name text not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  entity_label text,
  previous_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_created_idx on audit_logs(created_at desc);
create index if not exists audit_entity_idx on audit_logs(entity_type, entity_id);

create table if not exists application_settings (
  key text primary key,
  value jsonb not null,
  is_secret boolean not null default false,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists api_usage (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  operation text not null,
  job_id uuid references research_jobs(id) on delete set null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12,6),
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists usage_created_idx on api_usage(created_at desc);

create table if not exists search_cache (
  key text primary key,
  results jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists assistant_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  records jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index if not exists assistant_user_idx on assistant_messages(user_id, created_at);

-- Workspaces. Empty means the company team. Outside users each have a private one, named by their own id.
alter table users add column if not exists phone text;
alter table users add column if not exists approval text not null default 'APPROVED' check (approval in ('PENDING','APPROVED'));
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='users'::regclass and conname='users_role_check' and pg_get_constraintdef(oid) like '%''user''%') then
    alter table users drop constraint if exists users_role_check;
    alter table users add constraint users_role_check check (role in ('admin','manager','researcher','viewer','user'));
  end if;
end $$;
alter table suppliers add column if not exists workspace uuid references users(id) on delete cascade;
alter table wanted_brands add column if not exists workspace uuid references users(id) on delete cascade;
alter table audit_logs add column if not exists workspace uuid references users(id) on delete cascade;
-- The same company or brand may exist once in every workspace.
create unique index if not exists suppliers_workspace_domain_key on suppliers(coalesce(workspace,'00000000-0000-0000-0000-000000000000'::uuid), domain) where domain is not null;
create unique index if not exists wanted_workspace_normalized_key on wanted_brands(coalesce(workspace,'00000000-0000-0000-0000-000000000000'::uuid), normalized);
drop index if exists suppliers_domain_key;
alter table wanted_brands drop constraint if exists wanted_brands_normalized_key;

-- Bulk screening. The scans of one upload run one after another, in the order of the file.
create table if not exists bulk_uploads (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  skipped jsonb not null default '[]',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
alter table research_jobs add column if not exists bulk_id uuid references bulk_uploads(id) on delete set null;
alter table research_jobs add column if not exists bulk_position int;
create index if not exists research_jobs_bulk_idx on research_jobs(bulk_id, bulk_position) where bulk_id is not null;

-- Row level security with no policies: Supabase's public API keys can read nothing.
-- The application connects as the table owner and enforces roles on the server.
do $$ declare t text; begin
  foreach t in array array['users','sessions','rate_limits','suppliers','research_jobs','bulk_uploads','supplier_screenings','supplier_brands','brand_evaluations','wanted_brands','brand_matches','supplier_validations','validation_checks','research_sources','supplier_notes','audit_logs','application_settings','api_usage','search_cache','assistant_messages'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
