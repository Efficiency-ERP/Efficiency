# Slice 1 — foundation, contacts, catalogue and price lists

**Status: LOCKED (11 Dec 2026).**
Database: one migration, `supabase/migrations/20261207120000_v1_slice1.sql`.
Preview (`wsircykydwezvccabjps`) is built from exactly this file: its migration list holds only `v1_slice1`, and the
stored statements match the file. Approved 12 Dec 2026 and merged into `dev`, which runs on preview. Production (`yxvtlhgopujigpszqdbt`) stays empty until go-live, when it gets the same file.
Pull request: https://github.com/Efficiency-ERP/Efficiency/pull/8

## What "locked" means

- The migration file never changes again. The build checks its SHA-256 (`supabase/migrations/locked.sha256`,
  `scripts/check-locked-migrations.mjs`, run by `npm run build` and on Vercel) and fails if it was edited, renamed or removed.
- A later change to anything below is made with a **new migration file**, in the pull request of the slice that needs it,
  and is listed in [Changes after lock](#changes-after-lock) with the reason. Nothing changes silently.
- Screens of this slice can still be improved without touching the database. Those changes do not need a new migration,
  but a change in behaviour is noted here too.

## Scope

**Tables (22) and one view**

| Part | Tables |
|---|---|
| Foundation | currencies, users, tenants, organizations, memberships, permissions, role_permissions, notes, logs |
| Contacts | contacts, contact_roles, contact_terms (+ `organizations.contact_id`) |
| Catalogue | units, taxes, article_categories, article_families, articles, article_taxes, article_packagings, article_barcodes, price_lists, price_list_items |
| View | organization_articles (each company's catalogue with its current default price) |

Shared types: `money3`, `qty3`, `fx6`, `pct4`, `month_start`. Helpers in schema `private`: `org_role`, `user_org_ids`,
`admin_org_ids`, `user_tenant_ids`, `admin_tenant_ids`, `tenant_mate_ids`, `locked_company_contact_ids`, `log_change`,
`touch_updated_at`, and the same-tenant / company-contact guards.

**Screens**: session, company switcher, profile and settings; company edit; contacts (list, view, add, edit, per-company
conditions); articles (list, view, add, edit, packaging, barcodes, prices); Articles › Tarifs; Articles › Catégories;
Journaux (logs written by the database); dashboard with the "À compléter" list.
Hidden until their slice (out of the menu, URLs redirect, skipped by tsc and lint): sales, purchases, invoices, stock,
consignments, printing, adding a company. One list controls this: `src/lib/v1-scope.ts`.

## Decisions

### Companies and contacts

1. **Contacts belong to the group (tenant), not to one company.** What differs per company is in `contact_terms`:
   payment terms and method, credit limit, price list, discount, status, VAT exemption, withholding category.
2. **A company's identity is its own contact** (`organizations.contact_id`, required, unique): raison sociale, nom court,
   matricule fiscal, registre de commerce, address, phone, email, bank details. The 7 identity columns that were on
   `organizations` were removed, as was `contacts.internal_organization_id`. Sister companies see each other as contacts,
   so sales between them need nothing more.
   - Only that company's admins can edit or delete its contact (members can read and use it).
   - It cannot be deactivated while the company exists.
   - It must be in the company's group.
   - On screen: badge "Société du groupe"; editing it opens the company page.
3. **The company keeps what is its own**: legal form (kept on purpose), logo, convention, currency, VAT status,
   fiscal year, start month, stamp duty, exchange-rate rule, settings.
4. **Type vs role.** Type = what the contact is legally (company / individual / public body): it decides what is expected
   (a company should have a matricule fiscal). Roles = what it is to you (customer, supplier, employee, lender, landlord,
   tax authority, carrier, partner): they decide where it is offered. Independent; several roles per contact. All 8 kept.
5. **The four identity fields**: raison sociale (legal name, printed), nom court (everyday name; falls back to the
   raison sociale), matricule fiscal (printed, warning if missing on a company customer/supplier), registre de commerce.

### Articles

6. **Shared or company-only** (`articles.organization_id`, DEVIATION agreed 7 Dec): empty = every company of the group.
7. **Catégorie comptable replaces "nature"** (`article_categories`): four account numbers (sales, purchases, stock,
   variation), each optional, resolved in each company's chart. Standard rows per convention are read-only; a group adds
   its own (copy from an existing one). An article can override any of the four accounts.
   TN seed: Marchandise 707/607/37/6037 · Matière première –/601/31/6031 · Produit fini 701/–/35/713 ·
   Service 706/604/–/– · Charge –/–/–/– · Emballage consigné 4196/4096/326/–.
8. **Bought or sold is not a flag.** It follows from the accounts (category or override) and the taxes per direction.
   An exception is handled by filling the missing account on that article.
9. **Removed from articles**: `nature`, `expense_account_number` (now the category/override accounts), `recipe_mode`
   (moves to `recipes.mode`, production slice: having a recipe makes a finished product), `markup_percent` (prices live
   in price lists).
10. **Default taxes per article** are a small table (`article_taxes`, per flow), not arrays (DEVIATION: every tax
    reference is checked).
11. **Conditionnement** (`article_packagings`): the packs, cartons, crates and bags an article is bought or sold in, in
    base units; each can have its own barcode and a linked consigned article.
12. **Supplier wording and supplier cartons**: `supplier_article_refs` (purchases slice) maps a supplier's code and name to
    our article and one of its packagings. Nothing to add in this slice.

### Consignment

13. **A consigned article is a flag** (`articles.returnable`). Its **deposit is its price** in the price lists: different
    amounts per company, per customer tariff and per direction, with history. Posted through its category (4196 / 4096),
    never as a sale, with no VAT.
14. **Removed**: `articles.ownership` and `articles.deposit_amount`. Who owns the containers comes from the movements.
15. **Link to a product** through its packaging (`article_packagings.returnable_article_id`).
16. **Balances** (stock and consignments slices): one running balance per contact and container, from `stock_movements`
    (view `returnable_balances`). Both directions with the same contact net out; keeping them apart needs two articles.
17. **Missing deposit price** is a warning ("consigne sans montant") with a button, on the article page and the dashboard.
18. **Rule for the sales slice**: a customer discount never applies to a deposit line.

### Prices and cost

19. **Selling price**: `price_list_items` (per company list, quantity breaks, a new price = a new row with a start date).
20. **Purchase price**: on the purchase document lines. **Cost**: weighted average kept by `stock_movements` /
    `stock_balances` (stock slice). Example: buy 5 at 10 and 6 at 12 → 11 units, average 11.091; sell 3 at 20 →
    cost 33.273, margin 26.727.

### Foundation

21. **Logs are written by the database only** (trigger `log_change`), with `tenant_id` for group-level records
    (DEVIATION: the model had organization_id only).
22. **Members see the names of the people in their group** (`tenant_mate_ids`), so the logs show who did what.
23. **Fields kept for later slices** (needed, just not used yet): `organizations.logo_attachment_id` (printing),
    `contact_terms.default_expense_account_id` (accounting), `tenants.reporting_currency` (consolidation),
    `users.language`, `logs.note_id`, `notes`, `permissions` / `role_permissions`, the tax columns `due_on`, `valid_to`,
    `pending_account_number`, and the settings for withholding, delivery printing and consignments.

### Interface

24. Language selector removed (French only for now; `users.language` kept). Dark theme removed.
25. `TN-TVA-0` is labelled "Exonéré de TVA".

## Open items (data or screens only, no structure)

- **Cofounder to confirm**: the TN category account numbers, FODEC and stamp duty (rows marked "fictif").
- **Hidden legacy screens** still use the old company fields and `contacts.internal_organization_id`. They are rewritten in
  their own slices; until then they stay hidden.
- **Supabase advisor**: "leaked password protection" is off. It's an Auth setting, not a migration; to switch on in both
  projects.
- **A packaging's linked article is not checked to be consigned** in the database; the screen only offers consigned
  articles.
- **Production stays empty** until go-live; a one-off setup for the real companies comes then.
- **Browser tests** can't run from the build environment (its network blocks Supabase). Checks were done by acting as each
  demo user in SQL, plus `tsc`, lint and `next build`; the test checklist is in the pull request.

## Suggestions for later (not in this slice)

- **Company setting "Consignes"** (`settings.deposits_enabled`) is saved but nothing reacts to it yet. Suggestion: off →
  no deposit warnings for that company, no consigne link on its packagings; off for the whole group → no Consigne card.
  Screen-only, no structure change. Kept for later on 11 Dec 2026.

## Checks done on preview

- As the member: sees one company (Café des Arts), 11 contacts, 10 articles in the café catalogue, the names of both users;
  can edit an ordinary contact; cannot edit or delete a company's contact; a standard category is read-only.
- As the admin: can edit the café's contact.
- Refused by the database: deactivating a company's contact; linking a company to another group's contact; an article
  using a category from another group.
- Security advisor: only the leaked-password warning above.

## Demo data (preview only)

`supabase/seed/preview_demo.sql`, never run on production. Logins `admin@efficiency.demo` (admin of the group) and
`membre@efficiency.demo` (member, Pâtisserie hidden), password `Demo-2026!`.

## Changes after lock

Made by slice 4, in its own migration `supabase/migrations/20261228120000_v1_slice4.sql` (this file is untouched):

- `taxes`: FODEC and the stamp duty now apply to sales and purchases (`applies_to = 'both'`), because suppliers
  charge them too.
