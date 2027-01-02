// What a reading leaves to choose in the review: the type and the company. Pure.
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

// The user's companies, the suggested ones first.
export function suggestedFirst<T extends { id: string }>(companies: T[], result: ReadingResult | null): T[] {
  const order = (result?.company?.suggestions ?? []).map((s) => s.id)
  const rank = (c: T) => (order.includes(c.id) ? order.indexOf(c.id) : order.length)
  return [...companies].sort((a, b) => rank(a) - rank(b))
}
