// The order or receipt a draft made from a reading seems to follow. Only linked on a
// click, with the same links as public.create_invoice.
import { createClient } from "@/lib/supabase/client"
import { isDeliveryInvoiced } from "@/lib/documents/invoicing"
import type { DocType } from "@/lib/documents/kinds"
import { getBillingState } from "@/lib/supabase/documents"
import type { Document } from "@/types/database"

export type SourceDocument = Pick<Document,
  "id" | "kind" | "subtype" | "flow" | "number" | "status" | "contact_id" | "organization_id">

export async function getSourceDocument(id: string): Promise<SourceDocument | null> {
  const { data, error } = await createClient().from("documents")
    .select("id, kind, subtype, flow, number, status, contact_id, organization_id").eq("id", id).maybeSingle()
  if (error) throw error
  return data
}

// The link a draft of this type makes to this source, or null when there is none.
export function linkTypeFor(type: DocType, source: SourceDocument): "fulfils" | "bills" | null {
  if (source.flow !== "purchase" || source.status !== "issued") return null
  const order = source.kind === "order"
  const receipt = source.kind === "stock" && source.subtype === "receipt"
  if (type.key === "receipt") return order ? "fulfils" : null
  if (type.key === "purchase_invoice") return order || receipt ? "bills" : null
  return null
}

// The issued receipts of an order.
async function receiptsOf(orderId: string): Promise<string[]> {
  const { data, error } = await createClient().from("document_links")
    .select("receipt:documents!document_links_from_document_id_fkey(id, kind, subtype, status)")
    .eq("to_document_id", orderId).eq("type", "fulfils")
  if (error) throw error
  type Row = { receipt: Pick<Document, "id" | "kind" | "subtype" | "status"> | null }
  return ((data || []) as unknown as Row[]).flatMap((r) =>
    r.receipt && r.receipt.kind === "stock" && r.receipt.subtype === "receipt" && r.receipt.status === "issued" ? [r.receipt.id] : [])
}

export async function linkSource(draftId: string, type: DocType, source: SourceDocument): Promise<void> {
  const link = linkTypeFor(type, source)
  if (!link) throw new Error("Ce document ne peut pas être relié")
  const targets = [source.id]
  if (link === "bills") {
    const billing = await getBillingState()
    if (source.kind === "stock") {
      if (isDeliveryInvoiced(source.id, billing)) throw new Error("Cette réception est déjà facturée")
    } else {
      // the receipts of a billed order are billed with it
      targets.push(...(await receiptsOf(source.id)).filter((id) => !isDeliveryInvoiced(id, billing)))
    }
  }
  const { error } = await createClient().from("document_links")
    .insert(targets.map((to) => ({ from_document_id: draftId, to_document_id: to, type: link })))
  if (error) throw error
}

export async function unlinkSource(draftId: string, type: DocType, source: SourceDocument): Promise<void> {
  const link = type.key === "receipt" ? "fulfils" : "bills"
  const targets = [source.id]
  if (link === "bills" && source.kind === "order") targets.push(...await receiptsOf(source.id))
  const { error } = await createClient().from("document_links").delete()
    .eq("from_document_id", draftId).eq("type", link).in("to_document_id", targets)
  if (error) throw error
}
