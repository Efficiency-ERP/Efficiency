-- =====================================================================
-- V1, AI reading of documents. Design: docs/slices/slice-ai.md
-- Files kept with documents, what the AI read, and the supplier's wording
-- remembered. Nothing here calls the AI: the app's server does.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Files: a private bucket. Path: <who added it>/<random name>.<ext>
-- (not the company: it can be found or corrected after the upload)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/webp']);

-- ---------------------------------------------------------------------
-- attachments: a file, with or without a document. Without: it waits in
-- "À classer". Deleting a draft sends its file back there.
-- The company may be unknown at first: only the person who added the file
-- sees it, until the reading or a user gives the company.
-- ---------------------------------------------------------------------
create table public.attachments (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  organization_id  uuid references public.organizations(id) on delete cascade,   -- null = not known yet
  document_id      uuid references public.documents(id) on delete set null,
  storage_path     text not null unique,
  file_name        text not null,
  mime_type        text not null,
  size_bytes       int  not null check (size_bytes > 0),
  sha256           text not null,                    -- same file already added: warning
  check (document_id is null or organization_id is not null)
);
create index on public.attachments (organization_id);
create index on public.attachments (sha256);
create index on public.attachments (created_by) where organization_id is null;
create index on public.attachments (document_id);

-- The file itself never changes. Its company can, while it has no document.
-- Once its document is issued (or cancelled), the file stays with it.
create or replace function private.attachments_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' and old.document_id is not null
     and (tg_op = 'DELETE' or new.document_id is distinct from old.document_id)
     and exists (select 1 from public.organizations where id = old.organization_id)
     and exists (select 1 from public.documents where id = old.document_id and status <> 'draft') then
    raise exception 'attachments: the file of an issued document is kept';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if new.storage_path not like new.created_by::text || '/%' then
      raise exception 'attachments: a file is stored in the folder of the person who adds it';
    end if;
  else
    if (new.created_by, new.storage_path, new.mime_type, new.size_bytes, new.sha256)
         is distinct from (old.created_by, old.storage_path, old.mime_type, old.size_bytes, old.sha256) then
      raise exception 'attachments: a file cannot be changed, add another one';
    end if;
    if new.organization_id is distinct from old.organization_id
       and (new.organization_id is null or old.document_id is not null) then
      raise exception 'attachments: the company of a file changes only while it has no document';
    end if;
  end if;
  if new.document_id is not null
     and (select organization_id from public.documents where id = new.document_id) is distinct from new.organization_id then
    raise exception 'attachments: the file and the document must be in the same company';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.attachments
  for each row execute function private.attachments_guard();
create trigger touch before update on public.attachments
  for each row execute function private.touch_updated_at();
create trigger log after insert or update or delete on public.attachments
  for each row execute function private.log_change();

alter table public.attachments enable row level security;
create policy member_all on public.attachments for all to authenticated
  using (organization_id in (select private.user_org_ids())
         or (organization_id is null and created_by = (select auth.uid())))
  with check (organization_id in (select private.user_org_ids())
         or (organization_id is null and created_by = (select auth.uid())));

-- Stored files. Added in one's own folder; then read by whoever sees the row.
-- Removed before its row, unless the document is issued. A file without a row
-- (upload cut short) belongs to the person who sent it.
create or replace function private.attachment_exists(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attachments where storage_path = p_path)
$$;
create policy attachments_add on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments'
         and (exists (select 1 from public.attachments a where a.storage_path = objects.name)
              or ((storage.foldername(name))[1] = (select auth.uid())::text and not private.attachment_exists(name))));
create policy attachments_remove on storage.objects for delete to authenticated
  using (bucket_id = 'attachments'
         and (exists (select 1 from public.attachments a left join public.documents d on d.id = a.document_id
                       where a.storage_path = objects.name and coalesce(d.status, 'draft') = 'draft')
              or ((storage.foldername(name))[1] = (select auth.uid())::text and not private.attachment_exists(name))));

-- ---------------------------------------------------------------------
-- ai_readings: one row per attempt. Written by the app's server only
-- (service role), read by those who see the file. Kept when the file is
-- deleted, for the count. Its company is the file's.
-- ---------------------------------------------------------------------
create table public.ai_readings (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id),          -- given by the server
  updated_at       timestamptz not null default now(),
  organization_id  uuid references public.organizations(id) on delete cascade,   -- null = not known yet
  attachment_id    uuid references public.attachments(id) on delete set null,
  status           text not null default 'running' check (status in ('running','done','unusable','failed')),
  pages            int  not null check (pages > 0),
  credits          int  not null default 0,          -- pages counted, set by trigger
  usage            jsonb,                            -- tokens per model, for the real cost
  result           jsonb,                            -- what was read, the decisions and their probabilities
  error            text
);
create index on public.ai_readings (organization_id, created_at);
create index on public.ai_readings (attachment_id);

-- One credit per page of a finished reading. Free: a failed or unusable
-- file, and the first "Relire" of a file.
create or replace function private.ai_readings_credits()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.credits := case when (select count(*) from public.ai_readings r
                               where r.attachment_id = new.attachment_id and r.id <> new.id
                                 and r.status = 'done') = 1
                        then 0 else new.pages end;
  elsif new.status <> 'done' then
    new.credits := 0;
  end if;
  return new;
end $$;
create trigger credits before insert or update of status on public.ai_readings
  for each row execute function private.ai_readings_credits();
create trigger touch before update on public.ai_readings
  for each row execute function private.touch_updated_at();

alter table public.ai_readings enable row level security;
create policy read on public.ai_readings for select to authenticated
  using (organization_id in (select private.user_org_ids())
         or (organization_id is null and created_by = (select auth.uid())));

-- The company found or corrected on a file is also its readings'.
create or replace function private.ai_readings_follow_file()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.ai_readings set organization_id = new.organization_id where attachment_id = new.id;
  return null;
end $$;
create trigger readings_follow after update of organization_id on public.attachments
  for each row when (new.organization_id is distinct from old.organization_id)
  execute function private.ai_readings_follow_file();

-- ---------------------------------------------------------------------
-- Documents: where they come from, and what the paper says on each line
-- ---------------------------------------------------------------------
alter table public.documents
  add column origin text not null default 'manual' check (origin in ('manual','ai','import','generated'));

alter table public.document_lines
  add column printed_code  text,                     -- the other party's code on their document
  add column printed_label text;                     -- and their wording

-- ---------------------------------------------------------------------
-- supplier_article_refs: several codes and wordings per article. The same
-- code and wording of a supplier mean one article: the latest choice wins.
-- ---------------------------------------------------------------------
-- Lower case, no accents, no punctuation: "Lait 1/2 écr." = "LAIT 1 2 ECR".
create or replace function private.normalize_label(p_text text)
returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(regexp_replace(
           translate(lower(p_text), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'),
           '[[:space:][:punct:]]+', ' ', 'g')), '')
$$;

alter table public.supplier_article_refs
  add column normalized_label text generated always as (private.normalize_label(raw_label)) stored,
  drop constraint supplier_article_refs_supplier_id_article_id_key;
create index on public.supplier_article_refs (supplier_id, article_id);
create unique index supplier_article_refs_meaning_key on public.supplier_article_refs
  (supplier_id, (lower(coalesce(supplier_code, ''))), (coalesce(normalized_label, '')))
  where supplier_code is not null or normalized_label is not null;

-- When a supplier's document is validated, what it printed is remembered
-- for the articles chosen.
create or replace function private.learn_supplier_refs()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.supplier_article_refs (tenant_id, supplier_id, article_id, supplier_code, raw_label)
  select distinct on (lower(coalesce(x.code, '')), coalesce(private.normalize_label(x.label), ''))
         o.tenant_id, new.contact_id, x.article_id, x.code, x.label
    from (select l.article_id, l.position, nullif(btrim(l.printed_code), '') as code,
                 nullif(btrim(l.printed_label), '') as label
            from public.document_lines l
           where l.document_id = new.id and l.article_id is not null) x
    join public.organizations o on o.id = new.organization_id
   where x.code is not null or private.normalize_label(x.label) is not null
   order by lower(coalesce(x.code, '')), coalesce(private.normalize_label(x.label), ''), x.position
  on conflict (supplier_id, (lower(coalesce(supplier_code, ''))), (coalesce(normalized_label, '')))
     where supplier_code is not null or normalized_label is not null
  do update set article_id = excluded.article_id
     where supplier_article_refs.article_id <> excluded.article_id;
  return null;
end $$;
create trigger learn_supplier_refs after update of status on public.documents
  for each row when (old.status = 'draft' and new.status = 'issued'
                     and new.flow = 'purchase' and new.contact_id is not null)
  execute function private.learn_supplier_refs();

-- ---------------------------------------------------------------------
-- Printed or calculated amounts. A component with the method 'printed'
-- brings an amount to what the paper says; its value is the printed amount
-- and computed_amount the difference:
--   charge on a line       the line's net amount
--   tax on the document    the total of that tax (lines included)
--   charge on the document the total to pay
-- Without one, the amount is calculated as before.
-- ---------------------------------------------------------------------
alter table public.price_components
  drop constraint price_components_method_check,
  add constraint price_components_method_check check (method in ('percent','fixed','printed')),
  add constraint price_components_printed_check
    check (method <> 'printed' or type = 'charge' or (type = 'tax' and line_id is null));
create unique index price_components_printed_key on public.price_components
  (document_id, line_id, tax_id) nulls not distinct where method = 'printed';

-- A printed amount belongs to its paper: a document made from another one
-- is calculated. Only the lines of a credit note keep it.
create or replace function private.printed_component_copy()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('efficiency.copying', true), '') = 'on'
     and (new.line_id is null
          or (select subtype from public.documents where id = new.document_id) is distinct from 'credit_note') then
    return null;
  end if;
  return new;
end $$;
create trigger printed_copy before insert on public.price_components
  for each row when (new.method = 'printed') execute function private.printed_component_copy();

-- recalc_document (slice 4): the printed amounts, and a compounding tax of
-- the document enters the base of the next one. Otherwise unchanged.
create or replace function private.recalc_document(p_document uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d          public.documents;
  v_fx       numeric;
  lp         record;
  c          record;
  v_running  numeric;
  v_compound numeric;
  v_amt      numeric;
  v_base     numeric;
  t_net      numeric := 0;
  t_disc     numeric := 0;
  t_chg      numeric := 0;
  t_tax      numeric := 0;
  t_gap      numeric := 0;
  v_lines    numeric;
begin
  select * into d from public.documents where id = p_document;
  if d.id is null or not private.document_is_calculated(d.kind, d.subtype) then
    return;
  end if;
  insert into public.document_financials (document_id, currency)
  values (d.id, (select base_currency from public.organizations where id = d.organization_id))
  on conflict (document_id) do nothing;
  select exchange_rate into v_fx from public.document_financials where document_id = d.id;

  for lp in
    select p.id, l.id as line_id, l.base_quantity as quantity, p.unit_price, p.price_base_quantity
      from public.document_lines l
      join public.document_line_prices p on p.line_id = l.id
     where l.document_id = d.id
  loop
    v_running  := lp.quantity * lp.unit_price / coalesce(lp.price_base_quantity, 1);
    v_compound := 0;
    for c in
      select pc.*, coalesce(t.compounding, false) as compounding
        from public.price_components pc
        left join public.taxes t on t.id = pc.tax_id
       where pc.line_id = lp.line_id and pc.state <> 'disabled'
       order by (pc.type = 'tax'), (pc.method = 'printed'), pc.sequence, pc.created_at
    loop
      if c.type in ('discount','charge') then
        v_base := v_running;
        v_amt  := case when c.state = 'manual' then c.computed_amount
                       when c.method = 'percent' then v_base * c.value / 100
                       when c.method = 'printed' then c.value - v_running
                       else c.value end;
        v_amt  := case when c.type = 'discount' and c.state <> 'manual' then -abs(v_amt) else v_amt end;
        v_running := v_running + v_amt;
        if c.type = 'discount' then t_disc := t_disc - v_amt; else t_chg := t_chg + v_amt; end if;
      else
        v_base := v_running + v_compound;
        v_amt  := case when c.state = 'manual' then c.computed_amount
                       when c.method = 'percent' then v_base * c.value / 100
                       else c.value * lp.quantity end;
        if c.compounding then v_compound := v_compound + v_amt; end if;
        t_tax := t_tax + v_amt;
      end if;
      update public.price_components
         set base_amount = round(v_base, 3), computed_amount = v_amt, computed_amount_base = v_amt * v_fx
       where id = c.id;
    end loop;
    update public.document_line_prices
       set net_amount = v_running, net_amount_base = v_running * v_fx
     where id = lp.id;
    t_net := t_net + v_running;
  end loop;

  -- document-level taxes: fixed, a rate of the net total (plus the
  -- compounding taxes before it), or the printed amount less what the lines
  -- already carry of that tax
  v_compound := 0;
  for c in
    select pc.*, coalesce(t.compounding, false) as compounding, t.rate
      from public.price_components pc
      join public.taxes t on t.id = pc.tax_id
     where pc.document_id = d.id and pc.line_id is null and pc.state <> 'disabled' and pc.type = 'tax'
     order by pc.sequence, pc.created_at
  loop
    -- FODEC held by the lines is part of the VAT base too
    select t_net + v_compound + coalesce(sum(x.computed_amount), 0) into v_base
      from public.price_components x
      join public.taxes xt on xt.id = x.tax_id and xt.compounding
     where x.document_id = d.id and x.line_id is not null and x.type = 'tax'
       and x.state <> 'disabled' and x.sequence < c.sequence;
    if c.method = 'printed' and c.state <> 'manual' then
      select sum(x.computed_amount) into v_lines from public.price_components x
       where x.document_id = d.id and x.line_id is not null and x.tax_id = c.tax_id and x.state <> 'disabled';
      v_amt  := c.value - coalesce(v_lines, 0);
      v_base := case when v_lines is not null then 0              -- the lines hold the base
                     when c.rate > 0 then c.value * 100 / c.rate
                     else v_base end;
    else
      v_amt := case when c.state = 'manual' then c.computed_amount
                    when c.method = 'percent' then v_base * c.value / 100
                    else c.value end;
    end if;
    if c.compounding then v_compound := v_compound + v_amt; end if;
    update public.price_components
       set base_amount = round(v_base, 3), computed_amount = v_amt, computed_amount_base = v_amt * v_fx
     where id = c.id;
    t_tax := t_tax + v_amt;
  end loop;

  -- the printed total: the difference is a line of its own, outside the
  -- net and the taxes
  for c in
    select pc.* from public.price_components pc
     where pc.document_id = d.id and pc.line_id is null and pc.state <> 'disabled'
       and pc.type = 'charge' and pc.method = 'printed'
  loop
    t_gap := c.value - round(t_net, 3) - round(t_tax, 3);
    update public.price_components
       set base_amount = round(t_net, 3) + round(t_tax, 3), computed_amount = t_gap, computed_amount_base = t_gap * v_fx
     where id = c.id;
  end loop;

  update public.document_financials
     set total_net       = round(t_net, 3),
         total_discounts = round(t_disc, 3),
         total_charges   = round(t_chg, 3),
         total_tax       = round(t_tax, 3),
         total           = round(t_net, 3) + round(t_tax, 3) + t_gap,
         total_base      = round((round(t_net, 3) + round(t_tax, 3) + t_gap) * v_fx, 3)
   where document_id = d.id;
end $$;

-- ---------------------------------------------------------------------
-- amount_choices: what to keep by default for a supplier's (or customer's)
-- documents of one type, when the paper and the calculation differ a little.
-- ---------------------------------------------------------------------
create table public.amount_choices (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  contact_id       uuid not null references public.contacts(id) on delete cascade,
  kind             text not null check (kind in ('quote','order','stock','invoice')),
  subtype          text,
  lines            text not null default 'calculated' check (lines in ('printed','calculated')),
  taxes            text not null default 'calculated' check (taxes in ('printed','calculated')),
  total            text not null default 'calculated' check (total in ('printed','calculated')),
  unique nulls not distinct (organization_id, contact_id, kind, subtype)
);
create index on public.amount_choices (contact_id);
create trigger same_tenant before insert or update on public.amount_choices
  for each row execute function private.contact_terms_same_tenant();
create trigger touch before update on public.amount_choices
  for each row execute function private.touch_updated_at();
create trigger log after insert or update or delete on public.amount_choices
  for each row execute function private.log_change();
alter table public.amount_choices enable row level security;
create policy member_all on public.amount_choices for all to authenticated
  using (organization_id in (select private.user_org_ids()))
  with check (organization_id in (select private.user_org_ids()));

-- ---------------------------------------------------------------------
-- Receiving a supplier invoice (slice 4), on the delivery date printed on
-- it instead of today. Otherwise unchanged.
-- ---------------------------------------------------------------------
drop function public.issue_and_receive_invoice(uuid, jsonb);
drop function public.receive_invoice(uuid, jsonb);
create or replace function public.receive_invoice(p_invoice uuid, p_received jsonb default '{}', p_date date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  d       public.documents;
  l       record;
  v_new   uuid;
  v_rem   numeric;
  v_done  jsonb := '{}';       -- per article: received quantity not yet matched to a line
  v_left  numeric;
  v_date  date;
begin
  select * into d from public.documents where id = p_invoice for update;
  if d.id is null or d.kind <> 'invoice' or d.subtype is not null or d.flow <> 'purchase'
     or coalesce(private.org_role(d.organization_id), 'none') not in ('admin','member') then
    raise exception 'documents: not found';
  end if;
  if d.status <> 'issued' then
    raise exception 'documents: only an issued document can be continued';
  end if;

  -- the day given, unless it is to come or one of the articles moved since
  if p_date is null or p_date > current_date or exists (
       select 1 from public.stock_movements m
        where m.organization_id = d.organization_id and m.date > p_date
          and m.article_id in (select article_id from public.document_lines where document_id = d.id)) then
    v_date := current_date;
  else
    v_date := p_date;
  end if;

  insert into public.documents (organization_id, kind, subtype, flow, contact_id, date)
  values (d.organization_id, 'stock', 'receipt', 'purchase', d.contact_id, v_date)
  returning id into v_new;
  insert into public.document_financials (document_id, currency, exchange_rate)
  select v_new, f.currency, f.exchange_rate from public.document_financials f where f.document_id = d.id;

  perform set_config('efficiency.copying', 'on', true);
  for l in
    select * from public.document_lines
     where document_id = d.id and article_id is not null and private.article_is_stocked(article_id)
     order by position, created_at
  loop
    v_left := coalesce((v_done->>l.article_id::text)::numeric, private.invoice_received_quantity(d.id, l.article_id));
    v_rem  := greatest(l.base_quantity - v_left, 0);
    v_done := v_done || jsonb_build_object(l.article_id::text, greatest(v_left - l.base_quantity, 0));
    if coalesce(p_received, '{}') ? l.id::text then
      continue when coalesce((p_received->>l.id::text)::numeric, 0) <= 0;
      perform private.copy_line(v_new, l.position, l.id, (p_received->>l.id::text)::numeric, null, true);
    else
      continue when v_rem <= 0;
      perform private.copy_line(v_new, l.position, l.id, v_rem, null, l.packaging_id is null);
    end if;
  end loop;
  perform set_config('efficiency.copying', 'off', true);

  if not exists (select 1 from public.document_lines where document_id = v_new) then
    delete from public.documents where id = v_new;
    return null;
  end if;
  insert into public.document_links (from_document_id, to_document_id, type)
  values (v_new, d.id, 'moves_stock_for');
  insert into public.document_links (from_document_id, to_document_id, type)
  select v_new, b.to_document_id, 'fulfils'
    from public.document_links b
    join public.documents o on o.id = b.to_document_id and o.kind = 'order'
   where b.from_document_id = d.id and b.type = 'bills';
  perform public.issue_document(v_new);
  return v_new;
end $$;

create or replace function public.issue_and_receive_invoice(p_invoice uuid, p_received jsonb default '{}', p_date date default null)
returns text language plpgsql set search_path = '' as $$
declare
  v_number  text;
begin
  v_number := public.issue_invoice(p_invoice, false);
  perform public.receive_invoice(p_invoice, p_received, p_date);
  return v_number;
end $$;

revoke execute on function public.receive_invoice(uuid, jsonb, date), public.issue_and_receive_invoice(uuid, jsonb, date) from anon, public;
grant execute on function public.receive_invoice(uuid, jsonb, date), public.issue_and_receive_invoice(uuid, jsonb, date) to authenticated;

grant execute on all functions in schema private to authenticated;
