"use client"

// "Créer le fournisseur" and "Créer l'article" from a reading, filled in with what the
// paper says. Nothing is created without a click.
import { useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { Button } from "@/components/ui/button"
import { ArticleFormFields, emptyArticleForm, formToArticle, validateArticleForm } from "@/components/article-form"
import { ContactFormFields, emptyContactForm, formToContact, validateContactForm } from "@/components/contact-form"
import { useArticlesStore } from "@/contexts/articles-store"
import { useContactsStore } from "@/contexts/contacts-store"
import { closestByName, plainText, suggestionsOf } from "@/lib/ai/reading-lines"
import type { ReadLine, ReadParty, ReadPick } from "@/lib/ai/reading"
import { errorMessage } from "@/lib/errors"
import { frLabel } from "@/lib/labels"
import { createArticle, type ArticleWithTaxes } from "@/lib/supabase/articles"
import { createContact } from "@/lib/supabase/contacts"
import type { OrganizationArticle } from "@/types/database"

function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content aria-describedby={undefined}
          className="bg-background fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-lg border p-6 shadow-lg">
          <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const Failure = ({ text }: { text: string | null }) =>
  text ? <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{text}</div> : null

export function CreateContactDialog({ role, party, tenantId, onClose, onCreated }: {
  role: "supplier" | "customer"
  party: ReadParty
  tenantId: string
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const { addContact } = useContactsStore()
  const [form, setForm] = useState(() => {
    const empty = emptyContactForm([role])
    return {
      ...empty,
      legal_name: party.name ?? "", tax_id: party.tax_id ?? "", phone: party.phone ?? empty.phone,
      email: party.email ?? "", billing_address: party.address ?? "",
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = validateContactForm(form)
    if (problem) { setError(problem); return }
    setBusy(true)
    setError(null)
    try {
      const created = await createContact({ ...formToContact(form), tenant_id: tenantId }, form.roles)
      addContact(created)
      onCreated(created.id)
    } catch (err) {
      setError(errorMessage(err, "Échec de la création du contact"))
      setBusy(false)
    }
  }

  return (
    <Frame title={role === "supplier" ? "Créer le fournisseur" : "Créer le client"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <ContactFormFields form={form} setForm={setForm} />
        <Failure text={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Annuler</Button>
          <Button type="submit" disabled={busy}>{busy ? "Enregistrement..." : "Enregistrer le contact"}</Button>
        </div>
      </form>
    </Frame>
  )
}

export function CreateArticleDialog({ label, read, pick, articles, tenantId, date, onClose, onChoose, onCreated }: {
  label: string
  read: ReadLine | null
  pick: ReadPick | null
  articles: OrganizationArticle[]
  tenantId: string
  date: string
  onClose: () => void
  onChoose: (articleId: string) => void
  onCreated: (article: ArticleWithTaxes) => Promise<void>
}) {
  const { units, taxes, categories, addArticle } = useArticlesStore()
  const [form, setForm] = useState(() => {
    const unit = read?.unit ? plainText(read.unit) : ""
    const matching = unit ? units.find((u) => plainText(frLabel(u.labels, u.code)) === unit || plainText(u.code) === unit) : undefined
    const rate = read?.vat_rate ?? 19
    const vat = taxes.find((t) => t.kind === "vat" && t.method === "percent" && Number(t.rate) === rate
      && t.valid_from <= date && (t.valid_to === null || t.valid_to > date))
    return {
      ...emptyArticleForm(),
      name: label,
      base_unit_id: matching?.id ?? units.find((u) => u.code === "C62")?.id ?? "",
      category_id: categories.find((c) => c.tenant_id === null && c.code === "merchandise")?.id ?? "",
      taxes: vat ? (["sales", "purchases"] as const).map((flow) => ({ tax_id: vat.id, flow })) : [],
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const suggested = (pick ? suggestionsOf(pick) : []).flatMap((s) => articles.filter((a) => a.id === s.id))
  const existing = [...new Set([...suggested, ...closestByName(label, articles)])].slice(0, 5)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = validateArticleForm(form)
    if (problem) { setError(problem); return }
    setBusy(true)
    setError(null)
    try {
      const created = await createArticle({ ...formToArticle(form), tenant_id: tenantId }, form.taxes)
      addArticle(created)
      await onCreated(created)
    } catch (err) {
      setError(errorMessage(err, "Échec de la création de l'article"))
      setBusy(false)
    }
  }

  return (
    <Frame title="Créer l'article" onClose={onClose}>
      {existing.length > 0 && (
        <div className="space-y-2 rounded-md border p-3 text-sm">
          <div className="font-medium">Déjà dans votre liste ?</div>
          {existing.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2">
              <span>{a.code} — {a.name}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => onChoose(a.id!)}>Choisir</Button>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={submit} className="space-y-4">
        <ArticleFormFields form={form} setForm={setForm} tenantId={tenantId} />
        <Failure text={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Annuler</Button>
          <Button type="submit" disabled={busy}>{busy ? "Enregistrement..." : "Enregistrer l'article"}</Button>
        </div>
      </form>
    </Frame>
  )
}
