import { createClient } from "@/lib/supabase/client"
import type {
  Article, ArticleBarcode, ArticleCategory, ArticleFamily, ArticlePackaging, Insert, PriceList,
  PriceListItem, Tax, TaxFlow, Unit, Update,
} from "@/types/database"

// The catalogue belongs to the group. An article is shared by every company
// (organization_id null) or belongs to one company (organization_id set).
// Its default taxes are rows of article_taxes, one per tax and flow.
export type ArticleTaxRef = { tax_id: string; flow: TaxFlow }
export type ArticleWithTaxes = Article & { taxes: ArticleTaxRef[] }

type ArticleRow = Article & { article_taxes: { tax_id: string; flow: string }[] | null }

function withTaxes(row: ArticleRow): ArticleWithTaxes {
  const { article_taxes, ...article } = row
  return { ...article, taxes: (article_taxes ?? []).map((t) => ({ tax_id: t.tax_id, flow: t.flow as TaxFlow })) }
}

export async function getArticles(): Promise<ArticleWithTaxes[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("articles")
    .select("*, article_taxes(tax_id, flow)")
    .order("code")
  if (error) throw error
  return (data || []).map((r) => withTaxes(r as ArticleRow))
}

export async function getArticle(id: string): Promise<ArticleWithTaxes | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("articles")
    .select("*, article_taxes(tax_id, flow)")
    .eq("id", id)
    .maybeSingle()
  if (error) throw error
  return data ? withTaxes(data as ArticleRow) : null
}

async function saveTaxes(articleId: string, taxes: ArticleTaxRef[]): Promise<void> {
  const supabase = createClient()
  const { data: current, error } = await supabase
    .from("article_taxes").select("id, tax_id, flow").eq("article_id", articleId)
  if (error) throw error
  const key = (t: { tax_id: string; flow: string }) => `${t.tax_id}:${t.flow}`
  const wanted = new Set(taxes.map(key))
  const have = new Set((current || []).map(key))
  const toAdd = taxes.filter((t) => !have.has(key(t)))
  const toRemove = (current || []).filter((t) => !wanted.has(key(t))).map((t) => t.id)
  if (toAdd.length) {
    const { error: e } = await supabase.from("article_taxes").insert(toAdd.map((t) => ({ article_id: articleId, ...t })))
    if (e) throw e
  }
  if (toRemove.length) {
    const { error: e } = await supabase.from("article_taxes").delete().in("id", toRemove)
    if (e) throw e
  }
}

export async function createArticle(article: Insert<"articles">, taxes: ArticleTaxRef[]): Promise<ArticleWithTaxes> {
  const supabase = createClient()
  const { data, error } = await supabase.from("articles").insert(article).select().single()
  if (error) throw error
  await saveTaxes(data.id, taxes)
  return { ...data, taxes }
}

export async function updateArticle(id: string, patch: Update<"articles">, taxes?: ArticleTaxRef[]): Promise<ArticleWithTaxes> {
  const supabase = createClient()
  const { data, error } = await supabase.from("articles").update(patch).eq("id", id).select("*, article_taxes(tax_id, flow)").single()
  if (error) throw error
  if (taxes) {
    await saveTaxes(id, taxes)
    return { ...withTaxes(data as ArticleRow), taxes }
  }
  return withTaxes(data as ArticleRow)
}

export async function setArticleActive(id: string, active: boolean): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.from("articles").update({ active }).eq("id", id)
  if (error) throw error
}

// ---- Reference data -----------------------------------------------------

export async function getUnits(): Promise<Unit[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("units").select("*").eq("active", true).order("code")
  if (error) throw error
  return data || []
}

export async function createUnit(unit: Insert<"units">): Promise<Unit> {
  const supabase = createClient()
  const { data, error } = await supabase.from("units").insert(unit).select().single()
  if (error) throw error
  return data
}

export async function getTaxes(): Promise<Tax[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("taxes").select("*").order("sequence").order("code")
  if (error) throw error
  return data || []
}

// Catégories comptables: the convention's (tenant_id null, read-only) and the group's own.
export async function getCategories(): Promise<ArticleCategory[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("article_categories").select("*").eq("active", true).order("code")
  if (error) throw error
  return data || []
}

export async function createCategory(category: Insert<"article_categories">): Promise<ArticleCategory> {
  const supabase = createClient()
  const { data, error } = await supabase.from("article_categories").insert(category).select().single()
  if (error) throw error
  return data
}

export async function updateCategory(id: string, patch: Update<"article_categories">): Promise<ArticleCategory> {
  const supabase = createClient()
  const { data, error } = await supabase.from("article_categories").update(patch).eq("id", id).select().single()
  if (error) throw error
  return data
}

export async function getFamilies(): Promise<ArticleFamily[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("article_families").select("*").order("name")
  if (error) throw error
  return data || []
}

export async function createFamily(family: Insert<"article_families">): Promise<ArticleFamily> {
  const supabase = createClient()
  const { data, error } = await supabase.from("article_families").insert(family).select().single()
  if (error) throw error
  return data
}

// ---- Packagings and barcodes ---------------------------------------------

export async function getPackagings(articleId: string): Promise<ArticlePackaging[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("article_packagings").select("*").eq("article_id", articleId).order("units_per_package")
  if (error) throw error
  return data || []
}

export async function savePackaging(p: Insert<"article_packagings">): Promise<ArticlePackaging> {
  const supabase = createClient()
  const { data, error } = await supabase.from("article_packagings").upsert(p).select().single()
  if (error) throw error
  return data
}

export async function deletePackaging(id: string): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.from("article_packagings").delete().eq("id", id)
  if (error) throw error
}

export async function getBarcodes(articleId: string): Promise<ArticleBarcode[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("article_barcodes").select("*").eq("article_id", articleId).order("barcode")
  if (error) throw error
  return data || []
}

export async function addBarcode(b: Insert<"article_barcodes">): Promise<ArticleBarcode> {
  const supabase = createClient()
  const { data, error } = await supabase.from("article_barcodes").insert(b).select().single()
  if (error) throw error
  return data
}

export async function deleteBarcode(id: string): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.from("article_barcodes").delete().eq("id", id)
  if (error) throw error
}

// ---- Price lists (per company) --------------------------------------------

export async function getPriceLists(): Promise<PriceList[]> {
  const supabase = createClient()
  const { data, error } = await supabase.from("price_lists").select("*").order("name")
  if (error) throw error
  return data || []
}

export async function getPriceList(id: string): Promise<PriceList | null> {
  const supabase = createClient()
  const { data, error } = await supabase.from("price_lists").select("*").eq("id", id).maybeSingle()
  if (error) throw error
  return data
}

// Only one default list per company: the current default is unset first.
export async function savePriceList(p: Insert<"price_lists">): Promise<PriceList> {
  const supabase = createClient()
  if (p.is_default) {
    let q = supabase.from("price_lists").update({ is_default: false }).eq("organization_id", p.organization_id).eq("is_default", true)
    if (p.id) q = q.neq("id", p.id)
    const { error: e } = await q
    if (e) throw e
  }
  const { data, error } = await supabase.from("price_lists").upsert(p).select().single()
  if (error) throw error
  return data
}

export async function deletePriceList(id: string): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.from("price_lists").delete().eq("id", id)
  if (error) throw error
}

export async function getPriceListItems(filter: { priceListId?: string; articleId?: string }): Promise<PriceListItem[]> {
  const supabase = createClient()
  let q = supabase.from("price_list_items").select("*").order("valid_from", { ascending: false }).order("min_quantity")
  if (filter.priceListId) q = q.eq("price_list_id", filter.priceListId)
  if (filter.articleId) q = q.eq("article_id", filter.articleId)
  const { data, error } = await q
  if (error) throw error
  return data || []
}

// A price change is a new row from its start date, so past prices stay
// readable. The same list, article, quantity and date replaces the price.
export async function savePriceListItem(item: Insert<"price_list_items">): Promise<PriceListItem> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("price_list_items")
    .upsert(item, { onConflict: "price_list_id,article_id,min_quantity,valid_from" })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deletePriceListItem(id: string): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.from("price_list_items").delete().eq("id", id)
  if (error) throw error
}

// The price a company applies today: its default list, quantity 1
// (view organization_articles).
export async function getDefaultPrices(organizationId: string): Promise<Map<string, number>> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("organization_articles")
    .select("id, default_price")
    .eq("viewing_organization_id", organizationId)
  if (error) throw error
  const m = new Map<string, number>()
  for (const r of data || []) if (r.id && r.default_price !== null) m.set(r.id, r.default_price)
  return m
}
