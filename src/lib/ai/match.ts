// Matching what was read with existing records. Pure: no database, no AI.
import { MEDIUM, type ReadableType, type ReadPick } from "./reading"

// Arabic-Indic digits to ASCII.
export function asciiDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf))
}

// Same result as private.normalize_label in the database.
const ACCENTS = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿ"
const PLAIN = "aaaaaaceeeeiiiinooooouuuuyy"

export function normalizeLabel(text: string | null | undefined): string | null {
  if (!text) return null
  const lowered = [...text.toLowerCase()]
    .map((c) => { const i = ACCENTS.indexOf(c); return i < 0 ? c : PLAIN[i] })
    .join("")
  return lowered.replace(/[\s\p{P}\p{S}]+/gu, " ").trim() || null
}

function trigrams(text: string): Set<string> {
  const padded = `  ${text} `
  const set = new Set<string>()
  for (let i = 0; i + 3 <= padded.length; i++) set.add(padded.slice(i, i + 3))
  return set
}

// How close a word is to the best word of the other label: "ecr" is close to "ecreme".
function tokenScore(token: string, others: string[]): number {
  let best = 0
  for (const other of others) {
    if (token === other) return 1
    const [short, long] = token.length < other.length ? [token, other] : [other, token]
    if (short.length >= 2 && long.startsWith(short) && !/^\d+$/.test(short)) best = Math.max(best, short.length >= 3 ? 0.8 : 0.5)
  }
  return best
}

// 0..1, from the words (prefixes count) and from groups of three letters.
export function similarity(a: string | null | undefined, b: string | null | undefined): number {
  const x = normalizeLabel(a)
  const y = normalizeLabel(b)
  if (!x || !y) return 0
  if (x === y) return 1
  const xt = x.split(" ")
  const yt = y.split(" ")
  const words = (xt.reduce((s, t) => s + tokenScore(t, yt), 0) / xt.length
    + yt.reduce((s, t) => s + tokenScore(t, xt), 0) / yt.length) / 2
  const xg = trigrams(x)
  const yg = trigrams(y)
  let common = 0
  for (const g of xg) if (yg.has(g)) common++
  return 0.6 * words + 0.4 * ((2 * common) / (xg.size + yg.size))
}

// Letters and digits only, upper case: for tax ids and document numbers.
export function compactKey(text: string | null | undefined): string {
  return asciiDigits(text ?? "").toUpperCase().replace(/[^\p{L}\p{N}]/gu, "")
}

// Tunisian tax ids ("1234567/A/M/000") are the same on their 7 digits and letter.
export function sameTaxId(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = compactKey(a)
  const y = compactKey(b)
  if (!x || !y) return false
  const full = /^\d{7}[A-Z]/
  if (full.test(x) && full.test(y)) return x.slice(0, 8) === y.slice(0, 8)
  const digits = /^\d{7}$/
  if (digits.test(x)) return /^\d{7}(?!\d)/.test(y) && y.startsWith(x)
  if (digits.test(y)) return /^\d{7}(?!\d)/.test(x) && x.startsWith(y)
  return x === y
}

// The type a printed title names, else null when it names two. But "facture d'avoir" is a
// credit note, "facture proforma" a quote, and "facture - bon de livraison" an invoice.
const TITLES: [ReadableType, RegExp][] = [
  ["purchase_credit_note", /avoir|credit note|note de credit|إشعار دائن|اشعار دائن/],
  ["purchase_quote", /devis|pro ?forma|offre de prix|quotation|عرض (أ|ا)سعار|فاتورة (أولية|اولية|شكلية)/],
  ["receipt", /bon de (livraison|sortie)|bordereau de livraison|delivery note|(وصل|سند|(إ|ا)ذن) (ال)?(تسليم|تسلم)/],
  ["order", /bon de commande|purchase order|(وصل|سند|(إ|ا)ذن) (ال)?(طلب|طلبية|شراء)|^طلبية/],
  ["purchase_invoice", /facture|invoice|فاتورة/],
]

const namedBy = (title: string | null) => {
  const printed = normalizeLabel(title)
  return printed ? TITLES.filter(([, words]) => words.test(printed)).map(([type]) => type) : []
}

// "Facture - bon de livraison": one paper that is both.
export function isInvoiceAndDelivery(title: string | null): boolean {
  const named = namedBy(title)
  return named.includes("purchase_invoice") && named.includes("receipt")
    && !named.includes("purchase_credit_note") && !named.includes("purchase_quote")
}

export function typeFromTitle(title: string | null): ReadableType | null {
  if (isInvoiceAndDelivery(title)) return "purchase_invoice"
  const named = namedBy(title)
  return named.find((t) => t === "purchase_credit_note" || t === "purchase_quote") ?? single(named)
}

export function noPick(): ReadPick {
  return { id: null, probability: 0, by: "none", suggestions: [] }
}

export function exactPick(id: string): ReadPick {
  return { id, probability: 1, by: "exact", suggestions: [] }
}

// From the probabilities of a decision. id null in the options = "aucun" (or the base unit).
export function decisionPick(options: { id: string | null; probability: number }[]): ReadPick {
  if (options.length === 0) return noPick()
  const sorted = [...options].sort((a, b) => b.probability - a.probability)
  const top = sorted[0]
  const chosen = top.id !== null && top.probability >= MEDIUM ? top.id : null
  const suggestions = sorted
    .filter((o): o is { id: string; probability: number } => o.id !== null && o.id !== chosen && o.probability >= 0.05)
    .slice(0, 3)
    .map((o) => ({ id: o.id, probability: o.probability }))
  return { id: chosen, probability: top.probability, by: "decision", suggestions }
}

// The only value of a list once repeated ones are merged, else null.
export function single<T>(values: T[]): T | null {
  const set = new Set(values)
  return set.size === 1 ? [...set][0] : null
}

export type PackagingRef = { id: string; name: string; units_per_package: number }

// Printed units that mean one piece or a measure: a count in the label ("x24")
// then says what the article contains, not what was counted.
const BASE_UNIT_WORDS = new Set(["u", "un", "unite", "unites", "pc", "pcs", "pce", "piece", "pieces", "kg", "g", "l", "litre", "litres", "m"])

const singular = (text: string) => text.replace(/(\p{L}{3,})s\b/gu, "$1")

// The packaging the printed unit or label names without doubt, else null.
export function packagingFromText(unit: string | null, label: string, packagings: PackagingRef[]): string | null {
  const u = singular(normalizeLabel(unit) ?? "")
  const l = singular(normalizeLabel(label) ?? "")
  if (u) {
    const named = packagings.filter((p) => singular(normalizeLabel(p.name) ?? "") === u)
    if (named.length > 0) return named.length === 1 ? named[0].id : null
    if (BASE_UNIT_WORDS.has(normalizeLabel(unit) ?? "")) return null
  }
  const text = ` ${u} ${l} `
  const counts = new Set<number>()
  for (const m of text.matchAll(/ x ?(\d+)(?= )/g)) counts.add(Number(m[1]))
  for (const m of text.matchAll(/ (\d+) ?(?:u|unite|pc|pce|piece)(?= )/g)) counts.add(Number(m[1]))
  return single(packagings
    .filter((p) => {
      const name = singular(normalizeLabel(p.name) ?? "")
      return (name && text.includes(` ${name} `)) || (p.units_per_package > 1 && counts.has(p.units_per_package))
    })
    .map((p) => p.id))
}

// The open document a printed reference names, when only one does.
export function documentFromReferences(
  references: string[], documents: { id: string; number: string | null; external_number: string | null }[],
): string | null {
  const printed = new Set(references.map(compactKey).filter((r) => r.length >= 2))
  return single(documents
    .filter((d) => printed.has(compactKey(d.number)) || printed.has(compactKey(d.external_number)))
    .map((d) => d.id))
}
