-- =====================================================================
-- V1 · SLICE 3 — customer invoices, credit notes, debit notes
--
-- One migration for the whole slice. While the slice is under test this
-- file is edited in place and preview is rebuilt from it; once the slice
-- is approved it is locked (supabase/migrations/locked.sha256) and never
-- edited again. Record of decisions: docs/slices/slice-3.md.
--
-- Source: V1 model, Schema tab "Documents", Review tab "Sales".
-- Slice 2 is locked: the columns and rules this slice adds to its tables
-- are listed in docs/slices/slice-2.md, "Changes after lock".
--
-- Rules carried here:
--   · The invoice is the hub: it bills orders and delivery notes, notes
--     correct it, stock documents move stock for it.
--   · An issued invoice or note is never edited or cancelled: a credit
--     note corrects it. Nor is what it covers (its orders, delivery notes,
--     stock documents). Credit notes never exceed the invoice plus its
--     debit notes.
--   · An invoice never moves stock itself. "Deliver now" issues its
--     delivery note; a credit note "with return" issues a customer return.
--   · Stamp duty: once per sales invoice, when the company pays it.
--     None on credit or debit notes (provisional, cofounder question 12).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------
-- external_number: the number given by whoever issued the document (the
-- customer's own order number; later the supplier's invoice number).
-- DEVIATION (agreed 13 Dec): the model's supplier_number, made general.
alter table public.documents
  add column external_number      text,
  add column service_period_start date,
  add column service_period_end   date,
  add constraint documents_service_period
    check (service_period_start is null or service_period_end is null
           or service_period_end >= service_period_start);
create index on public.documents (organization_id, contact_id, external_number)
  where external_number is not null;

alter table public.document_financials
  add column due_date date;

-- bills:           invoice → order or delivery note (derived_from: invoice → quote)
-- corrects:        credit or debit note → invoice (amount = the note's total)
-- moves_stock_for: delivery note or customer return → invoice or credit note
alter table public.document_links drop constraint document_links_type_check;
alter table public.document_links
  add constraint document_links_type_check
    check (type in ('derived_from','fulfils','bills','corrects','moves_stock_for')),
  add column amount public.money3;
create index on public.document_links (type, to_document_id);

-- ---------------------------------------------------------------------
-- Stamp duty: a document tax added to every new sales invoice of a
-- company that pays it (the tenant's own row first, else the convention's).
-- ---------------------------------------------------------------------
create or replace function private.invoice_stamp_duty()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  o  public.organizations;
begin
  if new.kind <> 'invoice' or new.subtype is not null or new.flow <> 'sale' then
    return null;
  end if;
  select * into o from public.organizations where id = new.organization_id;
  if not o.stamp_duty then
    return null;
  end if;
  insert into public.price_components (document_id, line_id, type, tax_id, code, method, value, sequence, origin)
  select new.id, null, 'tax', t.id, t.code, 'fixed', t.fixed_amount, t.sequence, 'default'
    from public.taxes t
   where t.kind = 'stamp_duty' and t.method = 'fixed' and t.applies_to in ('sales','both')
     and (t.tenant_id is null or t.tenant_id = o.tenant_id)
     and o.convention = any(t.conventions)
     and t.valid_from <= new.date and (t.valid_to is null or t.valid_to > new.date)
   order by t.tenant_id nulls last
   limit 1;
  return null;
end $$;
create trigger stamp_duty after insert on public.documents
  for each row execute function private.invoice_stamp_duty();

-- ---------------------------------------------------------------------
-- Is this delivery note already invoiced? Billed itself, issued for an
-- invoice ("deliver now"), or fulfilling an order that an invoice bills.
-- ---------------------------------------------------------------------
create or replace function private.delivery_is_invoiced(p_delivery uuid)
returns bool language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.document_links k
      join public.documents i on i.id = k.from_document_id
     where k.type = 'bills' and k.to_document_id = p_delivery
       and i.kind = 'invoice' and i.subtype is null and i.status <> 'cancelled')
  or exists (
    select 1 from public.document_links k
      join public.documents i on i.id = k.to_document_id
     where k.type = 'moves_stock_for' and k.from_document_id = p_delivery
       and i.kind = 'invoice' and i.subtype is null and i.status <> 'cancelled')
  or exists (
    select 1 from public.document_links f
      join public.document_links b on b.to_document_id = f.to_document_id and b.type = 'bills'
      join public.documents i on i.id = b.from_document_id
     where f.from_document_id = p_delivery and f.type = 'fulfils'
       and i.kind = 'invoice' and i.subtype is null and i.status <> 'cancelled')
$$;

-- Quantity (base unit) of an article already on invoices, other than
-- p_except, that bill this order or one of its delivery notes.
create or replace function private.order_invoiced_quantity(p_order uuid, p_article uuid, p_except uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.base_quantity), 0)
    from public.documents i
    join public.document_lines l on l.document_id = i.id and l.article_id = p_article
   where i.kind = 'invoice' and i.subtype is null and i.status <> 'cancelled' and i.id <> p_except
     and exists (select 1 from public.document_links b
                  where b.from_document_id = i.id and b.type = 'bills'
                    and (b.to_document_id = p_order
                         or b.to_document_id in (select f.from_document_id from public.document_links f
                                                  where f.to_document_id = p_order and f.type = 'fulfils')))
$$;

-- Quantity (base unit) of an article returned by the customer (issued
-- customer returns) on these delivery notes.
create or replace function private.returned_quantity(p_deliveries uuid[], p_article uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.base_quantity), 0)
    from public.document_links k
    join public.documents r on r.id = k.from_document_id
                           and r.kind = 'stock' and r.subtype = 'client_return' and r.status = 'issued'
    join public.document_lines l on l.document_id = r.id and l.article_id = p_article
   where k.type = 'derived_from' and k.to_document_id = any(p_deliveries)
$$;

-- Copy one source line onto a new document, with its price and (for a
-- priced target) its components; p_quantity / p_packaging override the
-- source's. Runs inside efficiency.copying.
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
    if private.document_is_priced(t.kind) then
      insert into public.price_components
        (document_id, line_id, type, tax_id, code, reason, method, value, sequence, state, origin, override_reason)
      select p_target, v_line, pc.type, pc.tax_id, pc.code, pc.reason, pc.method, pc.value, pc.sequence,
             pc.state, pc.origin, pc.override_reason
        from public.price_components pc where pc.line_id = l.id;
    end if;
  end if;
  return v_line;
end $$;

-- =====================================================================
-- Actions called by the screens
-- =====================================================================

-- A draft invoice from issued quotes, orders and delivery notes of one
-- customer. Delivery notes give what they delivered, less what the
-- customer returned; orders give what is still to invoice (their own
-- delivery notes are billed with them); quotes give all their lines.
-- Prices and components come from the order when there is one, else from
-- the delivery note's price with the customer's default discount and taxes.
-- Runs with the caller's rights.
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
    if not (s.kind in ('quote','order') or (s.kind = 'stock' and s.subtype = 'delivery')) then
      raise exception 'documents: only quotes, orders and delivery notes can be invoiced';
    end if;
    if s.kind = 'stock' and private.delivery_is_invoiced(s.id) then
      raise exception 'documents: % is already invoiced', s.number;
    end if;
  end loop;

  insert into public.documents (organization_id, kind, flow, contact_id)
  values (first.organization_id, 'invoice', 'sale', first.contact_id)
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
      if v_order is not null then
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
        select v_line, coalesce(p.unit_price, 0), p.price_base_quantity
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
      v_qty := l.base_quantity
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

-- A draft credit note for an issued invoice: all its lines, prices and
-- line components (the user lowers or removes lines). No stamp duty.
-- Runs with the caller's rights.
create or replace function public.create_credit_note(p_invoice uuid)
returns uuid language plpgsql set search_path = '' as $$
declare
  inv    public.documents;
  v_new  uuid;
  l      record;
begin
  select * into inv from public.documents where id = p_invoice;
  if inv.id is null or inv.kind <> 'invoice' or inv.subtype is not null then
    raise exception 'documents: not found';
  end if;
  if inv.status <> 'issued' then
    raise exception 'documents: only an issued invoice can be corrected';
  end if;
  insert into public.documents (organization_id, kind, subtype, flow, contact_id)
  values (inv.organization_id, 'invoice', 'credit_note', inv.flow, inv.contact_id)
  returning id into v_new;
  insert into public.document_financials (document_id, currency, exchange_rate)
  select v_new, f.currency, f.exchange_rate from public.document_financials f where f.document_id = inv.id;
  insert into public.document_links (from_document_id, to_document_id, type)
  values (v_new, inv.id, 'corrects');

  perform set_config('efficiency.copying', 'on', true);
  for l in select * from public.document_lines where document_id = inv.id order by position, created_at loop
    perform private.copy_line(v_new, l.position, l.id, null, null, true);
  end loop;
  perform set_config('efficiency.copying', 'off', true);
  perform private.recalc_document(v_new);
  return v_new;
end $$;

-- A draft debit note for an issued invoice (an extra charge): no lines yet.
create or replace function public.create_debit_note(p_invoice uuid)
returns uuid language plpgsql set search_path = '' as $$
declare
  inv    public.documents;
  v_new  uuid;
begin
  select * into inv from public.documents where id = p_invoice;
  if inv.id is null or inv.kind <> 'invoice' or inv.subtype is not null then
    raise exception 'documents: not found';
  end if;
  if inv.status <> 'issued' then
    raise exception 'documents: only an issued invoice can be corrected';
  end if;
  insert into public.documents (organization_id, kind, subtype, flow, contact_id)
  values (inv.organization_id, 'invoice', 'debit_note', inv.flow, inv.contact_id)
  returning id into v_new;
  insert into public.document_financials (document_id, currency, exchange_rate)
  select v_new, f.currency, f.exchange_rate from public.document_financials f where f.document_id = inv.id;
  insert into public.document_links (from_document_id, to_document_id, type)
  values (v_new, inv.id, 'corrects');
  return v_new;
end $$;

-- issue_document (slice 2) gains the notes' rules: a note corrects an
-- issued invoice; its total is kept on the link; credit notes never exceed
-- the invoice plus its debit notes. Otherwise unchanged.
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

  if d.kind = 'invoice' and d.subtype in ('credit_note','debit_note') then
    select k.to_document_id into v_inv from public.document_links k
     where k.from_document_id = d.id and k.type = 'corrects';
    if v_inv is null or (select status from public.documents where id = v_inv) <> 'issued' then
      raise exception 'documents: a credit or debit note corrects an issued invoice';
    end if;
    select total into v_total from public.document_financials where document_id = d.id;
    update public.document_links set amount = v_total
     where from_document_id = d.id and type = 'corrects';
    if d.subtype = 'credit_note' and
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

-- cancel_document (slice 2) gains one rule: a document an invoice or credit
-- note covers is not cancelled (billed by it, or moving stock for it). The
-- invoice is corrected by a credit note instead; a draft invoice is deleted
-- first. Otherwise unchanged.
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

-- A stock document for an invoice or credit note: its stocked lines, same
-- quantities and prices, issued at once and linked (moves_stock_for).
create or replace function private.stock_document_for(p_document uuid, p_subtype text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  d      public.documents;
  v_new  uuid;
  l      record;
begin
  select * into d from public.documents where id = p_document;
  insert into public.documents (organization_id, kind, subtype, flow, contact_id, date)
  values (d.organization_id, 'stock', p_subtype, d.flow, d.contact_id, d.date)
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

-- Issue an invoice; "deliver now" also issues its delivery note (printed
-- together as "facture valant bon de livraison"). Only when nothing it
-- bills has been delivered yet. Returns the invoice number.
create or replace function public.issue_invoice(p_document uuid, p_deliver bool default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d         public.documents;
  v_number  text;
  v_dl      uuid;
begin
  select * into d from public.documents where id = p_document;
  if d.id is null or d.kind <> 'invoice' or d.subtype is not null then
    raise exception 'documents: not found';
  end if;
  if p_deliver and exists (
       select 1 from public.document_links b
        where b.from_document_id = d.id and b.type = 'bills'
          and ((select kind from public.documents where id = b.to_document_id) = 'stock'
               or exists (select 1 from public.document_links f
                            join public.documents x on x.id = f.from_document_id and x.status = 'issued'
                           where f.to_document_id = b.to_document_id and f.type = 'fulfils'))) then
    raise exception 'documents: part of this invoice is already delivered; deliver the rest from its order';
  end if;
  v_number := public.issue_document(d.id);
  if p_deliver then
    v_dl := private.stock_document_for(d.id, 'delivery');
    if v_dl is not null then
      -- the delivery note also fulfils the orders the invoice bills
      insert into public.document_links (from_document_id, to_document_id, type)
      select v_dl, b.to_document_id, 'fulfils'
        from public.document_links b
       where b.from_document_id = d.id and b.type = 'bills'
         and (select kind from public.documents where id = b.to_document_id) = 'order';
    end if;
  end if;
  return v_number;
end $$;

-- Issue a credit note; "with return" also issues a customer return of its
-- stocked lines (goods back in stock). Returns the credit note's number.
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
    perform private.stock_document_for(d.id, 'client_return');
  end if;
  return v_number;
end $$;

grant execute on all functions in schema private to authenticated;
revoke execute on function public.create_invoice(uuid[]), public.create_credit_note(uuid), public.create_debit_note(uuid),
  public.issue_invoice(uuid, bool), public.issue_credit_note(uuid, bool)
  from anon, public;
grant execute on function public.create_invoice(uuid[]), public.create_credit_note(uuid), public.create_debit_note(uuid),
  public.issue_invoice(uuid, bool), public.issue_credit_note(uuid, bool)
  to authenticated;
