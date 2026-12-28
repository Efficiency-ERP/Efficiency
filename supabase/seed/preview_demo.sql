-- =====================================================================
-- PREVIEW ONLY — fake demo data. Never run on production.
-- Re-runnable: wipes the demo tenant and its two logins, then rebuilds.
--
-- Logins (password for both: Demo-2026!)
--   admin@efficiency.demo   admin of the whole tenant (sees both companies)
--   membre@efficiency.demo  member; hidden from the Pâtisserie (role none)
-- =====================================================================

-- ---- wipe ------------------------------------------------------------
do $$
declare t uuid := 'd0000000-0000-4000-8000-000000000001';
begin
  -- documents and stock (slice 2): issued documents are protected, so lift the guard for the wipe
  perform set_config('efficiency.doc_write', 'on', true);
  delete from public.stock_movements where organization_id in (select id from public.organizations where tenant_id = t);
  delete from public.stock_balances  where organization_id in (select id from public.organizations where tenant_id = t);
  delete from public.document_links  where from_document_id in
    (select d.id from public.documents d join public.organizations o on o.id = d.organization_id where o.tenant_id = t);
  delete from public.documents       where organization_id in (select id from public.organizations where tenant_id = t);
  delete from public.document_series where organization_id in (select id from public.organizations where tenant_id = t);
  perform set_config('efficiency.doc_write', 'off', true);
  delete from public.price_list_items where price_list_id in
    (select pl.id from public.price_lists pl join public.organizations o on o.id = pl.organization_id where o.tenant_id = t);
  delete from public.price_lists where organization_id in (select id from public.organizations where tenant_id = t);
  delete from public.article_barcodes where tenant_id = t;
  delete from public.article_packagings where article_id in (select id from public.articles where tenant_id = t);
  delete from public.article_taxes where article_id in (select id from public.articles where tenant_id = t);
  delete from public.articles where tenant_id = t;
  delete from public.article_families where tenant_id = t;
  delete from public.article_categories where tenant_id = t;
  delete from public.contact_terms where organization_id in (select id from public.organizations where tenant_id = t);
  delete from public.memberships where tenant_id = t;
  delete from public.notes where tenant_id = t or organization_id in (select id from public.organizations where tenant_id = t);
  delete from public.logs where tenant_id = t or organization_id in (select id from public.organizations where tenant_id = t);
  delete from public.organizations where tenant_id = t;       -- before contacts: a company points to its contact
  delete from public.contacts where tenant_id = t;            -- roles and terms cascade
  delete from public.logs where tenant_id = t;
  delete from public.tenants where id = t;
  delete from auth.users where email in ('admin@efficiency.demo', 'membre@efficiency.demo');
end $$;

-- ---- logins ----------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change)
values
  ('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated',
   'admin@efficiency.demo', extensions.crypt('Demo-2026!', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{"full_name":"Amira Admin"}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated',
   'membre@efficiency.demo', extensions.crypt('Demo-2026!', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{"full_name":"Karim Membre"}', now(), now(), '', '', '', '');

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
  from auth.users u where u.email in ('admin@efficiency.demo', 'membre@efficiency.demo');
-- public.users rows are created by the on_auth_user_created trigger.

-- ---- tenant, companies, memberships ----------------------------------
insert into public.tenants (id, name) values ('d0000000-0000-4000-8000-000000000001', 'Groupe Démo');

-- Each company's identity is its contact (contacts belong to the group).
insert into public.contacts (id, tenant_id, type, legal_name, display_name, tax_id, registry_id, billing_address, phone, email, bank_details)
values
  ('d0000000-0000-4000-8000-0000000000e1', 'd0000000-0000-4000-8000-000000000001', 'company',
   'Café des Arts SARL', 'Café des Arts', '1234567/A/M/000', 'B01234562020',
   '12 avenue Habib Bourguiba, 1001 Tunis', '+216 71 000 001', 'contact@cafedesarts.demo',
   '[{"bank":"BIAT","iban":"TN59 0800 0000 0000 0000 0001"}]'),
  ('d0000000-0000-4000-8000-0000000000e2', 'd0000000-0000-4000-8000-000000000001', 'company',
   'Pâtisserie El Wafa SARL', 'El Wafa', '7654321/B/M/000', 'B07654322021',
   '5 rue de Marseille, 1000 Tunis', '+216 71 000 002', 'contact@elwafa.demo', '[]');

insert into public.organizations (id, tenant_id, contact_id, legal_form, settings)
values
  ('d0000000-0000-4000-8000-0000000000c1', 'd0000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-0000000000e1', 'SARL',
   jsonb_build_object('delivery_print','separate','deposits_enabled',true,
     'tax_variants', jsonb_build_object('sector','other','exporter',false),
     'withholding', jsonb_build_object('enabled',false,'threshold',1000,'categories','[]'::jsonb),
     'sales_terms', 'Paiement à 30 jours. Casiers consignés à restituer.')),
  ('d0000000-0000-4000-8000-0000000000c2', 'd0000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-0000000000e2', 'SARL', default);

-- El Wafa sells croissants to the café: the café buys from El Wafa's own contact.
insert into public.contact_roles (contact_id, role) values
  ('d0000000-0000-4000-8000-0000000000e2', 'supplier'),
  ('d0000000-0000-4000-8000-0000000000e1', 'customer');

insert into public.memberships (user_id, tenant_id, organization_id, role) values
  ('d0000000-0000-4000-8000-0000000000a1', 'd0000000-0000-4000-8000-000000000001', null, 'admin'),
  ('d0000000-0000-4000-8000-0000000000b2', 'd0000000-0000-4000-8000-000000000001', null, 'member'),
  ('d0000000-0000-4000-8000-0000000000b2', 'd0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-0000000000c2', 'none');

-- ---- contacts --------------------------------------------------------
insert into public.contacts (id, tenant_id, type, legal_name, display_name, tax_id, billing_address, phone, email, contact_persons)
values
  ('d0000000-0000-4000-8000-000000000101','d0000000-0000-4000-8000-000000000001','company','Hôtel Le Belvédère SA','Hôtel Le Belvédère','1111111/C/M/000','Avenue de la Liberté, Tunis','+216 71 100 101','achats@belvedere.demo','[{"name":"Sami Ben Ali","role":"Acheteur","phone":"+216 98 100 101"}]'),
  ('d0000000-0000-4000-8000-000000000102','d0000000-0000-4000-8000-000000000001','company','Restaurant Dar Zarrouk SARL','Dar Zarrouk','2222222/D/M/000','Sidi Bou Saïd','+216 71 100 102','compta@darzarrouk.demo','[]'),
  ('d0000000-0000-4000-8000-000000000103','d0000000-0000-4000-8000-000000000001','individual','Leila Trabelsi','Leila Trabelsi',null,'La Marsa','+216 22 100 103',null,'[]'),
  ('d0000000-0000-4000-8000-000000000104','d0000000-0000-4000-8000-000000000001','public_body','Municipalité de Tunis','Municipalité de Tunis','3333333/P/N/000','Place de la Kasbah, Tunis','+216 71 100 104',null,'[]'),
  ('d0000000-0000-4000-8000-000000000201','d0000000-0000-4000-8000-000000000001','company','Société des Eaux Minérales du Nord SA','SEMN','4444444/E/M/000','Zone industrielle, Bizerte','+216 72 200 201','ventes@semn.demo','[]'),
  ('d0000000-0000-4000-8000-000000000202','d0000000-0000-4000-8000-000000000001','company','Moulins du Sahel SARL','Moulins du Sahel','5555555/F/M/000','Sousse','+216 73 200 202','commandes@moulins.demo','[]'),
  ('d0000000-0000-4000-8000-000000000203','d0000000-0000-4000-8000-000000000001','company','Torréfaction Carthage SARL','Torréfaction Carthage','6666666/G/M/000','Ben Arous','+216 71 200 203',null,'[]'),
  ('d0000000-0000-4000-8000-000000000204','d0000000-0000-4000-8000-000000000001','company','Laiterie Centrale SA','Laiterie Centrale','7777777/H/M/000','Mateur','+216 72 200 204',null,'[]'),
  ('d0000000-0000-4000-8000-000000000301','d0000000-0000-4000-8000-000000000001','company','Immobilière Lac SA','Immobilière Lac','8888888/I/M/000','Les Berges du Lac','+216 71 300 301',null,'[]'),
  ('d0000000-0000-4000-8000-000000000105','d0000000-0000-4000-8000-000000000001','company','Épicerie Ben Salah SUARL','Épicerie Ben Salah','1212121/K/M/000','Rue Charles de Gaulle, Tunis','+216 71 100 105',null,'[]'),
  ('d0000000-0000-4000-8000-000000000106','d0000000-0000-4000-8000-000000000001','company','Snack Le Coin SARL','Snack Le Coin','1313131/L/M/000','Avenue de Paris, Tunis','+216 71 100 106',null,'[]'),
  ('d0000000-0000-4000-8000-000000000107','d0000000-0000-4000-8000-000000000001','company','Clinique Les Oliviers SA','Clinique Les Oliviers','1414141/M/M/000','El Menzah, Tunis','+216 71 100 107','achats@oliviers.demo','[]'),
  ('d0000000-0000-4000-8000-000000000151','d0000000-0000-4000-8000-000000000001','individual','Hédi Gharbi','Hédi Gharbi (chauffeur)',null,'Tunis','+216 98 400 401',null,'[]'),
  ('d0000000-0000-4000-8000-000000000152','d0000000-0000-4000-8000-000000000001','company','Transports Rapides SARL','Transports Rapides','9999999/J/M/000','Zone industrielle, Ben Arous','+216 71 400 402',null,'[]');

insert into public.contact_roles (contact_id, role) values
  ('d0000000-0000-4000-8000-000000000101','customer'),
  ('d0000000-0000-4000-8000-000000000102','customer'),
  ('d0000000-0000-4000-8000-000000000103','customer'),
  ('d0000000-0000-4000-8000-000000000104','customer'),
  ('d0000000-0000-4000-8000-000000000105','customer'),
  ('d0000000-0000-4000-8000-000000000106','customer'),
  ('d0000000-0000-4000-8000-000000000107','customer'),
  ('d0000000-0000-4000-8000-000000000201','supplier'),
  ('d0000000-0000-4000-8000-000000000202','supplier'),
  ('d0000000-0000-4000-8000-000000000203','supplier'),
  ('d0000000-0000-4000-8000-000000000204','supplier'),
  ('d0000000-0000-4000-8000-000000000204','customer'),        -- both: buys pastries, sells milk
  ('d0000000-0000-4000-8000-000000000301','landlord'),
  ('d0000000-0000-4000-8000-000000000151','employee'),
  ('d0000000-0000-4000-8000-000000000152','carrier');

-- Terms differ per company: the hotel pays the café at 30 days, the pâtisserie at 60.
insert into public.contact_terms (organization_id, contact_id, payment_terms_days, payment_method, credit_limit, status, discount_percent)
values
  ('d0000000-0000-4000-8000-0000000000c1','d0000000-0000-4000-8000-000000000101', 30,'transfer', 5000,'active', null),
  ('d0000000-0000-4000-8000-0000000000c2','d0000000-0000-4000-8000-000000000101', 60,'cheque',  10000,'active', 5),
  ('d0000000-0000-4000-8000-0000000000c1','d0000000-0000-4000-8000-000000000102', 15,'cheque',   2000,'watch', null),
  ('d0000000-0000-4000-8000-0000000000c1','d0000000-0000-4000-8000-000000000103',  0,'cash',     null,'active', null),
  ('d0000000-0000-4000-8000-0000000000c1','d0000000-0000-4000-8000-000000000104', 90,'transfer', null,'active', null),
  ('d0000000-0000-4000-8000-0000000000c1','d0000000-0000-4000-8000-000000000201', 30,'transfer', null,'active', null),
  ('d0000000-0000-4000-8000-0000000000c2','d0000000-0000-4000-8000-000000000202', 45,'bill',     null,'active', null),
  ('d0000000-0000-4000-8000-0000000000c1','d0000000-0000-4000-8000-000000000203', 30,'cheque',   null,'active', null),
  ('d0000000-0000-4000-8000-0000000000c2','d0000000-0000-4000-8000-000000000204', 30,'transfer', null,'blocked', null),
  ('d0000000-0000-4000-8000-0000000000c1','d0000000-0000-4000-8000-0000000000e2', 15,'transfer', null,'active', null);  -- the café buys from El Wafa

-- ---- catalogue -------------------------------------------------------
insert into public.article_families (id, tenant_id, parent_id, code, name) values
  ('d0000000-0000-4000-8000-000000000401','d0000000-0000-4000-8000-000000000001', null, 'BOI', 'Boissons'),
  ('d0000000-0000-4000-8000-000000000402','d0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000401', 'BOI-CHAUD', 'Boissons chaudes'),
  ('d0000000-0000-4000-8000-000000000403','d0000000-0000-4000-8000-000000000001', null, 'PAT', 'Pâtisserie'),
  ('d0000000-0000-4000-8000-000000000404','d0000000-0000-4000-8000-000000000001', null, 'MP',  'Matières premières'),
  ('d0000000-0000-4000-8000-000000000405','d0000000-0000-4000-8000-000000000001', null, 'EMB', 'Emballages consignés');

-- A group category: drinks are merchandise sold on 7071 (a copy of Marchandise).
insert into public.article_categories (id, tenant_id, code, labels, sales_account_number, purchases_account_number, stock_account_number, variation_account_number) values
  ('d0000000-0000-4000-8000-000000000451','d0000000-0000-4000-8000-000000000001','boisson','{"fr":"Boisson","en":"Drink"}','7071','607','37','6037');

-- organization_id empty = shared; filled = that company only.
-- cat = a global category code, or 'boisson' (the group's own).
insert into public.articles (id, tenant_id, organization_id, code, name, category_id, family_id, base_unit_id, returnable)
select v.id::uuid, 'd0000000-0000-4000-8000-000000000001', v.org::uuid, v.code, v.name,
       (select id from public.article_categories c
         where c.code = v.cat and (c.tenant_id is null or c.tenant_id = 'd0000000-0000-4000-8000-000000000001')
         order by c.tenant_id nulls last limit 1),
       v.fam::uuid,
       (select id from public.units where tenant_id is null and code = v.unit), v.ret
from (values
  ('d0000000-0000-4000-8000-000000000501', null, 'EAU-1L',   'Eau minérale 1 L',          'boisson',          'd0000000-0000-4000-8000-000000000401','C62', false),
  ('d0000000-0000-4000-8000-000000000502', null, 'SODA-33',  'Soda 33 cl (verre)',        'boisson',          'd0000000-0000-4000-8000-000000000401','C62', false),
  ('d0000000-0000-4000-8000-000000000503', null, 'CASIER-24','Casier 24 bouteilles',      'returnable',       'd0000000-0000-4000-8000-000000000405','C62', true),
  ('d0000000-0000-4000-8000-000000000504', null, 'CAFE-GR',  'Café en grains',            'raw_material',     'd0000000-0000-4000-8000-000000000404','KGM', false),
  ('d0000000-0000-4000-8000-000000000505', null, 'LAIT',     'Lait demi-écrémé',          'raw_material',     'd0000000-0000-4000-8000-000000000404','LTR', false),
  ('d0000000-0000-4000-8000-000000000506', null, 'FARINE',   'Farine de blé',             'raw_material',     'd0000000-0000-4000-8000-000000000404','KGM', false),
  ('d0000000-0000-4000-8000-000000000507', null, 'SUCRE',    'Sucre',                     'raw_material',     'd0000000-0000-4000-8000-000000000404','KGM', false),
  ('d0000000-0000-4000-8000-000000000508', null, 'CROISSANT','Croissant au beurre',       'finished_product', 'd0000000-0000-4000-8000-000000000403','C62', false),
  ('d0000000-0000-4000-8000-000000000509','d0000000-0000-4000-8000-0000000000c1','EXPRESSO','Expresso',     'finished_product', 'd0000000-0000-4000-8000-000000000402','C62', false),
  ('d0000000-0000-4000-8000-000000000510','d0000000-0000-4000-8000-0000000000c1','CAPPU',   'Cappuccino',   'finished_product', 'd0000000-0000-4000-8000-000000000402','C62', false),
  ('d0000000-0000-4000-8000-000000000511','d0000000-0000-4000-8000-0000000000c2','GATEAU-CH','Gâteau au chocolat (8 parts)','finished_product','d0000000-0000-4000-8000-000000000403','C62', false),
  ('d0000000-0000-4000-8000-000000000512','d0000000-0000-4000-8000-0000000000c2','TRAITEUR','Prestation traiteur (heure)','service', null,'HUR', false)
) as v(id, org, code, name, cat, fam, unit, ret);

-- Default taxes: VAT 19 % on drinks and services, 7 % on food and raw materials;
-- FODEC on the sodas (provisional, to exercise compounding later).
insert into public.article_taxes (article_id, tax_id, flow)
select a.id, t.id, f.flow
  from public.articles a
  cross join (values ('sales'),('purchases')) f(flow)
  join public.taxes t on t.tenant_id is null and t.code =
       case when a.code in ('EAU-1L','SODA-33','EXPRESSO','CAPPU','TRAITEUR') then 'TN-TVA-19' else 'TN-TVA-7' end
 where a.tenant_id = 'd0000000-0000-4000-8000-000000000001' and not a.returnable;   -- a deposit carries no VAT
insert into public.article_taxes (article_id, tax_id, flow)
select 'd0000000-0000-4000-8000-000000000502', id, 'sales' from public.taxes where tenant_id is null and code = 'TN-FODEC-1';

insert into public.article_packagings (id, article_id, name, units_per_package, returnable_article_id) values
  ('d0000000-0000-4000-8000-000000000601','d0000000-0000-4000-8000-000000000501','Pack de 6', 6, null),
  ('d0000000-0000-4000-8000-000000000602','d0000000-0000-4000-8000-000000000502','Casier de 24', 24,'d0000000-0000-4000-8000-000000000503'),
  ('d0000000-0000-4000-8000-000000000603','d0000000-0000-4000-8000-000000000504','Sac de 5 kg', 5, null);

insert into public.article_barcodes (tenant_id, article_id, barcode, packaging_id) values
  ('d0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000501','6191234500011', null),
  ('d0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000501','6191234500028','d0000000-0000-4000-8000-000000000601'),
  ('d0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000502','6191234500035', null);

-- Price lists: each company its own default list, plus a wholesale list for the café.
insert into public.price_lists (id, organization_id, name, is_default) values
  ('d0000000-0000-4000-8000-000000000701','d0000000-0000-4000-8000-0000000000c1','Tarif comptoir', true),
  ('d0000000-0000-4000-8000-000000000702','d0000000-0000-4000-8000-0000000000c1','Tarif hôtels',   false),
  ('d0000000-0000-4000-8000-000000000703','d0000000-0000-4000-8000-0000000000c2','Tarif boutique', true);

insert into public.price_list_items (price_list_id, article_id, price, min_quantity, valid_from)
select v.pl::uuid, v.art::uuid, v.price, v.minq, current_date - 30
from (values
  ('d0000000-0000-4000-8000-000000000701','d0000000-0000-4000-8000-000000000501', 1.500, 1),
  ('d0000000-0000-4000-8000-000000000701','d0000000-0000-4000-8000-000000000502', 2.500, 1),
  ('d0000000-0000-4000-8000-000000000701','d0000000-0000-4000-8000-000000000508', 1.800, 1),
  ('d0000000-0000-4000-8000-000000000701','d0000000-0000-4000-8000-000000000509', 2.000, 1),
  ('d0000000-0000-4000-8000-000000000701','d0000000-0000-4000-8000-000000000510', 3.500, 1),
  ('d0000000-0000-4000-8000-000000000701','d0000000-0000-4000-8000-000000000503', 5.000, 1),   -- crate deposit
  ('d0000000-0000-4000-8000-000000000702','d0000000-0000-4000-8000-000000000501', 1.100, 1),
  ('d0000000-0000-4000-8000-000000000702','d0000000-0000-4000-8000-000000000501', 0.950, 100),
  ('d0000000-0000-4000-8000-000000000702','d0000000-0000-4000-8000-000000000502', 1.900, 1),
  ('d0000000-0000-4000-8000-000000000703','d0000000-0000-4000-8000-000000000508', 1.600, 1),
  ('d0000000-0000-4000-8000-000000000703','d0000000-0000-4000-8000-000000000511',35.000, 1),
  ('d0000000-0000-4000-8000-000000000703','d0000000-0000-4000-8000-000000000512',80.000, 1)
) as v(pl, art, price, minq);

-- The hotel is delivered at another address than its billing address.
update public.contacts set delivery_addresses = '["15 rue de Rome, 1000 Tunis"]'
 where id = 'd0000000-0000-4000-8000-000000000101';

-- The hotel buys from the café on the hotel price list.
update public.contact_terms set price_list_id = 'd0000000-0000-4000-8000-000000000702'
 where organization_id = 'd0000000-0000-4000-8000-0000000000c1' and contact_id = 'd0000000-0000-4000-8000-000000000101';

-- ---- documents and stock (slice 2) -----------------------------------
-- Issued as the admin, the way the screens do it.
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-0000000000a1', false),
       set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-0000000000a1","role":"authenticated"}', false);

-- Opening stock: one correction (in) per company 30 days ago, at cost.
insert into public.documents (id, organization_id, kind, subtype, date) values
  ('d0000000-0000-4000-8000-000000000801','d0000000-0000-4000-8000-0000000000c1','stock','correction', current_date - 30),
  ('d0000000-0000-4000-8000-000000000802','d0000000-0000-4000-8000-0000000000c2','stock','correction', current_date - 30);
insert into public.document_lines (id, document_id, position, article_id, quantity, direction)
select v.id::uuid, v.doc::uuid, v.pos, v.art::uuid, v.qty, 'in'
from (values
  ('d0000000-0000-4000-8000-000000000811','d0000000-0000-4000-8000-000000000801',1,'d0000000-0000-4000-8000-000000000501', 240),
  ('d0000000-0000-4000-8000-000000000812','d0000000-0000-4000-8000-000000000801',2,'d0000000-0000-4000-8000-000000000502', 480),
  ('d0000000-0000-4000-8000-000000000813','d0000000-0000-4000-8000-000000000801',3,'d0000000-0000-4000-8000-000000000503',  40),
  ('d0000000-0000-4000-8000-000000000814','d0000000-0000-4000-8000-000000000801',4,'d0000000-0000-4000-8000-000000000504',  25),
  ('d0000000-0000-4000-8000-000000000815','d0000000-0000-4000-8000-000000000801',5,'d0000000-0000-4000-8000-000000000505',  60),
  ('d0000000-0000-4000-8000-000000000821','d0000000-0000-4000-8000-000000000802',1,'d0000000-0000-4000-8000-000000000506', 100),
  ('d0000000-0000-4000-8000-000000000822','d0000000-0000-4000-8000-000000000802',2,'d0000000-0000-4000-8000-000000000507',  50),
  ('d0000000-0000-4000-8000-000000000823','d0000000-0000-4000-8000-000000000802',3,'d0000000-0000-4000-8000-000000000508', 200)
) as v(id, doc, pos, art, qty);
insert into public.document_line_prices (line_id, unit_price)
select v.line::uuid, v.cost
from (values
  ('d0000000-0000-4000-8000-000000000811', 0.450), ('d0000000-0000-4000-8000-000000000812', 0.900),
  ('d0000000-0000-4000-8000-000000000813', 3.000), ('d0000000-0000-4000-8000-000000000814', 28.000),
  ('d0000000-0000-4000-8000-000000000815', 1.350), ('d0000000-0000-4000-8000-000000000821', 0.950),
  ('d0000000-0000-4000-8000-000000000822', 1.400), ('d0000000-0000-4000-8000-000000000823', 0.600)
) as v(line, cost);
select public.issue_document('d0000000-0000-4000-8000-000000000801'),
       public.issue_document('d0000000-0000-4000-8000-000000000802');

-- ---- test scenarios: one customer per situation of the sales pipeline ----
-- Created and issued in date order (numbers and stock movements must follow
-- the calendar). Cancellations come last: they are dated today.
--   S1  Dar Zarrouk        quote sent 12 days ago, no answer      → Devis en attente
--   S2  Municipalité       quote refused                          → Perdu
--   S3  Clinique           order received, nothing delivered      → À livrer
--   S4  Hôtel (2nd sale)   order half delivered, 1 crate out      → À livrer
--   S5  Épicerie           delivered, part of it returned damaged → À facturer
--   S6  Hôtel (El Wafa)    catering hours only, no delivery       → À facturer
--   S7  Snack              counter delivery note, not confirmed   → Livraison à confirmer
--   S8  Laiterie           delivery note cancelled                → À livrer again, stock back
--   S9  Épicerie           customer return of damaged soda        (in S5)
--   S10 Leila              draft quote                            → Brouillon
--   S11 Snack              delivery beyond stock                  → negative water stock
--   S12 Hôtel (1st sale)   delivered and confirmed, crates back   → À facturer
--   Crates: the hotel returns 3 crates in one go; 2 settle S12, 1 goes to S4.
create function pg_temp.doc(p_org uuid, p_kind text, p_sub text, p_contact uuid, p_date date)
returns uuid language sql as $$
  insert into public.documents (organization_id, kind, subtype, contact_id, date)
  values (p_org, p_kind, p_sub, p_contact, p_date) returning id
$$;
-- A line at the customer's default price (quotes, orders, invoices and delivery notes hold a price).
create function pg_temp.line(p_doc uuid, p_pos int, p_article uuid, p_qty numeric, p_pack uuid default null)
returns uuid language plpgsql as $$
declare v uuid; d public.documents;
begin
  select * into d from public.documents where id = p_doc;
  insert into public.document_lines (document_id, position, article_id, quantity, packaging_id)
  values (p_doc, p_pos, p_article, p_qty, p_pack) returning id into v;
  if d.kind in ('quote','order','invoice') or d.subtype in ('delivery','client_return') then
    insert into public.document_line_prices (line_id, unit_price)
    select v, coalesce(public.default_unit_price(d.organization_id, d.contact_id, p_article, l.base_quantity, d.date), 0)
      from public.document_lines l where l.id = v;
  end if;
  return v;
end $$;
-- Continue a document into a draft dated p_date.
create function pg_temp.next(p_from uuid, p_kind text, p_sub text, p_date date)
returns uuid language plpgsql as $$
declare v uuid;
begin
  v := public.derive_document(p_from, p_kind, p_sub);
  update public.documents set date = p_date where id = v;
  return v;
end $$;
create function pg_temp.deliver(p_doc uuid, p_driver uuid, p_at timestamptz, p_by text)
returns void language sql as $$
  insert into public.document_deliveries (document_id, delivery_address, driver_contact_id, delivered_at, received_by)
  select p_doc, coalesce(c.delivery_addresses->>0, c.billing_address), p_driver, p_at, p_by
    from public.documents d join public.contacts c on c.id = d.contact_id where d.id = p_doc
$$;

do $$
declare
  cafe   uuid := 'd0000000-0000-4000-8000-0000000000c1';
  wafa   uuid := 'd0000000-0000-4000-8000-0000000000c2';
  hotel  uuid := 'd0000000-0000-4000-8000-000000000101';
  zarr   uuid := 'd0000000-0000-4000-8000-000000000102';
  leila  uuid := 'd0000000-0000-4000-8000-000000000103';
  muni   uuid := 'd0000000-0000-4000-8000-000000000104';
  epic   uuid := 'd0000000-0000-4000-8000-000000000105';
  snack  uuid := 'd0000000-0000-4000-8000-000000000106';
  clin   uuid := 'd0000000-0000-4000-8000-000000000107';
  lait   uuid := 'd0000000-0000-4000-8000-000000000204';
  hedi   uuid := 'd0000000-0000-4000-8000-000000000151';
  trans  uuid := 'd0000000-0000-4000-8000-000000000152';
  eau    uuid := 'd0000000-0000-4000-8000-000000000501';
  soda   uuid := 'd0000000-0000-4000-8000-000000000502';
  crate  uuid := 'd0000000-0000-4000-8000-000000000503';
  cappu  uuid := 'd0000000-0000-4000-8000-000000000510';
  croiss uuid := 'd0000000-0000-4000-8000-000000000508';
  traiteur uuid := 'd0000000-0000-4000-8000-000000000512';
  pack6  uuid := 'd0000000-0000-4000-8000-000000000601';
  case24 uuid := 'd0000000-0000-4000-8000-000000000602';
  t date := current_date;
  q uuid; o uuid; bl uuid; x uuid;
  s2 uuid; s4o uuid; s8bl uuid;
begin
  -- d-12  S1: quote to Dar Zarrouk, no answer yet
  q := pg_temp.doc(cafe, 'quote', null, zarr, t - 12);
  perform pg_temp.line(q, 1, soda, 2, case24); perform pg_temp.line(q, 2, crate, 2);
  perform pg_temp.line(q, 3, eau, 10, pack6);
  perform public.issue_document(q);

  -- d-11  S12: the hotel's first order (no quote)
  o := pg_temp.doc(cafe, 'order', null, hotel, t - 11);
  perform pg_temp.line(o, 1, soda, 2, case24); perform pg_temp.line(o, 2, crate, 2);
  perform public.issue_document(o);

  -- d-10  S2: quote to the municipality (refused at the end)
  s2 := pg_temp.doc(cafe, 'quote', null, muni, t - 10);
  perform pg_temp.line(s2, 1, eau, 20, pack6);
  perform public.issue_document(s2);
  --       S12: delivered in full by Hédi, confirmed
  bl := pg_temp.next(o, 'stock', 'delivery', t - 10);
  perform public.issue_document(bl);
  perform pg_temp.deliver(bl, hedi, (t - 10) + time '10:30', 'Sami Ben Ali');

  -- d-9   S3: quote to the clinic
  q := pg_temp.doc(cafe, 'quote', null, clin, t - 9);
  perform pg_temp.line(q, 1, eau, 30, pack6);
  perform public.issue_document(q);

  -- d-8   S3: the clinic orders; S4: second quote to the hotel
  o := pg_temp.next(q, 'order', null, t - 8);
  perform public.issue_document(o);
  q := pg_temp.doc(cafe, 'quote', null, hotel, t - 8);
  perform pg_temp.line(q, 1, soda, 3, case24); perform pg_temp.line(q, 2, crate, 3);
  perform pg_temp.line(q, 3, eau, 12, pack6);
  perform public.issue_document(q);

  -- d-7   S4: the hotel orders
  s4o := pg_temp.next(q, 'order', null, t - 7);
  update public.documents set external_number = 'BEL-2291' where id = s4o;   -- the hotel's own order number
  perform public.issue_document(s4o);

  -- d-6   S4: first delivery, 2 of 3 cases (and 2 crates), no water yet
  bl := pg_temp.next(s4o, 'stock', 'delivery', t - 6);
  update public.document_lines set quantity = 2 where document_id = bl and article_id in (soda, crate);
  delete from public.document_lines where document_id = bl and article_id = eau;
  perform public.issue_document(bl);
  perform pg_temp.deliver(bl, hedi, (t - 6) + time '09:15', 'Sami Ben Ali');
  --       S5: the grocery orders directly
  o := pg_temp.doc(cafe, 'order', null, epic, t - 6);
  perform pg_temp.line(o, 1, soda, 3, case24); perform pg_temp.line(o, 2, crate, 3);
  perform pg_temp.line(o, 3, eau, 10, pack6);
  perform public.issue_document(o);

  -- d-5   S5: delivered in full by the carrier, confirmed
  bl := pg_temp.next(o, 'stock', 'delivery', t - 5);
  perform public.issue_document(bl);
  perform pg_temp.deliver(bl, trans, (t - 5) + time '14:00', 'M. Ben Salah');
  x := bl;
  --       S6: El Wafa sells catering hours to the hotel (a service: nothing to deliver)
  o := pg_temp.doc(wafa, 'order', null, hotel, t - 5);
  perform pg_temp.line(o, 1, traiteur, 4);
  perform public.issue_document(o);

  -- d-4   S7: counter delivery note to the snack, not confirmed yet
  bl := pg_temp.doc(cafe, 'stock', 'delivery', snack, t - 4);
  perform pg_temp.line(bl, 1, soda, 1, case24); perform pg_temp.line(bl, 2, crate, 1);
  perform public.issue_document(bl);
  perform pg_temp.deliver(bl, hedi, null, null);
  --       S8: the dairy orders water
  o := pg_temp.doc(cafe, 'order', null, lait, t - 4);
  perform pg_temp.line(o, 1, eau, 6, pack6);
  perform public.issue_document(o);

  -- d-3   S8: delivery note (cancelled at the end)
  s8bl := pg_temp.next(o, 'stock', 'delivery', t - 3);
  perform public.issue_document(s8bl);

  -- d-2   S9: the grocery returns 6 damaged bottles of soda
  bl := pg_temp.next(x, 'stock', 'client_return', t - 2);
  delete from public.document_lines where document_id = bl and article_id <> soda;
  update public.document_lines set packaging_id = null, quantity = 6 where document_id = bl;
  perform public.issue_document(bl);
  --       Crates: the hotel returns 3 crates in one go (its account, not one sale)
  bl := pg_temp.doc(cafe, 'stock', 'returnable_back', hotel, t - 2);
  perform pg_temp.line(bl, 1, crate, 3);
  perform public.issue_document(bl);

  -- d-1   S11: a big water delivery to the snack, beyond stock
  bl := pg_temp.doc(cafe, 'stock', 'delivery', snack, t - 1);
  perform pg_temp.line(bl, 1, eau, 50, pack6);
  perform public.issue_document(bl);

  -- today S10: a draft quote for Leila
  q := pg_temp.doc(cafe, 'quote', null, leila, t);
  perform pg_temp.line(q, 1, cappu, 10); perform pg_temp.line(q, 2, croiss, 10);

  -- today: cancellations (dated today)
  perform public.cancel_document(s2);     -- S2 refused
  perform public.cancel_document(s8bl);   -- S8 delivery cancelled, stock back
end $$;

-- ---- invoices (slice 3) --------------------------------------------
-- Left to invoice for testing: S5 grocery (delivered, part returned), S6 catering
-- (service), S3 clinic (invoice before delivery), S4 hotel (partly delivered).
--   S13 Leila    direct invoice 20 days ago, due cash on the day   → À encaisser, en retard
--   S12 Hôtel    invoiced from its delivery note, credit note for
--                6 damaged bottles                                 → À encaisser
--   S11 Snack    draft invoice of the water delivery note          → Brouillon à émettre
create function pg_temp.invoice_at(p_doc uuid, p_date date)
returns void language sql as $$
  update public.documents set date = p_date where id = p_doc;
  update public.document_financials f
     set due_date = p_date + coalesce((select ct.payment_terms_days from public.contact_terms ct
                                        where ct.organization_id = d.organization_id and ct.contact_id = d.contact_id), 0)
    from public.documents d where d.id = p_doc and f.document_id = d.id;
$$;

do $$
declare
  cafe   uuid := 'd0000000-0000-4000-8000-0000000000c1';
  hotel  uuid := 'd0000000-0000-4000-8000-000000000101';
  leila  uuid := 'd0000000-0000-4000-8000-000000000103';
  snack  uuid := 'd0000000-0000-4000-8000-000000000106';
  soda   uuid := 'd0000000-0000-4000-8000-000000000502';
  crate  uuid := 'd0000000-0000-4000-8000-000000000503';
  cappu  uuid := 'd0000000-0000-4000-8000-000000000510';
  croiss uuid := 'd0000000-0000-4000-8000-000000000508';
  t date := current_date;
  inv uuid; av uuid; bl uuid;
begin
  -- d-20  S13: Leila, a direct invoice (no quote), due the same day
  inv := pg_temp.doc(cafe, 'invoice', null, leila, t - 20);
  perform pg_temp.line(inv, 1, cappu, 20); perform pg_temp.line(inv, 2, croiss, 20);
  perform pg_temp.invoice_at(inv, t - 20);
  perform public.issue_invoice(inv);

  -- d-9   S12: the hotel's first delivery note, invoiced
  select d.id into bl from public.documents d
   where d.organization_id = cafe and d.contact_id = hotel and d.subtype = 'delivery' and d.date = t - 10;
  inv := public.create_invoice(array[bl]);
  perform pg_temp.invoice_at(inv, t - 9);
  perform public.issue_invoice(inv);

  -- d-1   S12: credit note for 6 damaged bottles (no return to stock)
  av := public.create_credit_note(inv);
  update public.documents set date = t - 1 where id = av;
  delete from public.document_lines where document_id = av and article_id <> soda;
  update public.document_lines set packaging_id = null, quantity = 6 where document_id = av;
  perform public.issue_credit_note(av);

  -- today S11: draft invoice of the snack's big water delivery note
  select d.id into bl from public.documents d
   where d.organization_id = cafe and d.contact_id = snack and d.subtype = 'delivery' and d.date = t - 1;
  perform public.create_invoice(array[bl]);
end $$;

-- ---- purchases (slice 4) --------------------------------------------
--   A1 Torréfaction  order of 10 bags less 10 %, 6 received            → À recevoir
--   A2 Moulins       flour and sugar received without an order (Wafa)  → Facture attendue
--   A3 Laiterie      milk received at 1.300, invoiced at 1.365, stamp
--                    duty, late; we hold 5 of their crates             → À payer, en retard
--   A4 SEMN          water ordered today: receiving it ends the
--                    negative water stock of S11                       → À recevoir
--   A5 Moulins       draft invoice for a delivery fee, no number       → Brouillon
--   A6 SEMN          their quote for soda, received 3 days ago         → Devis en attente
insert into public.articles (id, tenant_id, code, name, category_id, base_unit_id, returnable)
select 'd0000000-0000-4000-8000-000000000513', a.tenant_id, 'CAISSE-LAIT', 'Caisse à lait (Laiterie Centrale)',
       a.category_id, a.base_unit_id, true
  from public.articles a where a.id = 'd0000000-0000-4000-8000-000000000503';
insert into public.supplier_article_refs (tenant_id, supplier_id, article_id, supplier_code, raw_label) values
  ('d0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000203','d0000000-0000-4000-8000-000000000504','ARA-5','Arabica torréfié, sac 5 kg'),
  ('d0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000201','d0000000-0000-4000-8000-000000000501','EM100','Eau minérale PET 1 L');

create function pg_temp.pdoc(p_org uuid, p_kind text, p_sub text, p_contact uuid, p_date date, p_ext text default null)
returns uuid language sql as $$
  insert into public.documents (organization_id, kind, subtype, flow, contact_id, date, external_number)
  values (p_org, p_kind, p_sub, 'purchase', p_contact, p_date, p_ext) returning id
$$;
create function pg_temp.pline(p_doc uuid, p_pos int, p_article uuid, p_qty numeric, p_price numeric, p_pack uuid default null)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.document_lines (document_id, position, article_id, quantity, packaging_id)
  values (p_doc, p_pos, p_article, p_qty, p_pack) returning id into v;
  insert into public.document_line_prices (line_id, unit_price) values (v, p_price);
  return v;
end $$;

do $$
declare
  cafe   uuid := 'd0000000-0000-4000-8000-0000000000c1';
  wafa   uuid := 'd0000000-0000-4000-8000-0000000000c2';
  semn   uuid := 'd0000000-0000-4000-8000-000000000201';
  moul   uuid := 'd0000000-0000-4000-8000-000000000202';
  torr   uuid := 'd0000000-0000-4000-8000-000000000203';
  lait   uuid := 'd0000000-0000-4000-8000-000000000204';
  eau    uuid := 'd0000000-0000-4000-8000-000000000501';
  grain  uuid := 'd0000000-0000-4000-8000-000000000504';
  milk   uuid := 'd0000000-0000-4000-8000-000000000505';
  farine uuid := 'd0000000-0000-4000-8000-000000000506';
  sucre  uuid := 'd0000000-0000-4000-8000-000000000507';
  caisse uuid := 'd0000000-0000-4000-8000-000000000513';
  pack6  uuid := 'd0000000-0000-4000-8000-000000000601';
  sac5   uuid := 'd0000000-0000-4000-8000-000000000603';
  t date := current_date;
  o uuid; r uuid; inv uuid; l uuid;
begin
  -- A1
  o := pg_temp.pdoc(cafe, 'order', null, torr, t - 18);
  l := pg_temp.pline(o, 1, grain, 10, 30, sac5);
  insert into public.price_components (document_id, line_id, type, code, method, value, sequence)
  values (o, l, 'discount', 'REMISE', 'percent', 10, 10);
  perform public.issue_document(o);
  r := pg_temp.next(o, 'stock', 'receipt', t - 14);
  update public.document_lines set quantity = 6 where document_id = r;
  update public.documents set external_number = 'BL-4471' where id = r;
  perform public.issue_document(r);

  -- A2
  r := pg_temp.pdoc(wafa, 'stock', 'receipt', moul, t - 8, 'MS-20931');
  perform pg_temp.pline(r, 1, farine, 200, 0.980); perform pg_temp.pline(r, 2, sucre, 50, 1.450);
  perform public.issue_document(r);

  -- A3: 100 x 1.365 = 136.500, VAT 7 % 9.555, crates 5 x 4.000, stamp 1.000
  r := pg_temp.pdoc(cafe, 'stock', 'receipt', lait, t - 12, 'LC-BL-310');
  perform pg_temp.pline(r, 1, milk, 100, 1.300); perform pg_temp.pline(r, 2, caisse, 5, 4);
  perform public.issue_document(r);
  inv := public.create_invoice(array[r]);
  perform pg_temp.invoice_at(inv, t - 11);
  update public.documents set external_number = 'LC-2026-881' where id = inv;
  update public.document_line_prices set unit_price = 1.365
   where line_id = (select id from public.document_lines where document_id = inv and article_id = milk);
  insert into public.price_components (document_id, type, tax_id, code, method, value, sequence)
  select inv, 'tax', id, code, method, fixed_amount, sequence from public.taxes where tenant_id is null and code = 'TN-TIMBRE';
  update public.document_financials set printed_total = 167.055 where document_id = inv;
  perform public.issue_invoice(inv);

  -- A4
  o := pg_temp.pdoc(cafe, 'order', null, semn, t);
  perform pg_temp.pline(o, 1, eau, 50, 0.420, pack6);
  perform public.issue_document(o);

  -- A5
  inv := pg_temp.pdoc(wafa, 'invoice', null, moul, t - 2);
  insert into public.document_lines (document_id, position, description, quantity)
  values (inv, 1, 'Frais de livraison', 1) returning id into l;
  insert into public.document_line_prices (line_id, unit_price) values (l, 25);

  -- A6: 240 x 0.850 = 204.000, VAT 19 % 38.760
  o := pg_temp.pdoc(cafe, 'quote', null, semn, t - 3, 'OFF-118');
  perform pg_temp.pline(o, 1, 'd0000000-0000-4000-8000-000000000502', 240, 0.850);
  perform public.issue_document(o);
end $$;

select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
