# Slice 3 — customer invoices, credit notes, debit notes

**Status: UNDER TEST.**
Database: one migration, `supabase/migrations/20261213120000_v1_slice3.sql`, applied to preview
(`wsircykydwezvccabjps`) on 13 Dec 2026; the stored statements match the file. Production stays empty until go-live.
Slice 2 is locked: what this migration changes in slice 2's tables is listed in `docs/slices/slice-2.md`,
"Changes after lock".

## Scope

- **Columns:** `documents.external_number`, `service_period_start/end`; `document_financials.due_date`;
  `document_links.amount` and link types `bills`, `corrects`, `moves_stock_for`.
- **Database actions:** `create_invoice(sources[])`, `issue_invoice(doc, deliver)`, `create_credit_note(invoice)`,
  `issue_credit_note(doc, restock)`, `create_debit_note(invoice)`; `issue_document` gains the note rules.
- **Screens:** not built yet (invoice list and page, invoicing from Ventes, credit and debit notes, "facture valant
  bon de livraison" print, external number on the order).

## Decisions

1. **The invoice is the hub.** It bills orders and delivery notes (`bills`), a quote is its origin (`derived_from`),
   notes correct it (`corrects`), stock documents move stock for it (`moves_stock_for`).
2. **One invoice, one company, one customer**, from any mix of issued quotes, orders and delivery notes. A delivery
   note is invoiced once; an order gives only what is still to invoice, less what the customer returned.
3. **Invoice before delivery is allowed**, and "deliver now" issues the invoice and its delivery note together
   (agreed 13 Dec). Refused when part of what it bills is already delivered: the rest is delivered from the order.
4. **Issued invoices and notes are never edited or cancelled**: a credit note corrects them. Credit notes never
   exceed the invoice plus its issued debit notes. A credit note "with return" puts the goods back in stock.
5. **Stamp duty** once per sales invoice, when the company pays it. None on credit or debit notes (provisional,
   cofounder question 12).
6. **`external_number`** (DEVIATION from the model's `supplier_number`, agreed 13 Dec): one field for the number
   given by whoever issued the document — the customer's order number now, the supplier's invoice number later.
   Our own documents use `number`.
7. **Due date** = invoice date + the customer's payment terms in days.
8. **Purchases are a later slice** (order: 3 invoices, 4 purchases, 5 payments, 6 production and counts).

## Checked (local Postgres, then preview)

- Invoice from a delivery note, with stamp duty and due date; the same note again is refused.
- Returns deducted; order discount kept; invoice + deliver now (stock moves once); order remainder invoiced;
  "nothing left to invoice".
- Credit note without stamp, with restock; ceiling refuses a second full credit note; debit note; issued invoice
  cannot be edited or cancelled.
- Preview, as the demo admin, rolled back: first delivery note invoiced → FA2612-0001, total 120.613, due 2027-01-12.

## Open

- Screens and the demo invoice scenarios in `supabase/seed/preview_demo.sql`.
- Regenerate `src/types/supabase.ts`.

## Changes after lock

None yet.
