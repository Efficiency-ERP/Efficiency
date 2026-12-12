// Price-list prices are stored excluding tax (HT). These helpers let the
// user type a price including tax (TTC) and convert it with the article's
// sales taxes. Only percentage taxes count: fixed ones (stamp duty) are
// per invoice, not per article.
import type { Tax } from "@/types/database"

export type TaxRef = { tax_id: string; flow: string }

// TTC = HT × factor. Taxes apply in sequence order; a compounding tax
// (FODEC) is added to the base of the taxes after it (VAT).
export function ttcFactor(articleTaxes: TaxRef[], taxes: Tax[]): number {
  const applied = articleTaxes
    .filter((t) => t.flow === "sales")
    .map((t) => taxes.find((x) => x.id === t.tax_id))
    .filter((t): t is Tax => !!t && t.method === "percent" && t.rate !== null)
    .sort((a, b) => a.sequence - b.sequence)
  let base = 1
  let total = 1
  for (const t of applied) {
    const amount = (base * Number(t.rate)) / 100
    total += amount
    if (t.compounding) base += amount
  }
  return total
}

// Official amounts have 3 decimals (millimes), rounded half up.
export function round3(x: number): number {
  return Math.round((x + Number.EPSILON) * 1000) / 1000
}

export function parseAmount(s: string): number | null {
  const t = s.trim().replace(/\s/g, "").replace(",", ".")
  if (t === "") return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

// The HT price to store for what the user typed.
export function toHt(typed: string, includesTax: boolean, factor: number): number | null {
  const n = parseAmount(typed)
  if (n === null) return null
  return includesTax ? round3(n / factor) : round3(n)
}

export function toTtc(ht: number, factor: number): number {
  return round3(ht * factor)
}
