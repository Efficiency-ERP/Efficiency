-- =====================================================================
-- V1 · 003 CATALOGUE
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
