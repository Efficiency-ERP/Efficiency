// What a reading leaves to choose before a draft: the type and the company. Pure.
import { MEDIUM, type ReadableType, type ReadingResult } from "@/lib/ai/reading"

export const READABLE_TYPES: ReadableType[] =
  ["purchase_invoice", "receipt", "purchase_quote", "purchase_credit_note", "order"]

export const isReadable = (value: string | undefined): value is ReadableType =>
  (READABLE_TYPES as string[]).includes(value ?? "")

// The type a draft can be made with at once, else null.
export function readableType(result: ReadingResult | null): ReadableType | null {
  const type = result?.type
  if (!type || !isReadable(type.value)) return null
  return type.probability >= MEDIUM || type.by !== "decision" ? type.value : null
}

// Why a file just read stays in "À classer", or null when it can become a draft.
export function unfiledReason(status: string | undefined, result: ReadingResult | null): string | null {
  if (status === "unusable" || result?.unusable) {
    return result?.unusable === "not_business" ? "ce n'est pas un document commercial" : "le document est illisible"
  }
  if (result?.type?.value === "expense") return "dépense (ticket ou petit frais)"
  if (!result?.type || result.type.value === "other") return "type de document non reconnu"
  return readableType(result) ? null : "type de document à confirmer"
}

// The company to show as chosen: the file's, else the one found, else a likely
// suggestion, else the only one the user has. "" = the user chooses.
export function defaultCompany(fileCompany: string | null, result: ReadingResult | null, writable: string[]): string {
  if (fileCompany) return fileCompany
  const found = result?.company?.id
  if (found && writable.includes(found)) return found
  const likely = result?.company?.suggestions.find((s) => writable.includes(s.id))
  if (likely && likely.probability >= MEDIUM) return likely.id
  return writable.length === 1 ? writable[0] : ""
}

// The user's companies, the suggested ones first.
export function suggestedFirst<T extends { id: string }>(companies: T[], result: ReadingResult | null): T[] {
  const order = (result?.company?.suggestions ?? []).map((s) => s.id)
  const rank = (c: T) => (order.includes(c.id) ? order.indexOf(c.id) : order.length)
  return [...companies].sort((a, b) => rank(a) - rank(b))
}

// Contact, lines and source are matched for one company and one type: another
// choice means matching again. A reading without a document has nothing to match.
export const needsMatch = (result: ReadingResult | null, organizationId: string, type: ReadableType) =>
  !!result?.document && (result.company?.id !== organizationId || result.type?.value !== type)
