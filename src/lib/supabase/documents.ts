import { createClient } from "@/lib/supabase/client"
import type {
  ArticlePackaging, Document, DocumentDelivery, Insert, DocumentFinancials, DocumentLine, DocumentLinePrice,
  OrganizationArticle, PriceComponent, ReturnableBalance, StockBalance, Tax,
} from "@/types/database"
import type { DocType } from "@/lib/documents/kinds"
import type { BillingState } from "@/lib/documents/invoicing"
import type { AmountTax } from "@/lib/documents/amounts"
import { overInvoicedInvoice, type GoodsLine } from "@/lib/documents/over-invoicing"
import type { ProcessDocument, ProcessInput } from "@/lib/documents/process"

// Sales and purchase documents. The database
// calculates, numbers and moves stock; these functions only read, write drafts
// and call its actions.

export type ListedDocument = Document & {
  contact: { display_name: string; legal_name: string } | null
  financials: { total: number | null; due_date: string | null } | null
}

export type FullLine = DocumentLine & { price: DocumentLinePrice | null }

export type FullDocument = {
  doc: Document
  lines: FullLine[]
  components: PriceComponent[]
  financials: DocumentFinancials | null
  delivery: (DocumentDelivery & { driver: { display_name: string; phone: string | null } | null }) | null
}

export type LinkedDocument = {
  id: string
  kind: string
  subtype: string | null
  flow: string
  number: string | null
  status: string
  relation: "source" | "next"       // the document comes from this one / was made from this one
  type: string
  external_number: string | null
}

export async function listDocuments(types: DocType[]): Promise<ListedDocument[]> {
  const supabase = createClient()
  const first = types[0]
  let query = supabase
    .from("documents")
    .select("*, contact:contacts(display_name, legal_name), financials:document_financials(total, due_date)")
    .eq("kind", first.kind)
    .eq("flow", first.flow)
  if (first.subtype) {
    query = query.in("subtype", types.map((t) => t.subtype).filter((s): s is NonNullable<typeof s> => s !== null))
  }
  const { data, error } = await query
    .order("date", { ascending: false })
    .order("created_at", { ascending: false })
  if (error) throw error
  return (data || []) as unknown as ListedDocument[]
}

export async function getDocument(id: string): Promise<FullDocument | null> {
  const supabase = createClient()
  const { data: doc, error } = await supabase.from("documents").select("*").eq("id", id).maybeSingle()
  if (error) throw error
  if (!doc) return null
  const [lines, components, financials, delivery] = await Promise.all([
    supabase.from("document_lines").select("*, price:document_line_prices(*)")
      .eq("document_id", id).order("position").order("created_at"),
    supabase.from("price_components").select("*").eq("document_id", id).order("sequence").order("created_at"),
    supabase.from("document_financials").select("*").eq("document_id", id).maybeSingle(),
    supabase.from("document_deliveries")
      .select("*, driver:contacts!document_deliveries_driver_contact_id_fkey(display_name, phone)")
      .eq("document_id", id).maybeSingle(),
  ])
  if (lines.error) throw lines.error
  if (components.error) throw components.error
  if (financials.error) throw financials.error
  if (delivery.error) throw delivery.error
  return {
    doc,
    lines: (lines.data || []) as unknown as FullLine[],
    components: components.data || [],
    financials: financials.data,
    delivery: delivery.data as unknown as FullDocument["delivery"],
  }
}

type LinkRow = { type: string; other: Pick<Document, "id" | "kind" | "subtype" | "flow" | "number" | "status" | "external_number"> | null }

export async function getLinkedDocuments(id: string): Promise<LinkedDocument[]> {
  const supabase = createClient()
  const cols = "id, kind, subtype, flow, number, status, external_number"
  const [from, to] = await Promise.all([
    supabase.from("document_links")
      .select(`type, other:documents!document_links_to_document_id_fkey(${cols})`)
      .eq("from_document_id", id),
    supabase.from("document_links")
      .select(`type, other:documents!document_links_from_document_id_fkey(${cols})`)
      .eq("to_document_id", id),
  ])
  if (from.error) throw from.error
  if (to.error) throw to.error
  const rows = (list: unknown, relation: LinkedDocument["relation"]) =>
    ((list || []) as LinkRow[]).flatMap((r) => (r.other ? [{ ...r.other, relation, type: r.type }] : []))
  return [...rows(from.data, "source"), ...rows(to.data, "next")]
}

// Everything an overview needs, in three queries: the documents of one flow (with
// contact, total and lines), the links between documents, the returnable articles.
export const loadSalesProcess = () => loadProcess("sale")
export const loadPurchaseProcess = () => loadProcess("purchase")

async function loadProcess(flow: "sale" | "purchase"): Promise<ProcessInput> {
  const supabase = createClient()
  const [docs, links, articles] = await Promise.all([
    supabase.from("documents")
      .select(`id, kind, subtype, flow, status, number, external_number, date, created_at, closed_at, organization_id, contact_id,
        contact:contacts(display_name, legal_name), financials:document_financials(total, due_date),
        delivery:document_deliveries(delivered_at),
        lines:document_lines(article_id, packaging_id, quantity, base_quantity)`)
      .eq("flow", flow)
      .in("kind", ["quote", "order", "stock", "invoice"]),
    supabase.from("document_links").select("from_document_id, to_document_id, type"),
    supabase.from("articles").select("id, returnable, stock_account_number, category:article_categories(stock_account_number)"),
  ])
  if (docs.error) throw docs.error
  if (links.error) throw links.error
  if (articles.error) throw articles.error

  type Fin = { total: number | null; due_date: string | null }
  type Row = {
    id: string; kind: string; subtype: string | null; flow: string; status: string; number: string | null; external_number: string | null
    date: string; created_at: string; closed_at: string | null; organization_id: string; contact_id: string | null
    contact: { display_name: string; legal_name: string } | null
    financials: Fin | Fin[] | null
    delivery: { delivered_at: string | null } | { delivered_at: string | null }[] | null
    lines: { article_id: string | null; packaging_id: string | null; quantity: number; base_quantity: number }[]
  }
  const stockSubtypes = flow === "sale"
    ? ["delivery", "client_return", "returnable_back"]
    : ["receipt", "supplier_return", "returnable_back"]
  const documents: ProcessDocument[] = ((docs.data || []) as unknown as Row[])
    .filter((d) => d.kind !== "stock" || (d.subtype !== null && stockSubtypes.includes(d.subtype)))
    .map((d) => {
      const fin = Array.isArray(d.financials) ? d.financials[0] : d.financials
      const delivery = Array.isArray(d.delivery) ? d.delivery[0] : d.delivery
      return {
        id: d.id, kind: d.kind, subtype: d.subtype, flow: d.flow, status: d.status, number: d.number,
        date: d.date, createdAt: d.created_at, organizationId: d.organization_id, contactId: d.contact_id,
        contactName: d.contact?.display_name || d.contact?.legal_name || "",
        total: fin?.total === null || fin?.total === undefined ? null : Number(fin.total),
        deliveredAt: delivery?.delivered_at ?? null,
        dueDate: fin?.due_date ?? null,
        externalNumber: d.external_number,
        closed: d.status === "issued" && d.closed_at !== null,
        lines: (d.lines || []).map((l) => ({
          articleId: l.article_id, packagingId: l.packaging_id, quantity: Number(l.quantity), baseQuantity: Number(l.base_quantity),
        })),
      }
    })
  return {
    documents,
    links: (links.data || []).map((l) => ({ fromId: l.from_document_id, toId: l.to_document_id, type: l.type })),
    returnableArticleIds: new Set((articles.data || []).filter((a) => a.returnable).map((a) => a.id)),
    stockedArticleIds: stockedIds((articles.data || []) as unknown as StockRow[]),
  }
}

// An article is stocked when its own stock account, or else its category's, is set.
type StockRow = { id: string; stock_account_number: string | null; category: { stock_account_number: string | null } | null }

const stockedIds = (rows: StockRow[]) =>
  new Set(rows.filter((a) => (a.stock_account_number ?? a.category?.stock_account_number ?? null) !== null).map((a) => a.id))

// Ids of the stocked articles (the organization_articles view does not expose the category's stock account).
export async function getStockedArticleIds(): Promise<Set<string>> {
  const { data, error } = await createClient()
    .from("articles").select("id, stock_account_number, category:article_categories(stock_account_number)")
  if (error) throw error
  return stockedIds((data || []) as unknown as StockRow[])
}

// What issued delivery notes already took from an order, per article and packaging.
export const deliveredKey = (articleId: string, packagingId: string | null) => `${articleId}|${packagingId ?? ""}`

export async function getDeliveredQuantities(orderId: string): Promise<Map<string, number>> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("document_links")
    .select("delivery:documents!document_links_from_document_id_fkey(status, lines:document_lines(article_id, packaging_id, quantity))")
    .eq("to_document_id", orderId)
    .eq("type", "fulfils")
  if (error) throw error
  const delivered = new Map<string, number>()
  type Row = { delivery: { status: string; lines: { article_id: string | null; packaging_id: string | null; quantity: number }[] } | null }
  for (const r of (data || []) as unknown as Row[]) {
    if (!r.delivery || r.delivery.status !== "issued") continue
    for (const l of r.delivery.lines) {
      if (!l.article_id) continue
      const k = deliveredKey(l.article_id, l.packaging_id)
      delivered.set(k, (delivered.get(k) ?? 0) + Number(l.quantity))
    }
  }
  return delivered
}

// For a closed order: the invoice that charges more goods than were delivered or
// received, or null. See lib/documents/over-invoicing.
export async function getOverInvoicedInvoice(orderId: string): Promise<string | null> {
  const supabase = createClient()
  const doc = "id, kind, subtype, status, lines:document_lines(article_id, base_quantity)"
  type Doc = {
    id: string; kind: string; subtype: string | null; status: string
    lines: { article_id: string | null; base_quantity: number }[]
  }
  const goods = (d: Doc): GoodsLine[] =>
    d.lines.map((l) => ({ articleId: l.article_id, baseQuantity: Number(l.base_quantity) }))
  // The issued documents linked to these ones by this type, each once.
  const linkedTo = async (ids: string[], type: string) => {
    const { data, error } = await supabase.from("document_links")
      .select(`other:documents!document_links_from_document_id_fkey(${doc})`)
      .in("to_document_id", ids).eq("type", type)
    if (error) throw error
    const docs = ((data || []) as unknown as { other: Doc | null }[])
      .flatMap((r) => (r.other && r.other.status === "issued" ? [r.other] : []))
    return [...new Map(docs.map((d) => [d.id, d])).values()]
  }

  const moves = await linkedTo([orderId], "fulfils")
  const invoices = (await linkedTo([orderId, ...moves.map((m) => m.id)], "bills"))
    .filter((d) => d.kind === "invoice" && d.subtype === null)
  if (invoices.length === 0) return null
  const ids = invoices.map((i) => i.id)
  const [sources, notes, stocked] = await Promise.all([
    supabase.from("document_links").select("from_document_id, to_document_id")
      .in("from_document_id", ids).in("type", ["bills", "derived_from"]),
    linkedTo(ids, "corrects"),
    getStockedArticleIds(),
  ])
  if (sources.error) throw sources.error
  return overInvoicedInvoice({
    orderId,
    moves: moves.map((m) => ({ id: m.id, lines: goods(m) })),
    invoices: invoices.map((i) => ({
      id: i.id,
      sources: (sources.data || []).filter((l) => l.from_document_id === i.id).map((l) => l.to_document_id),
      lines: goods(i),
    })),
    credits: notes.filter((n) => n.subtype === "credit_note").map((n) => ({ lines: goods(n) })),
    stocked,
  })
}

// ---- Invoicing ---------------------------------------------------------------

// What decides whether a delivery note or an order is already invoiced: the links of
// the invoicing types and the live (not cancelled) invoices. See lib/documents/invoicing.
export async function getBillingState(): Promise<BillingState> {
  const supabase = createClient()
  const [links, invoices] = await Promise.all([
    supabase.from("document_links").select("from_document_id, to_document_id, type")
      .in("type", ["bills", "moves_stock_for", "fulfils"]),
    supabase.from("documents").select("id").eq("kind", "invoice").is("subtype", null).neq("status", "cancelled"),
  ])
  if (links.error) throw links.error
  if (invoices.error) throw invoices.error
  return {
    links: (links.data || []).map((l) => ({ fromId: l.from_document_id, toId: l.to_document_id, type: l.type })),
    liveInvoices: new Set((invoices.data || []).map((i) => i.id)),
  }
}

export type InvoiceSource = {
  id: string
  kind: string
  subtype: string | null
  number: string | null
  date: string
  total: number | null
}

// What one company can invoice with one contact: the issued quotes, orders and delivery
// notes of a customer, or the issued quotes, orders and receipts of a supplier.
export async function listInvoiceSources(organizationId: string, contactId: string, flow: "sale" | "purchase"): Promise<InvoiceSource[]> {
  const { data, error } = await createClient()
    .from("documents")
    .select("id, kind, subtype, number, date, financials:document_financials(total)")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .eq("status", "issued")
    .eq("flow", flow)
    .or(flow === "sale"
      ? "kind.in.(quote,order),and(kind.eq.stock,subtype.eq.delivery)"
      : "kind.in.(quote,order),and(kind.eq.stock,subtype.eq.receipt)")
    .order("date", { ascending: false })
    .order("created_at", { ascending: false })
  if (error) throw error
  type Row = Omit<InvoiceSource, "total"> & { financials: { total: number | null } | { total: number | null }[] | null }
  return ((data || []) as unknown as Row[]).map((d) => {
    const fin = Array.isArray(d.financials) ? d.financials[0] : d.financials
    return { id: d.id, kind: d.kind, subtype: d.subtype, number: d.number, date: d.date, total: fin?.total == null ? null : Number(fin.total) }
  })
}

export type InvoiceBalance = {
  invoiceTotal: number
  debits: number                   // issued debit notes
  credits: number                  // issued credit notes
}

// The totals of an invoice and of its issued notes (linked by "corrects").
export async function getInvoiceBalance(invoiceId: string): Promise<InvoiceBalance> {
  const supabase = createClient()
  const [fin, notes] = await Promise.all([
    supabase.from("document_financials").select("total").eq("document_id", invoiceId).maybeSingle(),
    supabase.from("document_links")
      .select("note:documents!document_links_from_document_id_fkey(subtype, status, financials:document_financials(total))")
      .eq("to_document_id", invoiceId).eq("type", "corrects"),
  ])
  if (fin.error) throw fin.error
  if (notes.error) throw notes.error
  type Row = { note: { subtype: string | null; status: string; financials: { total: number | null } | { total: number | null }[] | null } | null }
  const balance: InvoiceBalance = { invoiceTotal: Number(fin.data?.total ?? 0), debits: 0, credits: 0 }
  for (const r of (notes.data || []) as unknown as Row[]) {
    if (!r.note || r.note.status !== "issued") continue
    const f = Array.isArray(r.note.financials) ? r.note.financials[0] : r.note.financials
    const total = Number(f?.total ?? 0)
    if (r.note.subtype === "credit_note") balance.credits += total
    else if (r.note.subtype === "debit_note") balance.debits += total
  }
  return balance
}

export async function createInvoice(sourceIds: string[]): Promise<string> {
  const { data, error } = await createClient().rpc("create_invoice", { p_sources: sourceIds })
  if (error) throw error
  return data
}

export async function issueInvoice(id: string, deliver: boolean): Promise<string> {
  const { data, error } = await createClient().rpc("issue_invoice", { p_document: id, p_deliver: deliver })
  if (error) throw error
  return data
}

export async function issueCreditNote(id: string, restock: boolean): Promise<string> {
  const { data, error } = await createClient().rpc("issue_credit_note", { p_document: id, p_restock: restock })
  if (error) throw error
  return data
}

export async function createCreditNote(invoiceId: string): Promise<string> {
  const { data, error } = await createClient().rpc("create_credit_note", { p_invoice: invoiceId })
  if (error) throw error
  return data
}

export async function createDebitNote(invoiceId: string): Promise<string> {
  const { data, error } = await createClient().rpc("create_debit_note", { p_invoice: invoiceId })
  if (error) throw error
  return data
}

// ---- Reference data of the editor ---------------------------------------

export async function getCatalogue(organizationId: string): Promise<OrganizationArticle[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("organization_articles")
    .select("*")
    .eq("viewing_organization_id", organizationId)
    .eq("active", true)
    .order("code")
  if (error) throw error
  return data || []
}

export async function getStockBalances(organizationId: string): Promise<StockBalance[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("stock_balances").select("*").eq("organization_id", organizationId)
  if (error) throw error
  return data || []
}

export async function getAllPackagings(): Promise<ArticlePackaging[]> {
  const { data, error } = await createClient().from("article_packagings").select("*").order("units_per_package")
  if (error) throw error
  return data || []
}

export async function getArticleStock(articleId: string): Promise<StockBalance[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("stock_balances").select("*").eq("article_id", articleId)
  if (error) throw error
  return data || []
}

export async function getReturnableBalances(contactId?: string): Promise<ReturnableBalance[]> {
  const supabase = createClient()
  let query = supabase.from("returnable_balances").select("*")
  if (contactId) query = query.eq("contact_id", contactId)
  const { data, error } = await query
  if (error) throw error
  return data || []
}

// The price a customer would get for this article, per base unit.
export async function getDefaultUnitPrice(args: {
  organizationId: string
  contactId: string | null
  articleId: string
  baseQuantity: number
  date: string
}): Promise<number | null> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc("default_unit_price", {
    p_organization: args.organizationId,
    p_contact: args.contactId as string,           // an empty customer falls back to the default list
    p_article: args.articleId,
    p_quantity: args.baseQuantity,
    p_date: args.date,
  })
  if (error) throw error
  return data === null || data === undefined ? null : Number(data)
}

// ---- Actions of the database -------------------------------------------

export async function issueDocument(id: string): Promise<string> {
  const { data, error } = await createClient().rpc("issue_document", { p_document: id })
  if (error) throw error
  return data
}

export async function cancelDocument(id: string): Promise<void> {
  const { error } = await createClient().rpc("cancel_document", { p_document: id })
  if (error) throw error
}

// Stop waiting for the rest of an order, or wait for it again.
export async function closeOrder(id: string, closed: boolean): Promise<void> {
  const { error } = await createClient().rpc("close_order", { p_order: id, p_closed: closed })
  if (error) throw error
}

export async function deriveDocument(from: string, target: DocType): Promise<string> {
  const { data, error } = await createClient().rpc("derive_document", {
    p_from: from, p_kind: target.kind, p_subtype: target.subtype ?? undefined,
  })
  if (error) throw error
  return data
}

export async function deleteDraft(id: string): Promise<void> {
  const { error } = await createClient().from("documents").delete().eq("id", id)
  if (error) throw error
}

// A draft of returned crates (from a customer, or back to a supplier), started from the crates screens.
export async function createReturnableBackDraft(type: DocType, args: {
  organizationId: string
  contactId: string
  articleId: string
  quantity: number
}): Promise<string> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("documents")
    .insert({
      organization_id: args.organizationId,
      kind: type.kind,
      subtype: type.subtype,
      flow: type.flow,
      contact_id: args.contactId,
    })
    .select("id")
    .single()
  if (error) throw error
  const { error: lineError } = await supabase
    .from("document_lines")
    .insert({ document_id: data.id, position: 0, article_id: args.articleId, quantity: args.quantity })
  if (lineError) throw lineError
  return data.id
}

// Only the given columns are written (the upsert leaves the others as they are).
export async function saveDelivery(documentId: string, patch: Partial<{
  driver_contact_id: string | null
  vehicle: string | null
  delivery_address: string | null
  received_by: string | null
  delivered_at: string | null
}>): Promise<void> {
  const { error } = await createClient()
    .from("document_deliveries")
    .upsert({ document_id: documentId, ...patch }, { onConflict: "document_id" })
  if (error) throw error
}

// ---- Saving a draft -------------------------------------------------------

export type DraftComponentInput = {
  id: string | null
  type: "discount" | "charge" | "tax"
  code: string
  method: string
  value: number
  state: string
  changed: boolean
}

export type DraftLineInput = {
  id: string | null
  priceId: string | null
  origArticleId: string | null
  changed: boolean                 // the line itself (article, packaging, quantity, position)
  priceChanged: boolean
  articleId: string | null
  description: string
  packagingId: string | null
  unitId: string | null
  quantity: number
  unitPrice: number | null         // ignored when the document has no price; null = empty (purchases only)
  components: DraftComponentInput[]
  vat: DraftVat | null             // purchases: the VAT to set on this line; null = leave as the database has it
  printedCode?: string | null      // what the other side's paper says
  printedLabel?: string | null
  priceBaseQuantity?: number | null // the price is for this many base units; null = per base unit
  printedAmount?: number | null     // the net amount on paper; undefined = leave as saved, null = calculate
  otherTaxes?: Tax[]                // replaces the line's taxes other than VAT; undefined = leave
}

export type DraftVat = {
  tax: Tax | null                  // null = no VAT
  fallback: Tax | null             // with no VAT: the article's default, recorded as switched off
  deductible: boolean
}

export type DraftInput = {
  id: string | null
  type: DocType
  organizationId: string
  currency: string
  contactId: string | null
  date: string
  paymentTerms: string | null
  paymentTermsChanged: boolean
  dueDate: string | null                 // invoices
  dueDateChanged: boolean
  externalNumber: string | null          // the other side's own number (order, delivery slip, invoice...)
  servicePeriodStart: string | null      // invoices
  servicePeriodEnd: string | null
  printedTotal: number | null            // supplier invoices and notes: the total printed on theirs
  printedTotalChanged: boolean
  stampDuty: { add: Tax } | { remove: string[] } | null   // supplier invoices; null = unchanged
  vatTaxIds: string[]                    // ids of the VAT taxes, to find a line's VAT component
  lines: DraftLineInput[]
  originalLineIds: string[]
  origin?: "ai"                          // set when the document is created, never changed
  // The document's own taxes and the total on paper; replaces them all. undefined = leave.
  documentAmounts?: { taxes: AmountTax[]; printedTotal: number | null }
  delivery: {
    driver_contact_id: string | null
    vehicle: string | null
    delivery_address: string | null
  } | null
}

// Writes the header, the lines, their prices and components, the payment
// terms and the transport details of a draft. The database recalculates the
// totals on each write; the caller re-reads the document afterwards.
export async function saveDraft(input: DraftInput): Promise<string> {
  const supabase = createClient()
  let created: string | null = null
  try {
    return await writeDraft(input, (id) => { created = id })
  } catch (err) {
    // A document that failed on its first save is not left half-written.
    if (created) await supabase.from("documents").delete().eq("id", created)
    throw err
  }
}

async function writeDraft(input: DraftInput, onCreated: (id: string) => void): Promise<string> {
  const supabase = createClient()
  const { type } = input

  // Header fields that only some types have.
  const extra: { external_number?: string | null; service_period_start?: string | null; service_period_end?: string | null } = {}
  if (["order", "purchase_quote", "receipt", "purchase_invoice", "purchase_credit_note", "purchase_debit_note"].includes(type.key)) {
    extra.external_number = input.externalNumber
  }
  if (type.key === "invoice") {
    extra.service_period_start = input.servicePeriodStart
    extra.service_period_end = input.servicePeriodEnd
  }

  let id = input.id
  if (id) {
    const { error } = await supabase.from("documents")
      .update({ date: input.date, contact_id: input.contactId, ...extra }).eq("id", id)
    if (error) throw error
  } else {
    const { data, error } = await supabase.from("documents")
      .insert({
        organization_id: input.organizationId, kind: type.kind, subtype: type.subtype, flow: type.flow,
        date: input.date, contact_id: input.contactId, ...extra,
        ...(input.origin ? { origin: input.origin } : {}),
      })
      .select("id").single()
    if (error) throw error
    id = data.id
    onCreated(id)
  }

  // A line whose article changed is replaced: its default taxes belong to the old article.
  const kept = input.lines.filter((l) => l.id && l.origArticleId === l.articleId)
  const keptIds = new Set(kept.map((l) => l.id))
  const toDelete = input.originalLineIds.filter((x) => !keptIds.has(x))
  if (toDelete.length) {
    const { error } = await supabase.from("document_lines").delete().in("id", toDelete)
    if (error) throw error
  }

  const lineIds = new Map<number, string>()
  const toInsert: Insert<"document_lines">[] = []
  input.lines.forEach((l, index) => {
    const row = {
      document_id: id as string, position: index, article_id: l.articleId, description: l.description,
      unit_id: l.unitId, quantity: l.quantity, packaging_id: l.packagingId,
      printed_code: l.printedCode ?? null, printed_label: l.printedLabel ?? null,
    }
    if (l.id && keptIds.has(l.id)) {
      lineIds.set(index, l.id)
    } else {
      toInsert.push(row)
    }
  })

  for (const [index, lineId] of lineIds) {
    const l = input.lines[index]
    if (!l.changed) continue
    const { error } = await supabase.from("document_lines").update({
      position: index, article_id: l.articleId, description: l.description,
      unit_id: l.unitId, quantity: l.quantity, packaging_id: l.packagingId,
      printed_code: l.printedCode ?? null, printed_label: l.printedLabel ?? null,
    }).eq("id", lineId)
    if (error) throw error
  }

  if (toInsert.length) {
    const { data, error } = await supabase.from("document_lines")
      .insert(toInsert)
      .select("id, position")
    if (error) throw error
    for (const r of data || []) lineIds.set(r.position, r.id)
  }

  if (type.priced) {
    for (const [index, lineId] of lineIds) {
      const l = input.lines[index]
      const isNew = !(l.id && keptIds.has(l.id))
      if (l.unitPrice === null) {
        // An empty purchase price is no price row at all: a stored 0 would bring stock in at zero cost.
        if (!isNew && l.priceId && l.priceChanged) {
          const { error } = await supabase.from("document_line_prices").delete().eq("id", l.priceId)
          if (error) throw error
          // its taxes go with it: the database adds them again when a price comes back
          const taxes = await supabase.from("price_components").delete().eq("line_id", lineId).eq("type", "tax")
          if (taxes.error) throw taxes.error
        }
      } else if (isNew || !l.priceId) {
        const { error } = await supabase.from("document_line_prices")
          .insert({ line_id: lineId, unit_price: l.unitPrice, price_base_quantity: l.priceBaseQuantity ?? null })
        if (error) throw error
      } else if (l.priceChanged) {
        const { error } = await supabase.from("document_line_prices")
          .update({ unit_price: l.unitPrice, price_base_quantity: l.priceBaseQuantity ?? null }).eq("id", l.priceId)
        if (error) throw error
      }
    }
  }

  if (type.calculated) {
    for (const [index, lineId] of lineIds) {
      const l = input.lines[index]
      const kept = !!(l.id && keptIds.has(l.id))
      for (const c of l.components) {
        // a new line only takes the components added on screen: those with an id belong to the line it replaces
        if (!kept && c.id) continue
        if (c.id && c.changed) {
          const { error } = await supabase.from("price_components").update({ value: c.value, state: c.state }).eq("id", c.id)
          if (error) throw error
        } else if (!c.id) {
          const { error } = await supabase.from("price_components").insert({
            document_id: id as string, line_id: lineId, type: c.type, code: c.code, method: c.method,
            value: c.value, state: c.state, origin: "user", sequence: 10,
          })
          if (error) throw error
        }
      }
    }

    // after the prices: the database has just added the default taxes of newly priced lines
    for (const [index, lineId] of lineIds) {
      const vat = input.lines[index].vat
      if (vat) await setLineVat(id as string, lineId, vat, input.vatTaxIds)
    }
    for (const [index, lineId] of lineIds) {
      const { otherTaxes, printedAmount } = input.lines[index]
      if (otherTaxes) await setOtherTaxes(id as string, lineId, otherTaxes, input.vatTaxIds)
      if (printedAmount !== undefined) await setPrintedAmount(id as string, lineId, printedAmount)
    }

    if (input.stampDuty && "add" in input.stampDuty) {
      const { error } = await supabase.from("price_components").insert({ document_id: id as string, line_id: null, ...taxComponent(input.stampDuty.add) })
      if (error) throw error
    } else if (input.stampDuty && input.stampDuty.remove.length) {
      const { error } = await supabase.from("price_components").delete().in("id", input.stampDuty.remove)
      if (error) throw error
    }
    // last: the printed total closes over everything else
    if (input.documentAmounts) await setDocumentAmounts(id as string, input.documentAmounts)

    const financials: { payment_terms?: string | null; due_date?: string | null; printed_total?: number | null } = {}
    if (input.paymentTermsChanged) financials.payment_terms = input.paymentTerms
    if (input.dueDateChanged && (type.key === "invoice" || type.key === "purchase_invoice")) financials.due_date = input.dueDate
    if (input.printedTotalChanged) financials.printed_total = input.printedTotal
    if (Object.keys(financials).length > 0) {
      const { data: existing, error } = await supabase.from("document_financials")
        .select("id").eq("document_id", id).maybeSingle()
      if (error) throw error
      const res = existing
        ? await supabase.from("document_financials").update(financials).eq("id", existing.id)
        : await supabase.from("document_financials").insert({ document_id: id, currency: input.currency, ...financials })
      if (res.error) throw res.error
    }
  }

  if (input.delivery) await saveDelivery(id, input.delivery)
  return id
}

// The columns of a tax component chosen on the screen.
const taxComponent = (tax: Tax) => ({
  type: "tax", tax_id: tax.id, code: tax.code, method: tax.method,
  value: Number(tax.method === "percent" ? tax.rate : tax.fixed_amount), sequence: tax.sequence,
  state: "applied", origin: "user",
})

// Replaces the VAT component of one line. "No VAT" keeps a switched-off component, so
// that the choice is remembered.
async function setLineVat(documentId: string, lineId: string, vat: DraftVat, vatTaxIds: string[]): Promise<void> {
  const supabase = createClient()
  const { data, error } = await supabase.from("price_components").select("id, tax_id").eq("line_id", lineId).eq("type", "tax")
  if (error) throw error
  const [first, ...rest] = (data || []).filter((c) => c.tax_id !== null && vatTaxIds.includes(c.tax_id))
  if (rest.length) {
    const res = await supabase.from("price_components").delete().in("id", rest.map((c) => c.id))
    if (res.error) throw res.error
  }
  const tax = vat.tax ?? vat.fallback
  const row = vat.tax
    ? { ...taxComponent(vat.tax), vat_deductible: vat.deductible }
    : { state: "disabled", vat_deductible: vat.deductible }
  if (first) {
    const res = await supabase.from("price_components").update(row).eq("id", first.id)
    if (res.error) throw res.error
  } else if (tax) {
    const res = await supabase.from("price_components").insert({
      document_id: documentId, line_id: lineId, ...taxComponent(tax),
      state: vat.tax ? "applied" : "disabled", vat_deductible: vat.deductible,
    })
    if (res.error) throw res.error
  }
}

// The taxes of a line other than VAT.
async function setOtherTaxes(documentId: string, lineId: string, taxes: Tax[], vatTaxIds: string[]): Promise<void> {
  const supabase = createClient()
  const { data, error } = await supabase.from("price_components").select("id, tax_id").eq("line_id", lineId).eq("type", "tax")
  if (error) throw error
  const others = (data || []).filter((c) => c.tax_id !== null && !vatTaxIds.includes(c.tax_id))
  if (others.length) {
    const res = await supabase.from("price_components").delete().in("id", others.map((c) => c.id))
    if (res.error) throw res.error
  }
  if (taxes.length) {
    const res = await supabase.from("price_components")
      .insert(taxes.map((t) => ({ document_id: documentId, line_id: lineId, ...taxComponent(t) })))
    if (res.error) throw res.error
  }
}

async function setPrintedAmount(documentId: string, lineId: string, amount: number | null): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.from("price_components").delete()
    .eq("line_id", lineId).eq("type", "charge").eq("method", "printed")
  if (error) throw error
  if (amount === null) return
  const res = await supabase.from("price_components").insert({
    document_id: documentId, line_id: lineId, type: "charge", code: "MONTANT-DOC", method: "printed",
    value: amount, state: "applied", origin: "user", sequence: 100,
  })
  if (res.error) throw res.error
}

async function setDocumentAmounts(documentId: string, amounts: NonNullable<DraftInput["documentAmounts"]>): Promise<void> {
  const supabase = createClient()
  const taxes = await supabase.from("price_components").delete()
    .eq("document_id", documentId).is("line_id", null).eq("type", "tax")
  if (taxes.error) throw taxes.error
  const total = await supabase.from("price_components").delete()
    .eq("document_id", documentId).is("line_id", null).eq("type", "charge").eq("method", "printed")
  if (total.error) throw total.error
  const rows: Insert<"price_components">[] = amounts.taxes.map((a) => ({
    document_id: documentId, line_id: null, ...taxComponent(a.tax), method: a.method, value: a.value,
  }))
  if (amounts.printedTotal !== null) {
    rows.push({
      document_id: documentId, line_id: null, type: "charge", code: "TOTAL-DOC", method: "printed",
      value: amounts.printedTotal, state: "applied", origin: "user", sequence: 200,
    })
  }
  if (rows.length === 0) return
  const { error } = await supabase.from("price_components").insert(rows)
  if (error) throw error
}

// ---- Purchases --------------------------------------------------------------

// Creates the receipt of an issued supplier invoice. `received` gives the quantity per
// invoice line, in the line's unit; a line left out takes what is still to receive.
// date: of the receipt; the database takes today instead when it is in the future or an
// article of the invoice moved later.
export async function receiveInvoice(id: string, received?: Record<string, number>, date?: string | null): Promise<string | null> {
  const { data, error } = await createClient().rpc("receive_invoice", {
    p_invoice: id, p_received: received ?? {}, p_date: date ?? undefined,
  })
  if (error) throw error
  return data ?? null
}

export async function issueAndReceiveInvoice(id: string, received: Record<string, number>, date?: string | null): Promise<string> {
  const { data, error } = await createClient().rpc("issue_and_receive_invoice", {
    p_invoice: id, p_received: received, p_date: date ?? undefined,
  })
  if (error) throw error
  return data
}

// The last price from this supplier, per base unit; null when unknown.
export async function getDefaultPurchasePrice(
  organizationId: string, supplierId: string, articleId: string, currency?: string,
): Promise<number | null> {
  const { data, error } = await createClient().rpc("default_purchase_price", {
    p_organization: organizationId, p_supplier: supplierId, p_article: articleId, p_currency: currency,
  })
  if (error) throw error
  return data === null || data === undefined ? null : Number(data)
}

// The issued supplier invoice or note that already carries this supplier's number.
export async function findSupplierInvoice(
  organizationId: string, contactId: string, subtype: string | null, externalNumber: string, excludeId: string | null,
): Promise<Pick<Document, "id" | "kind" | "subtype" | "flow" | "number" | "status"> | null> {
  const wanted = externalNumber.trim().toLowerCase()
  if (!wanted) return null
  let query = createClient()
    .from("documents")
    .select("id, kind, subtype, flow, number, status, external_number")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .eq("kind", "invoice")
    .eq("flow", "purchase")
    .eq("status", "issued")
    .not("external_number", "is", null)
  query = subtype === null ? query.is("subtype", null) : query.eq("subtype", subtype)
  const { data, error } = await query
  if (error) throw error
  return (data || []).find((d) => d.id !== excludeId && d.external_number?.trim().toLowerCase() === wanted) ?? null
}

export type ArticleReceived = {
  quantity: number                 // base unit
  pricedQuantity: number           // of which lines carrying a price
  netAmount: number                // net amount of those
}

export type InvoiceReceipts = { count: number; byArticle: Map<string, ArticleReceived> }

// What has been received for a supplier invoice, per article: the same receipts as
// private.invoice_received_quantity (billed by it; made for it; or fulfilling an order
// it bills, when no other live invoice covers them).
export async function getInvoiceReceipts(invoiceId: string): Promise<InvoiceReceipts> {
  const supabase = createClient()
  const [from, to] = await Promise.all([
    supabase.from("document_links").select("to_document_id, type").eq("from_document_id", invoiceId).eq("type", "bills"),
    supabase.from("document_links").select("from_document_id").eq("to_document_id", invoiceId).eq("type", "moves_stock_for"),
  ])
  if (from.error) throw from.error
  if (to.error) throw to.error
  const billed = (from.data || []).map((l) => l.to_document_id)
  const direct = new Set([...billed, ...(to.data || []).map((l) => l.from_document_id)])

  const candidates = new Set<string>()
  if (billed.length) {
    const { data, error } = await supabase.from("document_links")
      .select("from_document_id").in("to_document_id", billed).eq("type", "fulfils")
    if (error) throw error
    for (const l of data || []) if (!direct.has(l.from_document_id)) candidates.add(l.from_document_id)
  }
  if (candidates.size) {
    // drop the order receipts another live invoice already covers
    const ids = [...candidates]
    const [bills, moves] = await Promise.all([
      supabase.from("document_links").select("receipt:to_document_id, invoice:from_document_id").eq("type", "bills").in("to_document_id", ids),
      supabase.from("document_links").select("receipt:from_document_id, invoice:to_document_id").eq("type", "moves_stock_for").in("from_document_id", ids),
    ])
    if (bills.error) throw bills.error
    if (moves.error) throw moves.error
    const links = [...(bills.data || []), ...(moves.data || [])].filter((l) => l.invoice !== invoiceId)
    if (links.length) {
      const live = await supabase.from("documents").select("id")
        .in("id", links.map((l) => l.invoice)).eq("kind", "invoice").neq("status", "cancelled")
      if (live.error) throw live.error
      const liveIds = new Set((live.data || []).map((d) => d.id))
      for (const l of links) if (liveIds.has(l.invoice)) candidates.delete(l.receipt)
    }
  }

  const result: InvoiceReceipts = { count: 0, byArticle: new Map() }
  const all = [...direct, ...candidates]
  if (!all.length) return result
  const { data, error } = await supabase.from("documents")
    .select("id, lines:document_lines(article_id, base_quantity, price:document_line_prices(net_amount))")
    .in("id", all).eq("kind", "stock").eq("subtype", "receipt").eq("status", "issued")
  if (error) throw error
  type Price = { net_amount: number | null }
  type Row = { lines: { article_id: string | null; base_quantity: number; price: Price | Price[] | null }[] }
  for (const r of (data || []) as unknown as Row[]) {
    result.count++
    for (const l of r.lines) {
      if (!l.article_id) continue
      const price = Array.isArray(l.price) ? l.price[0] : l.price
      const a = result.byArticle.get(l.article_id) ?? { quantity: 0, pricedQuantity: 0, netAmount: 0 }
      a.quantity += Number(l.base_quantity)
      if (price?.net_amount !== null && price?.net_amount !== undefined) {
        a.pricedQuantity += Number(l.base_quantity)
        a.netAmount += Number(price.net_amount)
      }
      result.byArticle.set(l.article_id, a)
    }
  }
  return result
}

// ---- Stock screen: balances, journal, adjustments --------------------------

export async function getAllStockBalances(): Promise<StockBalance[]> {
  const { data, error } = await createClient().from("stock_balances").select("*")
  if (error) throw error
  return data || []
}

export const STOCK_PAGE_SIZE = 100

export type ListedMovement = {
  id: string
  date: string
  organization_id: string
  article_id: string
  quantity: number
  unit_cost: number
  value: number
  quantity_after: number
  average_cost_after: number
  reason: string
  created_at: string
  article: { code: string; name: string } | null
  contact: { display_name: string; legal_name: string } | null
  document: Pick<Document, "id" | "kind" | "subtype" | "flow" | "number" | "status"> | null
  line: { direction: string | null } | null
}

export async function listStockMovements(args: {
  organizationId: string | null      // null = every company the user can see
  articleId: string | null
  reason: string | null
  from: string | null
  to: string | null
  page: number                       // from 0
  pageSize?: number                  // defaults to STOCK_PAGE_SIZE
}): Promise<{ rows: ListedMovement[]; total: number }> {
  let query = createClient()
    .from("stock_movements")
    .select(`*, article:articles(code, name), contact:contacts(display_name, legal_name),
      document:documents(id, kind, subtype, flow, number, status), line:document_lines(direction)`, { count: "exact" })
  if (args.organizationId) query = query.eq("organization_id", args.organizationId)
  if (args.articleId) query = query.eq("article_id", args.articleId)
  if (args.reason) query = query.eq("reason", args.reason)
  if (args.from) query = query.gte("date", args.from)
  if (args.to) query = query.lte("date", args.to)
  const size = args.pageSize ?? STOCK_PAGE_SIZE
  const start = args.page * size
  const { data, error, count } = await query
    .order("date", { ascending: false })
    .order("created_at", { ascending: false })
    .range(start, start + size - 1)
  if (error) throw error
  return { rows: (data || []) as unknown as ListedMovement[], total: count ?? 0 }
}

export type ListedAdjustment = Document & { lines: { id: string }[] }

export async function listAdjustments(): Promise<ListedAdjustment[]> {
  const { data, error } = await createClient()
    .from("documents")
    .select("*, lines:document_lines(id)")
    .eq("kind", "stock")
    .eq("subtype", "correction")
    .order("date", { ascending: false })
    .order("created_at", { ascending: false })
  if (error) throw error
  return (data || []) as unknown as ListedAdjustment[]
}

export type AdjustmentLineInput = {
  articleId: string
  unitId: string | null
  direction: "in" | "out"
  quantity: number                   // base unit
  unitCost: number | null            // "in" lines only, per base unit
}

// Writes an adjustment draft: the header, then its lines (replaced as a whole)
// and, for goods coming in, the cost they enter at.
export async function saveAdjustment(input: {
  id: string | null
  organizationId: string
  date: string
  lines: AdjustmentLineInput[]
}): Promise<string> {
  const supabase = createClient()
  let id = input.id
  let created = false
  try {
    if (id) {
      const { error } = await supabase.from("documents").update({ date: input.date }).eq("id", id)
      if (error) throw error
      const { error: delError } = await supabase.from("document_lines").delete().eq("document_id", id)
      if (delError) throw delError
    } else {
      const { data, error } = await supabase.from("documents")
        .insert({ organization_id: input.organizationId, kind: "stock", subtype: "correction", date: input.date })
        .select("id").single()
      if (error) throw error
      id = data.id
      created = true
    }
    if (input.lines.length) {
      const { data, error } = await supabase.from("document_lines")
        .insert(input.lines.map((l, position) => ({
          document_id: id as string, position, article_id: l.articleId, unit_id: l.unitId,
          quantity: l.quantity, direction: l.direction,
        })))
        .select("id, position")
      if (error) throw error
      const prices = (data || []).flatMap((r) => {
        const l = input.lines[r.position]
        return l.direction === "in" && l.unitCost !== null ? [{ line_id: r.id, unit_price: l.unitCost }] : []
      })
      if (prices.length) {
        const { error: priceError } = await supabase.from("document_line_prices").insert(prices)
        if (priceError) throw priceError
      }
    }
    return id as string
  } catch (err) {
    if (created && id) await supabase.from("documents").delete().eq("id", id)
    throw err
  }
}
