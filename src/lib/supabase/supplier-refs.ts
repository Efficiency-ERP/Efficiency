import { createClient } from "@/lib/supabase/client"
import type { SupplierArticleRef } from "@/types/database"

// A supplier's own codes and wordings for an article (several per supplier and article:
// they are also learned from validated documents). Printed on our orders to that supplier.

export async function getArticleSupplierRefs(articleId: string): Promise<SupplierArticleRef[]> {
  const { data, error } = await createClient()
    .from("supplier_article_refs").select("*").eq("article_id", articleId).order("created_at")
  if (error) throw error
  return data || []
}

export async function getSupplierRefs(supplierId: string): Promise<SupplierArticleRef[]> {
  const { data, error } = await createClient().from("supplier_article_refs").select("*").eq("supplier_id", supplierId)
  if (error) throw error
  return data || []
}

// Adds a reference, or updates the one with `id`.
export async function saveSupplierRef(ref: {
  id: string | null
  tenant_id: string
  supplier_id: string
  article_id: string
  supplier_code: string | null
  raw_label: string | null
}): Promise<SupplierArticleRef> {
  const { id, ...row } = ref
  const table = createClient().from("supplier_article_refs")
  const { data, error } = id
    ? await table.update(row).eq("id", id).select("*").single()
    : await table.insert(row).select("*").single()
  if (error) throw error
  return data
}

export async function deleteSupplierRef(id: string): Promise<void> {
  const { error } = await createClient().from("supplier_article_refs").delete().eq("id", id)
  if (error) throw error
}
