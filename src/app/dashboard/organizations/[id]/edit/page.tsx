"use client"

import { use, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Plus, Trash2 } from "lucide-react"
import { useContactsStore } from "@/contexts/contacts-store"
import { useUser } from "@/contexts/user-context"
import { updateOrganization } from "@/lib/supabase/contacts"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { createClient } from "@/lib/supabase/client"
import { errorMessage } from "@/lib/errors"
import { VAT_STATUS_LABELS, organizationName } from "@/lib/labels"
import type { Contact, Json, OrganizationSettings, OrganizationWithContact } from "@/types/database"

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]

type WithholdingCategory = { code: string; label: string; rate: string }

type FormState = {
  legal_name: string
  trade_name: string
  tax_id: string
  registry_id: string
  legal_form: string
  address: string
  phone: string
  email: string
  vat_status: string
  stamp_duty: boolean
  base_currency: string
  fiscal_year_start: string
  start_date: string            // yyyy-mm (first day of the month is stored)
  exchange_rate_rule: string
  sales_terms: string
  delivery_print: string
  deposits_enabled: boolean
  withholding_enabled: boolean
  withholding_threshold: string
  withholding_categories: WithholdingCategory[]
}

function toForm(o: OrganizationWithContact): FormState {
  const s = (o.settings ?? {}) as OrganizationSettings
  return {
    legal_name: o.contact.legal_name,
    trade_name: o.contact.display_name === o.contact.legal_name ? "" : o.contact.display_name,
    tax_id: o.contact.tax_id ?? "",
    registry_id: o.contact.registry_id ?? "",
    legal_form: o.legal_form ?? "",
    address: o.contact.billing_address ?? "",
    phone: o.contact.phone ?? "",
    email: o.contact.email ?? "",
    vat_status: o.vat_status,
    stamp_duty: o.stamp_duty,
    base_currency: o.base_currency,
    fiscal_year_start: String(o.fiscal_year_start),
    start_date: o.start_date.slice(0, 7),
    exchange_rate_rule: o.exchange_rate_rule,
    sales_terms: s.sales_terms ?? "",
    delivery_print: s.delivery_print ?? "separate",
    deposits_enabled: s.deposits_enabled ?? false,
    withholding_enabled: s.withholding?.enabled ?? false,
    withholding_threshold: String(s.withholding?.threshold ?? 1000),
    withholding_categories: (s.withholding?.categories ?? []).map((c) => ({ ...c, rate: String(c.rate) })),
  }
}

const orNull = (s: string) => (s.trim() === "" ? null : s.trim())

export default function EditOrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { organizations, loading, updateOrganization: updateInStore, updateContact: updateContactInStore } = useContactsStore()
  const { roles, updateOrganization: updateInUser } = useUser()
  const organization = organizations.find((o) => o.id === id)
  const isAdmin = roles[id] === "admin"

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [form, setForm] = useState<FormState | null>(null)

  useEffect(() => {
    if (organization) setForm(toForm(organization))
  }, [organization])

  if (loading || (organization && !form)) return <div className="text-muted-foreground">Chargement...</div>
  if (!organization || !form) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Organisation introuvable</h2>
      <Button variant="outline" onClick={() => router.push("/dashboard/organizations")}>Retour aux organisations</Button>
    </div>
  )

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm({ ...form, [k]: v })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.legal_name.trim()) { setError("La raison sociale est requise"); return }
    setSaving(true)
    setError(null)
    try {
      const previous = (organization.settings ?? {}) as OrganizationSettings
      const settings: OrganizationSettings = {
        ...previous,
        sales_terms: form.sales_terms.trim(),
        delivery_print: form.delivery_print as "separate" | "combined",
        deposits_enabled: form.deposits_enabled,
        withholding: {
          enabled: form.withholding_enabled,
          threshold: Number(form.withholding_threshold.replace(",", ".")) || 0,
          categories: form.withholding_categories
            .filter((c) => c.code.trim())
            .map((c) => ({ code: c.code.trim(), label: c.label.trim(), rate: Number(c.rate.replace(",", ".")) || 0 })),
        },
      }
      // Identity lives on the company's contact; saved first, then the company.
      // A plain update: the contact's roles are not touched.
      const { data: contact, error: contactError } = await createClient()
        .from("contacts")
        .update({
          legal_name: form.legal_name.trim(),
          display_name: form.trade_name.trim() || form.legal_name.trim(),
          tax_id: orNull(form.tax_id),
          registry_id: orNull(form.registry_id),
          billing_address: orNull(form.address),
          phone: orNull(form.phone),
          email: orNull(form.email),
        })
        .eq("id", organization.contact_id)
        .select()
        .single()
      if (contactError) throw contactError
      const updated = await updateOrganization(id, {
        legal_form: orNull(form.legal_form),
        vat_status: form.vat_status,
        stamp_duty: form.stamp_duty,
        base_currency: form.base_currency,
        fiscal_year_start: Number(form.fiscal_year_start),
        start_date: `${form.start_date}-01`,
        exchange_rate_rule: form.exchange_rate_rule,
        settings: settings as unknown as NonNullable<Json>,
      })
      const merged: OrganizationWithContact = { ...updated, contact: contact as Contact }
      updateInStore(id, merged)
      updateContactInStore(contact.id, contact as Contact)
      updateInUser(merged)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      console.error(err)
      setError(errorMessage(err, "Échec de la mise à jour de l'organisation"))
    } finally {
      setSaving(false)
    }
  }

  const categories = form.withholding_categories

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">{organizationName(organization)}</h1>
      {!isAdmin && (
        <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">Seul un administrateur peut modifier cette société.</div>
      )}
      {!organization.contact.tax_id && (
        <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">Matricule fiscal manquant : il est imprimé sur les factures.</div>
      )}
      <form onSubmit={handleSubmit} className="space-y-6">
        <fieldset disabled={!isAdmin || saving} className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Identité</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <Field label="Raison sociale *"><Input value={form.legal_name} onChange={(e) => set("legal_name", e.target.value)} required /></Field>
                <Field label="Nom commercial"><Input value={form.trade_name} onChange={(e) => set("trade_name", e.target.value)} /></Field>
                <Field label="Matricule fiscal"><Input value={form.tax_id} onChange={(e) => set("tax_id", e.target.value)} /></Field>
                <Field label="Registre de commerce"><Input value={form.registry_id} onChange={(e) => set("registry_id", e.target.value)} /></Field>
                <Field label="Forme juridique"><Input value={form.legal_form} placeholder="SARL, SA, SUARL..." onChange={(e) => set("legal_form", e.target.value)} /></Field>
              </div>
              <p className="text-xs text-muted-foreground">Ces informations sont aussi la fiche contact de la société (visible par les sociétés du groupe).</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Coordonnées</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Field label="Adresse"><Input value={form.address} onChange={(e) => set("address", e.target.value)} /></Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Téléphone"><Input value={form.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
                <Field label="Email"><Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} /></Field>
              </div>
              <p className="text-xs text-muted-foreground">Le logo et les comptes bancaires imprimés arrivent avec les documents de vente.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Fiscalité et exercice</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-4">
              <Field label="Régime de TVA">
                <Select value={form.vat_status} onValueChange={(v) => set("vat_status", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(VAT_STATUS_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Droit de timbre sur les factures">
                <Select value={form.stamp_duty ? "yes" : "no"} onValueChange={(v) => set("stamp_duty", v === "yes")}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yes">Oui</SelectItem>
                    <SelectItem value="no">Non</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Devise de base">
                <Select value={form.base_currency} onValueChange={(v) => set("base_currency", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TND">TND — Dinar tunisien</SelectItem>
                    <SelectItem value="EUR">EUR — Euro</SelectItem>
                    <SelectItem value="USD">USD — Dollar</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Taux de change">
                <Select value={form.exchange_rate_rule} onValueChange={(v) => set("exchange_rate_rule", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="daily_bct">Cours BCT du jour</SelectItem>
                    <SelectItem value="monthly">Cours mensuel</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Début de l'exercice">
                <Select value={form.fiscal_year_start} onValueChange={(v) => set("fiscal_year_start", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {MONTHS.map((m, i) => <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Début d'utilisation de l'application">
                <Input type="month" value={form.start_date} onChange={(e) => set("start_date", e.target.value)} />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Ventes</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Field label="Conditions de vente (imprimées sur les documents)">
                <textarea
                  className="min-h-[80px] w-full rounded-md border bg-transparent px-3 py-2 text-sm"
                  value={form.sales_terms}
                  onChange={(e) => set("sales_terms", e.target.value)}
                />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Bons de livraison">
                  <Select value={form.delivery_print} onValueChange={(v) => set("delivery_print", v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="separate">Imprimés séparément</SelectItem>
                      <SelectItem value="combined">Regroupés avec la facture</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Consignes (emballages)">
                  <Select value={form.deposits_enabled ? "yes" : "no"} onValueChange={(v) => set("deposits_enabled", v === "yes")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="yes">Activées</SelectItem>
                      <SelectItem value="no">Désactivées</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Retenue à la source</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <Field label="Retenue à la source">
                  <Select value={form.withholding_enabled ? "yes" : "no"} onValueChange={(v) => set("withholding_enabled", v === "yes")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="yes">Appliquée</SelectItem>
                      <SelectItem value="no">Non appliquée</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Seuil (DT TTC)">
                  <Input inputMode="decimal" value={form.withholding_threshold} disabled={!form.withholding_enabled}
                    onChange={(e) => set("withholding_threshold", e.target.value)} />
                </Field>
              </div>
              {form.withholding_enabled && (
                <div className="space-y-2">
                  <Label>Catégories</Label>
                  {categories.map((c, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input className="w-[120px]" placeholder="Code" value={c.code}
                        onChange={(e) => set("withholding_categories", categories.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} />
                      <Input className="flex-1" placeholder="Libellé" value={c.label}
                        onChange={(e) => set("withholding_categories", categories.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                      <Input className="w-[90px]" inputMode="decimal" placeholder="Taux %" value={c.rate}
                        onChange={(e) => set("withholding_categories", categories.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} />
                      <Button type="button" variant="ghost" size="icon" aria-label="Supprimer"
                        onClick={() => set("withholding_categories", categories.filter((_, j) => j !== i))}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  <Button type="button" variant="outline" size="sm"
                    onClick={() => set("withholding_categories", [...categories, { code: "", label: "", rate: "" }])}>
                    <Plus className="mr-1 h-4 w-4" />Ajouter une catégorie
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </fieldset>

        {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        {saved && <div className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-700">Enregistré avec succès</div>}
        {isAdmin && (
          <div className="flex gap-4">
            <Button type="submit" disabled={saving}>{saving ? "Enregistrement..." : "Enregistrer"}</Button>
            <Button type="button" variant="outline" onClick={() => router.back()}>Annuler</Button>
          </div>
        )}
      </form>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid gap-2"><Label>{label}</Label>{children}</div>
}
