import "server-only"
// The records a reading is matched with, read with the user's client (row
// security applies) and always limited to one company or its account.
import type { SupabaseClient } from "@supabase/supabase-js"
import { isDeliveryInvoiced } from "@/lib/documents/invoicing"
import type { Database } from "@/types/database"
import type { Catalogue, OpenDocument, OwnCompany } from "./decide"

type Client = SupabaseClient<Database>
const PAGE = 1000
const CHUNK = 100        // ids per request, to keep the address short

async function allRows<T>(
  query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}

async function byChunks<T>(ids: string[], query: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const rows: T[] = []
  for (let i = 0; i < ids.length; i += CHUNK) rows.push(...(await query(ids.slice(i, i + CHUNK))))
  return rows
}

// Every company where the user may write (role admin or member), in any account.
// Same rule as user-provider and private.org_role(): the company membership wins.
export async function loadCompanies(supabase: Client, userId: string): Promise<OwnCompany[]> {
  const [memberships, organizations] = await Promise.all([
    allRows((from, to) => supabase.from("memberships")
      .select("tenant_id, organization_id, role").eq("user_id", userId).order("id").range(from, to)),
    allRows((from, to) => supabase.from("organizations")
      .select("id, tenant_id, contact_id, contact:contacts!organizations_contact_id_fkey(legal_name, display_name, tax_id)")
      .eq("active", true).order("id").range(from, to)),
  ])
  return organizations
    .filter((o) => {
      const own = memberships.find((m) => m.organization_id === o.id)
      const group = memberships.find((m) => m.organization_id === null && m.tenant_id === o.tenant_id)
      const role = (own ?? group)?.role
      return role === "admin" || role === "member"
    })
    .map((o) => ({
      organization_id: o.id,
      tenant_id: o.tenant_id,
      contact_id: o.contact_id,
      names: [o.contact?.legal_name, o.contact?.display_name].filter((n): n is string => !!n),
      tax_id: o.contact?.tax_id ?? null,
    }))
}

export function createCatalogue(supabase: Client, organizationId: string, tenantId: string): Catalogue {
  return {
    contacts: () => allRows((from, to) => supabase.from("contacts")
      .select("id, legal_name, display_name, tax_id")
      .eq("tenant_id", tenantId).eq("active", true).order("id").range(from, to)),

    async articles() {
      const rows = await allRows((from, to) => supabase.from("organization_articles")
        .select("id, code, name, base_unit_id")
        .eq("viewing_organization_id", organizationId).eq("active", true).order("id").range(from, to))
      const unitIds = [...new Set(rows.flatMap((r) => (r.base_unit_id ? [r.base_unit_id] : [])))]
      const units = await byChunks(unitIds, (ids) => allRows((from, to) => supabase.from("units")
        .select("id, code").in("id", ids).order("id").range(from, to)))
      const codes = new Map(units.map((u) => [u.id, u.code]))
      return rows.map((r) => ({
        id: r.id!, code: r.code ?? "", name: r.name ?? "", unit: codes.get(r.base_unit_id ?? "") ?? null,
      }))
    },

    barcodes: () => allRows((from, to) => supabase.from("article_barcodes")
      .select("article_id, barcode").eq("tenant_id", tenantId).order("id").range(from, to)),

    refs: (contactId) => allRows((from, to) => supabase.from("supplier_article_refs")
      .select("article_id, supplier_code, raw_label, normalized_label")
      .eq("tenant_id", tenantId).eq("supplier_id", contactId).order("id").range(from, to)),

    // The ids come from this company's catalogue.
    packagings: (articleIds) => byChunks(articleIds, (ids) => allRows((from, to) => supabase.from("article_packagings")
      .select("id, article_id, name, units_per_package").in("article_id", ids).order("id").range(from, to))),

    async openDocuments(contactId, kinds) {
      const documents = () => supabase.from("documents")
        .select("id, number, external_number, date, financials:document_financials(total)")
        .eq("organization_id", organizationId).eq("contact_id", contactId)
        .eq("flow", "purchase").eq("status", "issued")
      const orders = kinds.includes("order")
        ? await allRows((from, to) => documents().eq("kind", "order").is("closed_at", null).order("id").range(from, to))
        : []
      let receipts = kinds.includes("receipt")
        ? await allRows((from, to) => documents().eq("kind", "stock").eq("subtype", "receipt").order("id").range(from, to))
        : []
      if (receipts.length > 0) receipts = await notInvoiced(supabase, organizationId, receipts)

      const open = [...orders, ...receipts]
      // Only the most recent are offered to the model; all can be found by their number.
      const lines = await byChunks(open.map((d) => d.id), (ids) => allRows((from, to) => supabase.from("document_lines")
        .select("document_id, article_id, description").in("document_id", ids)
        .order("document_id").order("position").order("id").range(from, to)))
      return open.map((d): OpenDocument => {
        const fin = Array.isArray(d.financials) ? d.financials[0] : d.financials
        return {
          id: d.id, number: d.number, external_number: d.external_number, date: d.date,
          total: fin?.total == null ? null : Number(fin.total),
          lines: lines.filter((l) => l.document_id === d.id),
        }
      })
    },
  }
}

// Same rule as the screens (getBillingState + isDeliveryInvoiced), for these receipts only.
async function notInvoiced<T extends { id: string }>(supabase: Client, organizationId: string, receipts: T[]): Promise<T[]> {
  const ids = receipts.map((r) => r.id)
  const links = (column: "from_document_id" | "to_document_id", values: string[], types: string[]) =>
    byChunks(values, (chunk) => allRows((from, to) => supabase.from("document_links")
      .select("from_document_id, to_document_id, type").in(column, chunk).in("type", types).order("id").range(from, to)))
  const [billed, outgoing] = await Promise.all([
    links("to_document_id", ids, ["bills"]),
    links("from_document_id", ids, ["moves_stock_for", "fulfils"]),
  ])
  const orderIds = [...new Set(outgoing.filter((l) => l.type === "fulfils").map((l) => l.to_document_id))]
  const all = [...billed, ...outgoing, ...(await links("to_document_id", orderIds, ["bills"]))]
  const invoiceIds = [...new Set(all.flatMap((l) =>
    l.type === "bills" ? [l.from_document_id] : l.type === "moves_stock_for" ? [l.to_document_id] : []))]
  const invoices = await byChunks(invoiceIds, (chunk) => allRows((from, to) => supabase.from("documents")
    .select("id").eq("organization_id", organizationId).in("id", chunk)
    .eq("kind", "invoice").is("subtype", null).neq("status", "cancelled").order("id").range(from, to)))
  const state = {
    links: all.map((l) => ({ fromId: l.from_document_id, toId: l.to_document_id, type: l.type })),
    liveInvoices: new Set(invoices.map((i) => i.id)),
  }
  return receipts.filter((r) => !isDeliveryInvoiced(r.id, state))
}
