"use client"

// Read-only stock of one article in each company the user can see.
import { useEffect, useState } from "react"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { money } from "@/lib/documents/kinds"
import { organizationName } from "@/lib/labels"
import { getArticleStock } from "@/lib/supabase/documents"
import type { ArticleWithTaxes } from "@/lib/supabase/articles"
import type { StockBalance } from "@/types/database"

export function ArticleStockCard({ article }: { article: ArticleWithTaxes }) {
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [balances, setBalances] = useState<StockBalance[]>([])

  useEffect(() => {
    getArticleStock(article.id).then(setBalances).catch(() => setBalances([]))
  }, [article.id])

  const companies = organizations.filter((o) =>
    (selectedOrgId === "all" || o.id === selectedOrgId) &&
    (article.organization_id === null || article.organization_id === o.id))
  if (companies.length === 0) return null

  return (
    <Card>
      <CardHeader><CardTitle>Stock</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {companies.map((o) => {
          const b = balances.find((x) => x.organization_id === o.id)
          const quantity = Number(b?.quantity ?? 0)
          return (
            <div key={o.id} className="space-y-1">
              <div className="font-medium">{organizationName(o)}</div>
              <div><span className="text-muted-foreground">Quantité :</span> {quantity}</div>
              <div><span className="text-muted-foreground">Coût moyen :</span> {b ? money(b.average_cost) : "-"}</div>
              <div><span className="text-muted-foreground">Valeur :</span> {b ? money(b.value) : "-"}</div>
              {quantity < 0 && <div className="rounded-md bg-amber-50 p-2 text-amber-800">Stock négatif</div>}
            </div>
          )
        })}
        <Link className="underline hover:no-underline" href={`/dashboard/stock?tab=mouvements&article=${article.id}`}>
          Voir les mouvements
        </Link>
      </CardContent>
    </Card>
  )
}
