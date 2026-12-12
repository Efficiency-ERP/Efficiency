-- =====================================================================
-- V1 · SLICE 1 — foundation, contacts, catalogue          (LOCKED)
--
-- One migration for the whole slice, applied as is to preview and then
-- to production. Once production has it, this file never changes: a
-- later change is a new migration file in the slice that needs it, and
-- it is listed in docs/slices/slice-1.md under "Changes after lock".
-- The build checks this file's checksum (supabase/migrations/locked.sha256).
--
-- Parts: 1 foundation · 2 contacts · 3 catalogue.
-- Record of decisions: docs/slices/slice-1.md.
-- =====================================================================

-- =====================================================================
-- V1 · 1 FOUNDATION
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
-- part 2 with the contacts table. The company keeps what is its own.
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

-- =====================================================================
-- V1 · 2 CONTACTS
-- contacts (tenant level), contact_roles, contact_terms (per company),
-- and organizations.contact_id: each company's identity is its contact.
-- Source: V1 model, Schema tab, "Shared".
-- =====================================================================

create table public.contacts (
  id                        uuid primary key default gen_random_uuid(),
  created_at                timestamptz not null default now(),
  created_by                uuid references public.users(id) default auth.uid(),
  updated_at                timestamptz not null default now(),
  tenant_id                 uuid not null references public.tenants(id) on delete restrict,
  type                      text not null default 'company'
                              check (type in ('company','individual','public_body')),
  legal_name                text not null,
  display_name              text not null,
  tax_id                    text,
  registry_id               text,
  billing_address           text,
  delivery_addresses        jsonb not null default '[]'::jsonb,  -- list of addresses
  phone                     text,
  email                     text,
  contact_persons           jsonb not null default '[]'::jsonb,  -- [{name, role, phone, email}]
  bank_details              jsonb not null default '[]'::jsonb,  -- [{bank, iban}]
  active                    bool not null default true
);
create index on public.contacts (tenant_id);
create unique index contacts_tax_id_per_tenant on public.contacts (tenant_id, tax_id) where tax_id is not null;

-- ---------------------------------------------------------------------
-- A company's identity is its contact. Contacts belong to the group, so
-- sister companies see each other as contacts (sales between them need
-- nothing more). Only the company's admins may edit that contact, and it
-- stays active while the company exists.
-- ---------------------------------------------------------------------
alter table public.organizations
  add column contact_id uuid not null unique references public.contacts(id) on delete restrict;

create or replace function private.organizations_contact_same_tenant()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select tenant_id from public.contacts where id = new.contact_id) is distinct from new.tenant_id then
    raise exception 'organizations: contact is not in the company''s tenant';
  end if;
  return new;
end $$;
create trigger contact_same_tenant before insert or update of contact_id, tenant_id on public.organizations
  for each row execute function private.organizations_contact_same_tenant();

create or replace function private.contacts_keep_company_active()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.active and exists (select 1 from public.organizations where contact_id = new.id) then
    raise exception 'contacts: a company''s own contact cannot be deactivated';
  end if;
  return new;
end $$;
create trigger keep_company_active before update of active on public.contacts
  for each row execute function private.contacts_keep_company_active();

-- Contacts of the user's group companies where the user is not admin.
create or replace function private.locked_company_contact_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select o.contact_id from public.organizations o
   where o.tenant_id in (select private.user_tenant_ids())
     and o.id not in (select private.admin_org_ids())
$$;
grant execute on function private.locked_company_contact_ids() to authenticated;

create table public.contact_roles (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.users(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  contact_id  uuid not null references public.contacts(id) on delete cascade,
  role        text not null check (role in
                ('customer','supplier','employee','lender','landlord','tax_authority','carrier','partner')),
  unique (contact_id, role)
);

create table public.contact_terms (
  id                            uuid primary key default gen_random_uuid(),
  created_at                    timestamptz not null default now(),
  created_by                    uuid references public.users(id) default auth.uid(),
  updated_at                    timestamptz not null default now(),
  organization_id               uuid not null references public.organizations(id) on delete cascade,
  contact_id                    uuid not null references public.contacts(id) on delete cascade,
  payment_terms_days            int check (payment_terms_days >= 0),
  payment_method                text check (payment_method in ('cash','cheque','transfer','bill','card')),
  credit_limit                  public.money3,
  price_list_id                 uuid,   -- FK added in part 3 (price_lists)
  discount_percent              public.pct4,
  status                        text not null default 'active'
                                  check (status in ('active','watch','blocked','litigation')),
  delivery_print_override       text check (delivery_print_override in ('separate','combined')),
  default_expense_account_id    uuid,   -- FK added with accounts (accounting slice)
  default_withholding_category  text,   -- a code from organizations.settings.withholding
  vat_exemption                 text not null default 'none'
                                  check (vat_exemption in ('none','exempt','suspended')),
  exemption_certificate_ref     text,
  unique (organization_id, contact_id)
);
create index on public.contact_terms (contact_id);

-- The company and the contact must belong to the same tenant.
create or replace function private.contact_terms_same_tenant()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select tenant_id from public.organizations where id = new.organization_id)
     is distinct from (select tenant_id from public.contacts where id = new.contact_id) then
    raise exception 'contact_terms: company and contact are in different tenants';
  end if;
  return new;
end $$;
create trigger same_tenant before insert or update on public.contact_terms
  for each row execute function private.contact_terms_same_tenant();

create trigger touch before update on public.contacts      for each row execute function private.touch_updated_at();
create trigger touch before update on public.contact_roles for each row execute function private.touch_updated_at();
create trigger touch before update on public.contact_terms for each row execute function private.touch_updated_at();

create trigger log after insert or update or delete on public.contacts      for each row execute function private.log_change();
create trigger log after insert or update or delete on public.contact_roles for each row execute function private.log_change('contacts', 'contact_id');
create trigger log after insert or update or delete on public.contact_terms for each row execute function private.log_change();

-- ---------------------------------------------------------------------
-- RLS: any member of the tenant reads and edits contacts, except a
-- company's own contact, which only that company's admins change; terms
-- follow the company. Deleting is allowed while nothing refers to the
-- contact (later tables will restrict); the screens offer deactivation.
-- ---------------------------------------------------------------------
alter table public.contacts      enable row level security;
alter table public.contact_roles enable row level security;
alter table public.contact_terms enable row level security;

create policy read_member on public.contacts for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy insert_member on public.contacts for insert to authenticated
  with check (tenant_id in (select private.user_tenant_ids()));
create policy update_member on public.contacts for update to authenticated
  using (tenant_id in (select private.user_tenant_ids())
         and id not in (select private.locked_company_contact_ids()))
  with check (tenant_id in (select private.user_tenant_ids()));
create policy delete_member on public.contacts for delete to authenticated
  using (tenant_id in (select private.user_tenant_ids())
         and id not in (select private.locked_company_contact_ids()));

create policy member_all on public.contact_roles for all to authenticated
  using (contact_id in (select id from public.contacts))
  with check (contact_id in (select id from public.contacts));

create policy member_all on public.contact_terms for all to authenticated
  using (organization_id in (select private.user_org_ids()))
  with check (organization_id in (select private.user_org_ids()));

-- =====================================================================
-- V1 · 3 CATALOGUE
-- units, taxes, article_categories, article_families, articles, article_taxes,
-- article_packagings, article_barcodes, price_lists, price_list_items,
-- and the organization_articles view the screens read.
-- Source: V1 model, Schema tab, "Configuration" and "Catalogue".
--
-- Later slices add: stock_settings (stock), supplier_article_refs
-- (purchases), recipes + recipe_components (production).
-- =====================================================================

-- ---------------------------------------------------------------------
-- units (empty tenant_id = global, UN/ECE Rec. 20 codes)
-- ---------------------------------------------------------------------
create table public.units (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.users(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  tenant_id   uuid references public.tenants(id) on delete cascade,
  code        text not null,
  labels      jsonb not null default '{}'::jsonb,
  active      bool not null default true,
  unique nulls not distinct (tenant_id, code)
);

insert into public.units (code, labels) values
  ('C62', '{"en":"Unit","fr":"Unité","ar":"وحدة"}'),
  ('KGM', '{"en":"Kilogram","fr":"Kilogramme","ar":"كيلوغرام"}'),
  ('GRM', '{"en":"Gram","fr":"Gramme","ar":"غرام"}'),
  ('LTR', '{"en":"Litre","fr":"Litre","ar":"لتر"}'),
  ('MLT', '{"en":"Millilitre","fr":"Millilitre","ar":"ميليلتر"}'),
  ('MTR', '{"en":"Metre","fr":"Mètre","ar":"متر"}'),
  ('MTK', '{"en":"Square metre","fr":"Mètre carré","ar":"متر مربع"}'),
  ('HUR', '{"en":"Hour","fr":"Heure","ar":"ساعة"}'),
  ('DAY', '{"en":"Day","fr":"Jour","ar":"يوم"}');

-- ---------------------------------------------------------------------
-- taxes (document taxes; empty tenant_id = global row of a convention)
-- A rate change = a new row (valid_from / valid_to).
-- ---------------------------------------------------------------------
create table public.taxes (
  id                        uuid primary key default gen_random_uuid(),
  created_at                timestamptz not null default now(),
  created_by                uuid references public.users(id) default auth.uid(),
  updated_at                timestamptz not null default now(),
  tenant_id                 uuid references public.tenants(id) on delete cascade,
  conventions               text[] not null default '{TN}',
  code                      text not null,
  kind                      text not null check (kind in ('vat','consumption_duty','fodec','stamp_duty')),
  method                    text not null check (method in ('percent','fixed')),
  rate                      public.pct4,
  fixed_amount              public.money3,
  applies_to                text not null check (applies_to in ('sales','purchases','both')),
  compounding               bool not null default false,
  sequence                  int  not null default 100,
  due_on                    text check (due_on in ('invoice','payment')),
  sales_account_number      text,
  purchases_account_number  text,
  pending_account_number    text,
  valid_from                date not null default '2000-01-01',
  valid_to                  date,
  labels                    jsonb not null default '{}'::jsonb,
  check ((method = 'percent' and rate is not null) or (method = 'fixed' and fixed_amount is not null)),
  check (due_on is null or kind = 'vat'),
  unique nulls not distinct (tenant_id, code, valid_from)
);

-- TN seed. Rates are the public ones; account numbers stay empty until the
-- chart of accounts arrives (accounting slice). Stamp duty and FODEC are
-- provisional ("fictif") until the cofounder confirms (questions 3, 12).
-- VAT due_on = invoice; VAT on services at payment is a template/tax option
-- the company switches on (a tenant row with due_on = payment).
insert into public.taxes (code, kind, method, rate, fixed_amount, applies_to, compounding, sequence, due_on, labels) values
  ('TN-TVA-19',   'vat',        'percent', 19,   null,  'both',  false, 30, 'invoice', '{"en":"VAT 19%","fr":"TVA 19 %","ar":"أداء على القيمة المضافة 19%"}'),
  ('TN-TVA-13',   'vat',        'percent', 13,   null,  'both',  false, 30, 'invoice', '{"en":"VAT 13%","fr":"TVA 13 %","ar":"أداء على القيمة المضافة 13%"}'),
  ('TN-TVA-7',    'vat',        'percent', 7,    null,  'both',  false, 30, 'invoice', '{"en":"VAT 7%","fr":"TVA 7 %","ar":"أداء على القيمة المضافة 7%"}'),
  ('TN-TVA-0',    'vat',        'percent', 0,    null,  'both',  false, 30, 'invoice', '{"en":"VAT exempt","fr":"Exonéré de TVA","ar":"معفى من الأداء على القيمة المضافة"}'),
  ('TN-FODEC-1',  'fodec',      'percent', 1,    null,  'sales', true,  20, null,      '{"en":"FODEC 1% (provisional)","fr":"FODEC 1 % (fictif)","ar":"فوداك 1%"}'),
  ('TN-TIMBRE',   'stamp_duty', 'fixed',   null, 1.000, 'sales', false, 90, null,      '{"en":"Stamp duty (provisional)","fr":"Droit de timbre (fictif)","ar":"معلوم الطابع الجبائي"}');

-- ---------------------------------------------------------------------
-- article_categories (catégorie comptable; empty tenant_id = global row
-- of a convention, read-only; a group adds its own)
-- Four account numbers, each optional, resolved in each company's chart
-- (the same pattern as taxes). The article may override any of them.
-- Behaviours do not come from the category:
--   · returnable = articles.returnable (the deposit is its price);
--   · recipe     = a recipe exists (recipes.mode, production slice);
--   · stock      = a per-company stock record exists (stock slice).
-- ---------------------------------------------------------------------
create table public.article_categories (
  id                        uuid primary key default gen_random_uuid(),
  created_at                timestamptz not null default now(),
  created_by                uuid references public.users(id) default auth.uid(),
  updated_at                timestamptz not null default now(),
  tenant_id                 uuid references public.tenants(id) on delete cascade,
  conventions               text[] not null default '{TN}',
  code                      text not null,
  labels                    jsonb not null default '{}'::jsonb,
  sales_account_number      text,
  purchases_account_number  text,
  stock_account_number      text,
  variation_account_number  text,
  active                    bool not null default true,
  unique nulls not distinct (tenant_id, code)
);
create index on public.article_categories (tenant_id);

-- TN seed (account numbers to be confirmed by the cofounder: data, not structure).
insert into public.article_categories
  (code, labels, sales_account_number, purchases_account_number, stock_account_number, variation_account_number) values
  ('merchandise',      '{"en":"Merchandise","fr":"Marchandise","ar":"بضائع"}',                 '707',  '607',  '37',  '6037'),
  ('raw_material',     '{"en":"Raw material","fr":"Matière première","ar":"مواد أولية"}',       null,   '601',  '31',  '6031'),
  ('finished_product', '{"en":"Finished product","fr":"Produit fini","ar":"منتج تام"}',         '701',  null,   '35',  '713'),
  ('service',          '{"en":"Service","fr":"Service","ar":"خدمة"}',                            '706',  '604',  null,  null),
  ('expense',          '{"en":"Expense","fr":"Charge","ar":"أعباء"}',                            null,   null,   null,  null),
  ('returnable',       '{"en":"Returnable packaging","fr":"Emballage consigné","ar":"تغليف مسترجع"}', '4196', '4096', '326', null);

-- ---------------------------------------------------------------------
-- article_families (tree, per tenant)
-- ---------------------------------------------------------------------
create table public.article_families (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.users(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  parent_id   uuid references public.article_families(id) on delete restrict,
  code        text not null,
  name        text not null,
  labels      jsonb not null default '{}'::jsonb,
  unique (tenant_id, code)
);
create index on public.article_families (parent_id);

-- ---------------------------------------------------------------------
-- articles
-- Identity is per tenant (shared by its companies); prices, stock and
-- cost are per company.
-- DEVIATION (agreed 7 Dec): organization_id, optional. Empty = shared by
-- every company of the tenant (the default); filled = that company only.
-- Company versions of a shared article ("only for this company") are a
-- later addition: the screens read organization_articles, so only that
-- view changes then.
-- ---------------------------------------------------------------------
create table public.articles (
  id                      uuid primary key default gen_random_uuid(),
  created_at              timestamptz not null default now(),
  created_by              uuid references public.users(id) default auth.uid(),
  updated_at              timestamptz not null default now(),
  tenant_id               uuid not null references public.tenants(id) on delete restrict,
  organization_id         uuid references public.organizations(id) on delete restrict,
  code                    text not null,
  name                    text not null,
  labels                  jsonb not null default '{}'::jsonb,
  category_id             uuid not null references public.article_categories(id) on delete restrict,
  family_id               uuid references public.article_families(id) on delete set null,
  base_unit_id            uuid not null references public.units(id),
  -- overrides of the category's accounts (empty = the category's)
  sales_account_number     text,
  purchases_account_number text,
  stock_account_number     text,
  variation_account_number text,
  -- A returnable container (crate, bottle). Its deposit is its price in
  -- the price lists, posted through its category (4196 / 4096), not a sale.
  -- Who owns the containers comes from the consignment movements.
  returnable              bool not null default false,
  active                  bool not null default true
);
create index on public.articles (tenant_id);
create index on public.articles (organization_id);
create index on public.articles (family_id);
create index on public.articles (category_id);
-- Code unique among shared articles of a tenant, and among one company's own.
create unique index articles_code_shared  on public.articles (tenant_id, code) where organization_id is null;
create unique index articles_code_company on public.articles (organization_id, code) where organization_id is not null;

-- An article's company and category (if a group one) must be in its tenant.
create or replace function private.articles_same_tenant()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.organization_id is not null and
     (select tenant_id from public.organizations where id = new.organization_id) is distinct from new.tenant_id then
    raise exception 'articles: company is not in the article''s tenant';
  end if;
  if (select tenant_id from public.article_categories where id = new.category_id) is distinct from null and
     (select tenant_id from public.article_categories where id = new.category_id) is distinct from new.tenant_id then
    raise exception 'articles: category is not in the article''s tenant';
  end if;
  return new;
end $$;
create trigger same_tenant before insert or update on public.articles
  for each row execute function private.articles_same_tenant();

-- ---------------------------------------------------------------------
-- article_taxes: an article's default taxes per flow.
-- DEVIATION (the model leaves it open, "to decide when writing the
-- migration"): a small table instead of default_sales_tax_ids /
-- default_purchase_tax_ids arrays, so every tax reference is checked.
-- ---------------------------------------------------------------------
create table public.article_taxes (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.users(id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  article_id  uuid not null references public.articles(id) on delete cascade,
  tax_id      uuid not null references public.taxes(id) on delete restrict,
  flow        text not null check (flow in ('sales','purchases')),
  unique (article_id, tax_id, flow)
);
create index on public.article_taxes (tax_id);

-- ---------------------------------------------------------------------
-- article_packagings, article_barcodes
-- ---------------------------------------------------------------------
create table public.article_packagings (
  id                     uuid primary key default gen_random_uuid(),
  created_at             timestamptz not null default now(),
  created_by             uuid references public.users(id) default auth.uid(),
  updated_at             timestamptz not null default now(),
  article_id             uuid not null references public.articles(id) on delete cascade,
  name                   text not null,                 -- pack, carton, crate
  units_per_package      public.qty3 not null check (units_per_package > 0),
  returnable_article_id  uuid references public.articles(id) on delete restrict
);
create index on public.article_packagings (article_id);
create index on public.article_packagings (returnable_article_id);

create table public.article_barcodes (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  created_by    uuid references public.users(id) default auth.uid(),
  updated_at    timestamptz not null default now(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  article_id    uuid not null references public.articles(id) on delete cascade,
  barcode       text not null,
  packaging_id  uuid references public.article_packagings(id) on delete cascade,
  unique (tenant_id, barcode)
);
create index on public.article_barcodes (article_id);

-- ---------------------------------------------------------------------
-- price_lists, price_list_items (per company). A new price = a new row.
-- ---------------------------------------------------------------------
create table public.price_lists (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  name             text not null,
  is_default       bool not null default false,
  currency         text not null default 'TND' references public.currencies(code)
);
create unique index price_lists_one_default on public.price_lists (organization_id) where is_default;

create table public.price_list_items (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  created_by     uuid references public.users(id) default auth.uid(),
  updated_at     timestamptz not null default now(),
  price_list_id  uuid not null references public.price_lists(id) on delete cascade,
  article_id     uuid not null references public.articles(id) on delete cascade,
  price          public.money3 not null check (price >= 0),   -- excl. tax
  min_quantity   public.qty3 not null default 1,
  valid_from     date not null default current_date,
  unique (price_list_id, article_id, min_quantity, valid_from)
);
create index on public.price_list_items (article_id);

-- contact_terms.price_list_id now has its table.
alter table public.contact_terms
  add constraint contact_terms_price_list_id_fkey
  foreign key (price_list_id) references public.price_lists(id) on delete set null;
create index on public.contact_terms (price_list_id);

-- ---------------------------------------------------------------------
-- organization_articles: the catalogue as each company sees it, with its
-- current default price. Today: shared articles + the company's own.
-- Company versions plug in here later.
-- ---------------------------------------------------------------------
create view public.organization_articles with (security_invoker = true) as
select o.id as viewing_organization_id,
       a.*,
       (select pli.price
          from public.price_list_items pli
          join public.price_lists pl on pl.id = pli.price_list_id
         where pl.organization_id = o.id and pl.is_default
           and pli.article_id = a.id and pli.min_quantity = 1 and pli.valid_from <= current_date
         order by pli.valid_from desc
         limit 1) as default_price
  from public.organizations o
  join public.articles a
    on a.tenant_id = o.tenant_id
   and (a.organization_id is null or a.organization_id = o.id);

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------
create trigger touch before update on public.units              for each row execute function private.touch_updated_at();
create trigger touch before update on public.article_categories for each row execute function private.touch_updated_at();
create trigger touch before update on public.taxes              for each row execute function private.touch_updated_at();
create trigger touch before update on public.article_families   for each row execute function private.touch_updated_at();
create trigger touch before update on public.articles           for each row execute function private.touch_updated_at();
create trigger touch before update on public.article_taxes      for each row execute function private.touch_updated_at();
create trigger touch before update on public.article_packagings for each row execute function private.touch_updated_at();
create trigger touch before update on public.article_barcodes   for each row execute function private.touch_updated_at();
create trigger touch before update on public.price_lists        for each row execute function private.touch_updated_at();
create trigger touch before update on public.price_list_items   for each row execute function private.touch_updated_at();

create trigger log after insert or update or delete on public.articles           for each row execute function private.log_change();
create trigger log after insert or update or delete on public.article_taxes      for each row execute function private.log_change('articles', 'article_id');
create trigger log after insert or update or delete on public.article_packagings for each row execute function private.log_change('articles', 'article_id');
create trigger log after insert or update or delete on public.article_families   for each row execute function private.log_change();
create trigger log after insert or update or delete on public.price_lists        for each row execute function private.log_change();
create trigger log after insert or update or delete on public.price_list_items   for each row execute function private.log_change('price_lists', 'price_list_id');

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.units              enable row level security;
alter table public.article_categories enable row level security;
alter table public.taxes              enable row level security;
alter table public.article_families   enable row level security;
alter table public.articles           enable row level security;
alter table public.article_taxes      enable row level security;
alter table public.article_packagings enable row level security;
alter table public.article_barcodes   enable row level security;
alter table public.price_lists        enable row level security;
alter table public.price_list_items   enable row level security;

-- units, taxes: global rows readable by all; a tenant's own rows by its members.
create policy read on public.units for select to authenticated
  using (tenant_id is null or tenant_id in (select private.user_tenant_ids()));
create policy write_member on public.units for all to authenticated
  using (tenant_id in (select private.user_tenant_ids()))
  with check (tenant_id in (select private.user_tenant_ids()));

create policy read on public.article_categories for select to authenticated
  using (tenant_id is null or tenant_id in (select private.user_tenant_ids()));
create policy write_member on public.article_categories for all to authenticated
  using (tenant_id in (select private.user_tenant_ids()))
  with check (tenant_id in (select private.user_tenant_ids()));

create policy read on public.taxes for select to authenticated
  using (tenant_id is null or tenant_id in (select private.user_tenant_ids()));
create policy write_member on public.taxes for all to authenticated
  using (tenant_id in (select private.user_tenant_ids()))
  with check (tenant_id in (select private.user_tenant_ids()));

create policy member_all on public.article_families for all to authenticated
  using (tenant_id in (select private.user_tenant_ids()))
  with check (tenant_id in (select private.user_tenant_ids()));

-- articles: shared ones to every tenant member; a company's own to that company.
create policy member_all on public.articles for all to authenticated
  using (tenant_id in (select private.user_tenant_ids())
         and (organization_id is null or organization_id in (select private.user_org_ids())))
  with check (tenant_id in (select private.user_tenant_ids())
              and (organization_id is null or organization_id in (select private.user_org_ids())));

-- children follow their article (the subquery is itself filtered by RLS)
create policy member_all on public.article_taxes for all to authenticated
  using (article_id in (select id from public.articles))
  with check (article_id in (select id from public.articles));
create policy member_all on public.article_packagings for all to authenticated
  using (article_id in (select id from public.articles))
  with check (article_id in (select id from public.articles));
create policy member_all on public.article_barcodes for all to authenticated
  using (tenant_id in (select private.user_tenant_ids()) and article_id in (select id from public.articles))
  with check (tenant_id in (select private.user_tenant_ids()) and article_id in (select id from public.articles));

create policy member_all on public.price_lists for all to authenticated
  using (organization_id in (select private.user_org_ids()))
  with check (organization_id in (select private.user_org_ids()));
create policy member_all on public.price_list_items for all to authenticated
  using (price_list_id in (select id from public.price_lists))
  with check (price_list_id in (select id from public.price_lists));
