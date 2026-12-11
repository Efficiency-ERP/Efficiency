"use client"

import { use, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { setArticleActive, updateArticle } from "@/lib/supabase/articles"
import { useArticlesStore } from "@/contexts/articles-store"
import { Button } from "@/components/ui/button"
import {
  ArticleFormFields, articleToForm, emptyArticleForm, formToArticle, validateArticleForm,
} from "@/components/article-form"
import { ArticlePackagingCard } from "@/components/article-packaging-card"
import { errorMessage } from "@/lib/errors"

export default function EditArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { articles, loading, updateArticle: updateInStore, setActive } = useArticlesStore()
  const article = articles.find((a) => a.id === id)
  const [form, setForm] = useState(emptyArticleForm())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (article) setForm(articleToForm(article))
  }, [article])

  if (loading) return <div className="text-muted-foreground">Chargement...</div>
  if (!article) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Article introuvable</h2>
      <Button variant="outline" onClick={() => router.push("/dashboard/articles")}>Retour aux articles</Button>
    </div>
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = validateArticleForm(form)
    if (problem) { setError(problem); return }
    setSaving(true)
    setError(null)
    try {
      const updated = await updateArticle(id, formToArticle(form), form.taxes)
      updateInStore(id, updated)
      router.push(`/dashboard/articles/${id}`)
    } catch (err) {
      console.error(err)
      setError(errorMessage(err, "Échec de la mise à jour de l'article"))
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async () => {
    setSaving(true)
    setError(null)
    try {
      await setArticleActive(id, !article.active)
      setActive(id, !article.active)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Modifier l&apos;article</h1>
        <Button type="button" variant="outline" onClick={toggleActive} disabled={saving}>
          {article.active ? "Désactiver" : "Réactiver"}
        </Button>
      </div>
      {!article.active && (
        <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">Cet article est désactivé : il n&apos;est plus proposé dans les listes.</div>
      )}
      <form onSubmit={handleSubmit} className="space-y-6">
        <ArticleFormFields form={form} setForm={setForm} tenantId={article.tenant_id} />
        {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        <div className="flex gap-4">
          <Button type="submit" disabled={saving}>{saving ? "Enregistrement..." : "Enregistrer"}</Button>
          <Button type="button" variant="outline" onClick={() => router.back()}>Annuler</Button>
        </div>
      </form>
      <ArticlePackagingCard article={article} editable />
    </div>
  )
}
