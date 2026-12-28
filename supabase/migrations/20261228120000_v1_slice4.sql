-- =====================================================================
-- V1 · SLICE 4 — purchases: supplier orders, goods receipts, supplier
-- returns, supplier invoices, credit and debit notes
--
-- One migration for the whole slice. While the slice is under test this
-- file is edited in place and preview is rebuilt from it; once the slice
-- is approved it is locked (supabase/migrations/locked.sha256) and never
-- edited again. Record of decisions: docs/slices/slice-4.md.
--
-- Source: V1 model, Schema tab "Documents", Review tab "Purchases journey".
-- Slices 1 to 3 are locked: what this slice changes in them is listed in
-- their own docs/slices files, "Changes after lock".
--
-- Rules carried here:
--   · Purchases use the sales tables with flow = purchase, and their own
--     number series.
--   · A goods receipt is priced and calculated: stock enters at its cost
--     (after discounts, with FODEC and non-deductible VAT). A supplier
--     invoice at another price never changes the stock value.
--   · A supplier invoice keeps the supplier's number (once per supplier)
--     and date; our own number follows the day it is recorded.
--   · A supplier invoice or note recorded by mistake can be cancelled
--     (DEVIATION, agreed 28 Dec); a customer invoice still cannot.
--   · Returnables come in from a supplier at zero value.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------
-- Each flow has its own numbers: a supplier invoice must not take one of
-- our customer invoice numbers.
alter table public.document_series
  add column flow text not null default 'sale' check (flow in ('sale','purchase','internal')),
  drop constraint document_series_organization_id_kind_subtype_key,
  add constraint document_series_type_key unique nulls not distinct (organization_id, kind, subtype, flow);

alter table public.documents
  add constraint documents_flow_matches_type check (
        (kind <> 'stock' or subtype not in ('delivery','client_return') or flow = 'sale')
    and (kind <> 'stock' or subtype not in ('receipt','supplier_return') or flow = 'purchase'));

-- An order that will never be fully delivered or received: what is left is no
-- longer awaited. Set and cleared by close_order.
alter table public.documents
  add column closed_at timestamptz,
  add constraint documents_closed_is_order check (closed_at is null or (kind = 'order' and status <> 'draft'));

-- One live document per supplier number (compared without case or spaces at
-- the ends). issue_document gives the readable message; this is the guarantee.
create unique index documents_supplier_number_key on public.documents
  (organization_id, contact_id, coalesce(subtype, ''), lower(btrim(external_number)))
  where kind = 'invoice' and flow = 'purchase' and status = 'issued' and btrim(external_number) <> '';

-- false: the VAT is not recovered and is part of the cost.
alter table public.price_components
  add column vat_deductible bool not null default true;

-- The total printed on the supplier's invoice, compared with ours.
alter table public.document_financials
  add column printed_total public.money3;

-- FODEC and stamp duty are also printed on supplier invoices.
update public.taxes set applies_to = 'both'
 where tenant_id is null and code in ('TN-FODEC-1','TN-TIMBRE');

-- ---------------------------------------------------------------------
-- supplier_article_refs: a supplier's own code and wording for an article,
-- printed on our orders to that supplier.
-- Later slices add: normalized_label, ambiguous, times_confirmed,
-- last_seen_at (AI reading); expense_account_number (accounting).
-- ---------------------------------------------------------------------
create table public.supplier_article_refs (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  created_by     uuid references public.users(id) default auth.uid(),
  updated_at     timestamptz not null default now(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  supplier_id    uuid not null references public.contacts(id) on delete cascade,
  article_id     uuid not null references public.articles(id) on delete cascade,
  supplier_code  text,
  raw_label      text,
  unique (supplier_id, article_id)
);
create index on public.supplier_article_refs (tenant_id);
create index on public.supplier_article_refs (article_id);

create or replace function private.supplier_article_refs_same_tenant()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select tenant_id from public.contacts where id = new.supplier_id) is distinct from new.tenant_id
     or (select tenant_id from public.articles where id = new.article_id) is distinct from new.tenant_id then
    raise exception 'supplier_article_refs: supplier and article must be in the same tenant';
  end if;
  return new;
end $$;
create trigger same_tenant before insert or update on public.supplier_article_refs
  for each row execute function private.supplier_article_refs_same_tenant();
create trigger touch before update on public.supplier_article_refs
  for each row execute function private.touch_updated_at();
create trigger log after insert or update or delete on public.supplier_article_refs
  for each row execute function private.log_change();

alter table public.supplier_article_refs enable row level security;
create policy member_all on public.supplier_article_refs for all to authenticated
  using (tenant_id in (select private.user_tenant_ids()) and article_id in (select id from public.articles))
  with check (tenant_id in (select private.user_tenant_ids()) and article_id in (select id from public.articles));

-- =====================================================================
-- Lines and prices
-- =====================================================================

-- Is this document calculated? As before (quote, order, invoice), plus the
-- goods receipt: its net cost values the stock.
create or replace function private.document_is_calculated(p_kind text, p_subtype text)
returns bool language sql immutable set search_path = '' as $$
  select private.document_is_priced(p_kind) or (p_kind = 'stock' and p_subtype = 'receipt')
$$;

-- An exempt company recovers no VAT: every purchase VAT is part of the cost.
create or replace function private.component_vat_deductible()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.vat_deductible and new.type = 'tax' and exists (
       select 1 from public.documents d
         join public.organizations o on o.id = d.organization_id
         join public.taxes t on t.id = new.tax_id
        where d.id = new.document_id and d.flow = 'purchase' and o.vat_status = 'exempt' and t.kind = 'vat') then
    new.vat_deductible := false;
  end if;
  return new;
end $$;
create trigger vat_deductible before insert or update on public.price_components
  for each row execute function private.component_vat_deductible();

-- The last price of an article from a supplier, after discounts, per base
-- unit: the last invoice, else the last receipt, else the last order. Empty
-- when this supplier never priced it in that currency.
create or replace function public.default_purchase_price(
  p_organization uuid, p_supplier uuid, p_article uuid, p_currency text default null)
returns public.money3 language sql stable set search_path = '' as $$
  select round(p.net_amount / l.base_quantity, 3)::public.money3
    from public.documents d
    join public.document_lines l on l.document_id = d.id and l.article_id = p_article
    join public.document_line_prices p on p.line_id = l.id
    join public.document_financials f on f.document_id = d.id
   where d.organization_id = p_organization and d.contact_id = p_supplier
     and d.flow = 'purchase' and d.status = 'issued'
     and ((d.kind = 'invoice' and d.subtype is null) or d.kind = 'order' or d.subtype = 'receipt')
     and p.net_amount is not null and l.base_quantity > 0
     and f.currency = coalesce(p_currency, (select base_currency from public.organizations where id = p_organization))
   order by case d.kind when 'invoice' then 1 when 'stock' then 2 else 3 end, d.date desc, d.issued_at desc
   limit 1
$$;

-- document_lines_prepare (slice 2): containers sent back to a supplier go
-- out. Otherwise unchanged.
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
      when 'receipt' then 'in' when 'client_return' then 'in'
      when 'returnable_back' then case when d.flow = 'purchase' then 'out' else 'in' end end);
    if new.direction is null then
      raise exception 'document_lines: a % line needs a direction (in or out)', d.subtype;
    end if;
  else
    new.direction := null;
  end if;
  return new;
end $$;

-- line_price_defaults (slice 2): a purchase line takes the article's
-- purchase taxes; the contact's discount and exemption are for sales only.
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
  if not private.document_is_calculated(d.kind, d.subtype) or d.flow = 'internal' or l.article_id is null then
    return null;
  end if;
  if d.flow = 'purchase' then
    insert into public.price_components (document_id, line_id, type, tax_id, code, method, value, sequence, origin)
    select d.id, l.id, 'tax', t.id, t.code, t.method, coalesce(t.rate, t.fixed_amount), t.sequence, 'default'
      from public.article_taxes at
      join public.taxes t on t.id = at.tax_id
     where at.article_id = l.article_id and at.flow = 'purchases'
       and t.kind <> 'stamp_duty'
       and t.valid_from <= d.date and (t.valid_to is null or t.valid_to > d.date);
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

-- recalc_document (slice 2): also calculates goods receipts. Otherwise
-- unchanged.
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

-- copy_line (slice 3): receipts keep the components, and the deductible
-- flag is copied. Otherwise unchanged.
create or replace function private.copy_line(
  p_target uuid, p_position int, p_source_line uuid, p_quantity numeric, p_packaging uuid, p_keep_packaging bool)
returns uuid language plpgsql set search_path = '' as $$
declare
  l       record;
  t       public.documents;
  v_line  uuid;
  v_units numeric;
begin
  select dl.*, p.unit_price, p.price_base_quantity into l
    from public.document_lines dl
    left join public.document_line_prices p on p.line_id = dl.id
   where dl.id = p_source_line;
  select * into t from public.documents where id = p_target;
  -- a quantity in base units that is a whole number of the source's packs
  -- stays in packs (1 case, not 24 bottles)
  if not p_keep_packaging and p_packaging is null and l.packaging_id is not null and p_quantity is not null then
    select units_per_package into v_units from public.article_packagings where id = l.packaging_id;
    if mod(p_quantity, v_units) = 0 then
      p_quantity := p_quantity / v_units;
      p_keep_packaging := true;
    end if;
  end if;
  insert into public.document_lines (document_id, position, article_id, description, unit_id, quantity, packaging_id)
  values (p_target, p_position, l.article_id, l.description,
          case when p_keep_packaging then l.unit_id end,
          coalesce(p_quantity, l.quantity),
          case when p_keep_packaging then l.packaging_id else p_packaging end)
  returning id into v_line;
  if l.unit_price is not null then
    insert into public.document_line_prices (line_id, unit_price, price_base_quantity)
    values (v_line, l.unit_price, l.price_base_quantity);
    if private.document_is_calculated(t.kind, t.subtype) then
      insert into public.price_components
        (document_id, line_id, type, tax_id, code, reason, method, value, sequence, state, origin, override_reason, vat_deductible)
      select p_target, v_line, pc.type, pc.tax_id, pc.code, pc.reason, pc.method, pc.value, pc.sequence,
             pc.state, pc.origin, pc.override_reason, pc.vat_deductible
        from public.price_components pc where pc.line_id = l.id;
    end if;
  end if;
  return v_line;
end $$;

-- =====================================================================
-- Stock
-- =====================================================================

-- The cost of a receipt line per base unit, in the company's currency: the
-- net price plus the taxes that are not recovered. A returnable is worth
-- nothing to us (it stays the supplier's). Empty = no price known: the
-- current average cost is used.
create or replace function private.receipt_unit_cost(p_line uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when a.returnable then 0
              else round((p.net_amount_base
                 + coalesce((select sum(pc.computed_amount_base)
                               from public.price_components pc
                               join public.taxes t on t.id = pc.tax_id
                              where pc.line_id = l.id and pc.type = 'tax' and pc.state <> 'disabled'
                                and (t.kind <> 'vat' or not pc.vat_deductible)), 0)) / l.base_quantity, 3) end
    from public.document_lines l
    join public.articles a on a.id = l.article_id
    left join public.document_line_prices p on p.line_id = l.id
   where l.id = p_line
$$;

-- post_stock_document (slice 2): goods received enter at the receipt's
-- cost. Otherwise unchanged.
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
      -- goods received enter at the receipt's cost, goods in by correction at
      -- the line's price; everything else at average cost
      case when d.subtype = 'receipt' then private.receipt_unit_cost(l.id)
           when l.direction = 'in' and d.subtype = 'correction' and l.unit_price is not null
           then l.unit_price / coalesce(l.price_base_quantity, 1) end,
      d.contact_id, v_reason, d.id, l.id);
  end loop;
end $$;

-- Quantity (base unit) of an article returned by the customer, or returned
-- to the supplier (issued returns), on these delivery notes or receipts.
create or replace function private.returned_quantity(p_deliveries uuid[], p_article uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.base_quantity), 0)
    from public.document_links k
    join public.documents r on r.id = k.from_document_id
                           and r.kind = 'stock' and r.subtype in ('client_return','supplier_return') and r.status = 'issued'
    join public.document_lines l on l.document_id = r.id and l.article_id = p_article
   where k.type = 'derived_from' and k.to_document_id = any(p_deliveries)
$$;

-- Quantity (base unit) of an article already received for a supplier
-- invoice: receipts it bills, receipts made for it, and receipts of an order
-- it bills that no other live invoice covers.
create or replace function private.invoice_received_quantity(p_invoice uuid, p_article uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.base_quantity), 0)
    from public.documents r
    join public.document_lines l on l.document_id = r.id and l.article_id = p_article
   where r.kind = 'stock' and r.subtype = 'receipt' and r.status = 'issued'
     and (exists (select 1 from public.document_links k
                   where (k.type = 'bills' and k.from_document_id = p_invoice and k.to_document_id = r.id)
                      or (k.type = 'moves_stock_for' and k.from_document_id = r.id and k.to_document_id = p_invoice))
       or (exists (select 1 from public.document_links f
                     join public.document_links b on b.to_document_id = f.to_document_id and b.type = 'bills'
                    where f.type = 'fulfils' and f.from_document_id = r.id and b.from_document_id = p_invoice)
           and not exists (select 1 from public.document_links k
                             join public.documents i on i.kind = 'invoice' and i.status <> 'cancelled' and i.id <> p_invoice
                            where (k.type = 'bills' and k.to_document_id = r.id and k.from_document_id = i.id)
                               or (k.type = 'moves_stock_for' and k.from_document_id = r.id and k.to_document_id = i.id))))
$$;

-- =====================================================================
-- Actions called by the screens
-- =====================================================================

-- issue_document (slice 3): series per flow, and the rules of supplier
-- invoices and notes: number once per supplier, any date, our number of the
-- day; a note may stand alone and is not capped. Otherwise unchanged.
create or replace function public.issue_document(p_document uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d         public.documents;
  s         public.document_series;
  v_period  text;
  v_last    date;
  v_number  text;
  v_inv     uuid;
  v_total   numeric;
  v_supplier_invoice bool;
  v_supplier_paper   bool;   -- their document: its date is theirs, our number follows the day it is recorded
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

  v_supplier_invoice := d.kind = 'invoice' and d.flow = 'purchase';
  v_supplier_paper := d.kind in ('quote','invoice') and d.flow = 'purchase';
  if v_supplier_invoice and btrim(coalesce(d.external_number, '')) <> '' then
    select x.number into v_number from public.documents x
     where x.organization_id = d.organization_id and x.contact_id = d.contact_id
       and x.kind = 'invoice' and x.flow = 'purchase' and x.status = 'issued' and x.id <> d.id
       and x.subtype is not distinct from d.subtype
       and lower(btrim(x.external_number)) = lower(btrim(d.external_number))
     limit 1;
    if v_number is not null then
      raise exception 'documents: this supplier number is already recorded as %', v_number;
    end if;
  end if;

  perform set_config('efficiency.doc_write', 'on', true);
  perform private.recalc_document(d.id);

  if d.kind = 'invoice' and d.subtype in ('credit_note','debit_note') then
    select k.to_document_id into v_inv from public.document_links k
     where k.from_document_id = d.id and k.type = 'corrects';
    if (v_inv is null and d.flow <> 'purchase') or (select status from public.documents where id = v_inv) <> 'issued' then
      raise exception 'documents: a credit or debit note corrects an issued invoice';
    end if;
    select total into v_total from public.document_financials where document_id = d.id;
    update public.document_links set amount = v_total
     where from_document_id = d.id and type = 'corrects';
    if d.subtype = 'credit_note' and d.flow <> 'purchase' and
       (select coalesce(sum(f.total), 0) from public.document_links k
          join public.documents n on n.id = k.from_document_id and n.status = 'issued' and n.subtype = 'credit_note'
          join public.document_financials f on f.document_id = n.id
         where k.to_document_id = v_inv and k.type = 'corrects') + v_total
       > (select f.total from public.document_financials f where f.document_id = v_inv)
       + (select coalesce(sum(f.total), 0) from public.document_links k
            join public.documents n on n.id = k.from_document_id and n.status = 'issued' and n.subtype = 'debit_note'
            join public.document_financials f on f.document_id = n.id
           where k.to_document_id = v_inv and k.type = 'corrects') then
      raise exception 'documents: credit notes cannot exceed the invoice and its debit notes';
    end if;
  end if;

  insert into public.document_series (organization_id, kind, subtype, flow, prefix)
  values (d.organization_id, d.kind, d.subtype, d.flow,
          case when d.flow = 'purchase' and d.kind = 'quote' then 'DVF'
               when d.flow = 'purchase' and d.kind = 'order' then 'BCF'
               when v_supplier_invoice then
                 case d.subtype when 'credit_note' then 'AF' when 'debit_note' then 'NDF' else 'FF' end
               when d.flow = 'purchase' and d.subtype = 'returnable_back' then 'RCF'
          else case d.kind when 'quote' then 'DV' when 'order' then 'BC' when 'invoice' then
                 case d.subtype when 'credit_note' then 'AV' when 'debit_note' then 'ND' else 'FA' end
               when 'expense' then 'DP'
               else case d.subtype when 'delivery' then 'BL' when 'client_return' then 'BR'
                                   when 'returnable_back' then 'RC' when 'receipt' then 'BE'
                                   when 'supplier_return' then 'RF' when 'correction' then 'AJ'
                                   else 'PR' end end end)
  on conflict (organization_id, kind, subtype, flow) do nothing;
  select * into s from public.document_series
   where organization_id = d.organization_id and kind = d.kind and subtype is not distinct from d.subtype
     and flow = d.flow
   for update;

  select max(date) into v_last from public.documents where series_id = s.id and status <> 'draft';
  if v_last > d.date and not v_supplier_paper then
    raise exception 'documents: the date % is before the last issued % (%)', d.date, s.prefix, v_last;
  end if;

  v_period := to_char(case when v_supplier_paper then current_date else d.date end,
                      case s.period when 'year' then 'YY' else 'YYMM' end);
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
   where p.line_id = l.id and l.document_id = d.id and private.document_is_priced(d.kind)
     and d.flow = 'sale';

  if d.kind = 'stock' then
    perform private.post_stock_document(d.id);
  end if;

  perform set_config('efficiency.doc_write', 'off', true);
  return v_number;
end $$;

-- cancel_document (slice 3): a supplier invoice or note recorded by mistake
-- can be cancelled, its notes first; what it covered is free again. Goods
-- received with it stay in stock. Otherwise unchanged.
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
    raise exception 'documents: cancel the % of this order first',
      case when d.flow = 'purchase' then 'receipts' else 'delivery notes' end;
  end if;
  if d.kind = 'invoice' and d.status = 'issued' and d.flow <> 'purchase' then
    raise exception 'documents: an issued invoice cannot be cancelled; make a credit note';
  end if;
  if d.kind = 'invoice' and exists (
       select 1 from public.document_links k
         join public.documents n on n.id = k.from_document_id and n.status <> 'cancelled'
        where k.to_document_id = d.id and k.type = 'corrects') then
    raise exception 'documents: cancel or delete the notes of this invoice first';
  end if;
  if exists (
       select 1 from public.document_links k
         join public.documents i on i.id = k.from_document_id and i.kind = 'invoice' and i.status = 'issued'
        where k.to_document_id = d.id and k.type = 'bills')
     or exists (
       select 1 from public.document_links k
         join public.documents i on i.id = k.to_document_id and i.kind = 'invoice' and i.status = 'issued'
        where k.from_document_id = d.id and k.type = 'moves_stock_for') then
    raise exception 'documents: this document is invoiced; correct the invoice with a credit note';
  end if;
  if exists (
       select 1 from public.document_links k
         join public.documents i on i.id = k.from_document_id and i.kind = 'invoice' and i.status = 'draft'
        where k.to_document_id = d.id and k.type = 'bills') then
    raise exception 'documents: a draft invoice includes this document; delete it first';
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

-- close_order: stop waiting for the rest of an order, or wait for it again.
-- No stock, invoice or amount changes. An order with nothing delivered,
-- received or invoiced is cancelled instead.
create or replace function public.close_order(p_order uuid, p_closed bool default true)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d        public.documents;
  v_draft  bool;
  v_live   bool;
begin
  select * into d from public.documents where id = p_order for update;
  if d.id is null or coalesce(private.org_role(d.organization_id), 'none') not in ('admin','member') then
    raise exception 'documents: not found';
  end if;
  if d.kind <> 'order' or d.status <> 'issued' then
    raise exception 'documents: only an issued order can be closed or reopened';
  end if;
  if (d.closed_at is not null) = p_closed then
    return;
  end if;
  if p_closed then
    select coalesce(bool_or(k.type = 'fulfils' and x.status = 'draft'), false),
           coalesce(bool_or(x.status = 'issued'), false)
      into v_draft, v_live
      from public.document_links k
      join public.documents x on x.id = k.from_document_id
     where k.to_document_id = d.id and k.type in ('fulfils','bills');
    if v_draft then
      raise exception 'documents: issue or delete the draft made from this order first';
    end if;
    if not v_live then
      raise exception 'documents: nothing was delivered on this order; cancel it instead';
    end if;
  end if;
  perform set_config('efficiency.doc_write', 'on', true);
  update public.documents set closed_at = case when p_closed then now() end where id = d.id;
  perform set_config('efficiency.doc_write', 'off', true);
end $$;

-- derive_document (slice 2): supplier order → goods receipt, receipt →
-- supplier return or containers sent back; the deductible flag is copied;
-- a closed order is reopened before more goods are delivered or received.
-- Otherwise unchanged.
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
  if src.closed_at is not null then
    raise exception 'documents: this order is closed; reopen it first';
  end if;
  v_link := case when src.kind = 'order' and p_kind = 'stock' and p_subtype in ('delivery','receipt')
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
    continue when p_subtype in ('client_return','supplier_return')
              and (select a.returnable from public.articles a where a.id = l.article_id);
    v_qty := l.quantity;
    if v_link = 'fulfils' and l.article_id is not null then
      -- already delivered (or received) for this article on this order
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

    if l.unit_price is not null and (private.document_is_calculated(p_kind, p_subtype)
       or p_subtype in ('delivery','client_return','supplier_return')) then
      insert into public.document_line_prices (line_id, unit_price, price_base_quantity)
      values (v_line, l.unit_price, l.price_base_quantity);
      if private.document_is_calculated(p_kind, p_subtype) then
        insert into public.price_components
          (document_id, line_id, type, tax_id, code, reason, method, value, sequence, state, origin, override_reason, vat_deductible)
        select v_new, v_line, pc.type, pc.tax_id, pc.code, pc.reason, pc.method, pc.value, pc.sequence,
               pc.state, pc.origin, pc.override_reason, pc.vat_deductible
          from public.price_components pc where pc.line_id = l.id;
      end if;
    end if;
  end loop;

  if private.document_is_priced(p_kind) then
    insert into public.price_components
      (document_id, line_id, type, tax_id, code, reason, method, value, sequence, state, origin, override_reason, vat_deductible)
    select v_new, null, pc.type, pc.tax_id, pc.code, pc.reason, pc.method, pc.value, pc.sequence,
           pc.state, pc.origin, pc.override_reason, pc.vat_deductible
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

-- create_invoice (slice 3): also a supplier invoice, from supplier orders
-- and goods receipts. A receipt gives its own prices; without one, the last
-- price from that supplier. A closed order bills only the goods delivered or
-- received. Otherwise unchanged.
create or replace function public.create_invoice(p_sources uuid[])
returns uuid language plpgsql set search_path = '' as $$
declare
  first    public.documents;
  s        public.documents;
  v_new    uuid;
  v_pos    int := 0;
  l        record;
  v_ol     uuid;
  v_order  uuid;
  v_ret    numeric;
  v_qty    numeric;
  v_line   uuid;
  v_dls    uuid[];
begin
  if coalesce(array_length(p_sources, 1), 0) = 0 then
    raise exception 'documents: choose what to invoice';
  end if;
  if (select count(*) from public.documents where id = any(p_sources)) <> array_length(p_sources, 1) then
    raise exception 'documents: not found';
  end if;
  select * into first from public.documents where id = p_sources[1];
  for s in select * from public.documents where id = any(p_sources) loop
    if s.status <> 'issued' then
      raise exception 'documents: only issued documents can be invoiced';
    end if;
    if s.organization_id <> first.organization_id or s.contact_id is distinct from first.contact_id then
      raise exception 'documents: one invoice is for one company and one customer';
    end if;
    if s.flow <> first.flow then
      raise exception 'documents: sales and purchases are not invoiced together';
    end if;
    if not (s.kind in ('quote','order') or (s.kind = 'stock' and s.subtype in ('delivery','receipt'))) then
      raise exception 'documents: only quotes, orders and delivery notes can be invoiced';
    end if;
    if s.kind = 'stock' and private.delivery_is_invoiced(s.id) then
      raise exception 'documents: % is already invoiced', s.number;
    end if;
  end loop;

  insert into public.documents (organization_id, kind, flow, contact_id)
  values (first.organization_id, 'invoice', first.flow, first.contact_id)
  returning id into v_new;

  insert into public.document_financials (document_id, currency, exchange_rate, payment_terms, due_date)
  select v_new,
         coalesce((select f.currency from public.document_financials f where f.document_id = any(p_sources) limit 1),
                  (select base_currency from public.organizations where id = first.organization_id)),
         coalesce((select f.exchange_rate from public.document_financials f where f.document_id = any(p_sources) limit 1), 1),
         (select f.payment_terms from public.document_financials f where f.document_id = any(p_sources) and f.payment_terms is not null limit 1),
         current_date + coalesce((select ct.payment_terms_days from public.contact_terms ct
                                   where ct.organization_id = first.organization_id and ct.contact_id = first.contact_id), 0)
  on conflict (document_id) do update
     set currency = excluded.currency, exchange_rate = excluded.exchange_rate,
         payment_terms = excluded.payment_terms, due_date = excluded.due_date;

  -- links: the delivery notes of a billed order are billed with it (linked
  -- first, while they still read as not invoiced); then the sources:
  -- orders and delivery notes are billed, quotes are derived from
  insert into public.document_links (from_document_id, to_document_id, type)
  select distinct v_new, f.from_document_id, 'bills'
    from public.document_links f
    join public.documents dl on dl.id = f.from_document_id and dl.status = 'issued'
   where f.type = 'fulfils' and f.to_document_id = any(p_sources)
     and (select kind from public.documents where id = f.to_document_id) = 'order'
     and not (f.from_document_id = any(p_sources))
     and not private.delivery_is_invoiced(f.from_document_id);
  insert into public.document_links (from_document_id, to_document_id, type)
  select v_new, d.id, case when d.kind = 'quote' then 'derived_from' else 'bills' end
    from public.documents d where d.id = any(p_sources);

  perform set_config('efficiency.copying', 'on', true);

  -- delivery notes whose order is not invoiced with them
  for s in
    select d.* from public.documents d
     where d.id = any(p_sources) and d.kind = 'stock'
       and not exists (select 1 from public.document_links f
                        where f.from_document_id = d.id and f.type = 'fulfils' and f.to_document_id = any(p_sources))
     order by d.date, d.number
  loop
    select f.to_document_id into v_order from public.document_links f
     where f.from_document_id = s.id and f.type = 'fulfils' limit 1;
    for l in
      select * from public.document_lines where document_id = s.id and article_id is not null
       order by position, created_at
    loop
      v_ret := private.returned_quantity(array[s.id], l.article_id);
      continue when l.base_quantity - v_ret <= 0;
      -- the order's line for this article gives the price and components
      v_ol := null;
      if s.flow = 'purchase' and exists (select 1 from public.document_line_prices where line_id = l.id) then
        v_ol := l.id;          -- a receipt carries its own price and components
      elsif v_order is not null then
        select dl.id into v_ol from public.document_lines dl
         where dl.document_id = v_order and dl.article_id = l.article_id
         order by (dl.packaging_id is not distinct from l.packaging_id) desc, dl.position
         limit 1;
      end if;
      v_pos := v_pos + 1;
      if v_ol is not null then
        v_line := private.copy_line(v_new, v_pos, v_ol,
                    case when v_ret > 0 then l.base_quantity - v_ret else l.quantity end,
                    case when v_ret > 0 then null else l.packaging_id end, false);
      else
        -- no order: the delivery note's price, then the customer's defaults
        insert into public.document_lines (document_id, position, article_id, description, quantity, packaging_id)
        values (v_new, v_pos, l.article_id, l.description,
                case when v_ret > 0 then l.base_quantity - v_ret else l.quantity end,
                case when v_ret > 0 then null else l.packaging_id end)
        returning id into v_line;
        perform set_config('efficiency.copying', 'off', true);
        insert into public.document_line_prices (line_id, unit_price, price_base_quantity)
        select v_line, coalesce(p.unit_price,
                 case when s.flow = 'purchase'
                      then public.default_purchase_price(s.organization_id, s.contact_id, l.article_id,
                             (select currency from public.document_financials where document_id = v_new)) end, 0),
               p.price_base_quantity
          from (select 1) x left join public.document_line_prices p on p.line_id = l.id;
        perform set_config('efficiency.copying', 'on', true);
      end if;
    end loop;
  end loop;

  -- orders: what is still to invoice
  for s in
    select d.* from public.documents d where d.id = any(p_sources) and d.kind = 'order' order by d.date, d.number
  loop
    select array_agg(f.from_document_id) into v_dls
      from public.document_links f join public.documents x on x.id = f.from_document_id and x.status = 'issued'
     where f.to_document_id = s.id and f.type = 'fulfils';
    for l in
      select * from public.document_lines where document_id = s.id order by position, created_at
    loop
      if l.article_id is null then
        -- free text: once per order
        continue when exists (select 1 from public.document_links b
                               join public.documents i on i.id = b.from_document_id
                                and i.kind = 'invoice' and i.subtype is null and i.id <> v_new
                              where b.to_document_id = s.id and b.type = 'bills');
        v_pos := v_pos + 1;
        perform private.copy_line(v_new, v_pos, l.id, null, null, true);
        continue;
      end if;
      v_qty := l.base_quantity;
      if s.closed_at is not null and private.article_is_stocked(l.article_id) then
        -- what was delivered, used up by the earlier lines of the same article
        v_qty := greatest(least(v_qty,
                   coalesce((select sum(x.base_quantity) from public.document_lines x
                              where x.document_id = any(v_dls) and x.article_id = l.article_id), 0)
                 - coalesce((select sum(x.base_quantity) from public.document_lines x
                              where x.document_id = s.id and x.article_id = l.article_id
                                and (x.position, x.created_at, x.id) < (l.position, l.created_at, l.id)), 0)), 0);
      end if;
      v_qty := v_qty
             - private.order_invoiced_quantity(s.id, l.article_id, v_new)
             - private.returned_quantity(coalesce(v_dls, '{}'), l.article_id);
      continue when v_qty <= 0;
      v_pos := v_pos + 1;
      if v_qty = l.base_quantity then
        perform private.copy_line(v_new, v_pos, l.id, null, null, true);
      else
        perform private.copy_line(v_new, v_pos, l.id, v_qty, null, false);
      end if;
    end loop;
  end loop;

  -- quotes: all their lines
  for s in
    select d.* from public.documents d where d.id = any(p_sources) and d.kind = 'quote' order by d.date, d.number
  loop
    for l in select * from public.document_lines where document_id = s.id order by position, created_at loop
      v_pos := v_pos + 1;
      perform private.copy_line(v_new, v_pos, l.id, null, null, true);
    end loop;
  end loop;

  perform set_config('efficiency.copying', 'off', true);

  if not exists (select 1 from public.document_lines where document_id = v_new) then
    raise exception 'documents: nothing left to invoice';
  end if;
  perform private.recalc_document(v_new);
  return v_new;
end $$;

-- stock_document_for (slice 3): on a purchase, goods move the day it is
-- recorded, not on the date the supplier printed. Otherwise unchanged.
create or replace function private.stock_document_for(p_document uuid, p_subtype text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  d      public.documents;
  v_new  uuid;
  l      record;
begin
  select * into d from public.documents where id = p_document;
  insert into public.documents (organization_id, kind, subtype, flow, contact_id, date)
  values (d.organization_id, 'stock', p_subtype, d.flow, d.contact_id,
          case when d.flow = 'purchase' then current_date else d.date end)
  returning id into v_new;
  perform set_config('efficiency.copying', 'on', true);
  for l in
    select * from public.document_lines
     where document_id = d.id and article_id is not null and private.article_is_stocked(article_id)
     order by position, created_at
  loop
    perform private.copy_line(v_new, l.position, l.id, null, null, true);
  end loop;
  perform set_config('efficiency.copying', 'off', true);
  if not exists (select 1 from public.document_lines where document_id = v_new) then
    delete from public.documents where id = v_new;
    return null;
  end if;
  insert into public.document_links (from_document_id, to_document_id, type)
  values (v_new, d.id, 'moves_stock_for');
  perform public.issue_document(v_new);
  return v_new;
end $$;

-- issue_credit_note (slice 3): a supplier's credit note "with return" sends
-- the goods back to them. Otherwise unchanged.
create or replace function public.issue_credit_note(p_document uuid, p_restock bool default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d         public.documents;
  v_number  text;
begin
  select * into d from public.documents where id = p_document;
  if d.id is null or d.kind <> 'invoice' or d.subtype <> 'credit_note' then
    raise exception 'documents: not found';
  end if;
  v_number := public.issue_document(d.id);
  if p_restock then
    perform private.stock_document_for(d.id,
      case when d.flow = 'purchase' then 'supplier_return' else 'client_return' end);
  end if;
  return v_number;
end $$;

-- Receive the goods of an issued supplier invoice: a goods receipt dated
-- today, linked to the invoice and to the orders it bills. p_received gives
-- the quantity per invoice line, in the line's own unit ({"line id": 5});
-- a line left out takes what is still to receive. Returns the receipt, or
-- nothing when there is nothing to receive.
create or replace function public.receive_invoice(p_invoice uuid, p_received jsonb default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  d       public.documents;
  l       record;
  v_new   uuid;
  v_rem   numeric;
  v_done  jsonb := '{}';       -- per article: received quantity not yet matched to a line
  v_left  numeric;
begin
  select * into d from public.documents where id = p_invoice for update;
  if d.id is null or d.kind <> 'invoice' or d.subtype is not null or d.flow <> 'purchase'
     or coalesce(private.org_role(d.organization_id), 'none') not in ('admin','member') then
    raise exception 'documents: not found';
  end if;
  if d.status <> 'issued' then
    raise exception 'documents: only an issued document can be continued';
  end if;

  insert into public.documents (organization_id, kind, subtype, flow, contact_id)
  values (d.organization_id, 'stock', 'receipt', 'purchase', d.contact_id)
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

-- Record a supplier invoice and receive its goods in one step. Returns the
-- invoice's number.
create or replace function public.issue_and_receive_invoice(p_invoice uuid, p_received jsonb default '{}')
returns text language plpgsql set search_path = '' as $$
declare
  v_number  text;
begin
  v_number := public.issue_invoice(p_invoice, false);
  perform public.receive_invoice(p_invoice, p_received);
  return v_number;
end $$;

grant execute on all functions in schema private to authenticated;
revoke execute on function public.default_purchase_price(uuid, uuid, uuid, text),
  public.receive_invoice(uuid, jsonb), public.issue_and_receive_invoice(uuid, jsonb),
  public.close_order(uuid, bool)
  from anon, public;
grant execute on function public.default_purchase_price(uuid, uuid, uuid, text),
  public.receive_invoice(uuid, jsonb), public.issue_and_receive_invoice(uuid, jsonb),
  public.close_order(uuid, bool)
  to authenticated;
