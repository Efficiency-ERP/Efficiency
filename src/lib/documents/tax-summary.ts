// One line per tax and rate for the totals of a calculated document.
// Pure: reads the price components already loaded; totals stay those of the database.
import { frLabel } from "@/lib/labels"
import type { PriceComponent, Tax } from "@/types/database"

export type TaxSummaryRow = {
  key: string
  label: string        // "TVA 19 %"
  base: number         // what the tax applied to, over all lines
  amount: number       // the tax, rounded to 3 decimals
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

export function summarizeTaxes(
  components: Pick<PriceComponent, "type" | "state" | "tax_id" | "code" | "value" | "method" | "base_amount" | "computed_amount">[],
  taxes: Pick<Tax, "id" | "code" | "labels">[],
): TaxSummaryRow[] {
  const rows = new Map<string, TaxSummaryRow & { rawAmount: number }>()
  for (const c of components) {
    if (c.type !== "tax" || c.state === "disabled") continue
    const key = `${c.code}|${Number(c.value)}`
    let row = rows.get(key)
    if (!row) {
      const tax = taxes.find((t) => t.id === c.tax_id)
      const name = tax ? frLabel(tax.labels, tax.code) : c.code
      const label = c.method === "percent" ? `${name} ${Number(c.value)} %` : name
      row = { key, label, base: 0, amount: 0, rawAmount: 0 }
      rows.set(key, row)
    }
    row.base += Number(c.base_amount ?? 0)
    row.rawAmount += Number(c.computed_amount ?? 0)
  }
  return [...rows.values()].map(({ rawAmount, ...r }) => ({ ...r, base: round3(r.base), amount: round3(rawAmount) }))
}
