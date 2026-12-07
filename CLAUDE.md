# Efficiency — working rules

## Infrastructure

| Environment | Vercel | Supabase project | Ref |
|---|---|---|---|
| Production | team "Efficiency", project `efficiency`, deploys `main` | `efficiency` | `yxvtlhgopujigpszqdbt` |
| Preview | every other branch / pull request | `efficiency-preview` | `wsircykydwezvccabjps` |

Both are in eu-central-1 (Frankfurt). The old Vercel/Supabase accounts are a read-only reference: never touch them.

## Source of truth

- V1 model (schema, calculation engine, 10 worked examples): https://claude.ai/artifact/DuNag41LNh9poDDnzjizXb
- Cofounder plan: https://claude.ai/artifact/HqTGLLCPnUbFsJ17wV9KBQ

The V1 database is built fresh from the V1 model. The old `supabase/00-22` scripts are history only and are never applied to the new projects. The app code is evolved, not rebuilt: existing screens are moved onto the new tables.

## Delivery in slices

V1 is delivered in slices. Each slice is one pull request with:
1. the tables it needs, as one or more migration files in `supabase/migrations/`;
2. the screens that use those tables, updated in the same pull request;
3. a test checklist in the pull request description (5–10 concrete things to try).

Screens not yet moved to the new tables are hidden, never left broken.

## Database changes: preview first, production after approval

1. Write the migration file in `supabase/migrations/` and show the SQL before applying it.
2. Apply it to **preview** (`wsircykydwezvccabjps`) only. The user tests on the pull request's preview URL.
3. Fixes are re-applied to preview only.
4. Only after the user approves the slice: merge to `main`, then apply **the same files** to **production** (`yxvtlhgopujigpszqdbt`).

Production never receives a change that was not tested on preview. Every schema change goes through a migration file: no structural edits by hand in either dashboard (editing test data is fine). Both projects' migration lists must match once a slice is merged.

## Product rules

- Cofounder answers change data (rates, accounts, templates), never structure.
- VAT on services is a template option (at invoice or at payment).
- Batches and expiry dates stay out of V1.
- Nothing blocks the user: anything missing becomes a warning with a button to fix it.
- Test data may be reset, never converted.
- No unnecessary fields: once we agree a field is not needed, it is deleted (migration + model), never just hidden.
