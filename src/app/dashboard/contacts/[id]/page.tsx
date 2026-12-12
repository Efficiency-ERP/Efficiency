"use client"

import { use } from "react"
import { useContactsStore } from "@/contexts/contacts-store"
import { useUser } from "@/contexts/user-context"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"
import { ContactReturnablesCard } from "@/components/contact-returnables-card"
import { ContactTermsCard } from "@/components/contact-terms-card"
import { CONTACT_ROLE_LABELS, CONTACT_TYPE_LABELS, label } from "@/lib/labels"
import type { BankAccount, ContactPerson } from "@/types/database"

export default function ContactSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { contacts, loading } = useContactsStore()
  const { organizations } = useUser()
  const companyOrg = organizations.find((o) => o.contact_id === id)

  const contact = contacts.find((c) => c.id === id)

  if (loading) return <div className="text-muted-foreground">Chargement...</div>
  if (!contact) return (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <h2 className="text-xl font-bold">Contact introuvable</h2>
      <Button variant="outline" onClick={() => router.push("/dashboard/contacts")}>Retour aux contacts</Button>
    </div>
  )

  const persons = (Array.isArray(contact.contact_persons) ? contact.contact_persons : []) as unknown as ContactPerson[]
  const banks = (Array.isArray(contact.bank_details) ? contact.bank_details : []) as unknown as BankAccount[]
  const deliveries = (Array.isArray(contact.delivery_addresses) ? contact.delivery_addresses : []) as string[]
  const isCustomerOrSupplier = contact.roles.includes("customer") || contact.roles.includes("supplier")

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{contact.display_name}</h1>
          {contact.display_name !== contact.legal_name && <div className="text-muted-foreground">{contact.legal_name}</div>}
          <div className="flex flex-wrap gap-2 mt-2">
            <Badge variant="outline">{label(CONTACT_TYPE_LABELS, contact.type)}</Badge>
            {contact.roles.map((r) => <Badge key={r}>{CONTACT_ROLE_LABELS[r]}</Badge>)}
            {companyOrg && <Badge variant="secondary">Société du groupe</Badge>}
            {!contact.active && <Badge variant="destructive">Désactivé</Badge>}
          </div>
        </div>
        {companyOrg ? (
          <Button variant="outline" onClick={() => router.push(`/dashboard/organizations/${companyOrg.id}/edit`)}>Modifier la société</Button>
        ) : (
          <Button variant="outline" onClick={() => router.push(`/dashboard/contacts/${id}/edit`)}>Modifier le contact</Button>
        )}
      </div>

      {isCustomerOrSupplier && contact.type !== "individual" && !contact.tax_id && (
        <div className="flex items-center justify-between rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          <span>Matricule fiscal manquant : il sera demandé sur les factures.</span>
          <Button size="sm" variant="outline" onClick={() => router.push(companyOrg ? `/dashboard/organizations/${companyOrg.id}/edit` : `/dashboard/contacts/${id}/edit`)}>Compléter</Button>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Détails</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {contact.tax_id && <div><span className="text-muted-foreground">Matricule fiscal :</span> {contact.tax_id}</div>}
            {contact.registry_id && <div><span className="text-muted-foreground">Registre de commerce :</span> {contact.registry_id}</div>}
            {contact.phone && <div><span className="text-muted-foreground">Téléphone :</span> {contact.phone}</div>}
            {contact.email && <div><span className="text-muted-foreground">Email :</span> {contact.email}</div>}
            {persons.map((p, i) => (
              <div key={i}><span className="text-muted-foreground">Interlocuteur :</span> {p.name}{p.role ? ` (${p.role})` : ""}{p.phone ? ` · ${p.phone}` : ""}{p.email ? ` · ${p.email}` : ""}</div>
            ))}
            {banks.map((b, i) => (
              <div key={i}><span className="text-muted-foreground">Banque :</span> {b.bank} {b.iban}</div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Adresses</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {contact.billing_address && <div><span className="text-muted-foreground">Facturation :</span> {contact.billing_address}</div>}
            {deliveries.map((a, i) => (
              <div key={i}><span className="text-muted-foreground">Livraison :</span> {a}</div>
            ))}
            {!contact.billing_address && deliveries.length === 0 && <div className="text-muted-foreground">Aucune adresse</div>}
          </CardContent>
        </Card>
      </div>

      <ContactReturnablesCard contactId={id} />
      <ContactTermsCard contactId={id} />
    </div>
  )
}
