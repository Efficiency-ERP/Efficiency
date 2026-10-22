-- ============================================
-- 23 INTERCO INVOICES ARE BOOKED ON BOTH SIDES
--
-- An interco invoice (supabase/22-organization-contact-link.sql) used to
-- exist only in the organization that recorded it. Now the other
-- organization confirms it, and that writes its own copy: A's sale
-- I-2609-00001 to B becomes B's purchase I-2609-00001 from A, and the other
-- way round. The copy points at the original through mirror_of_document_id.
--
-- Every interco invoice number belongs to the seller's sequence: B's copy
-- keeps A's number like any supplier invoice, and a purchase B records first
-- draws its number from A's sequence (the app calls next_document_number
-- for A), so A's copy can carry it too.
--
-- Each organization has its own catalogue, so the copy's lines are tied to
-- the receiving organization's own articles by a person, from suggestions.
-- article_links remembers each verified pair for the next invoice.
-- ============================================

-- ---- Numbers: ours are unique per organization, a supplier's per supplier ----
--
-- unique (organization_id, number) covered every document, including
-- purchase invoices, whose number is the supplier's. B's own sale
-- I-2609-00001 and A's I-2609-00001 booked in B would collide, and so would
-- two external suppliers who both number "F-001".
-- Found by its columns rather than its name: the live table was created by
-- 13-document-merge.sql, not 01-schema.sql.
do $$
declare
  v_name text;
begin
  for v_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.documents'::regclass
      and c.contype = 'u'
      and (select array_agg(a.attname::text order by a.attname)
             from unnest(c.conkey) k join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k)
          = array['number', 'organization_id']
  loop
    execute format('alter table documents drop constraint %I', v_name);
  end loop;
end;
$$;

create unique index if not exists documents_own_number_unique
  on documents (organization_id, number)
  where not (kind = 'invoice' and direction = 'out');

create unique index if not exists documents_supplier_number_unique
  on documents (organization_id, counterparty_id, number)
  where kind = 'invoice' and direction = 'out';

-- next_document_number is SECURITY DEFINER and never checked who asks, so
-- any signed-in user could advance any organization's counter. An interco
-- purchase now draws from the seller's sequence on purpose; that is still
-- only allowed for an organization of the caller's own group.
create or replace function next_document_number(p_org_id uuid, p_prefix text)
returns text as $$
declare
  v_period text := to_char(current_date, 'YYMM');
  v_next int;
begin
  if not exists (select 1 from public.user_organization_ids() o where o = p_org_id) then
    raise exception 'next_document_number: not an organization of your group' using errcode = '42501';
  end if;

  insert into document_counters (organization_id, prefix, period, next_number)
  values (p_org_id, p_prefix, v_period, 2)
  on conflict (organization_id, prefix, period)
  do update set next_number = document_counters.next_number + 1
  returning next_number - 1 into v_next;

  return p_prefix || '-' || v_period || '-' || lpad(v_next::text, 5, '0');
end;
$$ language plpgsql security definer set search_path = public;

-- ---- The link between an invoice and its copy on the other side ----

alter table documents
  add column if not exists mirror_of_document_id uuid references documents(id) on delete restrict;

-- Booked once on the other side, never twice.
create unique index if not exists documents_one_mirror_per_document
  on documents (mirror_of_document_id)
  where mirror_of_document_id is not null;

-- The copy must be exactly the other side of the original. SECURITY INVOKER:
-- the caller must be able to see the original, which RLS allows only within
-- their own group.
create or replace function public.documents_mirror_check()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_source documents;
  v_receiver uuid;
  v_issuer_entry uuid;
  v_counterpart uuid;
begin
  if new.mirror_of_document_id is null then
    return new;
  end if;

  select * into v_source from documents where id = new.mirror_of_document_id;
  if not found then
    raise exception 'mirror: original invoice not found' using errcode = '23503';
  end if;

  if new.kind <> 'invoice' or v_source.kind <> 'invoice' then
    raise exception 'mirror: only invoices are booked on the other side' using errcode = '23514';
  end if;
  if v_source.mirror_of_document_id is not null then
    raise exception 'mirror: % is itself a copy; its original is already booked', v_source.number using errcode = '23514';
  end if;
  if new.subtype is distinct from v_source.subtype
     or new.direction = v_source.direction
     or new.flow = v_source.flow then
    raise exception 'mirror: must be the same type of invoice, from the other side' using errcode = '23514';
  end if;
  if new.number <> v_source.number then
    raise exception 'mirror: must keep the number % of the original', v_source.number using errcode = '23514';
  end if;
  if coalesce((new.totals->>'total_incl_tax')::numeric, 0) <> coalesce((v_source.totals->>'total_incl_tax')::numeric, 0) then
    raise exception 'mirror: total must match the original %', v_source.number using errcode = '23514';
  end if;

  -- The original's counterparty is the receiving organization's entry, and
  -- the copy's counterparty is the issuing organization's entry.
  select internal_organization_id into v_receiver from contacts where id = v_source.counterparty_id;
  select id into v_issuer_entry from contacts where internal_organization_id = v_source.organization_id;
  if v_receiver is null or v_receiver = v_source.organization_id then
    raise exception 'mirror: % is not an interco invoice', v_source.number using errcode = '23514';
  end if;
  if new.organization_id <> v_receiver or new.counterparty_id is distinct from v_issuer_entry then
    raise exception 'mirror: must be booked by the counterparty of %, against its issuer', v_source.number using errcode = '23514';
  end if;

  -- A correction corrects the other side of the original it corrects: the
  -- original's copy, or what the original is itself a copy of.
  if v_source.source_document_id is not null and v_source.subtype in ('credit', 'debit') then
    select coalesce(d.mirror_of_document_id, (select m.id from documents m where m.mirror_of_document_id = d.id))
      into v_counterpart
      from documents d where d.id = v_source.source_document_id;
    if v_counterpart is null then
      raise exception 'mirror: book the original invoice on this side first' using errcode = '23514';
    end if;
    if new.source_document_id is distinct from v_counterpart then
      raise exception 'mirror: must correct the other side of the original invoice' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists documents_mirror_check_trigger on documents;
create trigger documents_mirror_check_trigger
  before insert on documents
  for each row execute function public.documents_mirror_check();

-- ---- Remembered article matches between sister organizations ----

create table if not exists article_links (
  source_article_id uuid not null references articles(id) on delete cascade,
  target_organization_id uuid not null references organizations(id) on delete cascade,
  target_article_id uuid not null references articles(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (source_article_id, target_organization_id)
);

create or replace function public.article_links_check()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_source_org uuid;
  v_target_org uuid;
begin
  select organization_id into v_source_org from articles where id = new.source_article_id;
  select organization_id into v_target_org from articles where id = new.target_article_id;
  if v_target_org is distinct from new.target_organization_id then
    raise exception 'article link: the article must belong to the organization it is linked for' using errcode = '23514';
  end if;
  if v_source_org = v_target_org then
    raise exception 'article link: both articles belong to the same organization' using errcode = '23514';
  end if;
  if (select tenant_id from organizations where id = v_source_org)
     is distinct from (select tenant_id from organizations where id = v_target_org) then
    raise exception 'article link: the organizations are not in the same group' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists article_links_check_trigger on article_links;
create trigger article_links_check_trigger
  before insert or update on article_links
  for each row execute function public.article_links_check();

alter table article_links enable row level security;

drop policy if exists "Users can view article links" on article_links;
drop policy if exists "Users can create article links" on article_links;
drop policy if exists "Users can update article links" on article_links;

create policy "Users can view article links"
  on article_links for select
  to authenticated
  using (target_organization_id in (select public.user_organization_ids()));

create policy "Users can create article links"
  on article_links for insert
  to authenticated
  with check (
    target_organization_id in (select public.user_organization_ids())
    and exists (select 1 from articles a where a.id = source_article_id
                  and a.organization_id in (select public.user_organization_ids()))
  );

create policy "Users can update article links"
  on article_links for update
  to authenticated
  using (target_organization_id in (select public.user_organization_ids()))
  with check (target_organization_id in (select public.user_organization_ids()));

grant select, insert, update on article_links to authenticated;
