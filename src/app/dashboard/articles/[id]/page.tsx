"use client"

import { use, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useArticlesStore } from "@/contexts/articles-store"
import { useUser } from "@/contexts/user-context"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ArticlePackagingCard } from "@/components/article-packaging-card"
import { ArticleStockCard } from "@/components/article-stock-card"
import { ArticlePricesCard } from "@/components/article-prices-card"
import { ArticleSuppliersCard } from "@/components/article-suppliers-card"
import { frLabel, organizationName } from "@/lib/labels"
import { getDefaultPrices } from "@/lib/supabase/articles"
import { ACCOUNT_SLOTS, effectiveAccount } from "@/components/article-form"

export default function ArticleSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { articles, units, taxes, families, categories, loading } = useArticlesStore()
  const { organizations } = useUser()
  const article = articles.find((a) => a.id === id)
  const [noDepositPrice, setNoDepositPrice] = useState<string[]>([])  // company ids

  const returnable = article?.returnable ?? false
  const articleOrgId = article?.organization_id ?? null
  useEffect(() => {
    if (!returnable) return
    let cancelled = false
    const visible = organizations.filter((o) => articleOrgId === null || articleOrgId === o.id)
    Promise.all(visible.map(async (o) => ((await getDefaultPrices(o.id)).has(id) ? null : o.id)))
      .then((res) => { if (!cancelled) setNoDepositPrice(res.filter((x): x is string => x !== null)) })
      .catch(() => { if (!cancelled) setNoDepositPrice([]) })
    return () => { cancelled = true }
  }, [returnable, articleOrgId, organizations, id])

  if (loading) return <div className="text-muted-foreground">Chargement...</div>
  if (!article) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Article introuvable</h2>
      <Button variant="outline" onClick={() => router.push("/dashboard/articles")}>Retour aux articles</Button>
    </div>
  )

  const unit = units.find((u) => u.id === article.base_unit_id)
  const family = families.find((f) => f.id === article.family_id)
  const taxNames = (flow: string) => article.taxes
    .filter((t) => t.flow === flow)
    .map((t) => taxes.find((x) => x.id === t.tax_id))
    .filter(Boolean)
    .map((t) => frLabel(t!.labels, t!.code))
  const salesTaxes = taxNames("sales")
  const purchaseTaxes = taxNames("purchases")
  const category = categories.find((c) => c.id === article.category_id)
  // An article with taxes on a flow is traded on it, so it needs that account.
  const missingAccounts = [
    salesTaxes.length > 0 && !effectiveAccount(article, category, "sales_account_number") ? "de vente" : null,
    purchaseTaxes.length > 0 && !effectiveAccount(article, category, "purchases_account_number") ? "d'achat" : null,
  ].filter(Boolean)

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{article.code} — {article.name}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge variant="outline">{category ? frLabel(category.labels, category.code) : "-"}</Badge>
            {article.organization_id
              ? <Badge variant="secondary">Seulement {organizationName(organizations.find((o) => o.id === article.organization_id))}</Badge>
              : <Badge variant="secondary">Toutes les sociétés</Badge>}
            {article.returnable && <Badge variant="outline">Consigné</Badge>}
            {!article.active && <Badge variant="destructive">Désactivé</Badge>}
          </div>
        </div>
        <Button variant="outline" onClick={() => router.push(`/dashboard/articles/${id}/edit`)}>Modifier l&apos;article</Button>
      </div>

      {missingAccounts.length > 0 && (
        <div className="flex items-center justify-between rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          <span>Compte {missingAccounts.join(" et ")} manquant : ni l&apos;article ni sa catégorie n&apos;en ont.</span>
          <Button size="sm" variant="outline" onClick={() => router.push(`/dashboard/articles/${id}/edit`)}>Compléter</Button>
        </div>
      )}

      {article.returnable && organizations.filter((o) => noDepositPrice.includes(o.id)).map((o) => (
        <div key={o.id} className="flex items-center justify-between rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          <span>{organizationName(o)} : consigne sans montant (aucun prix dans le tarif par défaut).</span>
          <Button size="sm" variant="outline" onClick={() => router.push("/dashboard/price-lists")}>Ajouter un prix</Button>
        </div>
      ))}

      {salesTaxes.length === 0 && !article.returnable && category?.code !== "expense" && (
        <div className="flex items-center justify-between rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          <span>Aucune taxe à la vente : vérifiez si la TVA s&apos;applique.</span>
          <Button size="sm" variant="outline" onClick={() => router.push(`/dashboard/articles/${id}/edit`)}>Compléter</Button>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Détails</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div><span className="text-muted-foreground">Unité :</span> {unit ? frLabel(unit.labels, unit.code) : "-"}</div>
            <div><span className="text-muted-foreground">Famille :</span> {family?.name ?? "-"}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Comptes</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {ACCOUNT_SLOTS.map((slot) => {
              const own = article[slot.key]
              const value = effectiveAccount(article, category, slot.key)
              return (
                <div key={slot.key}>
                  <span className="text-muted-foreground">{slot.label} :</span> {value ?? "-"}
                  {value && !own && <span className="text-muted-foreground"> (catégorie)</span>}
                </div>
              )
            })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Taxes</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div><span className="text-muted-foreground">Vente :</span> {salesTaxes.join(", ") || "-"}</div>
            <div><span className="text-muted-foreground">Achat :</span> {purchaseTaxes.join(", ") || "-"}</div>
          </CardContent>
        </Card>
      </div>

      <ArticleStockCard article={article} />
      <ArticlePricesCard article={article} />
      <ArticlePackagingCard article={article} editable={false} />
      <ArticleSuppliersCard key={article.id} article={article} />
    </div>
  )
}
