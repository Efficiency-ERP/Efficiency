"use client"

import { useState } from "react"
import { useArticlesStore } from "@/contexts/articles-store"
import { useUser } from "@/contexts/user-context"
import { SectionTabs } from "@/components/section-tabs"
import { ARTICLES_TABS } from "@/lib/section-tabs-config"
import { ACCOUNT_SLOTS, type AccountSlot } from "@/components/article-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { createCategory, updateCategory } from "@/lib/supabase/articles"
import { errorMessage } from "@/lib/errors"
import { frLabel } from "@/lib/labels"
import type { ArticleCategory } from "@/types/database"

type Draft = Record<AccountSlot, string>
const toDraft = (c: ArticleCategory): Draft => ({
  sales_account_number: c.sales_account_number ?? "",
  purchases_account_number: c.purchases_account_number ?? "",
  stock_account_number: c.stock_account_number ?? "",
  variation_account_number: c.variation_account_number ?? "",
})
const orNull = (s: string) => (s.trim() === "" ? null : s.trim())

// Catégories comptables. The convention's own (Marchandise, Service...) are
// read-only; a group copies one to make its own and sets its account numbers.
export default function ArticleCategoriesPage() {
  const { categories, articles, saveCategory, loading } = useArticlesStore()
  const { organizations } = useUser()
  const tenantId = organizations[0]?.tenant_id
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [newName, setNewName] = useState("")
  const [copyFrom, setCopyFrom] = useState<string>("")
  const [error, setError] = useState<string | null>(null)

  const used = (id: string) => articles.filter((a) => a.category_id === id).length

  const save = async (c: ArticleCategory) => {
    const d = drafts[c.id]
    if (!d) return
    setError(null)
    try {
      const updated = await updateCategory(c.id, {
        sales_account_number: orNull(d.sales_account_number),
        purchases_account_number: orNull(d.purchases_account_number),
        stock_account_number: orNull(d.stock_account_number),
        variation_account_number: orNull(d.variation_account_number),
      })
      saveCategory(updated)
      setDrafts((prev) => {
        const next = { ...prev }
        delete next[c.id]
        return next
      })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const add = async () => {
    const name = newName.trim()
    if (!name || !tenantId) return
    setError(null)
    try {
      const base = categories.find((c) => c.id === copyFrom)
      const code = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20)
      const created = await createCategory({
        tenant_id: tenantId, code, labels: { fr: name },
        conventions: base?.conventions ?? ["TN"],
        sales_account_number: base?.sales_account_number ?? null,
        purchases_account_number: base?.purchases_account_number ?? null,
        stock_account_number: base?.stock_account_number ?? null,
        variation_account_number: base?.variation_account_number ?? null,
      })
      saveCategory(created)
      setNewName("")
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="space-y-4">
      <SectionTabs tabs={ARTICLES_TABS} />
      <div>
        <h1 className="text-2xl font-bold">Catégories comptables</h1>
        <p className="text-sm text-muted-foreground">
          Chaque article a une catégorie, qui donne ses comptes par défaut. Un article peut remplacer un compte sur sa fiche.
        </p>
      </div>
      {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
      {loading ? (
        <div className="text-muted-foreground">Chargement...</div>
      ) : (
        <>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Catégorie</TableHead>
                  {ACCOUNT_SLOTS.map((s) => <TableHead key={s.key}>{s.label}</TableHead>)}
                  <TableHead>Articles</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {categories.map((c) => {
                  const own = c.tenant_id !== null
                  const draft = drafts[c.id] ?? toDraft(c)
                  return (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {frLabel(c.labels, c.code)}
                          {!own && <Badge variant="outline">Standard</Badge>}
                        </div>
                      </TableCell>
                      {ACCOUNT_SLOTS.map((s) => (
                        <TableCell key={s.key}>
                          {own ? (
                            <Input
                              className="h-8 w-24"
                              value={draft[s.key]}
                              onChange={(e) => setDrafts({ ...drafts, [c.id]: { ...draft, [s.key]: e.target.value } })}
                            />
                          ) : (c[s.key] ?? "—")}
                        </TableCell>
                      ))}
                      <TableCell>{used(c.id)}</TableCell>
                      <TableCell>
                        {own && drafts[c.id] && <Button size="sm" onClick={() => save(c)}>Enregistrer</Button>}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input className="max-w-xs" placeholder="Nouvelle catégorie (ex. Boisson)" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={copyFrom}
              onChange={(e) => setCopyFrom(e.target.value)}
            >
              <option value="">Sans comptes</option>
              {categories.map((c) => <option key={c.id} value={c.id}>Copie de {frLabel(c.labels, c.code)}</option>)}
            </select>
            <Button onClick={add} disabled={!newName.trim()}>Ajouter</Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Les catégories standard suivent le plan comptable tunisien ; leurs numéros sont à confirmer.
          </p>
        </>
      )}
    </div>
  )
}
