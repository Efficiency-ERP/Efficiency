-- =====================================================================
-- V1 · drop articles.markup_percent.
-- Selling prices are set in price lists; a markup % on the article
-- would only suggest a price from the average cost, which nobody needs.
-- Rule: a field we agree is not needed is deleted, not hidden.
-- The view organization_articles selects a.*, so it is rebuilt.
-- =====================================================================

drop view public.organization_articles;

alter table public.articles drop column markup_percent;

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
