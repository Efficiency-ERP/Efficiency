import { createClient } from "@/lib/supabase/client"
import type { Article, ArticleLink } from "@/types/database"

export async function getArticles(organizationId?: string): Promise<Article[]> {
  const supabase = createClient()
  let query = supabase
    .from("articles")
    .select("*")
    .order("code")

  if (organizationId) {
    query = query.eq("organization_id", organizationId)
  }

  const { data, error } = await query
  if (error) throw error
  return data || []
}

export async function getArticle(id: string): Promise<Article | null> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("articles")
    .select("*")
    .eq("id", id)
    .single()

  if (error) throw error
  return data
}

export async function createArticle(article: Omit<Article, "id" | "created_at">): Promise<Article> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("articles")
    .insert(article)
    .select()
    .single()

  if (error) throw error
  return data
}

export async function updateArticle(id: string, patch: Partial<Article>): Promise<Article> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("articles")
    .update(patch)
    .eq("id", id)
    .select()
    .single()

  if (error) throw error
  return data
}

export async function toggleArticleActive(id: string): Promise<Article> {
  const supabase = createClient()

  const { data: article, error: fetchError } = await supabase
    .from("articles")
    .select("active")
    .eq("id", id)
    .single()

  if (fetchError) throw fetchError

  const { data, error } = await supabase
    .from("articles")
    .update({ active: !article.active })
    .eq("id", id)
    .select()
    .single()

  if (error) throw error
  return data
}

// Verified matches between a sister organization's article and this
// organization's own (supabase/23-interco-mirror.sql), so an interco invoice
// booked here comes up already tied to our articles the next time.
export async function getArticleLinks(targetOrganizationId: string): Promise<ArticleLink[]> {
  const supabase = createClient()
  const { data, error } = await supabase
    .from("article_links")
    .select("*")
    .eq("target_organization_id", targetOrganizationId)

  if (error) throw error
  return data || []
}

// A later choice replaces the earlier one for the same pair.
export async function saveArticleLinks(links: Omit<ArticleLink, "updated_at">[]): Promise<void> {
  if (links.length === 0) return
  const supabase = createClient()
  const { error } = await supabase
    .from("article_links")
    .upsert(links, { onConflict: "source_article_id,target_organization_id" })

  if (error) throw error
}
