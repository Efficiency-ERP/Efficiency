# Frontend handover

For anyone working on the screens (UX, layout, wording) while the V1 slices are still being built.

## What the user does

The user journeys and what the app does today are in the V1 model doc:
https://claude.ai/artifact/DuNag41LNh9poDDnzjizXb

- **Review** tab: each journey (Sales, Purchases, Stock & Production, Treasury). The decisions come first, then an **"As built"** block. That block lists the screens, the buttons and where the build differs from the plan.
- **Slices** in this repo: `docs/slices/slice-N.md` (scope, decisions, checks for each slice).

Done so far: slice 1 (contacts, articles, price lists), slice 2 (sales documents and stock), slice 3 (invoices, credit and debit notes). Under test: slice 4 (purchases).
Next: AI reading of documents, then slice 5 (payments and treasury).

## Screen → file map

| Screen | Route | Main files |
|---|---|---|
| Sales pipeline | `/dashboard/sales` | `components/sales-overview.tsx`, stages in `lib/documents/process.ts` |
| Quotes, orders, delivery notes, returns | `/dashboard/quotes`, `sales-orders`, `deliveries`, `returns` | `components/document-screen.tsx` (one screen for every document type), `document-lines-table.tsx`, `document-cards.tsx`, `document-list.tsx` |
| Purchases: overview, quotes, orders, receipts, invoices, returns, crates | `/dashboard/purchasing`, `supplier-quotes`, `orders`, `receipts`, `supplier-invoices`, `supplier-returns`, `supplier-returnables` | the same document components, plus `purchases-overview.tsx`, `purchase-fields.tsx`, `receive-dialog.tsx` |
| Invoices, credit and debit notes (a Ventes tab) | `/dashboard/invoices` (`new` opens the picker) | `document-screen.tsx`, `invoice-picker.tsx`, `invoice-cards.tsx` |
| Printing | `app/(print)` | `components/document-print.tsx`, `components/print/`, `lib/documents/print-config.ts` |
| Delivery confirmation | from a delivery note | `components/confirm-delivery-dialog.tsx` |
| Stock (État / Mouvements / Ajustements) | `/dashboard/stock`, `/dashboard/stock/adjustments` | `stock-levels-tab.tsx`, `stock-movements-tab.tsx`, `stock-adjustments-tab.tsx`, `stock-adjustment-screen.tsx` |
| Contacts | `/dashboard/contacts` | `contact-form.tsx`, `contact-terms-card.tsx`, `contact-returnables-card.tsx` |
| Articles | `/dashboard/articles` | `article-form.tsx`, `article-packaging-card.tsx`, `article-prices-card.tsx`, `article-stock-card.tsx` |
| Price lists | `/dashboard/price-lists` | page files in the route |
| Menu and tabs | | `app-sidebar.tsx`, `nav-main.tsx`, `section-tabs.tsx`, `lib/section-tabs-config.ts` |

All paths are under `src/`. Labels and French wording: `lib/labels.ts`, `lib/documents/status-labels.ts`, `lib/stock-movement-labels.ts`. Database error messages are translated in `lib/errors.ts`.

Hidden screens (not yet on the V1 tables) are listed in `lib/v1-scope.ts`. Leave them alone; they are rebuilt in their slice.

## What is yours and what is not

Yours:
- layout, spacing, components in `src/components/` and `src/app/`;
- wording and labels;
- `components/ui/` (shadcn primitives).

Not yours (ask first):
- `supabase/` (migrations, seed): the database is changed only through a slice's migration;
- `src/lib/supabase/*`: the data functions;
- the rules in `src/lib/documents/` (`process.ts`, `invoicing.ts`, `kinds.ts`, `draft.ts`): which stage a document is in, what can be invoiced, which button shows when. If a rule looks wrong, say so; don't change it in the screen;
- `src/types/supabase.ts` (generated).

Files the next slices will also change: `document-screen.tsx`, `document-list.tsx`, `document-print.tsx`, `lib/documents/kinds.ts`, `lib/documents/process.ts`, `app-sidebar.tsx`, `lib/v1-scope.ts`. Edit them freely, but don't rename, move or split them without a heads-up: that makes the merge into the next slice painful.

## How to work

1. Work on your own branch, cut from `dev`.
2. Open small pull requests into `dev`, one topic each. Each one gets its own preview URL on Vercel.
3. Before each new slice starts, `dev` (with your merged changes) is merged into the slice branch, so keep pull requests short-lived.

## UI conventions

- The interface is in French. No emojis.
- Money: 3 decimals, in dinars. Use `formatTND` from `lib/utils.ts`, never a hand-made format.
- Nothing blocks the user: when something is missing (price, terms, stock), show a warning with a button that fixes it, never a dead end.
- Issued documents are read-only. Corrections go through a credit or debit note.
- Use the existing shadcn components before adding a new one.

## Running locally

```bash
npm install
```

Create `.env.local` with the preview database (values in Vercel → project `efficiency` → Settings → Environment Variables, Preview):

```
NEXT_PUBLIC_SUPABASE_URL=https://wsircykydwezvccabjps.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<preview anon key>
```

```bash
npm run dev
```

Demo logins (preview only): `admin@efficiency.demo` / `membre@efficiency.demo`, password `Demo-2026!`.

The preview database is shared and its test data is reset whenever a slice under test is rebuilt. Don't rely on data you create there.

Before opening a pull request:

```bash
npm run lint
```

```bash
npm run build
```
