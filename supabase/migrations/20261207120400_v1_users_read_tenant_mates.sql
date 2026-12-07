-- =====================================================================
-- V1 · fix: users can read the names of the people in their group.
-- The read policy looked up public.memberships, whose own policy only
-- shows a plain member their own rows, so members saw only themselves
-- (the activity log then showed "Système" for everyone else).
-- The lookup now runs in a security-definer helper, like the others.
-- =====================================================================

create or replace function private.tenant_mate_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct m.user_id from public.memberships m
   where m.tenant_id in (select private.user_tenant_ids())
$$;

drop policy read on public.users;
create policy read on public.users for select to authenticated using (
  id = (select auth.uid())
  or id in (select private.tenant_mate_ids()));
