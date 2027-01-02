// The guided review of a file read by the AI: what is proposed, what is still to
// decide, and the draft made at the end. Pure: no database calls.
import { isInvoiceAndDelivery, normalizeLabel, sameTaxId, single } from "@/lib/ai/match"
import { type ReadableType, type ReadDocument, type ReadingResult, type ReadLine, type ReadTax } from "@/lib/ai/reading"
import { inMediumRange, pickedId, printedText } from "@/lib/ai/reading-lines"
import { calculateAmounts, round3, type AmountLine, type Amounts, type AmountTax } from "@/lib/documents/amounts"
import { DOC_TYPES, money, parseNumber, type DocType } from "@/lib/documents/kinds"
import { purchaseVatTaxes, stampDutyTax } from "@/lib/documents/purchase-checks"
import { frLabel } from "@/lib/labels"
import type { ArticleWithTaxes } from "@/lib/supabase/articles"
import type { DraftInput, DraftLineInput, DraftVat } from "@/lib/supabase/documents"
import type { AmountChoice, ArticlePackaging, OrganizationArticle, OrganizationWithContact, Tax } from "@/types/database"

export type Choice = "printed" | "calculated"

export type ReviewParty = { id: string; display_name: string; legal_name: string; tax_id: string | null }

export type ReviewContext = {
  organization: OrganizationWithContact
  articles: OrganizationArticle[]
  packagings: ArticlePackaging[]
  taxes: Tax[]
  articleDefaults: ArticleWithTaxes[]
  stockedIds: Set<string>
  parties: ReviewParty[]                 // usable suppliers or customers of the tenant
  customerDiscount: number               // orders: from the customer's terms
  vatExempt: boolean
  remembered: AmountChoice | null
}

export type ReviewLine = {
  index: number                          // in document.lines
  keep: boolean
  articleId: string | null
  asText: boolean                        // the user keeps it as text
  confirmed: boolean
  packagingId: string | null
  quantity: string
  unitPrice: string
  amount: Choice
}

export type ReviewTax = { key: string; keep: boolean; amount: Choice }

export type ReviewState = {
  step: number
  documentConfirmed: boolean
  contactId: string | null
  contactConfirmed: boolean
  number: string
  date: string
  lines: ReviewLine[]
  taxes: ReviewTax[]
  total: Choice
  amountsConfirmed: boolean
  remember: boolean
  sourceId: string | null                // order to link
  received: "with_invoice" | "already" | "not_yet" | null
  receiptId: string | null
  receiptDate: string | null             // the delivery date printed, when not in the future
}

export type AmountRow = {
  key: string
  label: string
  detail: string
  keep: boolean
  amount: Choice
  printed: number | null
  calculated: number | null
  kept: number
  differs: boolean
}

export type ReviewAmounts = {
  lines: (AmountRow & { index: number })[]
  taxes: AmountRow[]
  total: Omit<AmountRow, "keep">
  amounts: Amounts
}

export type Decision = { step: 1 | 2 | 3 | 4 | 5; code: string; line?: number }

// Above this difference a printed amount is never taken without asking.
const SMALL_GAP = 0.1

const today = () => new Date().toISOString().slice(0, 10)
const text = (n: number) => String(n).replace(".", ",")
const small = (a: number, b: number) => Math.abs(a - b) <= SMALL_GAP + 1e-9
const validAt = (t: Tax, date: string) => t.valid_from <= date && (t.valid_to === null || t.valid_to > date)

export function emptyDraft(type: DocType, organization: { id: string; base_currency: string }, taxes: Tax[] = []): DraftInput {
  return {
    id: null, type, organizationId: organization.id, currency: organization.base_currency, contactId: null, date: today(),
    paymentTerms: null, paymentTermsChanged: false, dueDate: null, dueDateChanged: false, externalNumber: null,
    servicePeriodStart: null, servicePeriodEnd: null, printedTotal: null, printedTotalChanged: false, stampDuty: null,
    vatTaxIds: taxes.filter((t) => t.kind === "vat").map((t) => t.id), lines: [], originalLineIds: [], delivery: null,
  }
}

// ---- what the paper says ----------------------------------------------------

// The price for one printed unit, before VAT. Without a printed price: the amount
// divided by the quantity, the discount undone.
export function unitPriceExclTax(line: ReadLine, includesVat: boolean, rate: number): number | null {
  let price = line.unit_price
  if (price === null) {
    const kept = 1 - (line.discount_percent ?? 0) / 100
    if (line.amount === null || line.quantity === null || line.quantity <= 0 || kept <= 0) return null
    price = line.amount / line.quantity / kept
  }
  if (includesVat) price /= 1 + rate / 100
  return price < 0 ? null : round3(price)
}

const sum = (values: (number | null)[]) =>
  values.every((v) => v === null) ? null : round3(values.reduce<number>((s, v) => s + (v ?? 0), 0))

// VAT is rounded, on each line at worst.
const tolerance = (read: ReadDocument) => 0.005 + 0.001 * read.lines.length
const fits = (read: ReadDocument, rates: number[], base: number, amount: number) =>
  rates.find((rate) => Math.abs((base * rate) / 100 - amount) <= tolerance(read)) ?? null

// The single VAT rate the totals show, for a paper that prints no rate on its lines; null when
// the totals do not fit one of our rates (several rates, or another tax inside).
export function rateFromTotals(read: ReadDocument, rates: number[]): number | null {
  if (read.lines.some((l) => l.vat_rate !== null) || !read.total_net || read.total_net <= 0) return null
  const vats = read.taxes.filter((t) => t.kind === "vat")
  const others = read.taxes.filter((t) => t.kind !== "vat")
  const vat = vats.length > 0 && vats.every((t) => t.amount !== null) ? sum(vats.map((t) => t.amount))
    : read.total === null ? null : read.total - read.total_net - (sum(others.map((t) => t.amount)) ?? 0)
  if (vat === null) return null
  // FODEC and consumption duty are part of the VAT base
  const inBase = others.filter((t) => t.kind === "fodec" || t.kind === "consumption_duty")
  return fits(read, rates, read.total_net + (sum(inBase.map((t) => t.amount)) ?? 0), vat)
}

// A credit note is entered with positive amounts, whatever sign the paper uses.
function positive(read: ReadDocument): ReadDocument {
  const abs = (n: number | null) => (n === null ? null : Math.abs(n))
  return {
    ...read,
    lines: read.lines.map((l) => ({ ...l, quantity: abs(l.quantity), unit_price: abs(l.unit_price), amount: abs(l.amount) })),
    taxes: read.taxes.map((t) => ({ ...t, base: abs(t.base), amount: abs(t.amount) })),
    total_net: abs(read.total_net),
    total: abs(read.total),
  }
}

const documentOf = (result: ReadingResult, type: ReadableType): ReadDocument => {
  const read = result.document
  if (!read) throw new Error("Ce fichier n'a pas encore été lu.")
  return type === "purchase_credit_note" ? positive(read) : read
}

// ---- where the taxes go -----------------------------------------------------

type PrintedTax = { tax: Tax; printed: number | null }
type UnknownTax = { key: string; label: string; printed: number | null; detail: string }

type TaxPlan = {
  lineVat: (line: ReadLine) => Tax | null | "default"      // "default" = the article's own
  documentRate: number | null        // prices that include VAT, when lines print no rate
  onDocument: Set<string>            // VAT taxes held by the document, not the lines
  onlyPrinted: boolean               // several rates in the totals only: nothing to calculate
  vat: PrintedTax[]
  others: PrintedTax[]               // FODEC and consumption duty
  stamp: PrintedTax | null
  unknown: UnknownTax[]
}

function merge(list: PrintedTax[], tax: Tax, printed: number | null) {
  const found = list.find((x) => x.tax.id === tax.id)
  if (found) found.printed = sum([found.printed, printed])
  else list.push({ tax, printed })
}

function planTaxes(read: ReadDocument, type: DocType, date: string, ctx: ReviewContext): TaxPlan {
  const sale = type.flow === "sale"
  const usable = sale
    ? ctx.taxes.filter((t) => t.applies_to !== "purchases" && validAt(t, date))
    : ctx.taxes.filter((t) => t.applies_to !== "sales" && validAt(t, date))
  const vatOptions = sale ? usable.filter((t) => t.kind === "vat") : purchaseVatTaxes(ctx.taxes, date)
  const rates = vatOptions.filter((t) => t.method === "percent").map((t) => Number(t.rate))
  const taxOfRate = (rate: number) => vatOptions.find((t) => t.method === "percent" && Number(t.rate) === rate) ?? null

  const plan: TaxPlan = {
    lineVat: () => "default", documentRate: null, onDocument: new Set(), onlyPrinted: false,
    vat: [], others: [], stamp: null, unknown: [],
  }
  const unknown = (t: ReadTax, i: number, detail = "Taxe inconnue") =>
    plan.unknown.push({ key: `read:${i}`, label: t.label || "Taxe", printed: t.amount, detail })

  const vatEntries = read.taxes.flatMap((t, i) => (t.kind === "vat" ? [{ t, i }] : []))
  const lineRates = new Set(read.lines.flatMap((l) => (l.vat_rate === null ? [] : [l.vat_rate])))
  const rateOf = (t: ReadTax): number | null => {
    if (t.rate !== null) return t.rate
    if (t.base !== null && t.base > 0 && t.amount !== null) return fits(read, rates, t.base, t.amount)
    if (vatEntries.length !== 1) return null
    if (lineRates.size === 1) return [...lineRates][0]
    return lineRates.size === 0 ? rateFromTotals(read, rates) : null
  }
  let unknownVat = false
  for (const { t, i } of vatEntries) {
    const rate = rateOf(t)
    const tax = rate === null ? null : taxOfRate(rate)
    if (tax) merge(plan.vat, tax, t.amount)
    // several rates on the lines: a total VAT without rate is not a tax of its own
    else if (rate !== null || lineRates.size < 2) {
      unknownVat = true
      unknown(t, i)
    }
  }

  read.taxes.forEach((t, i) => {
    if (t.kind === "vat") return
    if (t.kind === "stamp_duty") {
      if ((t.amount ?? 0) <= 0) return
      const tax = type.key === "purchase_invoice" ? stampDutyTax(ctx.taxes, date) : null
      if (tax) plan.stamp = { tax, printed: sum([plan.stamp?.printed ?? null, t.amount]) }
      else unknown(t, i, "Non repris sur ce type de document")
      return
    }
    const same = usable.filter((x) => x.kind === t.kind && x.method === "percent")
    const tax = t.rate !== null ? same.find((x) => Number(x.rate) === t.rate)
      : t.base !== null && t.base > 0 && t.amount !== null
        ? same.find((x) => Math.abs((t.base! * Number(x.rate)) / 100 - t.amount!) <= tolerance(read))
        : same.length === 1 ? same[0] : undefined
    if (tax) merge(plan.others, tax, t.amount)
    else unknown(t, i)
  })

  // an order is ours to price: the database adds the articles' sales taxes
  if (sale) return plan

  if (lineRates.size > 0) {
    plan.lineVat = (l) => {
      if (l.vat_rate === null) return "default"
      const tax = taxOfRate(l.vat_rate)
      // a rate we do not know keeps the article's default; 0 without a 0 % tax means no VAT
      return tax ?? (l.vat_rate === 0 ? null : "default")
    }
    return plan
  }

  // VAT printed only in the totals
  const derived = vatEntries.length === 0 ? rateFromTotals(read, rates) : null
  const derivedTax = derived === null ? null : taxOfRate(derived)
  if (derivedTax) plan.vat.push({ tax: derivedTax, printed: null })
  if (plan.vat.length === 0) {
    if (derived === 0) plan.lineVat = () => null
    return plan
  }

  const onTheDocument = (type.key === "purchase_invoice" || type.key === "purchase_credit_note")
    && ctx.organization.vat_status !== "exempt"
  const oneRate = plan.vat.length === 1 && !unknownVat
  if (onTheDocument) {
    plan.lineVat = () => null
    plan.onDocument = new Set(plan.vat.map((v) => v.tax.id))
    plan.onlyPrinted = !oneRate
  } else if (oneRate) {
    const tax = plan.vat[0].tax
    plan.lineVat = () => tax
  }
  if (oneRate) plan.documentRate = Number(plan.vat[0].tax.rate)
  return plan
}

// ---- the lines ---------------------------------------------------------------

type LineModel = {
  state: ReviewLine
  read: ReadLine
  article: OrganizationArticle | null
  packaging: ArticlePackaging | null
  quantity: number
  unitPrice: number | null
  units: number
  plannedVat: Tax | null | "default"
  defaultVat: Tax | null
  amountLine: AmountLine            // with every tax, without the printed amount
  printed: number | null            // net of VAT
  discount: number | null           // the printed one, when the draft takes it
}

const isStockedOk = (type: DocType, id: string, ctx: ReviewContext) => type.kind !== "stock" || ctx.stockedIds.has(id)

function defaultTaxes(articleId: string | null, type: DocType, date: string, ctx: ReviewContext): Tax[] {
  if (!articleId) return []
  const flow = type.flow === "purchase" ? "purchases" : "sales"
  const ids = ctx.articleDefaults.find((a) => a.id === articleId)?.taxes.filter((t) => t.flow === flow).map((t) => t.tax_id) ?? []
  return ctx.taxes.filter((t) => ids.includes(t.id) && t.kind !== "stamp_duty" && validAt(t, date)
    && !(t.kind === "vat" && type.flow === "sale" && ctx.vatExempt))
}

function lineModels(read: ReadDocument, type: DocType, state: ReviewState, plan: TaxPlan, ctx: ReviewContext): LineModel[] {
  const date = state.date || today()
  const sale = type.flow === "sale"
  return state.lines.flatMap((s) => {
    const l = read.lines[s.index]
    if (!l) return []
    const chosen = s.asText ? null : ctx.articles.find((a) => a.id === s.articleId) ?? null
    const article = chosen && isStockedOk(type, chosen.id!, ctx) ? chosen : null
    const packaging = article
      ? ctx.packagings.find((p) => p.id === s.packagingId && p.article_id === article.id) ?? null
      : null
    const units = packaging ? Number(packaging.units_per_package) : 1
    const q = parseNumber(s.quantity)
    const quantity = q !== null && q > 0 ? round3(q) : 1
    // sales documents always hold a price: a missing one is 0
    const unitPrice = parseNumber(s.unitPrice) ?? (sale ? 0 : null)
    const defaults = defaultTaxes(article?.id ?? null, type, date, ctx)
    const plannedVat = plan.lineVat(l)
    const vats = plannedVat === "default" ? defaults.filter((t) => t.kind === "vat") : plannedVat ? [plannedVat] : []
    const others = !sale && plan.others.length > 0 ? plan.others.map((o) => o.tax) : defaults.filter((t) => t.kind !== "vat")
    // the customer's own discount is added by the database, in place of the printed one
    const clientDiscount = sale && ctx.customerDiscount > 0 && article && !article.returnable ? ctx.customerDiscount : 0
    const discount = !clientDiscount && l.discount_percent !== null && l.discount_percent > 0 && l.discount_percent <= 100
      ? round3(l.discount_percent) : null
    const rate = l.vat_rate ?? plan.documentRate ?? Number(vats[0]?.rate ?? 0)
    const printed = l.amount === null ? null : round3(read.prices_include_vat === true ? l.amount / (1 + rate / 100) : l.amount)
    return [{
      state: s, read: l, article, packaging, quantity, unitPrice, units, plannedVat, printed, discount,
      defaultVat: defaults.find((t) => t.kind === "vat") ?? null,
      amountLine: {
        baseQuantity: quantity * units,
        unitPrice,
        priceBase: units,                 // the price is for one printed unit
        discounts: [clientDiscount || null, discount].filter((d): d is number => d !== null),
        taxes: [...vats, ...others],
        printed: null,
      },
    }]
  })
}

// ---- amounts -----------------------------------------------------------------

type TaxSpec = {
  key: string
  tax: Tax | null                   // null = a tax we cannot enter
  printed: number | null
  label: string
  detail: string
}

const taxName = (t: Tax) => {
  const name = frLabel(t.labels, t.code)
  return t.method === "percent" && !name.includes("%") ? `${name} ${Number(t.rate)} %` : name
}

// What the document itself holds for a tax, when its printed amount is not taken.
function calculatedOnDocument(tax: Tax, plan: TaxPlan): AmountTax | null {
  if (plan.stamp?.tax.id === tax.id) return { tax, method: "fixed", value: Number(tax.fixed_amount) }
  if (!plan.onDocument.has(tax.id)) return null
  if (plan.onlyPrinted) {
    const printed = plan.vat.find((v) => v.tax.id === tax.id)?.printed
    if (printed !== null && printed !== undefined) return { tax, method: "printed", value: printed }
  }
  return { tax, method: "percent", value: Number(tax.rate) }
}

function model(result: ReadingResult, type: ReadableType, state: ReviewState, ctx: ReviewContext) {
  const docType = DOC_TYPES[type]
  const read = documentOf(result, type)
  const date = state.date || today()
  const plan = planTaxes(read, docType, date, ctx)
  const lines = lineModels(read, docType, state, plan, ctx)
  const keptLines = lines.filter((l) => l.state.keep)
  const gone = lines.some((l) => !l.state.keep && l.read.amount !== null)
  // the remembered choice, when it may settle this row without asking
  const remembered = (row: { printed: number | null; calculated: number | null }, group: "lines" | "taxes" | "total") =>
    ctx.remembered && !gone && row.printed !== null && row.calculated !== null && small(row.printed, row.calculated)
      ? (ctx.remembered[group] as Choice) : null

  // every tax that could appear: those the lines calculate, then those printed
  const known = new Map<string, Tax>()
  for (const l of keptLines) for (const t of l.amountLine.taxes) known.set(t.id, t)
  const printedTaxes = [...plan.vat, ...plan.others, ...(plan.stamp ? [plan.stamp] : [])]
  for (const p of printedTaxes) known.set(p.tax.id, p.tax)
  const onDocument = [...known.values()].flatMap((t) => calculatedOnDocument(t, plan) ?? [])

  // ---- lines
  const own = calculateAmounts({
    lines: lines.map((l) => ({ ...l.amountLine, taxes: [] })), documentTaxes: [], printedTotal: null,
  }).lines
  const lineRows = lines.map((l, i) => {
    const calculated = own[i].calculated
    const applies = l.unitPrice !== null                     // a line without price is not calculated
    const printed = l.printed
    const amount: Choice = printed !== null && applies ? l.state.amount : "calculated"
    const price = l.unitPrice === null ? "prix inconnu" : money(l.unitPrice)
    return {
      index: l.state.index,
      key: `line:${l.state.index}`,
      label: l.article?.name || l.read.label.trim() || `Ligne ${l.state.index + 1}`,
      detail: `${text(l.quantity)} × ${price}${l.discount === null ? "" : `, remise ${text(l.discount)} %`}`,
      keep: l.state.keep,
      amount,
      printed,
      calculated,
      kept: !l.state.keep ? 0 : amount === "printed" ? printed! : calculated,
      differs: applies && printed !== null && Math.abs(printed - calculated) > 0.0005,
    }
  })
  const printedOf = (index: number) => {
    const row = lineRows.find((r) => r.index === index)!
    return row.differs && row.amount === "printed" ? row.printed : null
  }

  // ---- taxes
  const amountLines = (dropped: Set<string>) => keptLines.map((l) => ({
    ...l.amountLine,
    taxes: l.amountLine.taxes.filter((t) => !dropped.has(t.id)),
    printed: printedOf(l.state.index),
  }))
  const calculatedAll = calculateAmounts({ lines: amountLines(new Set()), documentTaxes: onDocument, printedTotal: null })

  const specs: TaxSpec[] = [...known.values()]
    .sort((a, b) => a.sequence - b.sequence || Number(a.rate) - Number(b.rate))
    .map((tax) => {
      const base = calculatedAll.taxes.find((t) => t.taxId === tax.id)?.base
      return {
        key: `tax:${tax.id}`, tax, label: taxName(tax),
        printed: printedTaxes.find((p) => p.tax.id === tax.id)?.printed ?? null,
        detail: tax.method === "percent" && base ? `sur ${money(base)}` : "",
      }
    })
  specs.push(...plan.unknown.map((u) => ({ key: u.key, tax: null, printed: u.printed, label: u.label, detail: u.detail })))

  const taxRows: AmountRow[] = specs.map((spec) => {
    const saved = state.taxes.find((t) => t.key === spec.key)
    const calculated = !spec.tax || (plan.onlyPrinted && plan.onDocument.has(spec.tax.id)) ? null
      : calculatedAll.taxes.find((t) => t.taxId === spec.tax!.id)?.amount ?? 0
    const keep = !!spec.tax && (saved?.keep ?? true)
    const amount: Choice = calculated === null ? "printed" : spec.printed === null ? "calculated" : saved?.amount ?? "calculated"
    return {
      key: spec.key, label: spec.label, detail: spec.detail, keep, amount, printed: spec.printed, calculated,
      kept: !keep ? 0 : amount === "printed" ? spec.printed ?? 0 : calculated ?? 0,
      differs: !!spec.tax && spec.printed !== null && calculated !== null && Math.abs(spec.printed - calculated) > 0.0005,
    }
  })

  const dropped = new Set(specs.flatMap((s, i) => (s.tax && !taxRows[i].keep ? [s.tax.id] : [])))
  const documentTaxes: AmountTax[] = specs.flatMap((s, i) => {
    const row = taxRows[i]
    if (!s.tax || !row.keep) return []
    if (row.amount === "printed" && row.printed !== null && (row.differs || row.calculated === null)) {
      return [{ tax: s.tax, method: "printed" as const, value: row.printed }]
    }
    return calculatedOnDocument(s.tax, plan) ?? []
  })

  // ---- total
  const finalLines = amountLines(dropped)
  const before = calculateAmounts({ lines: finalLines, documentTaxes, printedTotal: null })
  const printedTotal = read.total
  const totalAmount: Choice = printedTotal === null ? "calculated" : state.total
  const total = {
    key: "total", label: "Total TTC", detail: "",
    amount: totalAmount,
    printed: printedTotal,
    calculated: before.total,
    kept: totalAmount === "printed" ? printedTotal! : before.total,
    differs: printedTotal !== null && Math.abs(printedTotal - before.total) > 0.0005,
  }
  const takenTotal = total.differs && totalAmount === "printed" ? printedTotal : null
  const amounts = calculateAmounts({ lines: finalLines, documentTaxes, printedTotal: takenTotal })

  return {
    read, docType, date, plan, lines, lineRows, taxRows, total, amounts, documentTaxes, dropped, printedOf,
    takenTotal, remembered,
  }
}

export function reviewAmounts(result: ReadingResult, type: ReadableType, state: ReviewState, ctx: ReviewContext): ReviewAmounts {
  const m = model(result, type, state, ctx)
  return { lines: m.lineRows, taxes: m.taxRows, total: m.total, amounts: m.amounts }
}

// ---- the review ---------------------------------------------------------------

// The one record of a list with this tax id, else with this name.
function sameParty(issuer: ReadDocument["issuer"], parties: ReviewParty[]): string | null {
  const byTaxId = single(parties.filter((p) => sameTaxId(p.tax_id, issuer.tax_id)).map((p) => p.id))
  if (byTaxId) return byTaxId
  const name = normalizeLabel(issuer.name)
  if (!name) return null
  return single(parties
    .filter((p) => normalizeLabel(p.legal_name) === name || normalizeLabel(p.display_name) === name)
    .map((p) => p.id))
}

// A printed reference that reads as a delivery note number.
const DELIVERY_REFERENCE = /^\s*(b\.?\s?l\b|bl[\s\-/.]?\d|bon de livraison)/i

export function startReview(result: ReadingResult, type: ReadableType, ctx: ReviewContext): ReviewState {
  const read = documentOf(result, type)
  const docType = DOC_TYPES[type]
  const date = read.date ?? today()
  const plan = planTaxes(read, docType, date, ctx)

  const lines: ReviewLine[] = read.lines.map((l, index) => {
    const decision = result.lines[index]
    const label = normalizeLabel(l.label)
    const sameName = label
      ? single(ctx.articles.filter((a) => normalizeLabel(a.name) === label && isStockedOk(docType, a.id!, ctx)).map((a) => a.id!))
      : null
    const article = ctx.articles.find((a) => a.id === pickedId(decision?.article))
      ?? ctx.articles.find((a) => a.id === sameName) ?? null
    const nature = decision?.nature?.value
    const notGoods = nature === "service" || nature === "expense"
    // a receipt only holds goods kept in stock
    const keep = docType.kind !== "stock" || (article ? ctx.stockedIds.has(article.id!) : !notGoods)
    const packaging = article
      ? ctx.packagings.find((p) => p.id === pickedId(decision?.packaging) && p.article_id === article.id) ?? null
      : null
    const planned = plan.lineVat(l)
    const tax = planned === "default" ? defaultTaxes(article?.id ?? null, docType, date, ctx).find((t) => t.kind === "vat") : planned
    const price = unitPriceExclTax({ ...l, quantity: l.quantity ?? 1 }, read.prices_include_vat === true, l.vat_rate ?? plan.documentRate ?? Number(tax?.rate ?? 0))
    const quantity = l.quantity !== null && round3(l.quantity) > 0 ? round3(l.quantity) : 1
    return {
      index, keep, articleId: article?.id ?? null,
      asText: !article && notGoods && docType.kind !== "stock",
      confirmed: false, packagingId: packaging?.id ?? null,
      quantity: text(quantity), unitPrice: price === null ? "" : text(price), amount: "calculated",
    }
  })

  const namesReceipt = read.references.some((r) => DELIVERY_REFERENCE.test(r))
  const delivered = read.delivery.date
  const state: ReviewState = {
    step: 5,
    documentConfirmed: false,
    contactId: pickedId(result.contact) ?? sameParty(read.issuer, ctx.parties),
    contactConfirmed: false,
    number: printedText(read.number) ?? "",
    date,
    lines,
    taxes: [],
    total: "calculated",
    amountsConfirmed: false,
    remember: false,
    sourceId: null,
    received: type === "purchase_invoice" && !namesReceipt ? deliverySign(read).suggest : null,
    receiptId: null,
    receiptDate: delivered && delivered <= today() ? delivered : null,
  }

  // where the paper and the calculation differ: lines first, then the taxes on them, then the total
  const supplierPaper = docType.flow === "purchase"
  const starting = (m: ReturnType<typeof model>, row: AmountRow | ReviewAmounts["total"], group: "lines" | "taxes" | "total"): Choice => {
    if (row.calculated === null) return "printed"
    if (!row.differs || row.printed === null) return "calculated"
    return m.remembered(row, group) ?? (supplierPaper && small(row.printed, row.calculated) ? "printed" : "calculated")
  }
  let m = model(result, type, state, ctx)
  state.lines = state.lines.map((l, i) => ({ ...l, amount: starting(m, m.lineRows[i], "lines") }))
  m = model(result, type, state, ctx)
  state.taxes = m.taxRows.map((r) => ({ key: r.key, keep: r.keep, amount: starting(m, r, "taxes") }))
  m = model(result, type, state, ctx)
  state.total = starting(m, m.total, "total")
  state.step = decisionsOf(result, type, state, ctx)[0]?.step ?? 5
  return state
}

export function decisionsOf(result: ReadingResult, type: ReadableType, state: ReviewState, ctx: ReviewContext): Decision[] {
  const out: Decision[] = []
  const add = (step: Decision["step"], code: string, line?: number) =>
    out.push(line === undefined ? { step, code } : { step, code, line })
  const docType = DOC_TYPES[type]

  if (!state.documentConfirmed) {
    if (result.type?.by === "opened_from") add(1, "type")
    if (result.company?.by === "selected" || result.company?.by === "decision") add(1, "company")
    if (result.issued_by_us) add(1, "issued_by_us")
    if (result.addressed_to) add(1, "addressed_to")
  }

  if (!state.contactId) add(2, "contact")
  else if (!state.contactConfirmed && state.contactId === result.contact.id && inMediumRange(result.contact.probability)) {
    add(2, "contact_check")
  }

  for (const l of state.lines) {
    if (!l.keep) continue
    const usable = l.articleId !== null && isStockedOk(docType, l.articleId, ctx)
    if (!usable && (!l.asText || docType.kind === "stock")) {
      add(3, "article", l.index)
      continue
    }
    if (l.confirmed) continue
    const decision = result.lines[l.index]
    if (usable && !l.asText && decision && decision.article.id === l.articleId) {
      const { article, packaging } = decision
      if (inMediumRange(article.probability)) add(3, "article_check", l.index)
      if (packaging.by !== "none" && inMediumRange(packaging.probability) && l.packagingId === pickedId(packaging)) {
        add(3, "packaging_check", l.index)
      }
    }
    if (result.checks.some((c) => c.code !== "lines_total" && c.line === l.index)) add(3, "numbers", l.index)
  }

  const m = model(result, type, state, ctx)
  if (!state.amountsConfirmed) {
    const open = (row: { differs: boolean; printed: number | null; calculated: number | null }, group: "lines" | "taxes" | "total") =>
      row.differs && m.remembered(row, group) === null
    if (m.lineRows.some((r) => r.keep && open(r, "lines")) || m.taxRows.some((r) => r.keep && open(r, "taxes"))
        || open(m.total, "total")) add(4, "amounts")
  }

  if (type === "purchase_invoice") {
    const stocked = m.lines.some((l) => l.state.keep && l.article && ctx.stockedIds.has(l.article.id!))
    if (stocked && state.received === null) add(5, "received")
    if (stocked && state.received === "already" && !state.receiptId) add(5, "receipt")
  }
  return out
}

// ---- receiving ----------------------------------------------------------------

export function deliverySign(document: ReadDocument): { suggest: "with_invoice" | null; reason: string | null } {
  const { driver, vehicle, carrier, date, received } = document.delivery
  const transport = [
    { what: "chauffeur", value: driver }, { what: "véhicule", value: vehicle }, { what: "transporteur", value: carrier },
  ].filter((x) => x.value)
  let reason: string | null = null
  if (received) reason = "Signature ou cachet de réception sur la facture"
  else if (transport.length > 0) {
    const names = transport.map((x) => x.what)
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} et ${names.at(-1)}`
    reason = `${list[0].toUpperCase()}${list.slice(1)} indiqué${names.length > 1 ? "s" : ""} sur la facture : `
      + transport.map((x) => x.value).join(", ")
  } else if (date) reason = `Livré le ${date.split("-").reverse().join("/")} selon la facture`
  else if (isInvoiceAndDelivery(document.title)) reason = "Le document est à la fois facture et bon de livraison"
  return { suggest: reason ? "with_invoice" : null, reason }
}

// ---- the draft ----------------------------------------------------------------

export function draftFromReview(result: ReadingResult, type: ReadableType, state: ReviewState, ctx: ReviewContext): DraftInput {
  const m = model(result, type, state, ctx)
  const { read, docType, dropped, plan } = m
  const purchase = docType.flow === "purchase"

  const lines: DraftLineInput[] = m.lines.filter((l) => l.state.keep).map((l) => {
    const effective = l.plannedVat === "default" ? l.defaultVat : l.plannedVat
    let vat: DraftVat | null = null
    if (effective && dropped.has(effective.id)) vat = { tax: null, fallback: effective, deductible: true }
    else if (purchase && l.plannedVat !== "default") vat = { tax: l.plannedVat, fallback: l.defaultVat, deductible: true }

    // FODEC and consumption duty: the paper's when it prints them, else the article's
    const replaces = (purchase && plan.others.length > 0)
      || l.amountLine.taxes.some((t) => t.kind !== "vat" && dropped.has(t.id))
    const otherTaxes = replaces ? l.amountLine.taxes.filter((t) => t.kind !== "vat" && !dropped.has(t.id)) : undefined
    const printedAmount = m.printedOf(l.state.index)

    return {
      id: null, priceId: null, origArticleId: null, changed: true, priceChanged: true,
      articleId: l.article?.id ?? null,
      description: l.article?.name ?? l.read.label.trim(),
      packagingId: l.packaging?.id ?? null,
      unitId: l.article?.base_unit_id ?? null,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      priceBaseQuantity: l.units === 1 ? null : l.units,
      printedCode: printedText(l.read.code),
      printedLabel: printedText(l.read.label),
      vat,
      ...(otherTaxes ? { otherTaxes } : {}),
      ...(printedAmount === null ? {} : { printedAmount }),
      components: l.discount === null ? []
        : [{ id: null, type: "discount", code: "REMISE", method: "percent", value: l.discount, state: "applied", changed: false }],
    }
  })

  const supplierPaper = purchase && docType.kind === "invoice"
  const total = supplierPaper && read.total !== null && read.total >= 0 ? round3(read.total) : null
  const dueDate = type === "purchase_invoice" ? read.due_date : null

  return {
    ...emptyDraft(docType, ctx.organization, ctx.taxes),
    origin: "ai",
    date: m.date,
    contactId: state.contactId,
    externalNumber: printedText(state.number),
    printedTotal: total,
    printedTotalChanged: total !== null,
    dueDate,
    dueDateChanged: dueDate !== null,
    lines,
    documentAmounts: { taxes: m.documentTaxes, printedTotal: m.takenTotal },
  }
}
