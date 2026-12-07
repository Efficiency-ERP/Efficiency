-- =====================================================================
-- V1 · catégorie comptable (article_categories) replaces articles.nature.
--
-- A category holds four account numbers (sales, purchases, stock,
-- variation), each optional, resolved in each company's chart (the same
-- pattern as taxes). Global rows (tenant_id null) come per convention
-- and are read-only; a group adds its own, shared by all its companies.
--
-- Behaviours no longer come from a nature:
--   · returnable  = deposit_amount is set (ownership only with it);
--   · recipe      = a recipe exists (recipes.mode, production slice);
--   · stock       = a per-company stock record exists (stock slice).
-- The article may override any of the four accounts.
--
-- Test data is reset, never converted: articles must be empty when this
-- runs (category_id is not null). On preview the demo seed is wiped
-- first and re-run after.
-- =====================================================================

-- ---------------------------------------------------------------------
-- article_categories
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

create trigger touch before update on public.article_categories
  for each row execute function private.touch_updated_at();

alter table public.article_categories enable row level security;
create policy read on public.article_categories for select to authenticated
  using (tenant_id is null or tenant_id in (select private.user_tenant_ids()));
create policy write_member on public.article_categories for all to authenticated
  using (tenant_id in (select private.user_tenant_ids()))
  with check (tenant_id in (select private.user_tenant_ids()));

-- ---------------------------------------------------------------------
-- articles: nature → category_id, account overrides, behaviour columns
-- ---------------------------------------------------------------------
drop view public.organization_articles;

alter table public.articles
  drop constraint articles_check,
  drop constraint articles_check1,
  drop constraint articles_check2;

alter table public.articles
  drop column nature,
  drop column expense_account_number,
  drop column recipe_mode,
  add column category_id              uuid not null references public.article_categories(id) on delete restrict,
  add column sales_account_number     text,
  add column purchases_account_number text,
  add column stock_account_number     text,
  add column variation_account_number text,
  add constraint articles_ownership_needs_deposit check (ownership is null or deposit_amount is not null);
create index on public.articles (category_id);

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
