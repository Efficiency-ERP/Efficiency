# Slice 4 — purchases: supplier orders, receipts, supplier invoices, returns

**Status: LOCKED (28 Dec 2026).** Approved after testing on preview, merged into `dev`. Production stays empty until go-live.
A change to it is a new migration in the slice that needs it, listed here under "Changes after lock".
Pull request: https://github.com/Efficiency-ERP/Efficiency/pull/11
Database: one migration, `supabase/migrations/20261228120000_v1_slice4.sql`, applied to preview (recorded as 20261228103658), identical to the file.
Source: V1 model, Review tab "Purchases journey", Schema tab "Documents", worked example 4.

## Scope

- **Documents** (same tables as sales, `flow = 'purchase'`): supplier quote, supplier order, goods receipt, supplier return,
  supplier invoice, supplier credit note, supplier debit note.
- **Screens:** Achats back in the menu, with tabs Vue d'ensemble, Devis, Commandes, Réceptions, Factures, Retours, Consignations.
  The old `purchasing` and `orders` screens are replaced.
- **Achats pipeline:** Brouillons, Devis en attente, À recevoir, Réception à confirmer (a receipt prepared from an
  order, to check and validate), Facture attendue, À payer (until payments, slice 5), Terminé, Perdus.
  The same steps as Ventes. As in Ventes, crates raise a reminder ("5 casiers à rendre") without changing the stage.

## Journey

0. Supplier quote (optional): their offer, then "Commander", "Facturer directement" or "Refusé".
1. Supplier order (optional), printed with the supplier's codes and wording.
2. Goods receipt, from the order (what is still to receive) or directly. Stock goes in.
3. Supplier invoice, from receipts and orders, or directly. "Enregistrer et réceptionner" also creates the receipt;
   each received quantity can be lowered.
4. Return to the supplier (stock out), then their credit note; or a credit note that also takes the goods out.

A service invoice (repair, fee) follows the same path and moves no stock.

## Database changes (new migration; slices 2 and 3 stay locked)

- `document_series`: add `flow`. Today a supplier order would take the next number of the customers' BC series, and a
  supplier invoice the next FA number, leaving gaps in our own invoice numbers.
  New prefixes: DVF (quote), BCF (order), FF (invoice), AF (credit note), NDF (debit note), RCF (containers sent back). BE (receipt) and RF (return) exist.
- `supplier_article_refs`: supplier, article, supplier's code, supplier's wording. The matching columns
  (normalized label, ambiguous, times confirmed) come with AI reading; the expense account with accounting.
- `price_components.vat_deductible` (default true; false for a VAT-exempt company).
- `document_financials.printed_total`: the total printed on the supplier's invoice, compared with ours.
- `taxes`: FODEC and stamp duty rows also apply to purchases.
- A goods receipt is calculated like an order (discounts, taxes, totals), because its net cost values the stock.
- `documents.closed_at` and the action `close_order(order, closed)`.
- New actions: `receive_invoice` (what is still to receive, or the quantities given),
  `issue_and_receive_invoice`, `default_purchase_price` (last price from that supplier).
- Replaced functions, sales behaviour unchanged. Slice 2: `document_lines_prepare`, `line_price_defaults`,
  `recalc_document`, `post_stock_document`, `derive_document`. Slice 3: `copy_line`, `returned_quantity`,
  `create_invoice`, `issue_document`, `cancel_document`, `stock_document_for`, `issue_credit_note`.

## Decisions (approved 28 Dec 2026)

1. **Our number and theirs.** Every purchase document has our internal number; the supplier's own number goes in
   `external_number`.
2. **The same supplier invoice number twice is refused** (same company, same supplier), with a link to the first one.
3. **Supplier invoice dates are free.** They are the supplier's and arrive in any order, so the "not before the last
   issued" rule does not apply; our number follows the day it is recorded.
4. **Stock enters at the receipt's price:** the order's price after discount, plus FODEC and any non-deductible VAT.
   Without an order: the last price from that supplier. No price: the current average cost, with a warning.
5. **An invoice dearer or cheaper than the receipt does not change stock.** The screen shows the difference; it goes to
   purchases when accounting arrives (model; example 4, open question to the cofounder).
6. **Invoiced more than received: a warning**, never a block. Same for a printed total that differs from ours, and for
   supplier credit notes above the invoice.
7. **A supplier invoice recorded by mistake can be cancelled** (DEVIATION: the model cancels no issued invoice). It is
   the supplier's document, so a credit note from us would make no sense. Refused once a payment settles it (slice 5).
   Cancelling frees its orders and receipts and its supplier number.
8. **What a live invoice covers cannot be cancelled**, as in sales.
9. **Stamp duty** is offered as a line on a supplier invoice, not added automatically: it is part of the cost.
10. **Supplier's crates** come in at zero value and are counted per supplier; sending them back is a stock exit.
    They are separate articles from our own crates, whose average cost would otherwise fall. Crates we buy for
    ourselves are entered with a stock adjustment.
11. **A receipt cannot be dated before the article's last movement** (existing rule). When it is, the screen offers
    today's date.

12. **A supplier's credit or debit note may stand alone** (a year-end rebate), without an invoice.
13. **Goods received or returned with an invoice or note move the day it is recorded**, not on the date the supplier
    printed.
14. **Cancelling an invoice leaves the goods in stock**: its receipt goes back to "Facture attendue".
15. **Supplier quotes are recorded** (added 28 Dec during testing; DEVIATION: the model starts purchases at the order).
    Same steps as a customer quote; dates are the supplier's, so any order is accepted. No validity date, as in sales.
16. **An order can be closed** (added 28 Dec; Ventes and Achats): "Clôturer la commande" stops waiting for the rest once
    something was delivered, received or invoiced. It is not a loss: stock, invoices and accounts do not change. The order
    then bills only what was delivered or received (services in full). It can be reopened. Nothing delivered: cancel.

## Checked (local Postgres)

- Sales unchanged: the demo data gives the same documents, totals and stock with and without this migration.
- Order with a 10 % discount, received in two parts, one bag returned, both receipts invoiced (45 kg, 1 215,000).
- Average cost 28,000 → 27,455 after 30 kg at 27,000; exempt company: FODEC and VAT in the cost.
- Duplicate supplier number refused whatever its case; free again once the invoice is cancelled.
- Direct invoice with 30 of 40 received, then the other 10; supplier crates counted, then sent back.
- Credit note with goods back; stand-alone credit note; receipt with no price; customer invoice numbers untouched.
- Run as a logged-in user with row security on; another user sees nothing; anonymous calls refused.

## Not in this slice

Payments and withholding (slice 5); AI reading and attaching the scanned file (right after this slice); expenses and
fixed assets; accounting entries.

## Sales screens touched

Sales lists, the Ventes pipeline and the invoice picker filter on `flow`, so supplier documents never appear among the
customers'. Sales Consignations leaves out the crates we owe to suppliers.

## Known limits

- The order screen counts what is received per article and packaging, the overview per base unit. They can differ when
  goods arrive in another packaging than ordered.
- On an order with goods and services invoiced receipt by receipt, the services left to invoice are not flagged.
