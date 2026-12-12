-- =====================================================================
-- V1 · SLICE 2 — quotes, orders, delivery notes, returns, stock
--
-- One migration for the whole slice. While the slice is under test this
-- file is edited in place and preview is rebuilt from it; once the slice
-- is approved it is locked (supabase/migrations/locked.sha256) and never
-- edited again. Record of decisions: docs/slices/slice-2.md.
--
-- Source: V1 model, Schema tab, "Documents" and "Stock". A table gets a
-- column only when the slice that uses it arrives; columns left for later
-- slices are listed at each table. Deviations are marked DEVIATION.
--
-- Rules carried here:
--   · Only stock documents move stock; quotes and orders never do.
--   · Stock is valued at weighted average cost; negative stock is allowed
--     (a warning on screen) and keeps the last known cost.
--   · A number is given at issue; issued documents cannot be edited.
--   · Delivery notes and returns hold a unit price, printed, never
--     calculated: no discounts, taxes or totals (the invoice calculates).
--   · A customer discount never applies to a returnable (deposit) line.
-- =====================================================================

-- ---------------------------------------------------------------------
-- document_series: numbering per company and document type, restarting
-- every month. Created on first issue; numbers look like BL2612-0001.
-- ---------------------------------------------------------------------
create table public.document_series (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  kind             text not null check (kind in ('quote','order','invoice','expense','stock')),
  subtype          text,
  prefix           text not null,
  period           text not null default 'month' check (period in ('month','year')),
  current_period   text not null default '',
  next_number      int  not null default 1 check (next_number > 0),
  unique nulls not distinct (organization_id, kind, subtype)
);

-- ---------------------------------------------------------------------
-- documents: one header for every kind.
-- Later slices add: supplier_number (purchases); service_period_start/end
-- (invoicing); merchant_name, schedule_id, schedule_period (expenses);
-- origin, ai_extraction (AI reading).
-- ---------------------------------------------------------------------
create table public.documents (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  organization_id  uuid not null references public.organizations(id) on delete restrict,
  kind             text not null check (kind in ('quote','order','invoice','expense','stock')),
  subtype          text,
  flow             text not null default 'sale' check (flow in ('sale','purchase','internal')),
  series_id        uuid references public.document_series(id) on delete restrict,
  number           text,
  status           text not null default 'draft' check (status in ('draft','issued','cancelled')),
  date             date not null default current_date,
  contact_id       uuid references public.contacts(id) on delete restrict,
  issued_by        uuid references public.users(id) on delete set null,
  issued_at        timestamptz,
  check (
       (kind = 'quote'   and (subtype is null or subtype = 'proforma'))
    or (kind = 'order'   and subtype is null)
    or (kind = 'invoice' and (subtype is null or subtype in ('credit_note','debit_note')))
    or (kind = 'expense' and subtype is null)
    or (kind = 'stock'   and subtype in ('delivery','receipt','client_return','supplier_return',
                                         'correction','returnable_back','production'))
  ),
  check ((status = 'draft') = (number is null) or status = 'cancelled'),
  unique (series_id, number)
);
create index on public.documents (organization_id, kind, status, date desc);
create index on public.documents (contact_id);

-- ---------------------------------------------------------------------
-- document_lines
-- Later slices add: counted_quantity, account_id (stock: inventory and
-- corrections); category_id (accounting).
-- ---------------------------------------------------------------------
create table public.document_lines (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  created_by     uuid references public.users(id) default auth.uid(),
  updated_at     timestamptz not null default now(),
  document_id    uuid not null references public.documents(id) on delete cascade,
  position       int  not null default 0,
  article_id     uuid references public.articles(id) on delete restrict,   -- empty = free text
  description    text not null default '',
  unit_id        uuid references public.units(id),
  quantity       public.qty3 not null check (quantity > 0),
  base_quantity  public.qty3 not null default 0,     -- set by trigger: in the article's base unit
  packaging_id   uuid references public.article_packagings(id) on delete restrict,
  direction      text check (direction in ('in','out'))                    -- stock documents only
);
create index on public.document_lines (document_id, position);
create index on public.document_lines (article_id);
create index on public.document_lines (packaging_id);

-- ---------------------------------------------------------------------
-- document_line_prices: the price of a line.
-- Quotes, orders, invoices: priced and calculated.
-- DEVIATION (agreed 12 Dec): delivery notes and customer returns also hold
-- the unit price (printed, never calculated: net_amount stays empty).
-- Later slices add: account_id (expenses).
-- ---------------------------------------------------------------------
create table public.document_line_prices (
  id                   uuid primary key default gen_random_uuid(),
  created_at           timestamptz not null default now(),
  created_by           uuid references public.users(id) default auth.uid(),
  updated_at           timestamptz not null default now(),
  line_id              uuid not null unique references public.document_lines(id) on delete cascade,
  unit_price           public.money3 not null default 0 check (unit_price >= 0),   -- excl. tax, per base unit
  price_base_quantity  public.qty3 check (price_base_quantity > 0),                -- "per 100 kg"
  unit_cost            public.money3,         -- average cost at issue, for margin
  net_amount           public.money3,         -- excl. tax, unrounded per line; empty when not calculated
  net_amount_base      public.money3
);

-- ---------------------------------------------------------------------
-- price_components: discounts, charges and taxes of a line (or of the
-- whole document when line_id is empty).
-- Later slices add: vat_deductible (purchases).
-- ---------------------------------------------------------------------
create table public.price_components (
  id                    uuid primary key default gen_random_uuid(),
  created_at            timestamptz not null default now(),
  created_by            uuid references public.users(id) default auth.uid(),
  updated_at            timestamptz not null default now(),
  document_id           uuid not null references public.documents(id) on delete cascade,
  line_id               uuid references public.document_lines(id) on delete cascade,
  type                  text not null check (type in ('discount','charge','tax')),
  tax_id                uuid references public.taxes(id) on delete restrict,
  code                  text not null,
  reason                text,
  method                text not null check (method in ('percent','fixed')),
  value                 numeric(18,4) not null,             -- rate or amount
  base_amount           public.money3 not null default 0,   -- what the rate applied to
  sequence              int  not null default 100,
  computed_amount       numeric(18,6) not null default 0,   -- unrounded; totals are rounded
  computed_amount_base  numeric(18,6) not null default 0,
  state                 text not null default 'applied' check (state in ('applied','disabled','manual')),
  origin                text not null default 'user' check (origin in ('default','user','ai')),
  override_reason       text,
  check ((type = 'tax') = (tax_id is not null))
);
create index on public.price_components (document_id);
create index on public.price_components (line_id);
create index on public.price_components (tax_id);

-- ---------------------------------------------------------------------
-- document_financials: currency, terms and rounded totals.
-- On delivery notes and returns only the currency is used; totals stay empty.
-- Later slices add: due_date (invoicing); printed_total_* (purchases).
-- ---------------------------------------------------------------------
create table public.document_financials (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  document_id      uuid not null unique references public.documents(id) on delete cascade,
  currency         text not null default 'TND' references public.currencies(code),
  exchange_rate    public.fx6 not null default 1 check (exchange_rate > 0),
  payment_terms    text,
  total_net        public.money3,
  total_discounts  public.money3,
  total_charges    public.money3,
  total_tax        public.money3,
  total            public.money3,
  total_base       public.money3
);

-- ---------------------------------------------------------------------
-- document_deliveries: transport details of a delivery note. Editable
-- after issue (filled in when the goods arrive).
-- DEVIATION (agreed 12 Dec): the driver is a contact (an employee or a
-- carrier), not free text. The address is a text copy, filled from the
-- customer's delivery or billing address, so a printed note never changes.
-- ---------------------------------------------------------------------
create table public.document_deliveries (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  created_by        uuid references public.users(id) default auth.uid(),
  updated_at        timestamptz not null default now(),
  document_id       uuid not null unique references public.documents(id) on delete cascade,
  driver_contact_id uuid references public.contacts(id) on delete restrict,
  vehicle           text,
  delivery_address  text,
  received_by       text,
  delivered_at      timestamptz
);
create index on public.document_deliveries (driver_contact_id);

-- ---------------------------------------------------------------------
-- document_links: from = the newer document, to = the one it comes from.
--   derived_from: order → quote, return → delivery note
--   fulfils:      delivery note → order
-- Later slices add: the types bills, corrects, moves_stock_for and the
-- column amount (invoicing).
-- ---------------------------------------------------------------------
create table public.document_links (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  created_by        uuid references public.users(id) default auth.uid(),
  updated_at        timestamptz not null default now(),
  from_document_id  uuid not null references public.documents(id) on delete cascade,
  to_document_id    uuid not null references public.documents(id) on delete restrict,
  type              text not null check (type in ('derived_from','fulfils')),
  check (from_document_id <> to_document_id),
  unique (from_document_id, to_document_id, type)
);
create index on public.document_links (to_document_id);

-- ---------------------------------------------------------------------
-- stock_movements: written only by the database, from issued stock
-- documents. Signed quantity in the base unit.
-- ---------------------------------------------------------------------
create table public.stock_movements (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  created_by          uuid references public.users(id) default auth.uid(),
  updated_at          timestamptz not null default now(),
  organization_id     uuid not null references public.organizations(id) on delete restrict,
  article_id          uuid not null references public.articles(id) on delete restrict,
  date                date not null,
  quantity            public.qty3 not null check (quantity <> 0),
  contact_id          uuid references public.contacts(id) on delete restrict,
  unit_cost           public.money3 not null,
  value               public.money3 not null,
  reason              text not null check (reason in ('sale','purchase','client_return','supplier_return',
                                                      'correction','returnable_back','production','opening')),
  document_id         uuid not null references public.documents(id) on delete restrict,
  document_line_id    uuid not null references public.document_lines(id) on delete restrict,
  quantity_after      public.qty3 not null,
  value_after         public.money3 not null,
  average_cost_after  public.money3 not null
);
create index on public.stock_movements (organization_id, article_id, date, created_at);
create index on public.stock_movements (document_id);
create index on public.stock_movements (document_line_id);
create index on public.stock_movements (contact_id);
create index on public.stock_movements (article_id);

-- stock_balances: one row per company and article, kept by the database.
-- Later slices add: stock_settings (minimum quantity, stock slice).
create table public.stock_balances (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.users(id) default auth.uid(),
  updated_at       timestamptz not null default now(),
  organization_id  uuid not null references public.organizations(id) on delete restrict,
  article_id       uuid not null references public.articles(id) on delete restrict,
  quantity         public.qty3 not null default 0,
  value            public.money3 not null default 0,
  average_cost     public.money3 not null default 0,
  unique (organization_id, article_id)
);
create index on public.stock_balances (article_id);

-- returnable_balances: containers held per contact, netted.
-- Positive = the contact holds ours; negative = we hold theirs.
create view public.returnable_balances with (security_invoker = true) as
select m.organization_id, m.contact_id, m.article_id, -sum(m.quantity)::public.qty3 as quantity
  from public.stock_movements m
  join public.articles a on a.id = m.article_id
 where a.returnable and m.contact_id is not null
 group by m.organization_id, m.contact_id, m.article_id
having sum(m.quantity) <> 0;

-- =====================================================================
-- Integrity triggers
-- =====================================================================

-- Writes by issue_document / cancel_document / recalculation set this flag
-- for the transaction; everything else follows the draft-only rule.
create or replace function private.doc_write_mode()
returns bool language sql stable set search_path = '' as $$
  select coalesce(current_setting('efficiency.doc_write', true), '') = 'on'
$$;

-- documents: drafts only are edited or deleted; status, number and series
-- change only through issue_document / cancel_document.
create or replace function private.documents_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if private.doc_write_mode() then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    new.status := 'draft'; new.number := null; new.series_id := null;
    new.issued_at := null; new.issued_by := null;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'documents: only a draft can be deleted';
    end if;
    return old;
  end if;
  if old.status <> 'draft' then
    raise exception 'documents: an issued or cancelled document cannot be changed';
  end if;
  if new.status is distinct from old.status or new.number is distinct from old.number
     or new.series_id is distinct from old.series_id or new.issued_at is distinct from old.issued_at
     or new.issued_by is distinct from old.issued_by then
    raise exception 'documents: use issue_document or cancel_document to change the status';
  end if;
  if new.organization_id <> old.organization_id or new.kind <> old.kind
     or new.subtype is distinct from old.subtype then
    raise exception 'documents: company and document type cannot change';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.documents
  for each row execute function private.documents_guard();

-- The contact must be in the company's tenant.
create or replace function private.documents_same_tenant()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.contact_id is not null and
     (select tenant_id from public.contacts where id = new.contact_id)
     is distinct from (select tenant_id from public.organizations where id = new.organization_id) then
    raise exception 'documents: contact is not in the company''s tenant';
  end if;
  return new;
end $$;
create trigger same_tenant before insert or update of contact_id, organization_id on public.documents
  for each row execute function private.documents_same_tenant();

-- The driver must be a contact of the same tenant.
create or replace function private.document_deliveries_same_tenant()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.driver_contact_id is not null and
     (select tenant_id from public.contacts where id = new.driver_contact_id)
     is distinct from (select o.tenant_id from public.documents d
                         join public.organizations o on o.id = d.organization_id
                        where d.id = new.document_id) then
    raise exception 'document_deliveries: driver is not in the company''s tenant';
  end if;
  return new;
end $$;
create trigger same_tenant before insert or update of driver_contact_id, document_id on public.document_deliveries
  for each row execute function private.document_deliveries_same_tenant();

-- Children of a document change only while it is a draft.
create or replace function private.document_children_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r        jsonb := to_jsonb(coalesce(new, old));
  v_doc    uuid;
  v_status text;
begin
  if private.doc_write_mode() then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'document_line_prices' then
    select l.document_id into v_doc from public.document_lines l where l.id = (r->>'line_id')::uuid;
  else
    v_doc := (r->>'document_id')::uuid;
  end if;
  select status into v_status from public.documents where id = v_doc;
  -- null: the document itself is being deleted (cascade)
  if v_status is not null and v_status <> 'draft' then
    raise exception '%: the document is issued or cancelled and cannot be changed', tg_table_name;
  end if;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update or delete on public.document_lines
  for each row execute function private.document_children_guard();
create trigger guard before insert or update or delete on public.document_line_prices
  for each row execute function private.document_children_guard();
create trigger guard before insert or update or delete on public.price_components
  for each row execute function private.document_children_guard();
create trigger guard before insert or update or delete on public.document_financials
  for each row execute function private.document_children_guard();

-- Is this article kept in stock? Its stock account (its own, else its
-- category's): services and expenses have none and never go on a stock document.
create or replace function private.article_is_stocked(p_article uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(a.stock_account_number, c.stock_account_number) is not null
                     from public.articles a
                     join public.article_categories c on c.id = a.category_id
                    where a.id = p_article), false)
$$;

-- document_lines: article in reach of the company, unit, base quantity,
-- and the direction stock documents need.
create or replace function private.document_lines_prepare()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  d  public.documents;
  a  public.articles;
  p  public.article_packagings;
begin
  select * into d from public.documents where id = new.document_id;
  if new.article_id is not null then
    select * into a from public.articles where id = new.article_id;
    if a.tenant_id <> (select tenant_id from public.organizations where id = d.organization_id)
       or (a.organization_id is not null and a.organization_id <> d.organization_id) then
      raise exception 'document_lines: article is not in this company''s catalogue';
    end if;
    new.unit_id := coalesce(new.unit_id, a.base_unit_id);
    if new.description = '' then new.description := a.name; end if;
  end if;
  if new.packaging_id is not null then
    select * into p from public.article_packagings where id = new.packaging_id;
    if p.article_id is distinct from new.article_id then
      raise exception 'document_lines: packaging belongs to another article';
    end if;
    new.base_quantity := new.quantity * p.units_per_package;
  else
    new.base_quantity := new.quantity;
  end if;
  if d.kind = 'stock' and new.article_id is not null and not private.article_is_stocked(new.article_id) then
    raise exception 'document_lines: % is not kept in stock (service or expense)', a.name;
  end if;
  if d.kind = 'stock' then
    new.direction := coalesce(new.direction, case d.subtype
      when 'delivery' then 'out' when 'supplier_return' then 'out'
      when 'receipt' then 'in' when 'client_return' then 'in' when 'returnable_back' then 'in' end);
    if new.direction is null then
      raise exception 'document_lines: a % line needs a direction (in or out)', d.subtype;
    end if;
  else
    new.direction := null;
  end if;
  return new;
end $$;
create trigger prepare before insert or update on public.document_lines
  for each row execute function private.document_lines_prepare();

-- =====================================================================
-- Prices and calculation
-- =====================================================================

-- The price of an article for a customer: the customer's price list,
-- else the company's default list; the best quantity break at that date.
create or replace function public.default_unit_price(
  p_organization uuid, p_contact uuid, p_article uuid,
  p_quantity numeric default 1, p_date date default current_date)
returns public.money3 language sql stable set search_path = '' as $$
  select pli.price
    from public.price_list_items pli
    join public.price_lists pl on pl.id = pli.price_list_id
   where pl.organization_id = p_organization
     and pli.article_id = p_article
     and pli.min_quantity <= greatest(p_quantity, 1)
     and pli.valid_from <= p_date
     and (pl.id = (select ct.price_list_id from public.contact_terms ct
                    where ct.organization_id = p_organization and ct.contact_id = p_contact)
          or pl.is_default)
   order by (pl.id = (select ct.price_list_id from public.contact_terms ct
                       where ct.organization_id = p_organization and ct.contact_id = p_contact)) desc nulls last,
            pli.min_quantity desc, pli.valid_from desc
   limit 1
$$;

-- Is this document calculated (quote, order, invoice)?
create or replace function private.document_is_priced(p_kind text)
returns bool language sql immutable set search_path = '' as $$
  select p_kind in ('quote','order','invoice')
$$;

-- Default components of a new priced line: the customer's discount (never
-- on a returnable) and the article's sales taxes (VAT skipped when the
-- customer is exempt or suspended; stamp duty is a document tax, invoicing).
create or replace function private.line_price_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  l   public.document_lines;
  d   public.documents;
  a   public.articles;
  ct  public.contact_terms;
begin
  if coalesce(current_setting('efficiency.copying', true), '') = 'on' then
    return null;                                   -- derive_document copies the source's components
  end if;
  select * into l from public.document_lines where id = new.line_id;
  select * into d from public.documents where id = l.document_id;
  if not private.document_is_priced(d.kind) or d.flow <> 'sale' or l.article_id is null then
    return null;
  end if;
  select * into a from public.articles where id = l.article_id;
  select * into ct from public.contact_terms
   where organization_id = d.organization_id and contact_id = d.contact_id;

  if coalesce(ct.discount_percent, 0) > 0 and not a.returnable then
    insert into public.price_components (document_id, line_id, type, code, method, value, sequence, origin)
    values (d.id, l.id, 'discount', 'REMISE-CLIENT', 'percent', ct.discount_percent, 10, 'default');
  end if;

  insert into public.price_components (document_id, line_id, type, tax_id, code, method, value, sequence, origin)
  select d.id, l.id, 'tax', t.id, t.code, t.method, coalesce(t.rate, t.fixed_amount), t.sequence, 'default'
    from public.article_taxes at
    join public.taxes t on t.id = at.tax_id
   where at.article_id = l.article_id and at.flow = 'sales'
     and t.kind <> 'stamp_duty'
     and t.valid_from <= d.date and (t.valid_to is null or t.valid_to > d.date)
     and not (t.kind = 'vat' and coalesce(ct.vat_exemption, 'none') <> 'none');
  return null;
end $$;
create trigger defaults after insert on public.document_line_prices
  for each row execute function private.line_price_defaults();

-- Recalculate a priced document. Prices are per base unit (as in the
-- price lists), so a line's gross is base_quantity × unit_price
-- (÷ price_base_quantity for "per 100 kg"). Per line, discounts and charges in
-- sequence give the net amount; taxes apply to the net plus the
-- compounding taxes before them (FODEC in the VAT base). Line amounts stay
-- unrounded; the totals are rounded to 3 decimals.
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
begin
  select * into d from public.documents where id = p_document;
  if d.id is null or not private.document_is_priced(d.kind) then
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
       order by pc.sequence, pc.created_at
    loop
      if c.type in ('discount','charge') then
        v_base := v_running;
        v_amt  := case when c.state = 'manual' then c.computed_amount
                       when c.method = 'percent' then v_base * c.value / 100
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

  -- document-level taxes (fixed, or a rate of the net total)
  for c in
    select pc.* from public.price_components pc
     where pc.document_id = d.id and pc.line_id is null and pc.state <> 'disabled' and pc.type = 'tax'
     order by pc.sequence, pc.created_at
  loop
    v_amt := case when c.state = 'manual' then c.computed_amount
                  when c.method = 'percent' then t_net * c.value / 100
                  else c.value end;
    update public.price_components
       set base_amount = round(t_net, 3), computed_amount = v_amt, computed_amount_base = v_amt * v_fx
     where id = c.id;
    t_tax := t_tax + v_amt;
  end loop;

  update public.document_financials
     set total_net       = round(t_net, 3),
         total_discounts = round(t_disc, 3),
         total_charges   = round(t_chg, 3),
         total_tax       = round(t_tax, 3),
         total           = round(t_net, 3) + round(t_tax, 3),
         total_base      = round((round(t_net, 3) + round(t_tax, 3)) * v_fx, 3)
   where document_id = d.id;
end $$;

-- Any change to lines, prices or components recalculates the document once
-- (the recalculation's own writes run one level deeper and are skipped).
create or replace function private.recalc_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r      jsonb := to_jsonb(coalesce(new, old));
  v_doc  uuid;
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  if tg_table_name = 'document_line_prices' then
    select document_id into v_doc from public.document_lines where id = (r->>'line_id')::uuid;
  else
    v_doc := (r->>'document_id')::uuid;
  end if;
  if v_doc is not null then
    perform private.recalc_document(v_doc);
  end if;
  return null;
end $$;
create trigger recalc after insert or update or delete on public.document_lines
  for each row execute function private.recalc_trigger();
create trigger recalc after insert or update or delete on public.document_line_prices
  for each row execute function private.recalc_trigger();
create trigger recalc after insert or update or delete on public.price_components
  for each row execute function private.recalc_trigger();
create trigger recalc after update of exchange_rate on public.document_financials
  for each row execute function private.recalc_trigger();

-- =====================================================================
-- Stock
-- =====================================================================

-- One movement: updates the balance at weighted average cost.
-- p_cost: the cost of the movement; empty = the current average cost.
-- Negative stock keeps the last known cost.
create or replace function private.apply_stock_movement(
  p_org uuid, p_article uuid, p_date date, p_quantity numeric, p_cost numeric,
  p_contact uuid, p_reason text, p_document uuid, p_line uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b        public.stock_balances;
  v_last   date;
  v_cost   numeric;
  v_value  numeric;
  v_q      numeric;
  v_v      numeric;
  v_avg    numeric;
begin
  select max(date) into v_last from public.stock_movements
   where organization_id = p_org and article_id = p_article;
  if v_last > p_date then
    raise exception 'stock: % already has a movement on % (after %)',
      (select name from public.articles where id = p_article), v_last, p_date;
  end if;

  insert into public.stock_balances (organization_id, article_id) values (p_org, p_article)
  on conflict (organization_id, article_id) do nothing;
  select * into b from public.stock_balances
   where organization_id = p_org and article_id = p_article for update;

  v_cost  := coalesce(p_cost, b.average_cost);
  v_value := round(p_quantity * v_cost, 3);
  v_q     := b.quantity + p_quantity;

  if v_q > 0 then
    if p_quantity < 0 then
      v_v   := b.value + v_value;
      -- out at average cost leaves it unchanged; out at another cost (an
      -- entry being reversed) moves it back
      v_avg := case when p_cost is null then b.average_cost else round(v_v / v_q, 3) end;
    else
      v_v   := b.value + v_value;
      v_avg := round(v_v / v_q, 3);
    end if;
  else
    -- zero or negative stock: value follows the last known cost
    v_avg   := case when p_quantity > 0 and v_cost > 0 then v_cost else b.average_cost end;
    v_v     := round(v_q * v_avg, 3);
    v_value := v_v - b.value;
  end if;

  insert into public.stock_movements
    (organization_id, article_id, date, quantity, contact_id, unit_cost, value, reason,
     document_id, document_line_id, quantity_after, value_after, average_cost_after)
  values
    (p_org, p_article, p_date, p_quantity, p_contact, round(v_cost, 3), v_value, p_reason,
     p_document, p_line, v_q, v_v, v_avg);

  update public.stock_balances
     set quantity = v_q, value = v_v, average_cost = v_avg
   where id = b.id;
end $$;

-- The movements of an issued stock document.
create or replace function private.post_stock_document(p_document uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d  public.documents;
  l  record;
  v_reason text;
begin
  select * into d from public.documents where id = p_document;
  v_reason := case d.subtype
    when 'delivery' then 'sale' when 'receipt' then 'purchase' else d.subtype end;
  for l in
    select dl.*, p.unit_price, p.price_base_quantity
      from public.document_lines dl
      left join public.document_line_prices p on p.line_id = dl.id
     where dl.document_id = d.id and dl.article_id is not null
     order by dl.position, dl.created_at
  loop
    perform private.apply_stock_movement(
      d.organization_id, l.article_id, d.date,
      case when l.direction = 'out' then -l.base_quantity else l.base_quantity end,
      -- goods in by correction enter at the line's price; everything else at average cost
      case when l.direction = 'in' and d.subtype = 'correction' and l.unit_price is not null
           then l.unit_price / coalesce(l.price_base_quantity, 1) end,
      d.contact_id, v_reason, d.id, l.id);
  end loop;
end $$;

-- =====================================================================
-- Actions called by the screens
-- =====================================================================

-- Issue a draft: number it, recalculate it, move stock. Returns the number.
create or replace function public.issue_document(p_document uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d         public.documents;
  s         public.document_series;
  v_period  text;
  v_last    date;
  v_number  text;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or coalesce(private.org_role(d.organization_id), 'none') not in ('admin','member') then
    raise exception 'documents: not found';
  end if;
  if d.status <> 'draft' then
    raise exception 'documents: only a draft can be issued';
  end if;
  if not exists (select 1 from public.document_lines where document_id = d.id) then
    raise exception 'documents: add at least one line before issuing';
  end if;
  if d.contact_id is null and (d.kind in ('quote','order','invoice')
     or d.subtype in ('delivery','client_return','returnable_back','receipt','supplier_return')) then
    raise exception 'documents: choose a contact before issuing';
  end if;

  perform set_config('efficiency.doc_write', 'on', true);
  perform private.recalc_document(d.id);

  insert into public.document_series (organization_id, kind, subtype, prefix)
  values (d.organization_id, d.kind, d.subtype,
          case d.kind when 'quote' then 'DV' when 'order' then 'BC' when 'invoice' then
                 case d.subtype when 'credit_note' then 'AV' when 'debit_note' then 'ND' else 'FA' end
               when 'expense' then 'DP'
               else case d.subtype when 'delivery' then 'BL' when 'client_return' then 'BR'
                                   when 'returnable_back' then 'RC' when 'receipt' then 'BE'
                                   when 'supplier_return' then 'RF' when 'correction' then 'AJ'
                                   else 'PR' end end)
  on conflict (organization_id, kind, subtype) do nothing;
  select * into s from public.document_series
   where organization_id = d.organization_id and kind = d.kind and subtype is not distinct from d.subtype
   for update;

  select max(date) into v_last from public.documents where series_id = s.id and status <> 'draft';
  if v_last > d.date then
    raise exception 'documents: the date % is before the last issued % (%)', d.date, s.prefix, v_last;
  end if;

  v_period := to_char(d.date, case s.period when 'year' then 'YY' else 'YYMM' end);
  if s.current_period <> v_period then
    s.current_period := v_period; s.next_number := 1;
  end if;
  v_number := s.prefix || v_period || '-' || lpad(s.next_number::text, 4, '0');
  update public.document_series
     set current_period = s.current_period, next_number = s.next_number + 1
   where id = s.id;

  update public.documents
     set status = 'issued', number = v_number, series_id = s.id,
         issued_at = now(), issued_by = auth.uid()
   where id = d.id;

  -- margin: the average cost at issue on priced lines
  update public.document_line_prices p
     set unit_cost = b.average_cost
    from public.document_lines l
    join public.stock_balances b on b.article_id = l.article_id and b.organization_id = d.organization_id
   where p.line_id = l.id and l.document_id = d.id and private.document_is_priced(d.kind);

  if d.kind = 'stock' then
    perform private.post_stock_document(d.id);
  end if;

  perform set_config('efficiency.doc_write', 'off', true);
  return v_number;
end $$;

-- Cancel an issued quote, order or stock document (a draft is deleted
-- instead). An issued stock document is reversed by opposite movements at
-- the same cost, dated today. An order with issued delivery notes is
-- cancelled only after them. Issued invoices and notes cannot be cancelled.
create or replace function public.cancel_document(p_document uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d  public.documents;
  m  record;
begin
  select * into d from public.documents where id = p_document for update;
  if d.id is null or coalesce(private.org_role(d.organization_id), 'none') not in ('admin','member') then
    raise exception 'documents: not found';
  end if;
  if d.status = 'cancelled' then
    raise exception 'documents: already cancelled';
  end if;
  if d.status = 'draft' then
    raise exception 'documents: a draft is deleted, not cancelled';
  end if;
  if d.kind = 'order' and exists (
       select 1 from public.document_links k
         join public.documents x on x.id = k.from_document_id
        where k.to_document_id = d.id and k.type = 'fulfils' and x.status = 'issued') then
    raise exception 'documents: cancel the delivery notes of this order first';
  end if;
  if d.kind = 'invoice' and d.status = 'issued' then
    raise exception 'documents: an issued invoice cannot be cancelled; make a credit note';
  end if;

  perform set_config('efficiency.doc_write', 'on', true);
  if d.kind = 'stock' and d.status = 'issued' then
    for m in
      select * from public.stock_movements where document_id = d.id order by created_at
    loop
      perform private.apply_stock_movement(
        m.organization_id, m.article_id, greatest(current_date, d.date), -m.quantity, m.unit_cost,
        m.contact_id, m.reason, d.id, m.document_line_id);
    end loop;
  end if;
  update public.documents set status = 'cancelled' where id = d.id;
  perform set_config('efficiency.doc_write', 'off', true);
end $$;

-- Start a new draft from a document: quote → order, order → delivery note,
-- delivery note → customer return or returned containers. Lines, prices and
-- (for priced targets) components are copied; an order's delivery takes
-- only what is still to deliver. Stock documents take stock articles only:
-- a customer return the goods, a containers return the returnables.
-- Runs with the caller's rights.
create or replace function public.derive_document(
  p_from uuid, p_kind text, p_subtype text default null)
returns uuid language plpgsql set search_path = '' as $$
declare
  src      public.documents;
  v_new    uuid;
  l        record;
  v_qty    numeric;
  v_line   uuid;
  v_link   text;
begin
  select * into src from public.documents where id = p_from;
  if src.id is null then
    raise exception 'documents: not found';
  end if;
  if src.status <> 'issued' then
    raise exception 'documents: only an issued document can be continued';
  end if;
  v_link := case when src.kind = 'order' and p_kind = 'stock' and p_subtype = 'delivery'
                 then 'fulfils' else 'derived_from' end;

  insert into public.documents (organization_id, kind, subtype, flow, contact_id)
  values (src.organization_id, p_kind, p_subtype, src.flow, src.contact_id)
  returning id into v_new;

  insert into public.document_financials (document_id, currency, exchange_rate, payment_terms)
  select v_new, f.currency, f.exchange_rate, f.payment_terms
    from public.document_financials f where f.document_id = src.id;

  perform set_config('efficiency.copying', 'on', true);
  for l in
    select dl.*, p.unit_price, p.price_base_quantity
      from public.document_lines dl
      left join public.document_line_prices p on p.line_id = dl.id
     where dl.document_id = src.id
     order by dl.position, dl.created_at
  loop
    -- stock documents carry stock articles only (no free text, services or
    -- expenses); crates go back on a returnable_back, goods on a client_return
    continue when p_kind = 'stock' and not private.article_is_stocked(l.article_id);
    continue when p_subtype = 'returnable_back'
              and not (select a.returnable from public.articles a where a.id = l.article_id);
    continue when p_subtype = 'client_return'
              and (select a.returnable from public.articles a where a.id = l.article_id);
    v_qty := l.quantity;
    if v_link = 'fulfils' and l.article_id is not null then
      -- already delivered for this article by issued deliveries of this order
      v_qty := v_qty - coalesce((
        select sum(dl2.quantity)
          from public.document_links k
          join public.documents d2 on d2.id = k.from_document_id and d2.status = 'issued'
          join public.document_lines dl2 on dl2.document_id = d2.id
         where k.to_document_id = src.id and k.type = 'fulfils'
           and dl2.article_id = l.article_id
           and dl2.packaging_id is not distinct from l.packaging_id), 0);
    end if;
    continue when v_qty <= 0;

    insert into public.document_lines (document_id, position, article_id, description, unit_id, quantity, packaging_id)
    values (v_new, l.position, l.article_id, l.description, l.unit_id, v_qty, l.packaging_id)
    returning id into v_line;

    if l.unit_price is not null and (private.document_is_priced(p_kind)
       or p_subtype in ('delivery','client_return')) then
      insert into public.document_line_prices (line_id, unit_price, price_base_quantity)
      values (v_line, l.unit_price, l.price_base_quantity);
      if private.document_is_priced(p_kind) then
        insert into public.price_components
          (document_id, line_id, type, tax_id, code, reason, method, value, sequence, state, origin, override_reason)
        select v_new, v_line, pc.type, pc.tax_id, pc.code, pc.reason, pc.method, pc.value, pc.sequence,
               pc.state, pc.origin, pc.override_reason
          from public.price_components pc where pc.line_id = l.id;
      end if;
    end if;
  end loop;

  if private.document_is_priced(p_kind) then
    insert into public.price_components
      (document_id, line_id, type, tax_id, code, reason, method, value, sequence, state, origin, override_reason)
    select v_new, null, pc.type, pc.tax_id, pc.code, pc.reason, pc.method, pc.value, pc.sequence,
           pc.state, pc.origin, pc.override_reason
      from public.price_components pc where pc.document_id = src.id and pc.line_id is null;
  end if;
  perform set_config('efficiency.copying', 'off', true);

  if not exists (select 1 from public.document_lines where document_id = v_new) then
    raise exception 'documents: nothing to copy to this document';
  end if;

  insert into public.document_links (from_document_id, to_document_id, type)
  values (v_new, src.id, v_link);

  perform private.recalc_document(v_new);
  return v_new;
end $$;

-- =====================================================================
-- Triggers, logs, RLS
-- =====================================================================
create trigger touch before update on public.document_series      for each row execute function private.touch_updated_at();
create trigger touch before update on public.documents            for each row execute function private.touch_updated_at();
create trigger touch before update on public.document_lines       for each row execute function private.touch_updated_at();
create trigger touch before update on public.document_line_prices for each row execute function private.touch_updated_at();
create trigger touch before update on public.price_components     for each row execute function private.touch_updated_at();
create trigger touch before update on public.document_financials  for each row execute function private.touch_updated_at();
create trigger touch before update on public.document_deliveries  for each row execute function private.touch_updated_at();
create trigger touch before update on public.document_links       for each row execute function private.touch_updated_at();
create trigger touch before update on public.stock_balances       for each row execute function private.touch_updated_at();

create trigger log after insert or update or delete on public.documents           for each row execute function private.log_change();
create trigger log after insert or update or delete on public.document_lines      for each row execute function private.log_change('documents', 'document_id');
create trigger log after insert or update or delete on public.document_deliveries for each row execute function private.log_change('documents', 'document_id');

alter table public.document_series      enable row level security;
alter table public.documents            enable row level security;
alter table public.document_lines       enable row level security;
alter table public.document_line_prices enable row level security;
alter table public.price_components     enable row level security;
alter table public.document_financials  enable row level security;
alter table public.document_deliveries  enable row level security;
alter table public.document_links       enable row level security;
alter table public.stock_movements      enable row level security;
alter table public.stock_balances       enable row level security;

-- Series, movements and balances are written by the database only.
create policy read on public.document_series for select to authenticated
  using (organization_id in (select private.user_org_ids()));
create policy read on public.stock_movements for select to authenticated
  using (organization_id in (select private.user_org_ids()));
create policy read on public.stock_balances for select to authenticated
  using (organization_id in (select private.user_org_ids()));

create policy read on public.documents for select to authenticated
  using (organization_id in (select private.user_org_ids()));
create policy insert_member on public.documents for insert to authenticated
  with check (organization_id in (select private.user_org_ids()));
create policy update_member on public.documents for update to authenticated
  using (organization_id in (select private.user_org_ids()))
  with check (organization_id in (select private.user_org_ids()));
create policy delete_draft on public.documents for delete to authenticated
  using (organization_id in (select private.user_org_ids()) and status = 'draft');

-- children follow their document (the subquery is itself filtered by RLS)
create policy member_all on public.document_lines for all to authenticated
  using (document_id in (select id from public.documents))
  with check (document_id in (select id from public.documents));
create policy member_all on public.document_line_prices for all to authenticated
  using (line_id in (select id from public.document_lines))
  with check (line_id in (select id from public.document_lines));
create policy member_all on public.price_components for all to authenticated
  using (document_id in (select id from public.documents))
  with check (document_id in (select id from public.documents));
create policy member_all on public.document_financials for all to authenticated
  using (document_id in (select id from public.documents))
  with check (document_id in (select id from public.documents));
create policy member_all on public.document_deliveries for all to authenticated
  using (document_id in (select id from public.documents))
  with check (document_id in (select id from public.documents));
create policy member_all on public.document_links for all to authenticated
  using (from_document_id in (select id from public.documents) and to_document_id in (select id from public.documents))
  with check (from_document_id in (select id from public.documents) and to_document_id in (select id from public.documents));

grant execute on all functions in schema private to authenticated;
revoke execute on function public.issue_document(uuid), public.cancel_document(uuid),
  public.derive_document(uuid, text, text), public.default_unit_price(uuid, uuid, uuid, numeric, date)
  from anon, public;
grant execute on function public.issue_document(uuid), public.cancel_document(uuid),
  public.derive_document(uuid, text, text), public.default_unit_price(uuid, uuid, uuid, numeric, date)
  to authenticated;
