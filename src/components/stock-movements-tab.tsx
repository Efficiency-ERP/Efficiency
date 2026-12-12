"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { formatQuantity } from "@/components/stock-levels-tab"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useArticlesStore } from "@/contexts/articles-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { docHref, documentNumber, money } from "@/lib/documents/kinds"
import { errorMessage } from "@/lib/errors"
import {
  STOCK_PAGE_SIZE, getStockedArticleIds, listStockMovements, type ListedMovement,
} from "@/lib/supabase/documents"

const REASON_LABELS: Record<string, string> = {
  sale: "Vente",
  purchase: "Achat",
  client_return: "Retour client",
  supplier_return: "Retour fournisseur",
  correction: "Ajustement",
  returnable_back: "Retour casiers",
  production: "Production",
  opening: "Ouverture",
}

// A cancelled document is reversed by movements against the direction of its line.
function isReversal(m: ListedMovement): boolean {
  if (m.document?.status !== "cancelled") return false
  const direction = m.line?.direction
  return (direction === "out" && Number(m.quantity) > 0) || (direction === "in" && Number(m.quantity) < 0)
}

function reasonLabel(m: ListedMovement): string {
  if (isReversal(m)) return `Annulation de ${m.document ? documentNumber(m.document) : ""}`.trim()
  return REASON_LABELS[m.reason] ?? m.reason
}

export function StockMovementsTab({ initialArticleId }: { initialArticleId: string | null }) {
  const router = useRouter()
  const { articles } = useArticlesStore()
  const { selectedOrgId } = useOrganizationSelection()
  const articleId = initialArticleId
  const [stockedIds, setStockedIds] = useState<Set<string> | null>(null)
  const [reason, setReason] = useState("all")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [pageState, setPageState] = useState({ key: "", page: 0 })
  const [result, setResult] = useState<{ key: string; rows: ListedMovement[]; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const filterKey = [selectedOrgId, articleId, reason, from, to].join("|")
  const page = pageState.key === filterKey ? pageState.page : 0

  useEffect(() => {
    getStockedArticleIds().then(setStockedIds).catch(() => setStockedIds(new Set()))
  }, [])

  const key = `${filterKey}|${page}`
  useEffect(() => {
    let cancelled = false
    listStockMovements({
      organizationId: selectedOrgId === "all" ? null : selectedOrgId,
      articleId, reason: reason === "all" ? null : reason,
      from: from || null, to: to || null, page,
    })
      .then((r) => { if (!cancelled) { setError(null); setResult({ key, ...r }) } })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, "Le chargement a échoué")) })
    return () => { cancelled = true }
  }, [key, selectedOrgId, articleId, reason, from, to, page])

  const options = useMemo(
    () => articles.filter((a) => stockedIds?.has(a.id) || a.id === articleId),
    [articles, stockedIds, articleId],
  )

  const setArticle = (value: string) =>
    router.replace(value === "all" ? "/dashboard/stock?tab=mouvements" : `/dashboard/stock?tab=mouvements&article=${value}`)

  const loading = result?.key !== key && !error
  const rows = result?.rows ?? []
  const total = result?.total ?? 0
  const lastPage = Math.max(0, Math.ceil(total / STOCK_PAGE_SIZE) - 1)
  const goto = (p: number) => setPageState({ key: filterKey, page: p })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <Select value={articleId ?? "all"} onValueChange={setArticle}>
          <SelectTrigger className="w-[280px]"><SelectValue placeholder="Tous les articles" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les articles</SelectItem>
            {options.map((a) => <SelectItem key={a.id} value={a.id}>{a.code} — {a.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={reason} onValueChange={setReason}>
          <SelectTrigger className="w-[200px]"><SelectValue placeholder="Tous les motifs" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les motifs</SelectItem>
            {Object.entries(REASON_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm">
          Du <Input type="date" className="w-[160px]" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          Au <Input type="date" className="w-[160px]" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {loading && !result ? (
        <div className="text-muted-foreground">Chargement...</div>
      ) : (
        <Table className={loading ? "opacity-60" : undefined}>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Document</TableHead>
              <TableHead>Article</TableHead>
              <TableHead>Motif</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead className="text-right">Quantité</TableHead>
              <TableHead className="text-right">Coût unitaire</TableHead>
              <TableHead className="text-right">Valeur</TableHead>
              <TableHead className="text-right">Quantité après</TableHead>
              <TableHead className="text-right">Coût moyen après</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground">Aucun mouvement</TableCell></TableRow>
            )}
            {rows.map((m) => {
              const q = Number(m.quantity)
              return (
                <TableRow key={m.id}>
                  <TableCell>{m.date}</TableCell>
                  <TableCell>
                    {m.document
                      ? <Link className="underline hover:no-underline" href={docHref(m.document)}>{documentNumber(m.document)}</Link>
                      : "-"}
                  </TableCell>
                  <TableCell>{m.article ? `${m.article.code} — ${m.article.name}` : "-"}</TableCell>
                  <TableCell>{reasonLabel(m)}</TableCell>
                  <TableCell>{m.contact?.display_name || m.contact?.legal_name || "-"}</TableCell>
                  <TableCell className={`text-right ${q >= 0 ? "text-green-700" : "text-red-700"}`}>
                    {q >= 0 ? "+" : ""}{formatQuantity(q)} <span className="text-xs">{q >= 0 ? "Entrée" : "Sortie"}</span>
                  </TableCell>
                  <TableCell className="text-right">{money(m.unit_cost)}</TableCell>
                  <TableCell className="text-right">{money(m.value)}</TableCell>
                  <TableCell className="text-right">{formatQuantity(Number(m.quantity_after))}</TableCell>
                  <TableCell className="text-right">{money(m.average_cost_after)}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">{total} mouvement(s)</span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => goto(page - 1)}>Précédent</Button>
          <span>Page {page + 1} / {lastPage + 1}</span>
          <Button variant="outline" size="sm" disabled={page >= lastPage} onClick={() => goto(page + 1)}>Suivant</Button>
        </div>
      </div>
    </div>
  )
}
