# Slice 2 — quotes, orders, delivery notes, returns, stock

**Status: LOCKED (12 Dec 2026).**
Database: one migration, `supabase/migrations/20261212120000_v1_slice2.sql`.
Preview (`wsircykydwezvccabjps`) is built from exactly this file: slice 2 was removed and the final file applied once,
so its migration list holds `v1_slice1` and `v1_slice2` and the stored statements match the file; the demo data was
then reloaded. Approved 12 Dec 2026 and merged into `dev`. Production (`yxvtlhgopujigpszqdbt`) stays empty until
go-live, when it gets the same files in order.
Pull request: https://github.com/Efficiency-ERP/Efficiency/pull/9

## Scope

- **Tables (10 + 1 view):** `document_series`, `documents`, `document_lines`, `document_line_prices`,
  `price_components`, `document_financials`, `document_deliveries`, `document_links`, `stock_movements`,
  `stock_balances`; view `returnable_balances`.
- **Database actions the screens call:** `issue_document`, `cancel_document`, `derive_document`,
  `default_unit_price`.
- **Screens:** Devis, Commandes, Livraisons, Retours (list, edit, print, "create the next document"); crates per
  customer; stock quantity, average cost and last movements on the article page; a Stock section (État du stock,
  Mouvements, Ajustements).

## Decisions

### Documents
1. **One header for every kind** (`documents.kind`: quote, order, invoice, expense, stock; `subtype` gives the
   reason of a stock document: delivery, client_return, returnable_back, correction…). The check on kind and subtype
   lists the model's full set, so later slices add no new values.
2. **A column arrives with the slice that uses it.** Left for later: `supplier_number` (purchases),
   `service_period_*` and `due_date` (invoicing), `merchant_name` and `schedule_*` (expenses), `origin` and
   `ai_extraction` (AI reading), `counted_quantity` and `account_id` on lines (stock), `category_id` on lines
   (accounting), `vat_deductible` (purchases), `printed_total_*` (purchases), link `amount` and the link types
   `bills`, `corrects`, `moves_stock_for` (invoicing), `stock_settings` (stock).
3. **Numbers are given at issue**, per company and document type, restarting every month: `DV2612-0001` quotes,
   `BC` orders, `BL` delivery notes, `BR` customer returns, `RC` returned crates, `AJ` stock corrections. The series
   is created on the first issue. A document cannot be issued with a date before the last issued one of its series.
4. **Issued documents cannot be edited or deleted.** Only drafts are. Status, number and series change only
   through `issue_document` and `cancel_document`. Transport details (`document_deliveries`) stay editable after
   issue: they are filled in when the goods arrive.
5. **Cancelling:** a draft, or an issued quote, order or stock document. An issued stock document is reversed by
   opposite movements at the same cost, dated today. Issued invoices will not be cancellable (a credit note instead).
6. **Links run from the newer document to its source:** order `derived_from` quote, delivery note `fulfils` order,
   return `derived_from` delivery note. A delivery made from an order takes only what is still to deliver, per
   article and packaging; it can be split into several delivery notes. A stock document copies article lines only
   (free-text lines stay on the quote or order); a return of crates copies only the returnable articles, a customer
   return only the other goods.
7. **Quote validity:** no expiry date (decided 12 Dec).

### Prices
8. **Prices are per base unit**, as in the price lists. A line of 2 "Casier de 24" is 48 bottles; its gross is
   48 × the bottle price.
9. **Default price:** the customer's price list for this company, else the company's default list; the best
   quantity break valid at the document date (`default_unit_price`).
10. **Delivery notes and customer returns hold the unit price** (DEVIATION from the model, agreed 12 Dec): copied
    from the order or the price list, editable while draft, printed, never calculated. No discounts, taxes or totals.
    The invoice (slice 3) takes it as its starting price and does all the calculation. Returned crates carry no price.
11. **Calculation (quotes and orders):** per line, discounts and charges in sequence give the net; taxes apply to the
    net plus the compounding taxes before them (FODEC is in the VAT base). Line amounts stay unrounded; totals are
    rounded to 3 decimals. Recalculated by the database on every change.
12. **Default components of a new line:** the customer's discount (never on a returnable), and the article's sales
    taxes (VAT skipped when the customer is VAT exempt or suspended). Stamp duty is a document tax: invoicing.

### Stock
13. **Only stock documents move stock.** Issuing a delivery note, a return or a correction writes the movements;
    nothing else can write `stock_movements` or `stock_balances`.
14. **Weighted average cost.** Goods out leave at the current average cost; goods back from a customer re-enter at
    the current average cost; a correction in enters at the line's price. Example: 5 at 10 and 6 at 12 → 11 units at
    11.091; 3 out → 8 units, still 11.091.
15. **Negative stock is allowed** (a warning on screen) and keeps the last known cost.
16. **A movement cannot be dated before the article's last movement** (model rule).
17. **Crates per customer** (`returnable_balances`): delivered minus returned, netted per contact and container.
    Positive = the customer holds ours.

18. **Services and expenses never go on a stock document** (12 Dec). An article is stocked when it, or its category,
    has a stock account. Delivery notes and returns refuse other articles; making one from an order skips them.
    After an order, stock lines lead to "À livrer" and service lines straight to "À facturer".
19. **The driver is a contact** (DEVIATION, agreed 12 Dec): `document_deliveries.driver_contact_id`, an employee or a
    carrier of the same group, replaces the free-text driver.
20. **The delivery address is filled from the customer** (12 Dec): its first delivery address, else its billing
    address, kept as a text copy on the note so a printed note never changes.
21. **Ventes is a pipeline seen from our side** (12 Dec): each sale shows its stage and who acts next ("À nous" /
    "Chez le client"). A sent quote waits on the customer ("Commande reçue" / "Refusé"); a refused quote is "Perdu".

22. **Next steps are ranked** (12 Dec): our moves first (brouillon, à livrer, livraison à confirmer, à facturer), then
    what we wait on (en attente du client, casiers). Each sale has one main button and a menu with every other action.
23. **Crates are one account per customer** (12 Dec): a crates return is entered once for the customer; the screens
    assign it to the oldest delivery notes first (computed each time, never stored), so it shows in the line of the
    sales it settles. Crates never block a sale.
24. **Drafts are deleted, never cancelled; a delivered order is not cancelled** (12 Dec): `cancel_document` refuses a
    draft, and an order with issued delivery notes until they are cancelled.
25. **Delivery confirmation** (12 Dec): address, driver and vehicle are prepared with the delivery note; once issued,
    "Confirmer la livraison" records when and to whom (`delivered_at`, `received_by`). Until then the sale shows
    "Livraison à confirmer".

## Open items

- **Opening stock** is entered with a stock correction (`AJ`) for now; the stock slice brings inventory and its screen.
- **Crate lines** are added by the screen from the packaging's linked container; the database does not add them.
- **Cancelling a delivery after its crates were returned** can leave a negative crate balance for the customer; it is
  shown as is.

## Suggestions for later (not in this slice)

- Company setting "Consignes" off → hide deposit warnings, the consigne link and the Consigne card (from slice 1).

## Checks done

On a local Postgres 16 with both migrations and the demo data (12 Dec):
- Quote to the hotel, 2 crates of soda at 1.900 with a 10 % discount: net 82.080, FODEC 0.821, VAT 15.751; the crate
  deposit line has no discount. Total 108.652.
- Quote → order → two partial delivery notes (the second takes the rest) → 2 crates returned → second delivery
  cancelled: stock and crate balances correct at each step. The crates return made from a delivery note copies only
  the crate line.
- Refused: editing or deleting an issued document, setting a status or number by hand, a delivery dated before the
  last issued one, another company's documents for the member, direct writes to stock tables, actions by anonymous users.
- Delivering more than in stock: allowed, stock −5 at the last known cost.

## Demo data (preview only)

Twelve test scenarios, one customer per situation (see the header of the scenarios block in
`supabase/seed/preview_demo.sql`): quote waiting, quote refused, order to deliver, half-delivered order, delivered
with a damaged-goods return, services only, counter delivery to confirm, cancelled delivery note, draft quote,
negative stock, and a crates return settling two sales of the hotel. Opening stock is dated 30 days back.

Opening stock for both companies (`AJ`, 1st of the month) and an issued quote from the café to the hotel
(soda by the crate, the crates, water by the pack), ready to become an order.

## Changes after lock

Made by slice 3, in its own migration `supabase/migrations/20261213120000_v1_slice3.sql` (this file is untouched):

- `documents`: `external_number` (the issuer's own number; replaces the model's `supplier_number`),
  `service_period_start`, `service_period_end`.
- `document_financials`: `due_date`.
- `document_links`: new types `bills`, `corrects`, `moves_stock_for`; new column `amount` (a note's total).
- `issue_document` replaced: same behaviour, plus the credit and debit note rules (a note corrects an issued
  invoice; credit notes never exceed the invoice plus its debit notes).

Made by slice 4, in its own migration `supabase/migrations/20261228120000_v1_slice4.sql` (this file is untouched):

- `documents`: a check ties each type to its flow (deliveries and customer returns are sales; receipts and
  supplier returns are purchases); a supplier's number is unique per supplier.
- The document functions and triggers (`issue_document`, `derive_document`, `post_stock_document`, `recalc_document`
  and their helpers) also handle purchases, supplier quotes included. An order can be closed (`documents.closed_at`,
  `close_order`); a closed order is reopened before more is delivered. Sales give the same results as before.
