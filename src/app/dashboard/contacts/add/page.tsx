"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { createContact } from "@/lib/supabase/contacts"
import { useContactsStore } from "@/contexts/contacts-store"
import { useOrganizationSelection } from "@/contexts/organization-context"
import { Button } from "@/components/ui/button"
import {
  ContactFormFields, emptyContactForm, formToContact, validateContactForm,
} from "@/components/contact-form"
import { errorMessage } from "@/lib/errors"

export default function AddContactPage() {
  const router = useRouter()
  const { addContact, organizations } = useContactsStore()
  const { selectedOrgId } = useOrganizationSelection()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState(emptyContactForm())

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = validateContactForm(form)
    if (problem) { setError(problem); return }
    // Contacts belong to the group of the selected company (or the user's group).
    const tenantId = selectedOrgId !== "all"
      ? organizations.find((o) => o.id === selectedOrgId)?.tenant_id
      : organizations[0]?.tenant_id
    if (!tenantId) {
      setError("Aucune société disponible pour rattacher ce contact")
      return
    }

    setLoading(true)
    setError(null)
    try {
      const created = await createContact({ ...formToContact(form), tenant_id: tenantId }, form.roles)
      addContact(created)
      router.push(`/dashboard/contacts/${created.id}`)
    } catch (err) {
      console.error(err)
      setError(errorMessage(err, "Échec de la création du contact"))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">Ajouter un contact</h1>
      <form onSubmit={handleSubmit} className="space-y-6">
        <ContactFormFields form={form} setForm={setForm} />
        <p className="text-sm text-muted-foreground">
          Les conditions (délai de paiement, tarif, remise...) se règlent par société sur la fiche du contact, après l&apos;enregistrement.
        </p>
        {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        <div className="flex gap-4">
          <Button type="submit" disabled={loading}>{loading ? "Enregistrement..." : "Enregistrer le contact"}</Button>
          <Button type="button" variant="outline" onClick={() => router.back()}>Annuler</Button>
        </div>
      </form>
    </div>
  )
}
