// What the last step checks before writing the document, and what "Valider" does after.
import { today, type Saved } from "@/components/review-store"
import { matchReadingLines } from "@/lib/ai/reading-lines"
import type { ReadingResult, ReadableType } from "@/lib/ai/reading"
import type { ReviewContext, ReviewState } from "@/lib/ai/review"
import { numText } from "@/lib/documents/draft"
import { parseNumber } from "@/lib/documents/kinds"
import { receiveRows, toReceiveLines } from "@/lib/documents/purchase-checks"
import {
  getDocument, getInvoiceReceipts, issueAndReceiveInvoice, issueDocument, issueInvoice,
} from "@/lib/supabase/documents"

// The lines whose goods would go into stock.
export const stockedLines = (state: ReviewState, ctx: ReviewContext) =>
  state.lines.filter((l) => l.keep && l.articleId !== null && ctx.stockedIds.has(l.articleId))

export const asksReception = (type: ReadableType, state: ReviewState, ctx: ReviewContext) =>
  type === "purchase_invoice" && stockedLines(state, ctx).length > 0

// The same rules as the document screen; validating needs more than a draft.
export function saveProblem(type: ReadableType, saved: Saved, ctx: ReviewContext, issue: boolean): string | null {
  const { state } = saved
  if (!state.date) return "Indiquez la date du document (étape 2)"
  for (const l of state.lines.filter((x) => x.keep)) {
    const quantity = parseNumber(l.quantity)
    if (quantity === null || quantity <= 0) return "Chaque ligne gardée doit avoir une quantité supérieure à zéro (étape 3)"
    if (l.unitPrice.trim() !== "" && parseNumber(l.unitPrice) === null) return "Chaque prix doit être un nombre (étape 3)"
    if (issue && type === "receipt" && !l.articleId) return "Choisissez un article pour chaque ligne (étape 3)"
  }
  if (issue && asksReception(type, state, ctx)) {
    if (state.received === "already" && !state.receiptId) return "Choisissez la réception, ou une autre réponse"
    if (state.received === "with_invoice") {
      if ((state.receiptDate ?? today()) > today()) return "La date de réception ne peut pas être dans le futur"
      const typed = stockedLines(state, ctx).map((l) => saved.quantities[l.index] ?? l.quantity)
      if (typed.some((q) => { const n = parseNumber(q); return n === null || n < 0 })) {
        return "Chaque quantité reçue doit être un nombre positif ou zéro"
      }
    }
  }
  return null
}

// Validates the draft just saved. A supplier invoice received with it takes the stock too.
export async function validateDraft(id: string, result: ReadingResult, type: ReadableType, saved: Saved, ctx: ReviewContext) {
  if (type !== "purchase_invoice") return issueDocument(id)
  const { state } = saved
  if (state.received !== "with_invoice" || !asksReception(type, state, ctx)) return issueInvoice(id, false)
  const [document, done] = await Promise.all([getDocument(id), getInvoiceReceipts(id)])
  const lines = document?.lines ?? []
  const paper = matchReadingLines(lines.map((l) => ({ printedCode: l.printed_code, printedLabel: l.printed_label })), result)
  const received: Record<string, number> = {}
  for (const row of receiveRows(toReceiveLines(lines), done, ctx.stockedIds, ctx.packagings)) {
    const match = paper[lines.findIndex((l) => l.id === row.lineId)]
    const typed = match ? saved.quantities[match.index] : undefined
    // a remainder that cannot be written with 3 decimals is left to the database
    if (typed === undefined && !row.exact) continue
    received[row.lineId] = parseNumber(typed ?? numText(row.remaining)) ?? 0
  }
  return issueAndReceiveInvoice(id, received, state.receiptDate ?? today())
}
