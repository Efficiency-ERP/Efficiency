// What a reading of a file gives: the content of ai_readings.result. Written by
// the server (app/api/ai/read), used by the screens. No imports from the server here.
import type { DocTypeKey } from "@/lib/documents/kinds"

// Above HIGH the choice is filled in; above MEDIUM it is filled in and marked
// "à vérifier"; below, it is left empty with suggestions. To adjust on real documents.
export const HIGH = 0.95
export const MEDIUM = 0.6

export type ReadableType = Extract<DocTypeKey,
  "purchase_invoice" | "receipt" | "purchase_quote" | "purchase_credit_note" | "order">

export type ReadingType = ReadableType | "expense" | "other"

// Copied from the paper by the reading model; null = not printed or not readable.
export type ReadParty = {
  name: string | null
  tax_id: string | null
  phone: string | null
  email: string | null
  address: string | null
}

export type ReadLine = {
  code: string | null
  label: string
  quantity: number | null
  unit: string | null                // "carton", "kg"... as printed
  unit_price: number | null          // for one printed unit
  discount_percent: number | null
  vat_rate: number | null            // percent
  amount: number | null
}

// A tax printed below the lines: one entry per tax and rate.
export type ReadTax = {
  kind: "vat" | "fodec" | "consumption_duty" | "stamp_duty" | "other"
  label: string
  rate: number | null                // percent
  base: number | null
  amount: number | null
}

// Signs that the goods travelled with this paper or were taken over with it.
export type ReadDelivery = {
  driver: string | null
  vehicle: string | null             // plate
  carrier: string | null
  date: string | null                // delivery date, YYYY-MM-DD
  received: boolean                  // signed or stamped in a place for the reception
}

export type ReadDocument = {
  title: string | null               // "FACTURE", "BON DE LIVRAISON"...
  issuer: ReadParty
  recipient: ReadParty
  number: string | null
  date: string | null                // YYYY-MM-DD
  due_date: string | null
  references: string[]               // other document numbers printed on it (our order, their delivery note)
  currency: string | null            // ISO code
  prices_include_vat: boolean | null
  lines: ReadLine[]
  total_net: number | null
  taxes: ReadTax[]                   // stamp duty included
  total: number | null               // amount to pay, all taxes included
  delivery: ReadDelivery
}

// A choice among existing records. id null = none fits. `by` says how it was found:
// the app itself (exact) or the decision model.
export type ReadPick = {
  id: string | null
  probability: number                // 1 when exact
  by: "exact" | "decision" | "none"
  suggestions: { id: string; probability: number }[]   // best first, at most 3, never the chosen one
}

// Which of the user's companies the paper is for. id null = the user chooses it before the
// draft is made. only: the user has one company; selected: the paper says nothing, so the
// company the file was added in.
export type CompanyPick = Omit<ReadPick, "by"> & { by: ReadPick["by"] | "only" | "selected" }

// title: the title printed on the paper settles a doubt. opened_from: the paper does not tell, so
// the tab (Achats or Ventes) decided. user: chosen on screen.
export type TypePick = { value: ReadingType; probability: number; by: "decision" | "title" | "opened_from" | "user" }

export type OpenedFrom = "purchase" | "sale"

export type LineNature = "goods" | "service" | "crate" | "expense"

export type LineDecision = {
  nature: { value: LineNature; probability: number } | null   // null when the article is known exactly
  article: ReadPick
  packaging: ReadPick                    // of the chosen article; id null = its base unit
}

export type ReadingCheck =
  | { code: "line_amount"; line: number }              // quantity × price ≠ amount
  | { code: "not_in_text"; line: number | null; field: string; value: string }   // a number absent from the PDF's text
  | { code: "lines_total" }                            // lines ≠ printed net total

export type UnusableReason = "unreadable" | "not_business"

export type ReadingResult = {
  version: 2
  unusable: UnusableReason | null
  type: TypePick | null
  company: CompanyPick               // contact, lines and source are matched for this company and this type
  issued_by_us: boolean
  addressed_to: { organization_id: string | null; probability: number } | null   // null = no doubt or not known
  document: ReadDocument | null      // null when stopped before reading
  contact: ReadPick
  lines: LineDecision[]              // same order as document.lines
  source: ReadPick                       // open order or receipt it seems to follow: a proposal
  checks: ReadingCheck[]
}

// POST /api/ai/read: reads a file.
export type ReadRequest = { attachment_id: string; opened_from?: OpenedFrom }

// POST /api/ai/match: the user gave the company or the type of a file already read.
// Matches again without reading again.
export type MatchRequest = { attachment_id: string; organization_id: string; type: ReadableType }

export type ReadResponse =
  | { ok: true; reading_id: string; status: "done" | "unusable" }
  | { ok: false; error: string }     // a sentence in French for the user
