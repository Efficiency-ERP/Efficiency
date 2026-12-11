"use client"

// "Conditions with this company": the terms a contact has with each company
// of the group (payment, price list, discount, status, VAT exemption...).
import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useUser } from "@/contexts/user-context"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { deleteContactTerms, getContactTerms, saveContactTerms } from "@/lib/supabase/contacts"
import { getPriceLists } from "@/lib/supabase/articles"
import { errorMessage } from "@/lib/errors"
import {
  PAYMENT_METHOD_LABELS, TERMS_STATUS_LABELS, VAT_EXEMPTION_LABELS, formatAmount, label, organizationName,
} from "@/lib/labels"
import type {
  ContactTerms, Organization, OrganizationSettings, PaymentMethod, PriceList, TermsStatus, VatExemption,
} from "@/types/database"

const NONE = "__none__"

type TermsForm = {
  payment_terms_days: string
  payment_method: string
  credit_limit: string
  price_list_id: string
  discount_percent: string
  status: TermsStatus
  vat_exemption: VatExemption
  exemption_certificate_ref: string
  delivery_print_override: string
  default_withholding_category: string
}

function toForm(t: ContactTerms | undefined): TermsForm {
  return {
    payment_terms_days: t?.payment_terms_days?.toString() ?? "",
    payment_method: t?.payment_method ?? NONE,
    credit_limit: t?.credit_limit?.toString() ?? "",
    price_list_id: t?.price_list_id ?? NONE,
    discount_percent: t?.discount_percent?.toString() ?? "",
    status: (t?.status as TermsStatus) ?? "active",
    vat_exemption: (t?.vat_exemption as VatExemption) ?? "none",
    exemption_certificate_ref: t?.exemption_certificate_ref ?? "",
    delivery_print_override: t?.delivery_print_override ?? NONE,
    default_withholding_category: t?.default_withholding_category ?? NONE,
  }
}

const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")))
const opt = (s: string) => (s === NONE || s.trim() === "" ? null : s)

export function ContactTermsCard({ contactId }: { contactId: string }) {
  const { organizations, roles } = useUser()
  const { selectedOrgId } = useOrganizationSelection()
  const [terms, setTerms] = useState<ContactTerms[]>([])
  const [priceLists, setPriceLists] = useState<PriceList[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    Promise.all([getContactTerms(contactId), getPriceLists()])
      .then(([t, p]) => { if (!cancelled) { setTerms(t); setPriceLists(p) } })
      .catch((err) => console.error("Failed to load terms:", err))
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [contactId])

  // With a company selected, only its terms are shown.
  const shown = organizations.filter((o) => selectedOrgId === "all" || o.id === selectedOrgId)

  return (
    <Card>
      <CardHeader><CardTitle>Conditions par société</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <p className="text-sm text-muted-foreground">Chargement...</p>
        ) : shown.map((org) => {
          const t = terms.find((x) => x.organization_id === org.id)
          const canEdit = roles[org.id] === "admin" || roles[org.id] === "member"
          return (
            <div key={org.id} className="rounded-md border p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="font-medium">{organizationName(org)}</div>
                {canEdit && editing !== org.id && (
                  <Button size="sm" variant="outline" onClick={() => setEditing(org.id)}>
                    {t ? "Modifier" : "Définir des conditions"}
                  </Button>
                )}
              </div>
              {editing === org.id ? (
                <TermsEditor
                  org={org}
                  contactId={contactId}
                  terms={t}
                  priceLists={priceLists.filter((p) => p.organization_id === org.id)}
                  onSaved={(saved) => {
                    setTerms((prev) => [...prev.filter((x) => x.organization_id !== org.id), ...(saved ? [saved] : [])])
                    setEditing(null)
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : t ? (
                <TermsSummary terms={t} priceLists={priceLists} />
              ) : (
                <p className="text-sm text-muted-foreground">Pas de conditions particulières : les réglages de la société s&apos;appliquent.</p>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

function TermsSummary({ terms: t, priceLists }: { terms: ContactTerms; priceLists: PriceList[] }) {
  const priceList = priceLists.find((p) => p.id === t.price_list_id)
  const missingCertificate = t.vat_exemption !== "none" && !t.exemption_certificate_ref
  return (
    <div className="space-y-1 text-sm">
      <div className="flex flex-wrap gap-2">
        <Badge variant={t.status === "active" ? "secondary" : "destructive"}>{label(TERMS_STATUS_LABELS, t.status)}</Badge>
        {t.vat_exemption !== "none" && <Badge variant="outline">TVA : {label(VAT_EXEMPTION_LABELS, t.vat_exemption)}</Badge>}
      </div>
      {t.payment_terms_days !== null && <div><span className="text-muted-foreground">Délai de paiement :</span> {t.payment_terms_days} jours</div>}
      {t.payment_method && <div><span className="text-muted-foreground">Mode de paiement :</span> {label(PAYMENT_METHOD_LABELS, t.payment_method)}</div>}
      {t.credit_limit !== null && <div><span className="text-muted-foreground">Plafond de crédit :</span> {formatAmount(t.credit_limit)} DT</div>}
      {priceList && <div><span className="text-muted-foreground">Tarif :</span> {priceList.name}</div>}
      {t.discount_percent !== null && <div><span className="text-muted-foreground">Remise :</span> {t.discount_percent} %</div>}
      {t.exemption_certificate_ref && <div><span className="text-muted-foreground">Attestation :</span> {t.exemption_certificate_ref}</div>}
      {missingCertificate && (
        <div className="rounded-md bg-amber-50 p-2 text-amber-800">Exonération sans référence d&apos;attestation : ajoutez-la avant de facturer.</div>
      )}
    </div>
  )
}

function TermsEditor({ org, contactId, terms, priceLists, onSaved, onCancel }: {
  org: Organization
  contactId: string
  terms: ContactTerms | undefined
  priceLists: PriceList[]
  onSaved: (t: ContactTerms | null) => void
  onCancel: () => void
}) {
  const [form, setForm] = useState<TermsForm>(toForm(terms))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof TermsForm>(k: K, v: TermsForm[K]) => setForm({ ...form, [k]: v })
  const settings = (org.settings ?? {}) as OrganizationSettings
  const withholding = settings.withholding?.enabled ? settings.withholding.categories ?? [] : []

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const saved = await saveContactTerms({
        organization_id: org.id,
        contact_id: contactId,
        payment_terms_days: num(form.payment_terms_days),
        payment_method: opt(form.payment_method),
        credit_limit: num(form.credit_limit),
        price_list_id: opt(form.price_list_id),
        discount_percent: num(form.discount_percent),
        status: form.status,
        vat_exemption: form.vat_exemption,
        exemption_certificate_ref: opt(form.exemption_certificate_ref),
        delivery_print_override: opt(form.delivery_print_override),
        default_withholding_category: opt(form.default_withholding_category),
      })
      onSaved(saved)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!terms) return
    setSaving(true)
    try {
      await deleteContactTerms(terms.id)
      onSaved(null)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Délai de paiement (jours)">
          <Input inputMode="numeric" value={form.payment_terms_days} onChange={(e) => set("payment_terms_days", e.target.value)} />
        </Field>
        <Field label="Mode de paiement">
          <Select value={form.payment_method} onValueChange={(v) => set("payment_method", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>—</SelectItem>
              {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                <SelectItem key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Tarif">
          <Select value={form.price_list_id} onValueChange={(v) => set("price_list_id", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Tarif par défaut de la société</SelectItem>
              {priceLists.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Remise (%)">
          <Input inputMode="decimal" value={form.discount_percent} onChange={(e) => set("discount_percent", e.target.value)} />
        </Field>
        <Field label="Plafond de crédit (DT)">
          <Input inputMode="decimal" value={form.credit_limit} onChange={(e) => set("credit_limit", e.target.value)} />
        </Field>
        <Field label="Statut">
          <Select value={form.status} onValueChange={(v) => set("status", v as TermsStatus)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(TERMS_STATUS_LABELS) as TermsStatus[]).map((s) => (
                <SelectItem key={s} value={s}>{TERMS_STATUS_LABELS[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Exonération de TVA">
          <Select value={form.vat_exemption} onValueChange={(v) => set("vat_exemption", v as VatExemption)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(VAT_EXEMPTION_LABELS) as VatExemption[]).map((s) => (
                <SelectItem key={s} value={s}>{VAT_EXEMPTION_LABELS[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Référence de l'attestation">
          <Input value={form.exemption_certificate_ref} disabled={form.vat_exemption === "none"} onChange={(e) => set("exemption_certificate_ref", e.target.value)} />
        </Field>
        <Field label="Impression des bons de livraison">
          <Select value={form.delivery_print_override} onValueChange={(v) => set("delivery_print_override", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Comme la société</SelectItem>
              <SelectItem value="separate">Séparés</SelectItem>
              <SelectItem value="combined">Regroupés</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {withholding.length > 0 && (
          <Field label="Retenue à la source">
            <Select value={form.default_withholding_category} onValueChange={(v) => set("default_withholding_category", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>—</SelectItem>
                {withholding.map((c) => <SelectItem key={c.code} value={c.code}>{c.label} ({c.rate} %)</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>
      {error && <div className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{error}</div>}
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={saving}>{saving ? "Enregistrement..." : "Enregistrer"}</Button>
        <Button size="sm" variant="outline" onClick={onCancel} disabled={saving}>Annuler</Button>
        {terms && <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={remove} disabled={saving}>Retirer les conditions</Button>}
      </div>
    </div>
  )
}

function Field({ label: text, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid gap-1"><Label className="text-xs">{text}</Label>{children}</div>
}
