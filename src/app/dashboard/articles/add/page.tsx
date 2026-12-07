"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { createArticle, getPriceLists, savePriceListItem } from "@/lib/supabase/articles"
import { useArticlesStore } from "@/contexts/articles-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { useUser } from "@/contexts/user-context"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ArticleFormFields, emptyArticleForm, formToArticle, validateArticleForm,
} from "@/components/article-form"
import { errorMessage } from "@/lib/errors"
import { organizationName } from "@/lib/labels"
import type { PriceList } from "@/types/database"
import { PriceInput, emptyPrice } from "@/components/price-input"
import { toHt, ttcFactor } from "@/lib/pricing"

export default function AddArticlePage() {
  const router = useRouter()
  const { selectedOrgId } = useOrganizationSelection()
  const { organizations } = useUser()
  const { addArticle, units, taxes, categories, loading: storeLoading } = useArticlesStore()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [priceLists, setPriceLists] = useState<PriceList[]>([])
  const [price, setPrice] = useState(emptyPrice())

  // Defaults: unit (C62), VAT 19 % on both flows, shared across the group.
  // Filled in once the lists are loaded, without touching what was typed
  // (adding a unit or a family must not reset the form).
  const [form, setForm] = useState(emptyArticleForm())
  const defaultsApplied = useRef(false)
  useEffect(() => {
    if (defaultsApplied.current || units.length === 0 || taxes.length === 0 || categories.length === 0) return
    defaultsApplied.current = true
    const vat19 = taxes.find((t) => t.code === "TN-TVA-19")
    setForm((f) => ({
      ...f,
      base_unit_id: f.base_unit_id || units.find((u) => u.code === "C62")?.id || "",
      category_id: f.category_id || categories.find((c) => c.tenant_id === null && c.code === "merchandise")?.id || "",
      taxes: f.taxes.length ? f.taxes : vat19 ? [{ tax_id: vat19.id, flow: "sales" }, { tax_id: vat19.id, flow: "purchases" }] : [],
    }))
  }, [units, taxes, categories])

  useEffect(() => {
    getPriceLists().then(setPriceLists).catch((err) => console.error(err))
  }, [])

  const company = organizations.find((o) => o.id === selectedOrgId)
  const tenantId = company?.tenant_id ?? organizations[0]?.tenant_id
  const defaultList = priceLists.find((p) => p.organization_id === selectedOrgId && p.is_default)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = validateArticleForm(form)
    if (problem) { setError(problem); return }
    if (!tenantId) { setError("Aucune société disponible"); return }

    setLoading(true)
    setError(null)
    try {
      const created = await createArticle({ ...formToArticle(form), tenant_id: tenantId }, form.taxes)
      const ht = toHt(price.text, price.includesTax, ttcFactor(form.taxes, taxes))
      if (defaultList && ht !== null) {
        await savePriceListItem({ price_list_id: defaultList.id, article_id: created.id, price: ht })
      }
      addArticle(created)
      router.push(`/dashboard/articles/${created.id}`)
    } catch (err) {
      console.error(err)
      setError(errorMessage(err, "Échec de la création de l'article"))
    } finally {
      setLoading(false)
    }
  }

  if (storeLoading) return <div className="text-muted-foreground">Chargement...</div>

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">Ajouter un article</h1>
      <form onSubmit={handleSubmit} className="space-y-6">
        <ArticleFormFields form={form} setForm={setForm} tenantId={tenantId} />
        <Card>
          <CardHeader><CardTitle>Prix de vente</CardTitle></CardHeader>
          <CardContent>
            {defaultList ? (
              <div className="grid gap-2">
                <Label>Prix — {defaultList.name} ({organizationName(company)})</Label>
                <PriceInput value={price} onChange={setPrice} factor={ttcFactor(form.taxes, taxes)} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {selectedOrgId === "all"
                  ? "Les prix sont fixés par société, dans ses tarifs. Choisissez une société dans le sélecteur pour saisir un prix ici, ou ajoutez-le ensuite depuis la fiche de l'article."
                  : "Cette société n'a pas de tarif par défaut : le prix pourra être ajouté depuis Articles › Tarifs."}
              </p>
            )}
          </CardContent>
        </Card>
        {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        <div className="flex gap-4">
          <Button type="submit" disabled={loading}>{loading ? "Enregistrement..." : "Enregistrer l'article"}</Button>
          <Button type="button" variant="outline" onClick={() => router.back()}>Annuler</Button>
        </div>
      </form>
    </div>
  )
}
