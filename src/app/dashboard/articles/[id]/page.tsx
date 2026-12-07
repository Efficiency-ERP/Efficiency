"use client"

import { use } from "react"
import { useRouter } from "next/navigation"
import { useArticlesStore } from "@/contexts/articles-store"
import { useUser } from "@/contexts/user-context"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ArticlePackagingCard } from "@/components/article-packaging-card"
import { ArticlePricesCard } from "@/components/article-prices-card"
import { ARTICLE_NATURE_LABELS, formatAmount, frLabel, label, organizationName } from "@/lib/labels"

export default function ArticleSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { articles, units, taxes, families, loading } = useArticlesStore()
  const { organizations } = useUser()
  const article = articles.find((a) => a.id === id)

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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{article.code} — {article.name}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge variant="outline">{label(ARTICLE_NATURE_LABELS, article.nature)}</Badge>
            {article.organization_id
              ? <Badge variant="secondary">Seulement {organizationName(organizations.find((o) => o.id === article.organization_id))}</Badge>
              : <Badge variant="secondary">Toutes les sociétés</Badge>}
            {!article.active && <Badge variant="destructive">Désactivé</Badge>}
          </div>
        </div>
        <Button variant="outline" onClick={() => router.push(`/dashboard/articles/${id}/edit`)}>Modifier l&apos;article</Button>
      </div>

      {salesTaxes.length === 0 && article.nature !== "expense_item" && (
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
            {article.markup_percent !== null && <div><span className="text-muted-foreground">Marge :</span> {article.markup_percent} %</div>}
            {article.nature === "returnable" && (
              <>
                <div><span className="text-muted-foreground">Propriété :</span> {article.ownership === "supplier" ? "Au fournisseur" : "À nous"}</div>
                {article.deposit_amount !== null && <div><span className="text-muted-foreground">Consigne :</span> {formatAmount(article.deposit_amount)} DT</div>}
              </>
            )}
            {article.recipe_mode !== "none" && (
              <div><span className="text-muted-foreground">Recette :</span> {article.recipe_mode === "on_sale" ? "Consommée à la vente" : "Fabriquée vers le stock"}</div>
            )}
            {article.expense_account_number && <div><span className="text-muted-foreground">Compte de charge :</span> {article.expense_account_number}</div>}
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

      <ArticlePricesCard article={article} />
      <ArticlePackagingCard article={article} editable={false} />
    </div>
  )
}
