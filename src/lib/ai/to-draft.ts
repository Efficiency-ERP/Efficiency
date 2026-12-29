// From what was read on a paper to a draft document. The database calculates the
// totals; a reading only ever makes a draft.
import type { ReadableType, ReadDocument, ReadingResult, ReadLine } from "@/lib/ai/reading"
import { needsMatch } from "@/lib/ai/reading-choice"
import { pickedId, printedText } from "@/lib/ai/reading-lines"
import { DOC_TYPES, type DocType } from "@/lib/documents/kinds"
import { purchaseVatTaxes, stampDutyTax } from "@/lib/documents/purchase-checks"
import { getArticles, getTaxes, type ArticleWithTaxes } from "@/lib/supabase/articles"
import { attachToDocument } from "@/lib/supabase/attachments"
import { getContactTerms } from "@/lib/supabase/contacts"
import { getLatestReading, getReading, matchAttachment, resultOf } from "@/lib/supabase/readings"
import {
  deleteDraft, getAllPackagings, getCatalogue, getStockedArticleIds, saveDraft,
  type DraftInput, type DraftLineInput, type DraftVat,
} from "@/lib/supabase/documents"
import type { ArticlePackaging, OrganizationArticle, Tax } from "@/types/database"

type Company = { id: string; base_currency: string }

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000

const today = () => new Date().toISOString().slice(0, 10)

export function emptyDraft(type: DocType, organization: Company, taxes: Tax[] = []): DraftInput {
  return {
    id: null, type, organizationId: organization.id, currency: organization.base_currency, contactId: null, date: today(),
    paymentTerms: null, paymentTermsChanged: false, dueDate: null, dueDateChanged: false, externalNumber: null,
    servicePeriodStart: null, servicePeriodEnd: null, printedTotal: null, printedTotalChanged: false, stampDuty: null,
    vatTaxIds: taxes.filter((t) => t.kind === "vat").map((t) => t.id), lines: [], originalLineIds: [], delivery: null,
  }
}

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

// The single VAT rate the totals show, for a paper that prints no rate on its lines; null when
// the totals do not fit one of our rates (several rates, or another tax inside).
export function rateFromTotals(read: ReadDocument, rates: number[]): number | null {
  if (read.lines.some((l) => l.vat_rate !== null) || !read.total_net || read.total_net <= 0) return null
  const net = read.total_net
  const vat = read.total_vat ?? (read.total === null ? null : read.total - net - (read.stamp_duty ?? 0))
  if (vat === null) return null
  // the VAT is rounded, on each line at worst
  const tolerance = 0.005 + 0.001 * read.lines.length
  return rates.find((rate) => Math.abs(net * rate / 100 - vat) <= tolerance) ?? null
}

type Args = {
  reading: ReadingResult | null
  type: DocType
  organization: Company
  articles: OrganizationArticle[]          // the company's catalogue
  packagings: ArticlePackaging[]
  taxes: Tax[]
  articleDefaults: ArticleWithTaxes[]      // for each article's default taxes
  stockedIds: Set<string>
  customerDiscount?: boolean               // the customer has its own discount: the database adds it to every line
}

export function draftFromReading(args: Args): DraftInput {
  const { reading, type, organization, articles, packagings, taxes, articleDefaults, stockedIds, customerDiscount } = args
  const read = reading?.document
  if (!reading || !read) return emptyDraft(type, organization, taxes)

  const date = read.date ?? today()
  const purchase = type.flow === "purchase"
  const invoice = type.kind === "invoice"
  const vatOptions = purchaseVatTaxes(taxes, date)
  const flow = purchase ? "purchases" : "sales"
  const commonRate = rateFromTotals(read, vatOptions.filter((t) => t.method === "percent").map((t) => Number(t.rate)))

  const lines: DraftLineInput[] = []
  read.lines.forEach((l, index) => {
    const decision = reading.lines[index]
    const article = articles.find((a) => a.id === pickedId(decision?.article)) ?? null
    if (type.key === "receipt") {
      // a receipt only holds goods kept in stock
      const nature = decision?.nature?.value
      const wanted = article ? stockedIds.has(article.id!) : !nature || nature === "goods" || nature === "crate"
      if (!wanted) return
    }
    const packaging = article
      ? packagings.find((p) => p.id === pickedId(decision?.packaging) && p.article_id === article.id) ?? null
      : null
    const defaultIds = article
      ? articleDefaults.find((a) => a.id === article.id)?.taxes.filter((t) => t.flow === flow).map((t) => t.tax_id) ?? []
      : []
    const defaultVat = taxes.find((t) => t.kind === "vat" && defaultIds.includes(t.id)
      && t.valid_from <= date && (t.valid_to === null || t.valid_to > date)) ?? null

    let vat: DraftVat | null = null
    const rate = l.vat_rate ?? commonRate
    if (purchase && type.calculated && rate !== null) {
      const printed = vatOptions.find((t) => t.method === "percent" && Number(t.rate) === rate) ?? null
      // a rate we do not know keeps the article's default; 0 without a 0 % tax means no VAT
      if (printed || rate === 0) vat = { tax: printed, fallback: defaultVat, deductible: true }
    }

    const discount = l.discount_percent
    const price = unitPriceExclTax(l, read.prices_include_vat === true, rate ?? Number(defaultVat?.rate ?? 0))
    const quantity = l.quantity !== null && round3(l.quantity) > 0 ? round3(l.quantity) : 1
    const units = packaging ? Number(packaging.units_per_package) : 1
    lines.push({
      id: null, priceId: null, origArticleId: null, changed: true, priceChanged: true,
      articleId: article?.id ?? null,
      description: article?.name ?? l.label.trim(),
      packagingId: packaging?.id ?? null,
      unitId: article?.base_unit_id ?? null,
      quantity,
      // sales documents always hold a price: a missing one is 0 and shows as missing
      unitPrice: price ?? (purchase ? null : 0),
      priceBaseQuantity: units === 1 ? null : units,
      printedCode: printedText(l.code),
      printedLabel: printedText(l.label),
      vat,
      components: discount !== null && discount > 0 && discount <= 100 && !(customerDiscount && !purchase)
        ? [{ id: null, type: "discount", code: "REMISE", method: "percent", value: round3(discount), state: "applied", changed: false }]
        : [],
    })
  })

  const supplierPaper = purchase && invoice
  const stamp = type.key === "purchase_invoice" && (read.stamp_duty ?? 0) > 0 ? stampDutyTax(taxes, date) : null
  const total = invoice && read.total !== null && read.total >= 0 ? round3(read.total) : null
  const dueDate = type.key === "purchase_invoice" ? read.due_date : null

  return {
    ...emptyDraft(type, organization, taxes),
    origin: "ai",
    date,
    contactId: pickedId(reading.contact),
    externalNumber: printedText(read.number),
    printedTotal: supplierPaper ? total : null,
    printedTotalChanged: supplierPaper && total !== null,
    dueDate,
    dueDateChanged: dueDate !== null,
    stampDuty: stamp ? { add: stamp } : null,
    lines,
  }
}

// Writes the draft and ties the file to it, in that company. reading null = an empty draft.
export async function createDraftFromFile({ attachmentId, organization, type, reading }: {
  attachmentId: string
  organization: Company
  type: ReadableType
  reading: ReadingResult | null
}): Promise<string> {
  const [articles, packagings, taxes, articleDefaults, stockedIds] = await Promise.all([
    getCatalogue(organization.id), getAllPackagings(), getTaxes(), getArticles(), getStockedArticleIds(),
  ])
  const contactId = pickedId(reading?.contact)
  const terms = type === "order" && contactId ? await getContactTerms(contactId) : []
  const customerDiscount = terms.some((t) => t.organization_id === organization.id && Number(t.discount_percent ?? 0) > 0)
  const id = await saveDraft(draftFromReading({
    reading, type: DOC_TYPES[type], organization, articles, packagings, taxes, articleDefaults, stockedIds, customerDiscount,
  }))
  try {
    await attachToDocument(attachmentId, id, organization.id)
  } catch (err) {
    await deleteDraft(id)
    throw err
  }
  return id
}

// The draft of a file, with the company and type the user chose: matched again first
// when its reading was made for others.
export async function draftForChoice({ attachmentId, organization, type }: {
  attachmentId: string
  organization: Company
  type: ReadableType
}): Promise<string> {
  let reading = resultOf(await getLatestReading(attachmentId))
  if (needsMatch(reading, organization.id, type)) {
    const matched = await matchAttachment({ attachment_id: attachmentId, organization_id: organization.id, type })
    reading = resultOf(await getReading(matched.reading_id))
  }
  return createDraftFromFile({ attachmentId, organization, type, reading })
}
