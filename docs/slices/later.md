# Notes for later

Ideas agreed in discussion, not built and not yet in a slice.

## Rentabilité: profit per article over a period (28 Dec 2026)

Wanted on the dashboard, at the end of V1, for any period (month, quarter, year, custom dates).

- **Calculation:** net sales excl. VAT − quantity sold × average cost on the day of the invoice.
  Issued sales invoices and debit notes, minus credit notes, by invoice date.
- **Data:** already saved on each issued sales line: `document_line_prices.net_amount_base` and `unit_cost`.
  No new field needed.
- **Not** "sales − purchases of the period": goods still in stock would count as a loss.
- It is a gross margin: rent, salaries and other expenses are not in it.

To handle when building it:

- No cost known (services, dishes before recipes, articles never stocked in that company): show "coût inconnu", never 100 %.
- A credit note without goods coming back lowers the sales but not the cost. Same care for a debit note on price only.
- Goods delivered but not invoiced are not counted.
- Open question for the cofounder: when the supplier's invoice price differs from the receipt, does past cost change?

Ideas: compare with the previous period, a trend per month, best and worst articles, the same figures on the article page.
