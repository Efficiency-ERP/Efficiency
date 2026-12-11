"use client"

// The prices of one article in every price list of the visible companies.
// A new price is a new row from its start date; older rows stay as history.
import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useUser } from "@/contexts/user-context"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useArticlesStore } from "@/contexts/articles-store"
import { PriceInput, emptyPrice } from "@/components/price-input"
import { toHt, toTtc, ttcFactor } from "@/lib/pricing"
import {
  getPriceListItems, getPriceLists, savePriceListItem, type ArticleWithTaxes,
} from "@/lib/supabase/articles"
import { errorMessage } from "@/lib/errors"
import { formatAmount, organizationName } from "@/lib/labels"
import type { PriceList, PriceListItem } from "@/types/database"

const today = () => new Date().toISOString().slice(0, 10)

// The price in force today for each quantity step: the latest start date
// on or before today.
export function currentItems(items: PriceListItem[]): PriceListItem[] {
  const best = new Map<number, PriceListItem>()
  for (const i of items) {
    if (i.valid_from > today()) continue
    const cur = best.get(i.min_quantity)
    if (!cur || i.valid_from > cur.valid_from) best.set(i.min_quantity, i)
  }
  return [...best.values()].sort((a, b) => a.min_quantity - b.min_quantity)
}

export function ArticlePricesCard({ article }: { article: ArticleWithTaxes }) {
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const { taxes } = useArticlesStore()
  const factor = ttcFactor(article.taxes, taxes)
  const [price, setPrice] = useState(emptyPrice())
  const [lists, setLists] = useState<PriceList[]>([])
  const [items, setItems] = useState<PriceListItem[]>([])
  const [form, setForm] = useState({ list: "", min: "1", from: today() })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    Promise.all([getPriceLists(), getPriceListItems({ articleId: article.id })])
      .then(([l, i]) => { setLists(l); setItems(i) })
      .catch((err) => setError(errorMessage(err)))
  }, [article.id])

  // Company-only articles are priced by their company only.
  const companies = organizations.filter((o) =>
    (selectedOrgId === "all" || o.id === selectedOrgId) &&
    (article.organization_id === null || article.organization_id === o.id))
  const visibleLists = lists.filter((l) => companies.some((o) => o.id === l.organization_id))
  const editableLists = visibleLists.filter((l) => roles[l.organization_id] === "admin" || roles[l.organization_id] === "member")

  const add = async () => {
    const ht = toHt(price.text, price.includesTax, factor)
    const min = Number(form.min.replace(",", "."))
    if (!form.list || ht === null || ht < 0 || !(min > 0)) {
      setError("Choisissez un tarif et saisissez un prix")
      return
    }
    setSaving(true)
    setError(null)
    try {
      const saved = await savePriceListItem({
        price_list_id: form.list, article_id: article.id, price: ht, min_quantity: min, valid_from: form.from,
      })
      setItems((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)])
      setPrice({ ...price, text: "" })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle>Prix de vente</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        {companies.map((o) => {
          const companyLists = visibleLists.filter((l) => l.organization_id === o.id)
          const hasDefaultPrice = companyLists.some((l) => l.is_default && currentItems(items.filter((i) => i.price_list_id === l.id)).length > 0)
          return (
            <div key={o.id} className="space-y-2 rounded-md border p-3">
              <div className="font-medium">{organizationName(o)}</div>
              {!hasDefaultPrice && (
                <div className="rounded-md bg-amber-50 p-2 text-amber-800">
                  Pas de prix dans le tarif par défaut : il faudra le saisir sur chaque vente.
                </div>
              )}
              {companyLists.map((l) => {
                const current = currentItems(items.filter((i) => i.price_list_id === l.id))
                if (current.length === 0) return null
                return (
                  <div key={l.id} className="flex flex-wrap items-center gap-2">
                    <span>{l.name}</span>
                    {l.is_default && <Badge variant="secondary">Par défaut</Badge>}
                    <span className="text-muted-foreground">:</span>
                    {current.map((i) => (
                      <span key={i.id}>
                        {formatAmount(i.price)} HT · {formatAmount(toTtc(i.price, factor))} TTC{i.min_quantity > 1 ? ` dès ${i.min_quantity}` : ""}
                        <span className="text-muted-foreground"> (depuis le {new Date(i.valid_from).toLocaleDateString("fr-TN")})</span>
                      </span>
                    ))}
                  </div>
                )
              })}
              {companyLists.length === 0 && <p className="text-muted-foreground">Aucun tarif pour cette société.</p>}
            </div>
          )
        })}
        {editableLists.length > 0 && (
          <div className="flex flex-wrap items-start gap-2">
            <Select value={form.list} onValueChange={(v) => setForm({ ...form, list: v })}>
              <SelectTrigger className="w-[260px]"><SelectValue placeholder="Tarif" /></SelectTrigger>
              <SelectContent>
                {editableLists.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name} — {organizationName(organizations.find((o) => o.id === l.organization_id))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <PriceInput value={price} onChange={setPrice} factor={factor} />
            <Input className="w-[90px]" inputMode="decimal" title="À partir de la quantité" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} />
            <Input className="w-[150px]" type="date" title="Valable à partir du" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
            <Button size="sm" onClick={add} disabled={saving}>Nouveau prix</Button>
          </div>
        )}
        {error && <div className="rounded-md bg-destructive/10 p-2 text-destructive">{error}</div>}
      </CardContent>
    </Card>
  )
}
