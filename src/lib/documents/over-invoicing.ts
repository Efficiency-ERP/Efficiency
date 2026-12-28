// A closed order whose invoices charge more goods than were delivered (sales) or
// received (purchases): the difference needs a credit note. Pure.

export type GoodsLine = { articleId: string | null; baseQuantity: number }

export type OverInvoicingInput = {
  orderId: string
  moves: { id: string; lines: GoodsLine[] }[]         // issued deliveries or receipts fulfilling the order
  // issued invoices billing the order or its moves; sources = everything each was made from
  invoices: { id: string; sources: string[]; lines: GoodsLine[] }[]
  credits: { lines: GoodsLine[] }[]                   // issued credit notes correcting those invoices
  stocked: Set<string>
}

// The invoice to correct, or null. Also null when an invoice covers something else
// than this order: its quantities cannot be attributed.
export function overInvoicedInvoice({ orderId, moves, invoices, credits, stocked }: OverInvoicingInput): string | null {
  const own = new Set([orderId, ...moves.map((m) => m.id)])
  if (invoices.length === 0 || invoices.some((i) => i.sources.some((s) => !own.has(s)))) return null
  const balance = new Map<string, number>()           // invoiced minus delivered, per article
  const add = (docs: { lines: GoodsLine[] }[], sign: 1 | -1) => {
    for (const l of docs.flatMap((d) => d.lines)) {
      if (!l.articleId || !stocked.has(l.articleId)) continue
      balance.set(l.articleId, (balance.get(l.articleId) ?? 0) + sign * l.baseQuantity)
    }
  }
  add(invoices, 1)
  add(credits, -1)
  add(moves, -1)
  const excess = new Set([...balance].filter(([, q]) => q > 1e-6).map(([id]) => id))
  if (excess.size === 0) return null
  return invoices.find((i) => i.lines.some((l) => l.articleId !== null && excess.has(l.articleId)))?.id ?? null
}
