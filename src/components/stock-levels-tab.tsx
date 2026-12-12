"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useArticlesStore } from "@/contexts/articles-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { money } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import { getAllStockBalances, getStockedArticleIds } from "@/lib/supabase/documents"
import type { StockBalance } from "@/types/database"

export const formatQuantity = (n: number) =>
  n.toLocaleString("fr-FR", { maximumFractionDigits: 3 })

type Row = {
  key: string
  articleId: string
  code: string
  name: string
  familyId: string | null
  orgId: string
  unit: string
  quantity: number
  averageCost: number
  value: number
}

export function StockLevelsTab() {
  const router = useRouter()
  const { articles, units, families, loading } = useArticlesStore()
  const { organizations } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [balances, setBalances] = useState<StockBalance[] | null>(null)
  const [stockedIds, setStockedIds] = useState<Set<string> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [family, setFamily] = useState("all")
  const [negativeOnly, setNegativeOnly] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([getAllStockBalances(), getStockedArticleIds()])
      .then(([b, ids]) => { if (!cancelled) { setBalances(b); setStockedIds(ids) } })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement a échoué")) })
    return () => { cancelled = true }
  }, [])

  const showCompany = selectedOrgId === "all" && organizations.length > 1

  const rows = useMemo<Row[]>(() => {
    if (!balances || !stockedIds) return []
    const orgs = organizations.filter((o) => selectedOrgId === "all" || o.id === selectedOrgId)
    const unitOf = (id: string) => {
      const u = units.find((x) => x.id === id)
      return u ? u.code : ""
    }
    const result: Row[] = []
    for (const a of articles) {
      if (!stockedIds.has(a.id)) continue
      for (const o of orgs) {
        if (a.tenant_id !== o.tenant_id) continue
        if (a.organization_id !== null && a.organization_id !== o.id) continue
        const b = balances.find((x) => x.article_id === a.id && x.organization_id === o.id)
        if (!b && !a.active) continue
        result.push({
          key: `${a.id}|${o.id}`, articleId: a.id, code: a.code, name: a.name, familyId: a.family_id,
          orgId: o.id, unit: unitOf(a.base_unit_id),
          quantity: Number(b?.quantity ?? 0), averageCost: Number(b?.average_cost ?? 0), value: Number(b?.value ?? 0),
        })
      }
    }
    return result
  }, [balances, stockedIds, articles, organizations, selectedOrgId, units])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((r) =>
      (!q || r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)) &&
      (family === "all" || r.familyId === family) &&
      (!negativeOnly || r.quantity < 0))
  }, [rows, search, family, negativeOnly])

  const total = visible.reduce((s, r) => s + r.value, 0)
  const columns = showCompany ? 7 : 6

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <Input className="w-[260px]" placeholder="Rechercher par code ou nom..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={family} onValueChange={setFamily}>
          <SelectTrigger className="w-[220px]"><SelectValue placeholder="Toutes les familles" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toutes les familles</SelectItem>
            {families.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={negativeOnly} onChange={(e) => setNegativeOnly(e.target.checked)} />
          Négatif uniquement
        </label>
      </div>
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {(balances === null || loading) && !error ? (
        <div className="text-muted-foreground">Chargement...</div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Article</TableHead>
              <TableHead>Famille</TableHead>
              {showCompany && <TableHead>Société</TableHead>}
              <TableHead className="text-right">Quantité</TableHead>
              <TableHead className="text-right">Coût moyen</TableHead>
              <TableHead className="text-right">Valeur</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 && (
              <TableRow><TableCell colSpan={columns} className="text-center text-muted-foreground">Aucun article en stock</TableCell></TableRow>
            )}
            {visible.map((r) => {
              const f = families.find((x) => x.id === r.familyId)
              return (
                <TableRow
                  key={r.key}
                  className={`cursor-pointer ${r.quantity < 0 ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-muted/50"}`}
                  onClick={() => router.push(`/dashboard/stock?tab=mouvements&article=${r.articleId}`)}
                >
                  <TableCell>{r.code}</TableCell>
                  <TableCell>{r.name}</TableCell>
                  <TableCell>{f ? f.name : "-"}</TableCell>
                  {showCompany && <TableCell>{organizationName(organizations.find((o) => o.id === r.orgId))}</TableCell>}
                  <TableCell className="text-right">
                    {formatQuantity(r.quantity)} {r.unit}
                    {r.quantity < 0 && <Badge className="ml-2" variant="outline">Négatif</Badge>}
                  </TableCell>
                  <TableCell className="text-right">{money(r.averageCost)}</TableCell>
                  <TableCell className="text-right">{money(r.value)}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={columns - 1} className="text-right font-medium">Valeur totale</TableCell>
              <TableCell className="text-right font-medium">{money(total)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      )}
    </div>
  )
}
