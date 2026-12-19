# Efficiency

ERP for Tunisian SMEs: contacts, articles, sales documents, stock, invoicing; purchases and treasury next. French interface.

Next.js 16 (App Router), React 19, Supabase (Postgres + RLS + Auth), shadcn/ui, Tailwind CSS v4.

## Documentation

- **V1 model** (schema, calculation engine, user journeys, "As built" notes): https://claude.ai/artifact/DuNag41LNh9poDDnzjizXb
- **Slices**: `docs/slices/slice-N.md`: scope, decisions and checks for each slice.
- **Frontend handover**: `docs/frontend.md`: screen → file map, what screen work may touch, UI conventions.
- **Working rules**: `CLAUDE.md`.

## Environments

| | Branch | Supabase |
|---|---|---|
| Production | `main` | `yxvtlhgopujigpszqdbt`: empty until go-live |
| Dev | `dev`: every approved slice | `wsircykydwezvccabjps` (preview) |
| Preview | any other branch / pull request | `wsircykydwezvccabjps` (preview) |

Hosted on Vercel (team "Efficiency", project `efficiency`). Every pull request gets a preview URL.

## Database

- `supabase/migrations/`: one migration file per slice, applied in order. A slice's file is edited in place while the slice is under test. Once the slice is approved, the file is locked.
- `supabase/migrations/locked.sha256`: hashes of the locked files. `npm run build` runs `scripts/check-locked-migrations.mjs` first and fails if a locked file has changed. A change to a locked slice goes in a new migration file.
- `supabase/seed/preview_demo.sql`: demo data for the preview database.
- `supabase/legacy/`: the pre-V1 scripts. History only; never applied.

Migrations are applied to preview first, and to production only at go-live.

## Run locally

```bash
npm install
```

Create `.env.local` (values from Vercel, Preview environment):

```
NEXT_PUBLIC_SUPABASE_URL=https://wsircykydwezvccabjps.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<preview anon key>
```

```bash
npm run dev
```

Demo logins on preview: `admin@efficiency.demo` and `membre@efficiency.demo`, password `Demo-2026!`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Locked-migration check, then production build |
| `npm run lint` | ESLint |
| `npm run check:migrations` | Locked-migration check only |

## Layout

```
src/
  app/dashboard/     screens (one folder per route)
  app/(print)/       print views
  components/        screens' components; ui/ holds the shadcn primitives
  lib/documents/     document rules: types, pipeline stages, invoicing, printing
  lib/supabase/      data functions (browser and server clients)
  lib/v1-scope.ts    screens hidden until their slice
  types/supabase.ts  generated database types
supabase/            migrations, seed, legacy scripts
docs/                slices and frontend handover
admin/               standalone feedback viewer (legacy)
```
