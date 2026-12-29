// What the guided review reads from the database, and writes at its end.
import { pickedId } from "@/lib/ai/reading-lines"
import type { ReadableType, ReadingResult } from "@/lib/ai/reading"
import { draftFromReview, reviewAmounts, type Choice, type ReviewContext, type ReviewParty, type ReviewState } from "@/lib/ai/review"
import { isDeliveryInvoiced } from "@/lib/documents/invoicing"
import { DOC_TYPES } from "@/lib/documents/kinds"
import { getArticles, getTaxes } from "@/lib/supabase/articles"
import { attachToDocument } from "@/lib/supabase/attachments"
import { createClient } from "@/lib/supabase/client"
import { getContactTerms } from "@/lib/supabase/contacts"
import {
  deleteDraft, getAllPackagings, getBillingState, getCatalogue, getStockedArticleIds, saveDraft,
} from "@/lib/supabase/documents"
import { getSourceDocument, linkSource } from "@/lib/supabase/reading-links"
import type { AmountChoice, OrganizationWithContact } from "@/types/database"

export type OpenReceipt = {
  id: string
  number: string | null
  external_number: string | null
  date: string
  kind: string
  subtype: string | null
  flow: string
  status: string
  contact_id: string | null
  organization_id: string
  articleIds: string[]
}

async function getAmountChoice(organizationId: string, contactId: string, type: ReadableType): Promise<AmountChoice | null> {
  const { kind, subtype } = DOC_TYPES[type]
  const query = createClient().from("amount_choices").select("*")
    .eq("organization_id", organizationId).eq("contact_id", contactId).eq("kind", kind)
  const { data, error } = await (subtype === null ? query.is("subtype", null) : query.eq("subtype", subtype)).maybeSingle()
  if (error) throw error
  return data
}

// What every file of a company needs. A list opens many reviews at once: they share one
// reading of it, kept a few seconds.
const SHARED_FOR = 10_000
type Lists = [
  Awaited<ReturnType<typeof getCatalogue>>, Awaited<ReturnType<typeof getAllPackagings>>, Awaited<ReturnType<typeof getTaxes>>,
  Awaited<ReturnType<typeof getArticles>>, Awaited<ReturnType<typeof getStockedArticleIds>>,
]
const shared = new Map<string, { at: number; lists: Promise<Lists> }>()

function companyLists(organizationId: string, fresh: boolean): Promise<Lists> {
  const known = shared.get(organizationId)
  if (!fresh && known && Date.now() - known.at < SHARED_FOR) return known.lists
  const lists = Promise.all([
    getCatalogue(organizationId), getAllPackagings(), getTaxes(), getArticles(), getStockedArticleIds(),
  ])
  shared.set(organizationId, { at: Date.now(), lists })
  // a failed reading is tried again
  lists.catch(() => { if (shared.get(organizationId)?.lists === lists) shared.delete(organizationId) })
  return lists
}

// fresh: after an article was created.
export async function loadReviewContext(
  result: ReadingResult, type: ReadableType, organization: OrganizationWithContact, contactId: string | null, parties: ReviewParty[],
  fresh = false,
): Promise<ReviewContext> {
  const contact = contactId ?? pickedId(result.contact)
  const [[articles, packagings, taxes, articleDefaults, stockedIds], terms, remembered] = await Promise.all([
    companyLists(organization.id, fresh),
    type === "order" && contact ? getContactTerms(contact) : Promise.resolve([]),
    contact ? getAmountChoice(organization.id, contact, type) : Promise.resolve(null),
  ])
  const own = terms.find((t) => t.organization_id === organization.id)
  return {
    organization, articles, packagings, taxes, articleDefaults, stockedIds, parties, remembered,
    customerDiscount: Number(own?.discount_percent ?? 0),
    vatExempt: !!own && own.vat_exemption !== "none",
  }
}

// The issued receipts of a supplier that no invoice covers yet.
export async function getOpenReceipts(organizationId: string, contactId: string): Promise<OpenReceipt[]> {
  const [{ data, error }, billing] = await Promise.all([
    createClient().from("documents")
      .select("id, number, external_number, date, kind, subtype, flow, status, contact_id, organization_id, "
        + "lines:document_lines(article_id)")
      .eq("organization_id", organizationId).eq("contact_id", contactId)
      .eq("kind", "stock").eq("subtype", "receipt").eq("flow", "purchase").eq("status", "issued")
      .order("date", { ascending: false }),
    getBillingState(),
  ])
  if (error) throw error
  type Row = Omit<OpenReceipt, "articleIds"> & { lines: { article_id: string | null }[] }
  return ((data ?? []) as unknown as Row[])
    .filter((r) => !isDeliveryInvoiced(r.id, billing))
    .map(({ lines, ...r }) => ({
      ...r, articleIds: [...new Set(lines.flatMap((l) => (l.article_id ? [l.article_id] : [])))],
    }))
}

// What to keep next time: the choice made where the paper differed, else what was remembered.
async function rememberChoice(result: ReadingResult, type: ReadableType, state: ReviewState, ctx: ReviewContext) {
  const rows = reviewAmounts(result, type, state, ctx)
  const chosen = (list: { differs: boolean; amount: Choice }[], before: string | undefined): string => {
    const differing = list.filter((r) => r.differs)
    if (differing.length === 0) return before ?? "calculated"
    return differing.some((r) => r.amount === "printed") ? "printed" : "calculated"
  }
  const { kind, subtype } = DOC_TYPES[type]
  const { error } = await createClient().from("amount_choices").upsert({
    organization_id: ctx.organization.id, contact_id: state.contactId!, kind, subtype,
    lines: chosen(rows.lines.filter((r) => r.keep), ctx.remembered?.lines),
    taxes: chosen(rows.taxes.filter((r) => r.keep), ctx.remembered?.taxes),
    total: chosen([rows.total], ctx.remembered?.total),
  }, { onConflict: "organization_id,contact_id,kind,subtype" })
  if (error) throw error
}

export async function saveReview({ attachmentId, result, type, state, ctx }: {
  attachmentId: string
  result: ReadingResult
  type: ReadableType
  state: ReviewState
  ctx: ReviewContext
}): Promise<{ id: string; warning: string | null }> {
  const id = await saveDraft(draftFromReview(result, type, state, ctx))
  try {
    await attachToDocument(attachmentId, id, ctx.organization.id)
  } catch (err) {
    await deleteDraft(id)
    throw err
  }

  // the document is saved: what fails from here is only reported
  const warnings: string[] = []
  // the receipt first: linking an order then leaves it out of the order's receipts
  const sources = [state.received === "already" ? state.receiptId : null, state.sourceId]
  for (const sourceId of new Set(sources.filter((s): s is string => !!s))) {
    try {
      const source = await getSourceDocument(sourceId)
      if (!source) throw new Error("missing")
      await linkSource(id, DOC_TYPES[type], source)
    } catch {
      warnings.push(sourceId === state.sourceId ? "La commande n'a pas pu être reliée." : "La réception n'a pas pu être reliée.")
    }
  }
  if (state.remember && state.contactId) {
    try {
      await rememberChoice(result, type, state, ctx)
    } catch {
      warnings.push("Le choix des montants n'a pas pu être mémorisé.")
    }
  }
  return { id, warning: warnings.join(" ") || null }
}
