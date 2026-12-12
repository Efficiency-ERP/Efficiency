"use client"

// Read-only stock of one article in each company the user can see.
import { useEffect, useState } from "react"
import Link from "next/link"
import { formatQuantity } from "@/components/stock-levels-tab"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { docHref, documentNumber, money } from "@/lib/documents/kinds"
import { organizationName } from "@/lib/labels"
import { reasonLabel } from "@/lib/stock-movement-labels"
import { getArticleStock, listStockMovements, type ListedMovement } from "@/lib/supabase/documents"
import type { ArticleWithTaxes } from "@/lib/supabase/articles"
import type { StockBalance } from "@/types/database"

export function ArticleStockCard({ article }: { article: ArticleWithTaxes }) {
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [balances, setBalances] = useState<StockBalance[]>([])

  const [movements, setMovements] = useState<{ key: string; rows: ListedMovement[] } | null>(null)

  useEffect(() => {
    getArticleStock(article.id).then(setBalances).catch(() => setBalances([]))
  }, [article.id])

  const movementsKey = `${article.id}|${selectedOrgId}`
  useEffect(() => {
    let cancelled = false
    listStockMovements({
      organizationId: selectedOrgId === "all" ? null : selectedOrgId,
      articleId: article.id, reason: null, from: null, to: null, page: 0, pageSize: 10,
    })
      .then((r) => { if (!cancelled) setMovements({ key: movementsKey, rows: r.rows }) })
      .catch(() => { if (!cancelled) setMovements({ key: movementsKey, rows: [] }) })
    return () => { cancelled = true }
  }, [article.id, selectedOrgId, movementsKey])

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
        <div className="space-y-2 border-t pt-3">
          <div className="font-medium">Derniers mouvements</div>
          {movements?.key !== movementsKey ? (
            <div className="text-muted-foreground">Chargement...</div>
          ) : movements.rows.length === 0 ? (
            <div className="text-muted-foreground">Aucun mouvement</div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    {companies.length > 1 && <TableHead>Société</TableHead>}
                    <TableHead>Document</TableHead>
                    <TableHead className="text-right">Quantité</TableHead>
                    <TableHead className="text-right">Stock après</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {movements.rows.map((m) => {
                    const q = Number(m.quantity)
                    return (
                      <TableRow key={m.id}>
                        <TableCell>{m.date}</TableCell>
                        {companies.length > 1 && (
                          <TableCell>{organizationName(organizations.find((o) => o.id === m.organization_id))}</TableCell>
                        )}
                        <TableCell>
                          {m.document
                            ? <Link className="underline hover:no-underline" href={docHref(m.document)}>{documentNumber(m.document)}</Link>
                            : reasonLabel(m)}
                        </TableCell>
                        <TableCell className={`text-right ${q >= 0 ? "text-green-700" : "text-red-700"}`}>
                          {q >= 0 ? "+" : ""}{formatQuantity(q)}
                        </TableCell>
                        <TableCell className="text-right">{formatQuantity(Number(m.quantity_after))}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
          <Link className="inline-block underline hover:no-underline" href={`/dashboard/stock?tab=mouvements&article=${article.id}`}>
            Tout voir
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}
