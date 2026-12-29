// The editable state of a document draft, and how it maps to the rows saved by
// saveDraft. Nothing here calls the database.
import type { ArticlePackaging, OrganizationArticle, PriceComponent, Tax } from "@/types/database"
import type { AmountTax } from "@/lib/documents/amounts"
import type { DraftLineInput, DraftVat } from "@/lib/supabase/documents"
import type { FullDocument } from "@/lib/supabase/documents"
import { parseNumber } from "@/lib/documents/kinds"

export type ComponentState = {
  id: string | null
  type: "discount" | "charge" | "tax"
  code: string
  taxId: string | null
  method: string
  value: string
  state: string
  computedAmount: number
  deductible: boolean            // purchases: false = VAT not recovered, part of the cost
  origValue: string
  origState: string
}

export type LineState = {
  key: string
  id: string | null
  priceId: string | null
  origArticleId: string | null
  articleId: string | null
  free: boolean                  // free-text line (quotes and orders)
  description: string
  packagingId: string | null
  quantity: string
  unitPrice: string
  priceTouched: boolean          // the user typed the price: never overwritten by the default
  crateOf: string | null         // key of the packaging line this container line follows
  crateQtyTouched: boolean
  netAmount: number | null
  components: ComponentState[]
  vat: { taxId: string | null; deductible: boolean } | null   // purchases: the VAT chosen on screen
  printedCode: string | null     // what the other side's paper says
  printedLabel: string | null
  priceBase: number              // the price is for this many base units
  docAmount: number | null       // the net amount taken from the paper; null = calculated
  docAmountSaved: boolean        // the database holds one
  snapshot: string               // what was loaded, to save only what changed
  priceSnapshot: string
}

let counter = 0
export const newKey = () => `l${Date.now().toString(36)}${(counter++).toString(36)}`

export const numText = (n: number | string) => String(Number(n)).replace(".", ",")

export function emptyLine(free = false): LineState {
  return {
    key: newKey(), id: null, priceId: null, origArticleId: null, articleId: null, free,
    description: "", packagingId: null, quantity: "1", unitPrice: "", priceTouched: false,
    crateOf: null, crateQtyTouched: false, netAmount: null, components: [], vat: null,
    printedCode: null, printedLabel: null, priceBase: 1, docAmount: null, docAmountSaved: false,
    snapshot: "", priceSnapshot: "",
  }
}

// A line taken from the other side's paper: its printed price and VAT are kept.
export const isPrinted = (l: LineState) => l.printedCode !== null || l.printedLabel !== null

// A printed line keeps what the paper says when its article changes: the VAT choice it
// was saved with (the printed discount is carried over on saving, see toDraftLines).
export function keptVat(l: LineState, vatTaxIds: Set<string>): LineState["vat"] {
  if (l.vat) return l.vat
  if (!l.id || l.origArticleId !== l.articleId) return null
  const saved = l.components.find((c) => c.type === "tax" && c.taxId !== null && vatTaxIds.has(c.taxId))
  return saved ? { taxId: saved.state === "disabled" ? null : saved.taxId, deductible: saved.deductible } : null
}

const priceKey = (l: LineState) => `${l.unitPrice}|${l.priceBase}`

const coreSnapshot = (l: LineState, index: number) =>
  [l.articleId, l.description, l.packagingId, parseNumber(l.quantity), index].join("|")

export function linesFromFull(full: FullDocument, packagings: ArticlePackaging[]): LineState[] {
  const byLine = new Map<string, ComponentState[]>()
  const docAmounts = new Map<string, number>()
  for (const c of full.components) {
    if (!c.line_id) continue
    // the paper's line amount is not a charge of its own: it is shown with the net amount
    if (c.method === "printed") {
      docAmounts.set(c.line_id, Number(c.value))
      continue
    }
    const list = byLine.get(c.line_id) ?? []
    list.push({
      id: c.id, type: c.type as ComponentState["type"], code: c.code, taxId: c.tax_id, method: c.method,
      value: numText(c.value), state: c.state, computedAmount: Number(c.computed_amount), deductible: c.vat_deductible,
      origValue: numText(c.value), origState: c.state,
    })
    byLine.set(c.line_id, list)
  }
  const lines: LineState[] = full.lines.map((l, index) => {
    const line: LineState = {
      key: newKey(), id: l.id, priceId: l.price?.id ?? null, origArticleId: l.article_id,
      // a stock document only holds articles: a line without one still needs it
      articleId: l.article_id, free: l.article_id === null && full.doc.kind !== "stock", description: l.description,
      packagingId: l.packaging_id, quantity: numText(l.quantity),
      unitPrice: l.price ? numText(l.price.unit_price) : "", priceTouched: true,
      crateOf: null, crateQtyTouched: true,
      netAmount: l.price?.net_amount === null || l.price?.net_amount === undefined ? null : Number(l.price.net_amount),
      components: byLine.get(l.id) ?? [], vat: null,
      printedCode: l.printed_code, printedLabel: l.printed_label,
      priceBase: Number(l.price?.price_base_quantity ?? 1), docAmount: docAmounts.get(l.id) ?? null,
      docAmountSaved: docAmounts.has(l.id), snapshot: "", priceSnapshot: "",
    }
    line.snapshot = coreSnapshot(line, index)
    line.priceSnapshot = l.price ? priceKey(line) : ""
    return line
  })
  // A supplier's crates are different articles from ours: purchases never tie a container line to a line.
  if (full.doc.flow === "purchase") return lines
  // The database does not remember which line is the container of which: match them again.
  const claimed = new Set<string>()
  for (const parent of lines) {
    const ret = packagings.find((p) => p.id === parent.packagingId)?.returnable_article_id
    if (!ret) continue
    const crate = lines.find((l) => !l.crateOf && !claimed.has(l.key) && l.key !== parent.key && l.articleId === ret)
    if (crate) {
      crate.crateOf = parent.key
      claimed.add(crate.key)
    }
  }
  return lines
}

// Keeps the container lines in step with the packaging lines.
//  - a packaging with a linked container adds that container line (only for `createFor`);
//  - the container's quantity follows the number of packages until the user edits it;
//  - the container line goes when its packaging line is removed or no longer has a container.
// Returns the new lines and the keys of container lines just added (they need a price).
export function syncCrates(
  lines: LineState[],
  packagings: ArticlePackaging[],
  articles: OrganizationArticle[],
  createFor?: string,
): { lines: LineState[]; added: string[] } {
  const added: string[] = []
  const wanted = (parent: LineState) => packagings.find((p) => p.id === parent.packagingId)?.returnable_article_id ?? null
  const parents = new Map(lines.filter((l) => !l.crateOf).map((l) => [l.key, l]))

  let result = lines.filter((l) => {
    if (!l.crateOf) return true
    const parent = parents.get(l.crateOf)
    return parent !== undefined && wanted(parent) === l.articleId
  })
  result = result.map((l) => {
    const parent = l.crateOf ? parents.get(l.crateOf) : undefined
    return parent && !l.crateQtyTouched ? { ...l, quantity: parent.quantity } : l
  })

  if (createFor) {
    const parent = parents.get(createFor)
    const ret = parent ? wanted(parent) : null
    if (parent && ret && !result.some((l) => l.crateOf === parent.key)) {
      const crate: LineState = {
        ...emptyLine(), articleId: ret, description: articles.find((a) => a.id === ret)?.name ?? "",
        quantity: parent.quantity, crateOf: parent.key,
      }
      result.splice(result.findIndex((l) => l.key === parent.key) + 1, 0, crate)
      added.push(crate.key)
    }
  }
  return { lines: result, added }
}

// ---- Warnings and totals helpers -------------------------------------------

export function baseQuantity(line: LineState, packagings: ArticlePackaging[]): number {
  const q = parseNumber(line.quantity) ?? 0
  const upp = packagings.find((p) => p.id === line.packagingId)?.units_per_package ?? 1
  return q * Number(upp)
}

export function lineError(l: LineState): string | null {
  const q = parseNumber(l.quantity)
  if (q === null || q <= 0) return "Chaque ligne doit avoir une quantité supérieure à zéro"
  if (l.free && !l.description.trim()) return "Une ligne libre doit avoir une désignation"
  // a line read from a paper can wait in the draft until its article is chosen
  if (!l.free && !l.articleId && !l.printedLabel) return "Choisissez un article pour chaque ligne"
  return null
}

export function toDraftLines(
  lines: LineState[],
  unitOf: (articleId: string) => string | null,
  purchase: boolean,
  vatOf: (line: LineState) => DraftVat | null = () => null,
): DraftLineInput[] {
  return lines.map((l, index) => ({
    id: l.id,
    priceId: l.priceId,
    origArticleId: l.origArticleId,
    changed: coreSnapshot(l, index) !== l.snapshot,
    priceChanged: priceKey(l) !== l.priceSnapshot,
    printedCode: l.printedCode,
    printedLabel: l.printedLabel,
    priceBaseQuantity: l.priceBase === 1 ? null : l.priceBase,
    // a line whose article changed is replaced: the paper's amount goes with the new one
    ...(l.docAmountSaved && (l.docAmount === null || l.origArticleId !== l.articleId) ? { printedAmount: l.docAmount } : {}),
    articleId: l.articleId,
    description: l.articleId ? l.description : l.description.trim(),
    packagingId: l.packagingId,
    unitId: l.articleId ? unitOf(l.articleId) : null,
    quantity: parseNumber(l.quantity) ?? 0,
    unitPrice: purchase ? parseNumber(l.unitPrice) : parseNumber(l.unitPrice) ?? 0,
    vat: vatOf(l),
    components: l.components.map((c) => ({
      // the line is replaced when its article changes: the discount read on the paper goes with the new one
      id: l.origArticleId !== l.articleId && isPrinted(l) && c.type === "discount" && c.code === "REMISE" ? null : c.id,
      type: c.type, code: c.code, method: c.method, value: parseNumber(c.value) ?? 0,
      state: c.state, changed: c.value !== c.origValue || c.state !== c.origState,
    })),
  }))
}

// ---- The document's own taxes and the total on paper ------------------------

// What the user changed on screen about them.
export type DocumentEdits = {
  total: boolean                 // the total to pay is calculated again
  taxIds: string[]               // printed taxes to calculate again
  vatOnLines: boolean            // the VAT goes on the lines
}

const documentTaxes = (components: PriceComponent[]) =>
  components.filter((c) => !c.line_id && c.type === "tax" && c.state !== "disabled")

// The VAT held by the document itself, when no line carries any.
export function documentVat(components: PriceComponent[], taxes: Tax[]): Tax[] {
  const vatOf = (c: PriceComponent) => taxes.find((t) => t.id === c.tax_id && t.kind === "vat")
  if (components.some((c) => c.line_id && c.state !== "disabled" && vatOf(c))) return []
  return documentTaxes(components).flatMap((c) => vatOf(c) ?? [])
}

// What saving has to write in their place; undefined = leave them as they are.
// stamp: the box of a supplier invoice. printedTotal: the total typed, when it was changed.
export function editedDocumentAmounts(
  components: PriceComponent[], taxes: Tax[], edits: DocumentEdits,
  stamp: { checked: boolean; tax: Tax | null } | null, printedTotal: number | null | undefined,
): { taxes: AmountTax[]; printedTotal: number | null } | undefined {
  const total = components.find((c) => !c.line_id && c.type === "charge" && c.method === "printed")
  const totalChanged = !!total && printedTotal !== undefined && printedTotal !== Number(total.value)
  if (!edits.total && edits.taxIds.length === 0 && !edits.vatOnLines && !totalChanged) return undefined

  const onLines = new Set(components.filter((c) => c.line_id && c.state !== "disabled").map((c) => c.tax_id))
  const saved = documentTaxes(components)
  const result = saved.flatMap((c): AmountTax[] => {
    const tax = taxes.find((t) => t.id === c.tax_id)
    if (!tax || (tax.kind === "stamp_duty" && stamp && !stamp.checked)) return []
    if (tax.kind === "vat" && edits.vatOnLines) return []
    if (c.method === "printed" && edits.taxIds.includes(tax.id)) {
      // the lines already carry it: the document has nothing left to hold
      if (onLines.has(tax.id)) return []
      return [{ tax, method: tax.method === "percent" ? "percent" : "fixed", value: Number(tax.method === "percent" ? tax.rate : tax.fixed_amount) }]
    }
    return [{ tax, method: c.method as AmountTax["method"], value: Number(c.value) }]
  })
  if (stamp?.checked && stamp.tax && !saved.some((c) => taxes.find((t) => t.id === c.tax_id)?.kind === "stamp_duty")) {
    result.push({ tax: stamp.tax, method: "fixed", value: Number(stamp.tax.fixed_amount) })
  }
  return {
    taxes: result,
    printedTotal: !total || edits.total ? null : totalChanged ? printedTotal : Number(total.value),
  }
}
