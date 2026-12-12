# Efficiency — working rules

## Infrastructure

| Environment | Vercel | Supabase project | Ref |
|---|---|---|---|
| Production | team "Efficiency", project `efficiency`, deploys `main` | `efficiency` | `yxvtlhgopujigpszqdbt` |
| Dev | branch `dev`: every approved slice, stable preview URL | `efficiency-preview` | `wsircykydwezvccabjps` |
| Preview | every other branch / pull request | `efficiency-preview` | `wsircykydwezvccabjps` |

Both are in eu-central-1 (Frankfurt). The old Vercel/Supabase accounts are a read-only reference: never touch them.

## Who does what (models)

- **Main session (Opus):** discussion, design, the model doc, migrations (shown, then applied to preview), review of every change before it is committed, commits and pushes.
- **`implementer` agent (Sonnet):** writes the code once a change is agreed, from a precise brief. It never touches a database, never commits or pushes.
- **`reader` agent (Haiku):** reads the code and reports (where something is used, what a screen does, what a change would touch). Read-only.
- The main session reviews the implementer's diff (and checks any reader finding it acts on) before committing. Small fixes of a few lines are made directly, without an agent.

## Source of truth

- V1 model (schema, calculation engine, 10 worked examples): https://claude.ai/artifact/DuNag41LNh9poDDnzjizXb
- Cofounder plan: https://claude.ai/artifact/HqTGLLCPnUbFsJ17wV9KBQ

The V1 database is built fresh from the V1 model. The old `supabase/00-22` scripts are history only and are never applied to the new projects. The app code is evolved, not rebuilt: existing screens are moved onto the new tables.

## Delivery in slices

V1 is delivered in slices. Each slice is one pull request **into `dev`** with:
1. the tables it needs, as one or more migration files in `supabase/migrations/`;
2. the screens that use those tables, updated in the same pull request;
3. a test checklist in the pull request description (5–10 concrete things to try).

Screens not yet moved to the new tables are hidden, never left broken.

## Database changes: preview first, production only at go-live

1. Write the migration file in `supabase/migrations/` and show the SQL before applying it.
2. Apply it to **preview** (`wsircykydwezvccabjps`) only. The user tests on the pull request's preview URL.
3. Fixes are re-applied to preview only.
4. After the user approves the slice: lock it and merge its pull request into **`dev`**. `dev` runs on the preview database, which already has the migration.
5. `main` and **production** (`yxvtlhgopujigpszqdbt`) are not used until the user decides to go live. Then `dev` is merged into `main` and **the same files**, in order, are applied to production.

Production never receives a change that was not tested on preview, and stays empty until go-live.

## One migration per slice, locked

- Each slice has **one** migration file. While the slice is under test it is edited in place and preview is rebuilt from it (test data is reset).
- When the slice is locked, its file's SHA-256 goes into `supabase/migrations/locked.sha256`; `npm run build` (and Vercel) fails if a locked file changes.
- A locked slice is never edited. A change to it is a **new** migration file in the slice that needs it, recorded with its reason under "Changes after lock" in `docs/slices/slice-N.md`.
- Each slice's decisions, open items and checks live in `docs/slices/slice-N.md`. Slice 1 is locked: `docs/slices/slice-1.md`. Every schema change goes through a migration file: no structural edits by hand in either dashboard (editing test data is fine). At go-live, production's migration list must match preview's.

## Product rules

- Cofounder answers change data (rates, accounts, templates), never structure.
- VAT on services is a template option (at invoice or at payment).
- Batches and expiry dates stay out of V1.
- Nothing blocks the user: anything missing becomes a warning with a button to fix it.
- Test data may be reset, never converted.
- No unnecessary fields: once we agree a field is not needed, it is deleted (migration + model), never just hidden.
