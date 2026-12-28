// Rules of the purchase document screen: the VAT of a line, the stamp duty, what a
// supplier invoice still has to receive and how it differs from its receipts.
// Pure: no database calls.
import { baseQuantity, type LineState } from "@/lib/documents/draft"
import { formatAmount } from "@/lib/labels"
import type { DraftVat, FullLine, InvoiceReceipts } from "@/lib/supabase/documents"
import type { ArticlePackaging, Tax } from "@/types/database"

const round3 = (n: number) => Math.round(n * 1000) / 1000
const round6 = (n: number) => Math.round(n * 1e6) / 1e6
const quantityText = (n: number) => String(round3(n)).replace(".", ",")

// ---- taxes -----------------------------------------------------------------

const validForPurchases = (t: Tax, date: string) =>
  t.applies_to !== "sales" && t.valid_from <= date && (t.valid_to === null || t.valid_to > date)

export const purchaseVatTaxes = (taxes: Tax[], date: string) =>
  taxes.filter((t) => t.kind === "vat" && validForPurchases(t, date))

// The company group's own stamp duty wins over the general one.
export function stampDutyTax(taxes: Tax[], date: string): Tax | null {
  const valid = taxes.filter((t) => t.kind === "stamp_duty" && validForPurchases(t, date))
  return valid.find((t) => t.tenant_id !== null) ?? valid[0] ?? null
}

// ---- VAT of a line -----------------------------------------------------------

export type VatContext = {
  vatTaxIds: Set<string>                          // every VAT tax, valid or not
  defaultOf: (articleId: string | null) => Tax | null
}

// The VAT component the database holds for this line (none once its article changed).
const savedVat = (l: LineState, ctx: VatContext) =>
  l.id && l.origArticleId === l.articleId
    ? l.components.find((c) => c.type === "tax" && c.taxId !== null && ctx.vatTaxIds.has(c.taxId))
    : undefined

// What the VAT select shows: the choice made on screen, else the saved component, else
// (a line not priced yet) the article's default, which the database will apply.
export function shownVat(l: LineState, ctx: VatContext): { taxId: string | null; deductible: boolean } {
  if (l.vat) return l.vat
  const saved = savedVat(l, ctx)
  if (saved) return { taxId: saved.state === "disabled" ? null : saved.taxId, deductible: saved.deductible }
  if (l.id && l.priceId && l.origArticleId === l.articleId) return { taxId: null, deductible: true }
  return { taxId: ctx.defaultOf(l.articleId)?.id ?? null, deductible: true }
}

// What saving has to write, or null to leave the database's components alone.
export function vatToSave(l: LineState, ctx: VatContext, taxes: Tax[]): DraftVat | null {
  const taxOf = (id: string | null) => taxes.find((t) => t.id === id) ?? null
  const saved = savedVat(l, ctx)
  const fallback = ctx.defaultOf(l.articleId) ?? taxOf(saved?.taxId ?? null)
  if (l.vat) return { tax: taxOf(l.vat.taxId), fallback, deductible: l.vat.deductible }
  // A price added or cleared makes the database rewrite the default taxes: keep the saved choice.
  if (saved && (!l.priceId || l.unitPrice.trim() === "")) {
    return { tax: saved.state === "disabled" ? null : taxOf(saved.taxId), fallback: taxOf(saved.taxId), deductible: saved.deductible }
  }
  return null
}

// ---- receiving a supplier invoice --------------------------------------------

export type InvoiceLineToReceive = {
  id: string
  articleId: string | null
  description: string
  packagingId: string | null
  quantity: number                  // line unit
  baseQuantity: number
}

export const toReceiveLines = (lines: FullLine[]): InvoiceLineToReceive[] => lines.map((l) => ({
  id: l.id, articleId: l.article_id, description: l.description, packagingId: l.packaging_id,
  quantity: Number(l.quantity), baseQuantity: Number(l.base_quantity),
}))

export type ReceiveRow = {
  lineId: string
  description: string
  packaging: string | null
  invoiced: number                  // line unit
  received: number
  remaining: number
  exact: boolean                    // the remainder can be written with 3 decimals in the line's unit
}

// One row per stocked line. What is already received is used up line by line, in the
// same order as public.receive_invoice.
export function receiveRows(
  lines: InvoiceLineToReceive[], receipts: InvoiceReceipts, stockedIds: Set<string>, packagings: ArticlePackaging[],
): ReceiveRow[] {
  const left = new Map<string, number>()
  return lines.flatMap((l) => {
    if (!l.articleId || !stockedIds.has(l.articleId)) return []
    const available = left.get(l.articleId) ?? receipts.byArticle.get(l.articleId)?.quantity ?? 0
    const remainingBase = round6(Math.max(l.baseQuantity - available, 0))
    left.set(l.articleId, round6(Math.max(available - l.baseQuantity, 0)))
    const packaging = packagings.find((p) => p.id === l.packagingId)
    const units = Number(packaging?.units_per_package ?? 1)
    const remaining = remainingBase / units
    return [{
      lineId: l.id, description: l.description,
      packaging: packaging ? `${packaging.name} (${units})` : null,
      invoiced: l.quantity,
      received: round3((l.baseQuantity - remainingBase) / units),
      remaining: round3(remaining),
      exact: Math.abs(round3(remaining) - remaining) < 1e-9,
    }]
  })
}

// ---- differences with the receipts --------------------------------------------

// Per article, shown on its first line: invoiced more than received, and a net price
// per base unit other than the receipts'. Nothing until a receipt exists.
export function receiptWarnings(
  lines: LineState[], savedLines: FullLine[], receipts: InvoiceReceipts, stockedIds: Set<string>,
  packagings: ArticlePackaging[],
): { key: string; text: string }[] {
  if (receipts.count === 0) return []
  const invoiced = new Map<string, { key: string; quantity: number }>()
  for (const l of lines) {
    if (!l.articleId || !stockedIds.has(l.articleId)) continue
    const a = invoiced.get(l.articleId) ?? { key: l.key, quantity: 0 }
    a.quantity += baseQuantity(l, packagings)
    invoiced.set(l.articleId, a)
  }
  const result: { key: string; text: string }[] = []
  for (const [articleId, { key, quantity }] of invoiced) {
    const received = receipts.byArticle.get(articleId)
    const receivedQuantity = received?.quantity ?? 0
    if (round6(quantity - receivedQuantity) > 0) {
      result.push({ key, text: `Facturé ${quantityText(quantity)}, reçu ${quantityText(receivedQuantity)}` })
    }
    if (!received || received.pricedQuantity <= 0) continue
    const priced = savedLines.filter((l) => l.article_id === articleId && l.price?.net_amount !== null && l.price?.net_amount !== undefined)
    const base = priced.reduce((s, l) => s + Number(l.base_quantity), 0)
    if (base <= 0) continue
    const invoicePrice = round3(priced.reduce((s, l) => s + Number(l.price!.net_amount), 0) / base)
    const receiptPrice = round3(received.netAmount / received.pricedQuantity)
    if (Math.abs(invoicePrice - receiptPrice) <= 0.0005) continue
    // the difference on the quantity both documents cover
    const gap = (invoicePrice - receiptPrice) * Math.min(base, received.pricedQuantity)
    result.push({
      key,
      text: `Réception à ${formatAmount(receiptPrice)}, facture à ${formatAmount(invoicePrice)} : écart ${formatAmount(gap)} DT. Le stock n'est pas modifié.`,
    })
  }
  return result
}
