// The totals of a document before it is saved, with the same results as
// private.recalc_document in the database. Pure.
import type { Tax } from "@/types/database"

export type AmountTax = { tax: Tax; method: "percent" | "fixed" | "printed"; value: number }

export type AmountLine = {
  baseQuantity: number
  unitPrice: number | null           // a line without price is not calculated
  priceBase: number
  discounts: number[]                // percent
  taxes: Tax[]
  printed: number | null             // the line's printed net amount, when kept
}

export type Amounts = {
  lines: { calculated: number; net: number }[]                 // calculated = without `printed`
  taxes: { taxId: string; base: number; amount: number }[]     // per tax, line and document parts summed
  net: number
  tax: number
  gap: number
  total: number
}

// Half away from zero, as the database rounds.
export const round3 = (n: number) => (Math.sign(n) * Math.round(Math.abs(n) * 1000 + 1e-6)) / 1000
const round6 = (n: number) => (Math.sign(n) * Math.round(Math.abs(n) * 1e6 + 1e-4)) / 1e6

export function calculateAmounts(input: { lines: AmountLine[]; documentTaxes: AmountTax[]; printedTotal: number | null }): Amounts {
  const perTax = new Map<string, { base: number; amount: number }>()
  const add = (taxId: string, base: number, amount: number) => {
    const row = perTax.get(taxId) ?? { base: 0, amount: 0 }
    row.base += round3(base)
    row.amount += amount
    perTax.set(taxId, row)
  }
  const onLines = new Map<string, number>()
  // the lines' compounding taxes (FODEC): part of the base of the document taxes after them
  const compounding: { sequence: number; amount: number }[] = []
  let net = 0
  let tax = 0

  const lines = input.lines.map((l) => {
    if (l.unitPrice === null) return { calculated: 0, net: 0 }
    let running = (l.baseQuantity * l.unitPrice) / (l.priceBase || 1)
    for (const d of l.discounts) running -= Math.abs((running * d) / 100)
    const calculated = running
    if (l.printed !== null) running = l.printed
    let compound = 0
    for (const t of [...l.taxes].sort((a, b) => a.sequence - b.sequence)) {
      const base = running + compound
      const amount = t.method === "percent" ? (base * Number(t.rate)) / 100 : Number(t.fixed_amount) * l.baseQuantity
      if (t.compounding) {
        compound += amount
        compounding.push({ sequence: t.sequence, amount: round6(amount) })
      }
      tax += amount
      add(t.id, base, amount)
      onLines.set(t.id, (onLines.get(t.id) ?? 0) + round6(amount))     // stored with 6 decimals
    }
    net += running
    return { calculated: round3(calculated), net: round3(running) }
  })

  let compound = 0
  for (const d of [...input.documentTaxes].sort((a, b) => a.tax.sequence - b.tax.sequence)) {
    let base = net + compound
      + compounding.reduce((sum, t) => (t.sequence < d.tax.sequence ? sum + t.amount : sum), 0)
    let amount: number
    if (d.method === "printed") {
      const held = onLines.get(d.tax.id)
      amount = d.value - (held ?? 0)
      base = held !== undefined ? 0 : Number(d.tax.rate) > 0 ? (d.value * 100) / Number(d.tax.rate) : base
    } else {
      amount = d.method === "percent" ? (base * d.value) / 100 : d.value
    }
    if (d.tax.compounding) compound += amount
    tax += amount
    add(d.tax.id, base, amount)
  }

  const gap = input.printedTotal === null ? 0 : round3(input.printedTotal - round3(net) - round3(tax))
  return {
    lines,
    taxes: [...perTax].map(([taxId, r]) => ({ taxId, base: round3(r.base), amount: round3(r.amount) })),
    net: round3(net),
    tax: round3(tax),
    gap,
    total: round3(round3(net) + round3(tax) + gap),
  }
}
