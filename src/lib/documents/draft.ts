// The editable state of a document draft, and how it maps to the rows saved by
// saveDraft. Nothing here calls the database.
import type { ArticlePackaging, OrganizationArticle } from "@/types/database"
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
    crateOf: null, crateQtyTouched: false, netAmount: null, components: [], vat: null, snapshot: "", priceSnapshot: "",
  }
}

const coreSnapshot = (l: LineState, index: number) =>
  [l.articleId, l.description, l.packagingId, parseNumber(l.quantity), index].join("|")

export function linesFromFull(full: FullDocument, packagings: ArticlePackaging[]): LineState[] {
  const byLine = new Map<string, ComponentState[]>()
  for (const c of full.components) {
    if (!c.line_id) continue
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
      articleId: l.article_id, free: l.article_id === null, description: l.description,
      packagingId: l.packaging_id, quantity: numText(l.quantity),
      unitPrice: l.price ? numText(l.price.unit_price) : "", priceTouched: true,
      crateOf: null, crateQtyTouched: true,
      netAmount: l.price?.net_amount === null || l.price?.net_amount === undefined ? null : Number(l.price.net_amount),
      components: byLine.get(l.id) ?? [], vat: null, snapshot: "", priceSnapshot: l.price ? numText(l.price.unit_price) : "",
    }
    line.snapshot = coreSnapshot(line, index)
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
  if (!l.free && !l.articleId) return "Choisissez un article pour chaque ligne"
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
    priceChanged: l.unitPrice !== l.priceSnapshot,
    articleId: l.articleId,
    description: l.articleId ? l.description : l.description.trim(),
    packagingId: l.packagingId,
    unitId: l.articleId ? unitOf(l.articleId) : null,
    quantity: parseNumber(l.quantity) ?? 0,
    unitPrice: purchase ? parseNumber(l.unitPrice) : parseNumber(l.unitPrice) ?? 0,
    vat: vatOf(l),
    components: l.components.map((c) => ({
      id: c.id, type: c.type, code: c.code, method: c.method, value: parseNumber(c.value) ?? 0,
      state: c.state, changed: c.value !== c.origValue || c.state !== c.origState,
    })),
  }))
}
