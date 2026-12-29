// One line per tax and rate for the totals of a calculated document.
// Pure: reads the price components already loaded; totals stay those of the database.
import { frLabel } from "@/lib/labels"
import type { PriceComponent, Tax } from "@/types/database"

export type TaxSummaryRow = {
  key: string
  taxId: string | null
  label: string        // "TVA 19 %"
  base: number         // what the tax applied to, over all lines
  amount: number       // the tax, rounded to 3 decimals
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

export function summarizeTaxes(
  components: Pick<PriceComponent, "type" | "state" | "tax_id" | "code" | "value" | "method" | "base_amount" | "computed_amount">[],
  taxes: Pick<Tax, "id" | "code" | "labels" | "rate">[],
): TaxSummaryRow[] {
  const rows = new Map<string, TaxSummaryRow & { rawAmount: number }>()
  for (const c of components) {
    if (c.type !== "tax" || c.state === "disabled") continue
    const tax = taxes.find((t) => t.id === c.tax_id)
    // a printed tax holds an amount: its rate is the tax's own
    const rate = c.method === "percent" ? Number(c.value)
      : c.method === "printed" && tax?.rate != null ? Number(tax.rate) : null
    const key = `${c.tax_id ?? c.code}|${rate ?? Number(c.value)}`
    let row = rows.get(key)
    if (!row) {
      const name = tax ? frLabel(tax.labels, tax.code) : c.code
      const label = rate === null ? name : `${name} ${rate} %`
      row = { key, taxId: c.tax_id, label, base: 0, amount: 0, rawAmount: 0 }
      rows.set(key, row)
    }
    row.base += Number(c.base_amount ?? 0)
    row.rawAmount += Number(c.computed_amount ?? 0)
  }
  return [...rows.values()].map(({ rawAmount, ...r }) => ({ ...r, base: round3(r.base), amount: round3(rawAmount) }))
}
