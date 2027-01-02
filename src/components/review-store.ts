// What the screens of the guided review share: the state kept in the browser, how a
// review is opened, where "Continuer" leads, and the French names.
import { pickedId } from "@/lib/ai/reading-lines"
import type { ReadableType, ReadingResult } from "@/lib/ai/reading"
import {
  decisionsOf, startReview, type Decision, type ReviewContext, type ReviewParty, type ReviewState,
} from "@/lib/ai/review"
import { getOpenReceipts, loadReviewContext, type OpenReceipt } from "@/lib/ai/review-save"
import { DOC_TYPES, documentNumber } from "@/lib/documents/kinds"
import { getSourceDocument, linkTypeFor } from "@/lib/supabase/reading-links"
import type { ContactWithRoles } from "@/lib/supabase/contacts"
import type { OrganizationWithContact } from "@/types/database"

export const TYPE_NAMES: Record<ReadableType, string> = {
  purchase_invoice: "Facture", receipt: "Bon de livraison", purchase_quote: "Devis",
  purchase_credit_note: "Avoir", order: "Commande client",
}

export const partyWord = (type: ReadableType) => (type === "order" ? "Client" : "Fournisseur")

export const today = () => new Date().toISOString().slice(0, 10)

export function partiesFor(contacts: ContactWithRoles[], organization: OrganizationWithContact, type: ReadableType): ReviewParty[] {
  const role = type === "order" ? "customer" : "supplier"
  return contacts
    .filter((c) => c.active && c.roles.includes(role) && c.tenant_id === organization.tenant_id)
    .map((c) => ({ id: c.id, display_name: c.display_name, legal_name: c.legal_name, tax_id: c.tax_id }))
}

// ---- kept in the browser, so that a review can be left and taken up again ---

export type Saved = {
  readingId: string
  companyId: string
  type: ReadableType
  state: ReviewState
  line: number | null                          // the line shown in step 3
  quantities: Record<number, string>           // received quantities typed, by line of the paper
}

const storageKey = (attachmentId: string) => `review:${attachmentId}`

// A state made for another reading, company or type no longer applies.
export function loadSaved(attachmentId: string, readingId: string, companyId: string, type: ReadableType): Saved | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey(attachmentId)) ?? "null") as Saved | null
    return saved && saved.readingId === readingId && saved.companyId === companyId && saved.type === type ? saved : null
  } catch {
    return null
  }
}

export function keepSaved(attachmentId: string, saved: Saved) {
  try { window.localStorage.setItem(storageKey(attachmentId), JSON.stringify(saved)) } catch { /* the review still works */ }
}

export function forgetSaved(attachmentId: string) {
  try { window.localStorage.removeItem(storageKey(attachmentId)) } catch { /* nothing to remove */ }
}

// ---- opening ----------------------------------------------------------------

export const receiptSharing = (receipts: OpenReceipt[], state: ReviewState) =>
  receipts.find((r) => r.articleIds.some((id) => state.lines.some((l) => l.keep && l.articleId === id))) ?? null

export const receiptName = (r: OpenReceipt) =>
  [documentNumber(r), r.external_number ? `(${r.external_number})` : null, r.date].filter(Boolean).join(" ")

// The order or receipt the paper follows: an invoice made for a receipt already entered
// starts as "already received"; only an order is offered as a link.
export async function withSource(
  result: ReadingResult, type: ReadableType, organization: OrganizationWithContact, state: ReviewState,
): Promise<ReviewState> {
  let next = state
  const source = result.source.id && pickedId(result.source) ? await getSourceDocument(result.source.id) : null
  const link = source ? linkTypeFor(DOC_TYPES[type], source) : null
  const receipt = link && source?.kind === "stock" ? source : null
  if (!link || receipt) next = { ...next, sourceId: null }
  if (type !== "purchase_invoice") return next
  if (receipt) return { ...next, received: "already", receiptId: receipt.id }
  if (!next.contactId) return next
  const shared = receiptSharing(await getOpenReceipts(organization.id, next.contactId), next)
  return shared ? { ...next, received: "already", receiptId: shared.id } : next
}

export type Opened = { ctx: ReviewContext; saved: Saved }

export async function openReview({ attachmentId, readingId, result, type, organization, parties, chosen }: {
  attachmentId: string
  readingId: string
  result: ReadingResult
  type: ReadableType
  organization: OrganizationWithContact
  parties: ReviewParty[]
  // after a type or company was chosen in step 1; holds the number and date already typed
  chosen?: Partial<Pick<ReviewState, "number" | "date">>
}): Promise<Opened> {
  const kept = chosen ? null : loadSaved(attachmentId, readingId, organization.id, type)
  const guess = kept ? kept.state.contactId : pickedId(result.contact)
  let ctx = await loadReviewContext(result, type, organization, guess, parties)
  if (kept) return { ctx, saved: kept }
  let state = startReview(result, type, ctx)
  if (state.contactId !== guess) {
    // the contact was recognised by the review itself: its remembered choices apply
    ctx = await loadReviewContext(result, type, organization, state.contactId, parties)
    state = startReview(result, type, ctx)
  }
  state = await withSource(result, type, organization, state)
  if (chosen) state = { ...state, ...chosen, documentConfirmed: true, step: 1 }
  else state = { ...state, step: decisionsOf(result, type, state, ctx)[0]?.step ?? 5 }
  return { ctx, saved: { readingId, companyId: organization.id, type, state, line: null, quantities: {} } }
}

// ---- moving through the steps ------------------------------------------------

export type Position = { step: number; line: number | null }

// The next thing to decide after this place, else the summary.
export function nextPosition(decisions: Decision[], at: Position): Position {
  const next = [...decisions]
    .sort((a, b) => a.step - b.step || (a.line ?? 0) - (b.line ?? 0))
    .find((d) => d.step > at.step || (d.step === at.step && at.step === 3 && (d.line ?? -1) > (at.line ?? -1)))
  return next ? { step: next.step, line: next.line ?? null } : { step: 5, line: null }
}

// How many things are to decide, and what they are.
export function describeDecisions(decisions: Decision[], result: ReadingResult, type: ReadableType | null) {
  const steps = new Set(decisions.map((d) => d.step))
  const lines = new Set(decisions.filter((d) => d.step === 3).map((d) => d.line)).size
  const names: string[] = []
  if (steps.has(1)) {
    const companyDoubt = !result.company.id || result.company.by === "selected" || result.company.by === "decision"
    names.push(companyDoubt ? "Votre société" : type === null || result.type?.by === "opened_from" ? "Type" : "Document")
  }
  if (steps.has(2)) names.push(type ? partyWord(type) : "Contact")
  if (lines) names.push(`${lines} article${lines > 1 ? "s" : ""}`)
  if (steps.has(4)) names.push("Montants")
  if (steps.has(5)) names.push("Réception")
  const count = [...steps].filter((s) => s !== 3).length + lines
  return { count, text: names.join(", ") }
}
