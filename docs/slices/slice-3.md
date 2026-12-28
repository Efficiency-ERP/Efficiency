# Slice 3 — customer invoices, credit notes, debit notes

**Status: LOCKED (28 Dec 2026).**
Database: one migration, `supabase/migrations/20261213120000_v1_slice3.sql`.
Preview (`wsircykydwezvccabjps`) is built from exactly this file: slice 3 was removed and the final file applied once,
so its migration list holds `v1_slice1`, `v1_slice2` and `v1_slice3` and the stored statements match the files; the
demo data was then reloaded. Approved 28 Dec 2026 and merged into `dev`. Production (`yxvtlhgopujigpszqdbt`) stays
empty until go-live, when it gets the same files in order.
Slice 2 is locked: what this migration changes in slice 2's tables is listed in `docs/slices/slice-2.md`,
"Changes after lock".
Pull request: https://github.com/Efficiency-ERP/Efficiency/pull/10

## Scope

- **Columns:** `documents.external_number`, `service_period_start/end`; `document_financials.due_date`;
  `document_links.amount` and link types `bills`, `corrects`, `moves_stock_for`.
- **Database actions:** `create_invoice(sources[])`, `issue_invoice(doc, deliver)`, `create_credit_note(invoice)`,
  `issue_credit_note(doc, restock)`, `create_debit_note(invoice)`; `issue_document` gains the note rules.
- **Database actions (replaced):** `cancel_document` refuses what an invoice covers.
- **Screens:** Factures, a tab of Ventes (list of invoices, credit and debit notes; "Nouvelle facture" picker from orders, delivery notes
  or quotes, or a blank invoice); invoice page (due date, service period, "Émettre" / "Émettre et livrer", "Créer un
  avoir", "Créer une note de débit", amount still due); credit note ("Émettre avec retour en stock", ceiling shown);
  "Créer la facture" on orders and delivery notes, "Facturer directement" on quotes; customer's order number on the
  order; prints (FACTURE, FACTURE VALANT BON DE LIVRAISON, AVOIR, NOTE DE DÉBIT, "Votre commande n°"); Ventes:
  "À facturer" creates the invoice, "Facturer avant livraison", new stage "À encaisser" (due date, late).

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
8. **What an invoice covers cannot be cancelled** (its orders, delivery notes, stock documents): the invoice is
   corrected by a credit note. A draft invoice that includes a document is deleted first.
9. **"À facturer" in Ventes** bills what was delivered (the delivery notes); a whole order once nothing is left to
   deliver. "Facturer avant livraison" bills an order in full.
10. **"À encaisser"** stays until payments (slice 5): still due = invoice + debit notes − credit notes.
11. **Purchases are a later slice** (order: 3 invoices, 4 purchases, 5 payments, 6 production and counts).

## Checked (local Postgres, then preview)

- Invoice from a delivery note, with stamp duty and due date; the same note again is refused.
- Returns deducted; order discount kept; invoice + deliver now (stock moves once); order remainder invoiced;
  "nothing left to invoice".
- Credit note without stamp, with restock; ceiling refuses a second full credit note; debit note; issued invoice
  cannot be edited or cancelled.
- Preview, as the demo admin, rolled back: first delivery note invoiced → FA2612-0001, total 120.613, due 2027-01-12.

## Demo data (preview seed)

- S13 Leila: direct invoice 20 days ago, due the same day → À encaisser, en retard.
- S12 Hôtel: invoiced from its delivery note, credit note for 6 bottles → À encaisser.
- S11 Snack: draft invoice of the water delivery note → Brouillon à émettre.
- Left to invoice by hand: S5 grocery, S6 catering (El Wafa), S3 clinic (before delivery), S4 hotel (partly delivered,
  customer order n° BEL-2291).

## Fixes during test

- `cancel_document` rule added (13 Dec); applied to preview with the same text as the file.
- Factures moved from its own menu entry into the Ventes tabs (23 Dec); supplier invoices will be an Achats tab.
  Screens only, no database change.

## Open

- Stamp duty on credit and debit notes: none for now (provisional, cofounder question 12). A change is data or a
  new migration, never an edit of this file.

## Changes after lock

Made by slice 4, in its own migration `supabase/migrations/20261228120000_v1_slice4.sql` (this file is untouched):

- `document_series`: gains `flow`, so that supplier documents have their own numbers (DVF, BCF, BE, RF, FF, AF, NDF, RCF).
- `document_financials`: `printed_total`. `price_components`: `vat_deductible`.
- `create_invoice`, `issue_credit_note`, `cancel_document` and the functions they use also handle purchases.
  Sales give the same results as before, except that a closed order bills only what was delivered.
- Screens: when issuing fails, the saved draft is read again. Before, saving once more could add new lines twice.
