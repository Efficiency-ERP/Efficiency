"use client"

// The article form shared by the add and edit screens.
import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { useArticlesStore } from "@/contexts/articles-store"
import { useUser } from "@/contexts/user-context"
import { createFamily, createUnit, type ArticleTaxRef, type ArticleWithTaxes } from "@/lib/supabase/articles"
import { ARTICLE_NATURE_LABELS, frLabel, organizationName } from "@/lib/labels"
import { errorMessage } from "@/lib/errors"
import type { ArticleNature, Insert, Tax, TaxFlow } from "@/types/database"

const SHARED = "__shared__"
const NONE = "__none__"

export type ArticleFormState = {
  code: string
  name: string
  nature: ArticleNature
  family_id: string
  base_unit_id: string
  scope: string                 // SHARED or a company id
  taxes: ArticleTaxRef[]
  ownership: string             // returnable only: own / supplier
  deposit_amount: string        // returnable only
  recipe_mode: string           // finished product only
  markup_percent: string
  expense_account_number: string  // expense item only
}

export function emptyArticleForm(opts: { unitId?: string; scope?: string; taxes?: ArticleTaxRef[] } = {}): ArticleFormState {
  return {
    code: "", name: "", nature: "merchandise", family_id: NONE,
    base_unit_id: opts.unitId ?? "", scope: opts.scope ?? SHARED, taxes: opts.taxes ?? [],
    ownership: "own", deposit_amount: "", recipe_mode: "none", markup_percent: "", expense_account_number: "",
  }
}

export function articleToForm(a: ArticleWithTaxes): ArticleFormState {
  return {
    code: a.code,
    name: a.name,
    nature: a.nature as ArticleNature,
    family_id: a.family_id ?? NONE,
    base_unit_id: a.base_unit_id,
    scope: a.organization_id ?? SHARED,
    taxes: a.taxes,
    ownership: a.ownership ?? "own",
    deposit_amount: a.deposit_amount?.toString() ?? "",
    recipe_mode: a.recipe_mode,
    markup_percent: a.markup_percent?.toString() ?? "",
    expense_account_number: a.expense_account_number ?? "",
  }
}

const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")))

// The columns to save. Fields that only make sense for one nature are
// cleared for the others (the database checks the same rules).
export function formToArticle(f: ArticleFormState): Omit<Insert<"articles">, "tenant_id"> {
  return {
    code: f.code.trim(),
    name: f.name.trim(),
    nature: f.nature,
    family_id: f.family_id === NONE ? null : f.family_id,
    base_unit_id: f.base_unit_id,
    organization_id: f.scope === SHARED ? null : f.scope,
    ownership: f.nature === "returnable" ? f.ownership : null,
    deposit_amount: f.nature === "returnable" ? num(f.deposit_amount) : null,
    recipe_mode: f.nature === "finished_product" ? f.recipe_mode : "none",
    markup_percent: num(f.markup_percent),
    expense_account_number: f.nature === "expense_item" && f.expense_account_number.trim() ? f.expense_account_number.trim() : null,
  }
}

export function validateArticleForm(f: ArticleFormState): string | null {
  if (!f.code.trim()) return "Le code est requis"
  if (!f.name.trim()) return "La désignation est requise"
  if (!f.base_unit_id) return "L'unité est requise"
  return null
}

// Taxes that apply to a flow, VAT first.
export function taxesFor(taxes: Tax[], flow: TaxFlow): Tax[] {
  return taxes.filter((t) => t.applies_to === "both" || t.applies_to === flow)
}

export function ArticleFormFields({ form, setForm, tenantId }: {
  form: ArticleFormState
  setForm: (f: ArticleFormState) => void
  tenantId: string | undefined
}) {
  const { units, taxes, families, addFamily, addUnit } = useArticlesStore()
  const { organizations } = useUser()
  const set = <K extends keyof ArticleFormState>(key: K, value: ArticleFormState[K]) => setForm({ ...form, [key]: value })
  const [newFamily, setNewFamily] = useState<string | null>(null)
  const [familyError, setFamilyError] = useState<string | null>(null)
  const [newUnit, setNewUnit] = useState<string | null>(null)
  const [unitError, setUnitError] = useState<string | null>(null)

  const toggleTax = (tax_id: string, flow: TaxFlow) => {
    const has = form.taxes.some((t) => t.tax_id === tax_id && t.flow === flow)
    set("taxes", has
      ? form.taxes.filter((t) => !(t.tax_id === tax_id && t.flow === flow))
      : [...form.taxes, { tax_id, flow }])
  }

  // Codes are derived from the name: "Caisse 12" -> "CAISSE-12".
  const toCode = (name: string) =>
    name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20)

  // A group's own unit, next to the standard ones (pièce, kg, litre...).
  const saveUnit = async () => {
    if (!newUnit?.trim() || !tenantId) return
    setUnitError(null)
    try {
      const name = newUnit.trim()
      const u = await createUnit({ tenant_id: tenantId, code: toCode(name), labels: { fr: name } })
      addUnit(u)
      setForm({ ...form, base_unit_id: u.id })
      setNewUnit(null)
    } catch (err) {
      setUnitError(errorMessage(err))
    }
  }

  const saveFamily = async () => {
    if (!newFamily?.trim() || !tenantId) return
    setFamilyError(null)
    try {
      const name = newFamily.trim()
      const code = toCode(name)
      const f = await createFamily({ tenant_id: tenantId, code, name })
      addFamily(f)
      setForm({ ...form, family_id: f.id })
      setNewFamily(null)
    } catch (err) {
      setFamilyError(errorMessage(err))
    }
  }

  return (
    <>
      <Card>
        <CardHeader><CardTitle>Informations générales</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="code">Code *</Label>
              <Input id="code" value={form.code} onChange={(e) => set("code", e.target.value)} required />
            </div>
            <div className="col-span-2 grid gap-2">
              <Label htmlFor="name">Désignation *</Label>
              <Input id="name" value={form.name} onChange={(e) => set("name", e.target.value)} required />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="grid gap-2">
              <Label>Nature</Label>
              <Select value={form.nature} onValueChange={(v) => set("nature", v as ArticleNature)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(ARTICLE_NATURE_LABELS) as ArticleNature[]).map((n) => (
                    <SelectItem key={n} value={n}>{ARTICLE_NATURE_LABELS[n]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>Unité de base *</Label>
              {newUnit === null ? (
                <Select value={form.base_unit_id} onValueChange={(v) => (v === "__new__" ? setNewUnit("") : set("base_unit_id", v))}>
                  <SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger>
                  <SelectContent>
                    {units.map((u) => <SelectItem key={u.id} value={u.id}>{frLabel(u.labels, u.code)}</SelectItem>)}
                    <SelectItem value="__new__">+ Nouvelle unité...</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <div className="flex gap-1">
                  <Input autoFocus value={newUnit} placeholder="ex. Caisse, Bouteille" onChange={(e) => setNewUnit(e.target.value)} />
                  <Button type="button" size="sm" onClick={saveUnit}>OK</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setNewUnit(null)}>✕</Button>
                </div>
              )}
              {unitError && <p className="text-xs text-destructive">{unitError}</p>}
            </div>
            <div className="grid gap-2">
              <Label>Famille</Label>
              {newFamily === null ? (
                <Select value={form.family_id} onValueChange={(v) => (v === "__new__" ? setNewFamily("") : set("family_id", v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {families.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                    <SelectItem value="__new__">+ Nouvelle famille...</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <div className="flex gap-1">
                  <Input autoFocus value={newFamily} placeholder="Nom de la famille" onChange={(e) => setNewFamily(e.target.value)} />
                  <Button type="button" size="sm" onClick={saveFamily}>OK</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setNewFamily(null)}>✕</Button>
                </div>
              )}
              {familyError && <p className="text-xs text-destructive">{familyError}</p>}
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Disponible pour</Label>
            <Select value={form.scope} onValueChange={(v) => set("scope", v)}>
              <SelectTrigger className="w-[320px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={SHARED}>Toutes les sociétés du groupe</SelectItem>
                {organizations.map((o) => (
                  <SelectItem key={o.id} value={o.id}>Seulement {organizationName(o)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Le stock et les prix restent suivis par société, même pour un article partagé.</p>
          </div>
        </CardContent>
      </Card>

      {(form.nature === "returnable" || form.nature === "finished_product" || form.nature === "expense_item") && (
        <Card>
          <CardHeader><CardTitle>{ARTICLE_NATURE_LABELS[form.nature]}</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            {form.nature === "returnable" && (
              <>
                <div className="grid gap-2">
                  <Label>Propriété</Label>
                  <Select value={form.ownership} onValueChange={(v) => set("ownership", v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="own">À nous</SelectItem>
                      <SelectItem value="supplier">Au fournisseur</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label>Montant de la consigne (DT)</Label>
                  <Input inputMode="decimal" value={form.deposit_amount} onChange={(e) => set("deposit_amount", e.target.value)} />
                </div>
              </>
            )}
            {form.nature === "finished_product" && (
              <div className="grid gap-2">
                <Label>Recette</Label>
                <Select value={form.recipe_mode} onValueChange={(v) => set("recipe_mode", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Pas de recette</SelectItem>
                    <SelectItem value="on_sale">Consommée à la vente</SelectItem>
                    <SelectItem value="to_stock">Fabriquée vers le stock</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            {form.nature === "expense_item" && (
              <div className="grid gap-2">
                <Label>Compte de charge</Label>
                <Input value={form.expense_account_number} placeholder="ex. 6061" onChange={(e) => set("expense_account_number", e.target.value)} />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Taxes</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {(["sales", "purchases"] as TaxFlow[]).map((flow) => (
            <div key={flow} className="grid gap-2">
              <Label>{flow === "sales" ? "Taxes à la vente" : "Taxes à l'achat"}</Label>
              <div className="flex flex-wrap gap-2">
                {taxesFor(taxes, flow).map((t) => {
                  const on = form.taxes.some((x) => x.tax_id === t.id && x.flow === flow)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleTax(t.id, flow)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-sm transition-colors",
                        on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {frLabel(t.labels, t.code)}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  )
}
