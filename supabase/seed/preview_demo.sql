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
  ('d0000000-0000-4000-8000-000000000151','d0000000-0000-4000-8000-000000000001','individual','Hédi Gharbi','Hédi Gharbi (chauffeur)',null,'Tunis','+216 98 400 401',null,'[]'),
  ('d0000000-0000-4000-8000-000000000152','d0000000-0000-4000-8000-000000000001','company','Transports Rapides SARL','Transports Rapides','9999999/J/M/000','Zone industrielle, Ben Arous','+216 71 400 402',null,'[]');

insert into public.contact_roles (contact_id, role) values
  ('d0000000-0000-4000-8000-000000000101','customer'),
  ('d0000000-0000-4000-8000-000000000102','customer'),
  ('d0000000-0000-4000-8000-000000000103','customer'),
  ('d0000000-0000-4000-8000-000000000104','customer'),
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

-- The hotel has a goods entrance: the delivery note's address comes from here.
update public.contacts set delivery_addresses = '["Entrée marchandises, rue de Rome, Tunis"]'
 where id = 'd0000000-0000-4000-8000-000000000101';

-- The hotel buys from the café on the hotel price list.
update public.contact_terms set price_list_id = 'd0000000-0000-4000-8000-000000000702'
 where organization_id = 'd0000000-0000-4000-8000-0000000000c1' and contact_id = 'd0000000-0000-4000-8000-000000000101';

-- ---- documents and stock (slice 2) -----------------------------------
-- Issued as the admin, the way the screens do it.
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-0000000000a1', false),
       set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-0000000000a1","role":"authenticated"}', false);

-- Opening stock: one correction (in) per company on the 1st of the month, at cost.
insert into public.documents (id, organization_id, kind, subtype, date) values
  ('d0000000-0000-4000-8000-000000000801','d0000000-0000-4000-8000-0000000000c1','stock','correction', date_trunc('month', current_date)::date),
  ('d0000000-0000-4000-8000-000000000802','d0000000-0000-4000-8000-0000000000c2','stock','correction', date_trunc('month', current_date)::date);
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

-- An issued quote from the café to the hotel (2 crates of soda + the crates), ready to become an order.
insert into public.documents (id, organization_id, kind, contact_id) values
  ('d0000000-0000-4000-8000-000000000851','d0000000-0000-4000-8000-0000000000c1','quote','d0000000-0000-4000-8000-000000000101');
insert into public.document_financials (document_id, payment_terms) values
  ('d0000000-0000-4000-8000-000000000851', 'Paiement à 30 jours, par virement');
insert into public.document_lines (id, document_id, position, article_id, quantity, packaging_id) values
  ('d0000000-0000-4000-8000-000000000861','d0000000-0000-4000-8000-000000000851',1,'d0000000-0000-4000-8000-000000000502',2,'d0000000-0000-4000-8000-000000000602'),
  ('d0000000-0000-4000-8000-000000000862','d0000000-0000-4000-8000-000000000851',2,'d0000000-0000-4000-8000-000000000503',2,null),
  ('d0000000-0000-4000-8000-000000000863','d0000000-0000-4000-8000-000000000851',3,'d0000000-0000-4000-8000-000000000501',12,'d0000000-0000-4000-8000-000000000601');
insert into public.document_line_prices (line_id, unit_price)
select l.id, public.default_unit_price(d.organization_id, d.contact_id, l.article_id, l.base_quantity, d.date)
  from public.document_lines l join public.documents d on d.id = l.document_id
 where l.document_id = 'd0000000-0000-4000-8000-000000000851';
select public.issue_document('d0000000-0000-4000-8000-000000000851');

select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
