"use client"

import { use, useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { useContactsStore } from "@/contexts/contacts-store"
import { useUser } from "@/contexts/user-context"
import { setContactActive, updateContact } from "@/lib/supabase/contacts"
import { Button } from "@/components/ui/button"
import {
  ContactFormFields, contactToForm, emptyContactForm, formToContact, validateContactForm,
} from "@/components/contact-form"
import { errorMessage } from "@/lib/errors"

export default function EditContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { contacts, loading, updateContact: updateContactInStore, setContactActive: setActiveInStore } = useContactsStore()
  const { organizations } = useUser()
  const contact = contacts.find((c) => c.id === id)
  const companyOrg = organizations.find((o) => o.contact_id === id)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState(emptyContactForm())

  useEffect(() => {
    if (contact) setForm(contactToForm(contact))
  }, [contact])

  // A company's own contact is edited from the company's page.
  useEffect(() => {
    if (companyOrg) router.replace(`/dashboard/organizations/${companyOrg.id}/edit`)
  }, [companyOrg, router])

  if (loading || companyOrg) return <div className="text-muted-foreground">Chargement...</div>
  if (!contact) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Contact introuvable</h2>
      <Button variant="outline" onClick={() => router.push("/dashboard/contacts")}>Retour aux contacts</Button>
    </div>
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = validateContactForm(form)
    if (problem) { setError(problem); return }
    setSaving(true)
    setError(null)
    try {
      const updated = await updateContact(id, formToContact(form), form.roles)
      updateContactInStore(id, updated)
      router.push(`/dashboard/contacts/${id}`)
    } catch (err) {
      console.error(err)
      setError(errorMessage(err, "Échec de la mise à jour du contact"))
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async () => {
    setSaving(true)
    setError(null)
    try {
      await setContactActive(id, !contact.active)
      setActiveInStore(id, !contact.active)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Modifier le contact</h1>
        <Button type="button" variant="outline" onClick={toggleActive} disabled={saving}>
          {contact.active ? "Désactiver" : "Réactiver"}
        </Button>
      </div>
      {!contact.active && (
        <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">Ce contact est désactivé : il n&apos;est plus proposé dans les listes.</div>
      )}
      <form onSubmit={handleSubmit} className="space-y-6">
        <ContactFormFields form={form} setForm={setForm} />
        {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        <div className="flex gap-4">
          <Button type="submit" disabled={saving}>{saving ? "Enregistrement..." : "Enregistrer"}</Button>
          <Button type="button" variant="outline" onClick={() => router.back()}>Annuler</Button>
        </div>
      </form>
    </div>
  )
}
