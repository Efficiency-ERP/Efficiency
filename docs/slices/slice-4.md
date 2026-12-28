# Slice 4 — purchases: supplier orders, receipts, supplier invoices, returns

**Status: DESIGN, waiting for approval.** No migration written, nothing applied.
Source: V1 model, Review tab "Purchases journey", Schema tab "Documents", worked example 4.

## Scope

- **Documents** (same tables as sales, `flow = 'purchase'`): supplier order, goods receipt, supplier return,
  supplier invoice, supplier credit note, supplier debit note.
- **Screens:** Achats back in the menu, with tabs Vue d'ensemble, Commandes, Réceptions, Retours, Factures.
  The old `purchasing` and `orders` screens are replaced.
- **Achats pipeline:** Brouillons, À recevoir, Facture attendue, À payer (until payments, slice 5), Terminé, Annulés.

## Journey

1. Supplier order (optional), printed with the supplier's codes and wording.
2. Goods receipt, from the order (what is still to receive) or directly. Stock goes in.
3. Supplier invoice, from receipts and orders, or directly. "Enregistrer et réceptionner" also creates the receipt;
   each received quantity can be lowered.
4. Return to the supplier (stock out), then their credit note; or a credit note that also takes the goods out.

A service invoice (repair, fee) follows the same path and moves no stock.

## Database changes (new migration; slices 2 and 3 stay locked)

- `document_series`: add `flow`. Today a supplier order would take the next number of the customers' BC series, and a
  supplier invoice the next FA number, leaving gaps in our own invoice numbers.
  New prefixes: BCF (order), FF (invoice), AF (credit note), NDF (debit note). BE (receipt) and RF (return) exist.
- `supplier_article_refs`: supplier, article, supplier's code, supplier's wording. The matching columns
  (normalized label, ambiguous, times confirmed) come with AI reading; the expense account with accounting.
- `price_components.vat_deductible` (default true; false for a VAT-exempt company).
- `document_financials.printed_total`: the total printed on the supplier's invoice, compared with ours.
- Replaced functions: issue, cancel, derive, create invoice, line defaults, line direction, stock posting.

## Proposed decisions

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
    They are separate articles from our own crates, whose average cost would otherwise fall.
11. **A receipt cannot be dated before the article's last movement** (existing rule). When it is, the screen offers
    today's date.

## Not in this slice

Payments and withholding (slice 5); AI reading and attaching the scanned file (right after this slice); expenses and
fixed assets; accounting entries.

## Sales screens touched

Sales lists and the Ventes pipeline load documents by type only. They must also filter on `flow`, or supplier orders
and invoices would appear among the customers'.
