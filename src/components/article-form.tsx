"use client"

// The article form shared by the add and edit screens.
import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { useArticlesStore } from "@/contexts/articles-store"
import { useUser } from "@/contexts/user-context"
import { createCategory, createFamily, createUnit, type ArticleTaxRef, type ArticleWithTaxes } from "@/lib/supabase/articles"
import { frLabel, organizationName } from "@/lib/labels"
import { errorMessage } from "@/lib/errors"
import type { ArticleCategory, Insert, Tax, TaxFlow } from "@/types/database"

const SHARED = "__shared__"
const NONE = "__none__"

export type ArticleFormState = {
  code: string
  name: string
  category_id: string
  family_id: string
  base_unit_id: string
  scope: string                 // SHARED or a company id
  taxes: ArticleTaxRef[]
  consigned: boolean            // a deposit is charged on this article
  ownership: string             // consigned only: own / supplier
  deposit_amount: string        // consigned only
  accounts: AccountOverrides    // empty = the category's account
}

// The four accounts a category holds; the article may override each one.
export const ACCOUNT_SLOTS = [
  { key: "sales_account_number", label: "Ventes" },
  { key: "purchases_account_number", label: "Achats" },
  { key: "stock_account_number", label: "Stock" },
  { key: "variation_account_number", label: "Variation de stock" },
] as const
export type AccountSlot = (typeof ACCOUNT_SLOTS)[number]["key"]
type AccountOverrides = Record<AccountSlot, string>
const emptyAccounts = (): AccountOverrides => ({
  sales_account_number: "", purchases_account_number: "", stock_account_number: "", variation_account_number: "",
})

export function emptyArticleForm(opts: { unitId?: string; scope?: string; taxes?: ArticleTaxRef[] } = {}): ArticleFormState {
  return {
    code: "", name: "", category_id: "", family_id: NONE,
    base_unit_id: opts.unitId ?? "", scope: opts.scope ?? SHARED, taxes: opts.taxes ?? [],
    consigned: false, ownership: "own", deposit_amount: "", accounts: emptyAccounts(),
  }
}

export function articleToForm(a: ArticleWithTaxes): ArticleFormState {
  return {
    code: a.code,
    name: a.name,
    category_id: a.category_id,
    family_id: a.family_id ?? NONE,
    base_unit_id: a.base_unit_id,
    scope: a.organization_id ?? SHARED,
    taxes: a.taxes,
    consigned: a.deposit_amount != null,
    ownership: a.ownership ?? "own",
    deposit_amount: a.deposit_amount?.toString() ?? "",
    accounts: {
      sales_account_number: a.sales_account_number ?? "",
      purchases_account_number: a.purchases_account_number ?? "",
      stock_account_number: a.stock_account_number ?? "",
      variation_account_number: a.variation_account_number ?? "",
    },
  }
}

const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")))

const text = (s: string) => (s.trim() === "" ? null : s.trim())

// The columns to save. The deposit fields are cleared when the article is
// not consigned (the database checks: no ownership without a deposit).
export function formToArticle(f: ArticleFormState): Omit<Insert<"articles">, "tenant_id"> {
  return {
    code: f.code.trim(),
    name: f.name.trim(),
    category_id: f.category_id,
    family_id: f.family_id === NONE ? null : f.family_id,
    base_unit_id: f.base_unit_id,
    organization_id: f.scope === SHARED ? null : f.scope,
    ownership: f.consigned ? f.ownership : null,
    deposit_amount: f.consigned ? num(f.deposit_amount) : null,
    sales_account_number: text(f.accounts.sales_account_number),
    purchases_account_number: text(f.accounts.purchases_account_number),
    stock_account_number: text(f.accounts.stock_account_number),
    variation_account_number: text(f.accounts.variation_account_number),
  }
}

export function validateArticleForm(f: ArticleFormState): string | null {
  if (!f.code.trim()) return "Le code est requis"
  if (!f.name.trim()) return "La désignation est requise"
  if (!f.base_unit_id) return "L'unité est requise"
  if (!f.category_id) return "La catégorie comptable est requise"
  if (f.consigned && num(f.deposit_amount) == null) return "Le montant de la consigne est requis"
  return null
}

// The account an article posts to for a slot: its own, else its category's.
export function effectiveAccount(
  article: Partial<Record<AccountSlot, string | null>>, category: ArticleCategory | undefined, slot: AccountSlot,
): string | null {
  return article[slot] || category?.[slot] || null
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
  const { units, taxes, families, categories, addFamily, addUnit, saveCategory } = useArticlesStore()
  const { organizations } = useUser()
  const set = <K extends keyof ArticleFormState>(key: K, value: ArticleFormState[K]) => setForm({ ...form, [key]: value })
  const [newFamily, setNewFamily] = useState<string | null>(null)
  const [familyError, setFamilyError] = useState<string | null>(null)
  const [newUnit, setNewUnit] = useState<string | null>(null)
  const [unitError, setUnitError] = useState<string | null>(null)
  // A new group category starts as a copy of an existing one.
  const [newCategory, setNewCategory] = useState<{ name: string; from: string } | null>(null)
  const [categoryError, setCategoryError] = useState<string | null>(null)
  const category = categories.find((c) => c.id === form.category_id)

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

  const pickCategory = (id: string) => {
    const c = categories.find((x) => x.id === id)
    // An "emballage consigné" category ticks the deposit box; the box decides.
    setForm({ ...form, category_id: id, consigned: form.consigned || c?.code === "returnable" })
  }

  const saveNewCategory = async () => {
    if (!newCategory?.name.trim() || !tenantId) return
    setCategoryError(null)
    try {
      const base = categories.find((c) => c.id === newCategory.from)
      const name = newCategory.name.trim()
      const c = await createCategory({
        tenant_id: tenantId, code: toCode(name).toLowerCase(), labels: { fr: name },
        conventions: base?.conventions ?? ["TN"],
        sales_account_number: base?.sales_account_number ?? null,
        purchases_account_number: base?.purchases_account_number ?? null,
        stock_account_number: base?.stock_account_number ?? null,
        variation_account_number: base?.variation_account_number ?? null,
      })
      saveCategory(c)
      setForm({ ...form, category_id: c.id })
      setNewCategory(null)
    } catch (err) {
      setCategoryError(errorMessage(err))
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
              <Label>Catégorie comptable *</Label>
              {newCategory === null ? (
                <Select value={form.category_id} onValueChange={(v) => (v === "__new__" ? setNewCategory({ name: "", from: form.category_id }) : pickCategory(v))}>
                  <SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => <SelectItem key={c.id} value={c.id}>{frLabel(c.labels, c.code)}</SelectItem>)}
                    <SelectItem value="__new__">+ Nouvelle catégorie...</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <div className="grid gap-1">
                  <div className="flex gap-1">
                    <Input autoFocus value={newCategory.name} placeholder="ex. Boisson" onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })} />
                    <Button type="button" size="sm" onClick={saveNewCategory}>OK</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setNewCategory(null)}>✕</Button>
                  </div>
                  <Select value={newCategory.from} onValueChange={(v) => setNewCategory({ ...newCategory, from: v })}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Copier les comptes de..." /></SelectTrigger>
                    <SelectContent>
                      {categories.map((c) => <SelectItem key={c.id} value={c.id}>Copie de {frLabel(c.labels, c.code)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {categoryError && <p className="text-xs text-destructive">{categoryError}</p>}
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

      <Card>
        <CardHeader><CardTitle>Consigne</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.consigned} onChange={(e) => set("consigned", e.target.checked)} />
            Article consigné (le client paie une consigne, remboursée au retour)
          </label>
          {form.consigned && (
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Montant de la consigne (DT) *</Label>
                <Input inputMode="decimal" value={form.deposit_amount} onChange={(e) => set("deposit_amount", e.target.value)} />
              </div>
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
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Comptes</CardTitle>
          <CardDescription>
            Vides = ceux de la catégorie{category ? ` « ${frLabel(category.labels, category.code)} »` : ""}. À remplir seulement pour un compte propre à cet article.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-4 gap-4">
          {ACCOUNT_SLOTS.map((slot) => (
            <div key={slot.key} className="grid gap-2">
              <Label>{slot.label}</Label>
              <Input
                value={form.accounts[slot.key]}
                placeholder={category?.[slot.key] ?? "—"}
                onChange={(e) => set("accounts", { ...form.accounts, [slot.key]: e.target.value })}
              />
            </div>
          ))}
        </CardContent>
      </Card>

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
