-- =====================================================================
-- V1 · 002 CONTACTS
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
  price_list_id                 uuid,   -- FK added in 003 (price_lists)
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
