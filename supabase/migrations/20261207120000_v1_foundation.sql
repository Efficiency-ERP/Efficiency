-- =====================================================================
-- V1 · 001 FOUNDATION
-- Shared types, currencies, tenants, organizations, users, memberships,
-- permissions, logs, notes; the access helpers every later table's RLS
-- uses; the user row created on each new auth account.
--
-- Source: V1 model, Schema tab, "Conventions", "Shared" and
-- "Configuration". Deviations from the model are marked DEVIATION.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Shared value types (Conventions → Types)
-- "money" is a built-in Postgres type, so the domains get a suffix.
-- ---------------------------------------------------------------------
create domain public.money3  as numeric(18,3);   -- money
create domain public.qty3    as numeric(18,3);   -- quantities
create domain public.fx6     as numeric(18,6);   -- exchange rates
create domain public.pct4    as numeric(9,4);    -- percentages
create domain public.month_start as date         -- month: first day of the month
  check (value is null or extract(day from value) = 1);

-- Helpers live outside the API-exposed schema.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- updated_at on every table
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- currencies (Configuration)
-- ---------------------------------------------------------------------
create table public.currencies (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid,
  updated_at  timestamptz not null default now(),
  code        text not null unique,              -- ISO 4217
  decimals    int  not null check (decimals between 0 and 6),
  symbol      text not null,
  labels      jsonb not null default '{}'::jsonb
);

insert into public.currencies (code, decimals, symbol, labels) values
  ('TND', 3, 'DT', '{"en":"Tunisian dinar","fr":"Dinar tunisien","ar":"دينار تونسي"}'),
  ('EUR', 2, '€',  '{"en":"Euro","fr":"Euro","ar":"يورو"}'),
  ('USD', 2, '$',  '{"en":"US dollar","fr":"Dollar américain","ar":"دولار أمريكي"}');

-- ---------------------------------------------------------------------
-- users (= Supabase auth users)
-- ---------------------------------------------------------------------
create table public.users (
  id          uuid primary key references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  created_by  uuid,
  updated_at  timestamptz not null default now(),
  full_name   text not null default '',
  language    text not null default 'fr' check (language in ('en','fr','ar'))
);

-- Every new auth account gets its users row. Sign-up is closed in the
-- Supabase settings, so accounts only come from the dashboard or invites.
create or replace function private.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1), ''))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- ---------------------------------------------------------------------
-- tenants
-- ---------------------------------------------------------------------
create table public.tenants (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  created_by          uuid references public.users(id) default auth.uid(),
  updated_at          timestamptz not null default now(),
  name                text not null,
  reporting_currency  text not null default 'TND' references public.currencies(code)
);

-- ---------------------------------------------------------------------
-- organizations (companies)
-- A company's identity (name, tax and registry ids, address, phone,
-- email, bank details) lives on its own contact: contact_id is added in
-- 002 with the contacts table. The company keeps what is its own.
-- ---------------------------------------------------------------------
create table public.organizations (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  created_by          uuid references public.users(id) default auth.uid(),
  updated_at          timestamptz not null default now(),
  tenant_id           uuid not null references public.tenants(id) on delete restrict,
  legal_form          text,
  logo_attachment_id  uuid,                        -- FK added with attachments (documents slice)
  convention          text not null default 'TN',
  base_currency       text not null default 'TND' references public.currencies(code),
  vat_status          text not null default 'subject'
                        check (vat_status in ('subject','exempt','total_exporter')),
  fiscal_year_start   int  not null default 1 check (fiscal_year_start between 1 and 12),
  start_date          public.month_start not null default date_trunc('month', current_date)::date,
  stamp_duty          bool not null default true,
  exchange_rate_rule  text not null default 'daily_bct'
                        check (exchange_rate_rule in ('daily_bct','monthly')),
  -- delivery_print, tax_authority_contact_id, deposits_enabled, tax_variants,
  -- previous_year_income_tax, withholding {…}; plus sales_terms (the printed
  -- "conditions de vente" text, kept as data).
  settings            jsonb not null default jsonb_build_object(
                        'delivery_print', 'separate',
                        'deposits_enabled', false,
                        'tax_variants', jsonb_build_object('sector', 'other', 'exporter', false),
                        'withholding', jsonb_build_object(
                          'enabled', false, 'threshold', 1000, 'categories', '[]'::jsonb),
                        'sales_terms', null),
  active              bool not null default true
);
create index on public.organizations (tenant_id);

-- ---------------------------------------------------------------------
-- memberships
-- Empty organization_id = the whole tenant; a company row overrides the
-- tenant row; role none hides a company.
-- ---------------------------------------------------------------------
create table public.memberships (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  user_id          uuid not null references public.users(id) on delete cascade,
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  organization_id  uuid references public.organizations(id) on delete cascade,
  role             text not null check (role in ('admin','member','none')),
  unique nulls not distinct (user_id, tenant_id, organization_id)
);
create index on public.memberships (user_id);
create index on public.memberships (tenant_id);
create index on public.memberships (organization_id);

-- ---------------------------------------------------------------------
-- permissions + role_permissions (codes for the UI's permission checks;
-- the database enforces access through the role helpers below)
-- ---------------------------------------------------------------------
create table public.permissions (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid,
  updated_at  timestamptz not null default now(),
  code        text not null unique,
  feature     text not null,
  action      text not null,
  labels      jsonb not null default '{}'::jsonb
);

create table public.role_permissions (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid,
  updated_at       timestamptz not null default now(),
  role             text not null check (role in ('admin','member')),
  permission_code  text not null references public.permissions(code) on delete cascade,
  unique (role, permission_code)
);

insert into public.permissions (code, feature, action, labels) values
  ('organization.edit', 'organization', 'edit', '{"en":"Edit company settings","fr":"Modifier la société","ar":"تعديل الشركة"}'),
  ('members.manage',    'members',      'manage','{"en":"Manage users","fr":"Gérer les utilisateurs","ar":"إدارة المستخدمين"}'),
  ('contact.edit',      'contact',      'edit', '{"en":"Edit contacts","fr":"Modifier les contacts","ar":"تعديل جهات الاتصال"}'),
  ('article.edit',      'article',      'edit', '{"en":"Edit articles","fr":"Modifier les articles","ar":"تعديل المواد"}');

insert into public.role_permissions (role, permission_code) values
  ('admin','organization.edit'), ('admin','members.manage'),
  ('admin','contact.edit'), ('admin','article.edit'),
  ('member','contact.edit'), ('member','article.edit');

-- ---------------------------------------------------------------------
-- Access helpers. security definer so RLS on memberships doesn't recurse;
-- every policy calls them as (select private.fn()) so they run once per query.
-- ---------------------------------------------------------------------

-- The user's effective role in a company: the company row if any,
-- else the tenant row; null = no access.
create or replace function private.org_role(p_org uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.role from public.memberships m
      where m.user_id = auth.uid() and m.organization_id = p_org),
    (select m.role from public.memberships m
       join public.organizations o on o.tenant_id = m.tenant_id
      where m.user_id = auth.uid() and m.organization_id is null and o.id = p_org))
$$;

-- Companies the user can see (role admin or member).
create or replace function private.user_org_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select o.id
    from public.organizations o
   where exists (select 1 from public.memberships m
                  where m.user_id = auth.uid() and m.tenant_id = o.tenant_id)
     and coalesce(
           (select m.role from public.memberships m
             where m.user_id = auth.uid() and m.organization_id = o.id),
           (select m.role from public.memberships m
             where m.user_id = auth.uid() and m.tenant_id = o.tenant_id and m.organization_id is null)
         ) in ('admin','member')
$$;

-- Companies where the user is admin.
create or replace function private.admin_org_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select id from private.user_org_ids() as id where private.org_role(id) = 'admin'
$$;

-- Tenants the user can see: a tenant-level membership other than none,
-- or at least one visible company in it.
create or replace function private.user_tenant_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.tenant_id from public.memberships m
   where m.user_id = auth.uid() and m.organization_id is null and m.role <> 'none'
  union
  select o.tenant_id from public.organizations o
   where o.id in (select private.user_org_ids())
$$;

-- Tenants where the user is a tenant-level admin.
create or replace function private.admin_tenant_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.tenant_id from public.memberships m
   where m.user_id = auth.uid() and m.organization_id is null and m.role = 'admin'
$$;

-- People who share a tenant with the user (to show their names).
create or replace function private.tenant_mate_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct m.user_id from public.memberships m
   where m.tenant_id in (select private.user_tenant_ids())
$$;

grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------
-- notes (free comments on any object)
-- ---------------------------------------------------------------------
create table public.notes (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  tenant_id        uuid references public.tenants(id) on delete cascade,
  organization_id  uuid references public.organizations(id) on delete cascade,
  target_type      text not null,
  target_id        uuid not null,
  body             text not null,
  check ((tenant_id is null) <> (organization_id is null))
);
create index on public.notes (target_type, target_id);
create index on public.notes (tenant_id);
create index on public.notes (organization_id);

-- ---------------------------------------------------------------------
-- logs (written by the database only)
-- DEVIATION: the model has organization_id required and no tenant_id.
-- Contacts and articles are tenant-level, so their changes carry tenant_id
-- with an empty organization_id. user_id is empty for system actions.
-- ---------------------------------------------------------------------
create table public.logs (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid,
  updated_at       timestamptz not null default now(),
  tenant_id        uuid references public.tenants(id) on delete cascade,
  organization_id  uuid references public.organizations(id) on delete cascade,
  user_id          uuid references public.users(id) on delete set null,
  entity           text not null,
  entity_id        uuid not null,
  action           text not null check (action in ('insert','update','delete','issue','approve','close','reopen')),
  before           jsonb,
  after            jsonb,
  note_id          uuid references public.notes(id) on delete set null,
  at               timestamptz not null default now(),
  check (tenant_id is not null or organization_id is not null)
);
create index on public.logs (organization_id, at desc);
create index on public.logs (tenant_id, at desc);
create index on public.logs (entity, entity_id);

-- Generic change logger. Scope comes from the row: organization_id if the
-- table has one, else tenant_id; organizations and tenants log themselves.
create or replace function private.log_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r      jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_org  uuid;
  v_ten  uuid;
begin
  if tg_table_name = 'tenants' and tg_op = 'DELETE' then
    return null;                               -- nothing left to attach the log to
  elsif tg_table_name = 'organizations' then
    if tg_op = 'DELETE' then v_ten := (r->>'tenant_id')::uuid;
    else v_org := (r->>'id')::uuid; end if;
  elsif tg_table_name = 'tenants' then
    v_ten := (r->>'id')::uuid;
  else
    v_org := (r->>'organization_id')::uuid;
    v_ten := (r->>'tenant_id')::uuid;
    if v_org is null and v_ten is null and tg_argv[0] is not null then
      -- child tables name their parent: TG_ARGV = (parent table, fk column)
      execute format('select to_jsonb(p) from public.%I p where p.id = $1', tg_argv[0])
        into r using (r->>tg_argv[1])::uuid;
      v_org := (r->>'organization_id')::uuid;
      v_ten := (r->>'tenant_id')::uuid;
      r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
    end if;
  end if;
  if v_org is not null then v_ten := null; end if;
  -- A child removed with its parent (cascade): the parent's own log covers it.
  if v_org is null and v_ten is null then return null; end if;

  insert into public.logs (tenant_id, organization_id, user_id, entity, entity_id, action, before, after)
  values (v_ten, v_org, auth.uid(), tg_table_name, (r->>'id')::uuid, lower(tg_op),
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return null;
end $$;

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------
create trigger touch before update on public.currencies       for each row execute function private.touch_updated_at();
create trigger touch before update on public.users            for each row execute function private.touch_updated_at();
create trigger touch before update on public.tenants          for each row execute function private.touch_updated_at();
create trigger touch before update on public.organizations    for each row execute function private.touch_updated_at();
create trigger touch before update on public.memberships      for each row execute function private.touch_updated_at();
create trigger touch before update on public.permissions      for each row execute function private.touch_updated_at();
create trigger touch before update on public.role_permissions for each row execute function private.touch_updated_at();
create trigger touch before update on public.notes            for each row execute function private.touch_updated_at();

create trigger log after insert or update or delete on public.tenants       for each row execute function private.log_change();
create trigger log after insert or update or delete on public.organizations for each row execute function private.log_change();
create trigger log after insert or update or delete on public.memberships   for each row execute function private.log_change();

-- ---------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------
alter table public.currencies       enable row level security;
alter table public.users            enable row level security;
alter table public.tenants          enable row level security;
alter table public.organizations    enable row level security;
alter table public.memberships      enable row level security;
alter table public.permissions      enable row level security;
alter table public.role_permissions enable row level security;
alter table public.notes            enable row level security;
alter table public.logs             enable row level security;

-- Reference data: read by any signed-in user, written only by migrations.
create policy read on public.currencies       for select to authenticated using (true);
create policy read on public.permissions      for select to authenticated using (true);
create policy read on public.role_permissions for select to authenticated using (true);

-- users: yourself and the people you share a tenant with; edit yourself.
create policy read on public.users for select to authenticated using (
  id = (select auth.uid())
  or id in (select private.tenant_mate_ids()));
create policy update_self on public.users for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- tenants: visible to members; renamed by tenant admins. Created by us (seed).
create policy read on public.tenants for select to authenticated
  using (id in (select private.user_tenant_ids()));
create policy update_admin on public.tenants for update to authenticated
  using (id in (select private.admin_tenant_ids()))
  with check (id in (select private.admin_tenant_ids()));

-- organizations: visible per membership; edited by their admins;
-- a tenant admin may add a company to the tenant.
create policy read on public.organizations for select to authenticated
  using (id in (select private.user_org_ids()));
create policy update_admin on public.organizations for update to authenticated
  using (id in (select private.admin_org_ids()))
  with check (id in (select private.admin_org_ids()));
create policy insert_tenant_admin on public.organizations for insert to authenticated
  with check (tenant_id in (select private.admin_tenant_ids()));

-- memberships: your own rows, and every row of tenants you administer.
create policy read on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or tenant_id in (select private.admin_tenant_ids()));
create policy write_tenant_admin on public.memberships for all to authenticated
  using (tenant_id in (select private.admin_tenant_ids()))
  with check (tenant_id in (select private.admin_tenant_ids()));

-- notes: visible in scope; written by any member in scope; changed by the author.
create policy read on public.notes for select to authenticated using (
  organization_id in (select private.user_org_ids())
  or tenant_id in (select private.user_tenant_ids()));
create policy insert_member on public.notes for insert to authenticated with check (
  created_by = (select auth.uid())
  and (organization_id in (select private.user_org_ids())
       or tenant_id in (select private.user_tenant_ids())));
create policy update_author on public.notes for update to authenticated
  using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy delete_author on public.notes for delete to authenticated
  using (created_by = (select auth.uid()));

-- logs: read-only for members in scope; only the trigger writes.
create policy read on public.logs for select to authenticated using (
  organization_id in (select private.user_org_ids())
  or tenant_id in (select private.user_tenant_ids()));
