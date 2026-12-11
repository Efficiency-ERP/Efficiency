-- =====================================================================
-- V1 · a company's identity lives on its contact.
--
-- Every company points to exactly one contact (organizations.contact_id)
-- that holds its name, tax and registry ids, address, phone, email and
-- bank details. Contacts belong to the group, so a company's contact is
-- visible to its sister companies: sales between them need nothing more,
-- and contacts.internal_organization_id goes.
--
-- The organization keeps what is company-specific: legal form, logo,
-- convention, currency, VAT status, fiscal year, stamp duty, settings.
--
-- A company's contact can be edited only by that company's admins, and
-- cannot be deactivated or deleted while the company exists.
--
-- Test data is reset, never converted: organizations must be empty when
-- this runs (contact_id is not null). On preview the demo seed is wiped
-- first and re-run after.
-- =====================================================================

-- ---------------------------------------------------------------------
-- organizations: identity columns → contact_id
-- ---------------------------------------------------------------------
alter table public.organizations
  drop column legal_name,
  drop column trade_name,
  drop column tax_id,
  drop column registry_id,
  drop column address,
  drop column phone,
  drop column email,
  add column contact_id uuid not null unique references public.contacts(id) on delete restrict;

-- The company's contact must be in the company's group.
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

-- ---------------------------------------------------------------------
-- contacts: no internal_organization_id; a company's contact stays active
-- ---------------------------------------------------------------------
alter table public.contacts drop column internal_organization_id;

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

-- Company contacts the user may not change: those of the group's companies
-- where the user is not admin (role member, or none).
create or replace function private.locked_company_contact_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select o.contact_id from public.organizations o
   where o.tenant_id in (select private.user_tenant_ids())
     and o.id not in (select private.admin_org_ids())
$$;
grant execute on function private.locked_company_contact_ids() to authenticated;

-- Members still read and add contacts; updating and deleting a company's
-- own contact needs that company's admin.
drop policy member_all on public.contacts;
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
