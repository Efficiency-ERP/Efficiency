"use client"

import { use, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Trash2 } from "lucide-react"
import { useUser } from "@/contexts/user-context"
import { useArticlesStore } from "@/contexts/articles-store"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { confirmAction } from "@/components/confirm-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { currentItems } from "@/components/article-prices-card"
import { PriceInput, emptyPrice } from "@/components/price-input"
import { toHt, toTtc, ttcFactor } from "@/lib/pricing"
import {
  deletePriceList, deletePriceListItem, getPriceList, getPriceListItems, savePriceList, savePriceListItem,
} from "@/lib/supabase/articles"
import { errorMessage } from "@/lib/errors"
import { formatAmount, organizationName } from "@/lib/labels"
import type { PriceList, PriceListItem } from "@/types/database"

const today = () => new Date().toISOString().slice(0, 10)

export default function PriceListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { organizations, roles } = useUser()
  const { articles, taxes } = useArticlesStore()
  const [list, setList] = useState<PriceList | null>(null)
  const [items, setItems] = useState<PriceListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [form, setForm] = useState({ article: "", min: "1", from: today() })
  const [price, setPrice] = useState(emptyPrice())
  const [search, setSearch] = useState("")
  const [showHistory, setShowHistory] = useState(false)

  useEffect(() => {
    Promise.all([getPriceList(id), getPriceListItems({ priceListId: id })])
      .then(([l, i]) => { setList(l); setName(l?.name ?? ""); setItems(i) })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [id])

  // Articles this company can sell: shared ones and its own.
  const available = useMemo(() => articles.filter((a) =>
    a.active && (a.organization_id === null || a.organization_id === list?.organization_id)), [articles, list])

  const rows = useMemo(() => {
    const byArticle = new Map<string, PriceListItem[]>()
    for (const i of items) byArticle.set(i.article_id, [...(byArticle.get(i.article_id) ?? []), i])
    return available
      .filter((a) => !search || a.code.toLowerCase().includes(search.toLowerCase()) || a.name.toLowerCase().includes(search.toLowerCase()))
      .map((a) => {
        const all = byArticle.get(a.id) ?? []
        return { article: a, current: currentItems(all), history: all }
      })
  }, [available, items, search])

  if (loading) return <div className="text-muted-foreground">Chargement...</div>
  if (!list) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Tarif introuvable</h2>
      <Button variant="outline" onClick={() => router.push("/dashboard/price-lists")}>Retour aux tarifs</Button>
    </div>
  )

  const company = organizations.find((o) => o.id === list.organization_id)
  const canEdit = roles[list.organization_id] === "admin" || roles[list.organization_id] === "member"
  const missing = rows.filter((r) => r.current.length === 0).length

  const run = async (fn: () => Promise<void>) => {
    setError(null)
    try { await fn() } catch (err) { setError(errorMessage(err)) }
  }

  const saveHeader = (patch: Partial<PriceList>) => run(async () => {
    const saved = await savePriceList({
      id: list.id, organization_id: list.organization_id, currency: list.currency,
      name: patch.name ?? list.name, is_default: patch.is_default ?? list.is_default,
    })
    setList(saved)
  })

  const factorOf = (articleId: string) => {
    const a = articles.find((x) => x.id === articleId)
    return a ? ttcFactor(a.taxes, taxes) : 1
  }

  const addPrice = () => run(async () => {
    const ht = toHt(price.text, price.includesTax, factorOf(form.article))
    const m = Number(form.min.replace(",", "."))
    if (!form.article || ht === null || ht < 0 || !(m > 0)) { setError("Choisissez un article et saisissez un prix"); return }
    const saved = await savePriceListItem({ price_list_id: list.id, article_id: form.article, price: ht, min_quantity: m, valid_from: form.from })
    setItems((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)])
    setForm({ ...form, article: "" })
    setPrice({ ...price, text: "" })
  })

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{list.name}</h1>
          <div className="mt-2 flex gap-2">
            <Badge variant="outline">{organizationName(company)}</Badge>
            {list.is_default && <Badge variant="secondary">Par défaut</Badge>}
            <Badge variant="outline">{list.currency}</Badge>
          </div>
        </div>
        <Button variant="outline" onClick={() => router.push("/dashboard/price-lists")}>Retour aux tarifs</Button>
      </div>

      {canEdit && (
        <Card>
          <CardHeader><CardTitle>Réglages</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Input className="max-w-xs" value={name} onChange={(e) => setName(e.target.value)} />
            <Button size="sm" variant="outline" onClick={() => saveHeader({ name: name.trim() })} disabled={!name.trim() || name === list.name}>Renommer</Button>
            {!list.is_default && (
              <Button size="sm" variant="outline" onClick={() => saveHeader({ is_default: true })}>Marquer par défaut</Button>
            )}
            <Button size="sm" variant="ghost" className="ml-auto text-destructive"
              onClick={() => run(async () => {
                if (!(await confirmAction("Supprimer ce tarif et tous ses prix ?"))) return
                await deletePriceList(list.id)
                router.push("/dashboard/price-lists")
              })}>
              Supprimer le tarif
            </Button>
          </CardContent>
        </Card>
      )}

      {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
      {missing > 0 && (
        <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">{missing} article(s) sans prix dans ce tarif.</div>
      )}

      {canEdit && (
        <div className="flex flex-wrap items-start gap-2">
          <Select value={form.article} onValueChange={(v) => setForm({ ...form, article: v })}>
            <SelectTrigger className="w-[300px]"><SelectValue placeholder="Article" /></SelectTrigger>
            <SelectContent>
              {available.map((a) => <SelectItem key={a.id} value={a.id}>{a.code} — {a.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <PriceInput value={price} onChange={setPrice} factor={factorOf(form.article)} />
          <Input className="w-[90px]" inputMode="decimal" title="À partir de la quantité" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} />
          <Input className="w-[150px]" type="date" title="Valable à partir du" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
          <Button size="sm" onClick={addPrice}>Nouveau prix</Button>
        </div>
      )}

      <div className="flex items-center gap-4">
        <Input className="max-w-sm" placeholder="Rechercher un article..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={showHistory} onChange={(e) => setShowHistory(e.target.checked)} />
          Afficher l&apos;historique et les prix futurs
        </label>
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Article</TableHead>
              <TableHead>Prix en vigueur</TableHead>
              {showHistory && <TableHead>Tous les prix</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ article, current, history }) => (
              <TableRow key={article.id}>
                <TableCell>{article.code}</TableCell>
                <TableCell>{article.name}</TableCell>
                <TableCell>
                  {current.length === 0
                    ? <span className="text-amber-700">Sans prix</span>
                    : current.map((i) => (
                      <div key={i.id}>
                        {formatAmount(i.price)} HT
                        <span className="text-muted-foreground"> · {formatAmount(toTtc(i.price, factorOf(article.id)))} TTC</span>
                        {i.min_quantity > 1 ? ` dès ${i.min_quantity}` : ""}
                      </div>
                    ))}
                </TableCell>
                {showHistory && (
                  <TableCell className="text-sm">
                    {history.map((i) => (
                      <div key={i.id} className="flex items-center gap-2">
                        <span>{new Date(i.valid_from).toLocaleDateString("fr-TN")} · {formatAmount(i.price)}{i.min_quantity > 1 ? ` dès ${i.min_quantity}` : ""}</span>
                        {canEdit && (
                          <Button variant="ghost" size="icon" className="h-6 w-6" aria-label="Supprimer ce prix"
                            onClick={() => run(async () => { await deletePriceListItem(i.id); setItems((prev) => prev.filter((x) => x.id !== i.id)) })}>
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    ))}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
